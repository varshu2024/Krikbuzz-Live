import { WebSocketServer, WebSocket } from 'ws';
import { serializeBall } from './matchStats.js';

export function createWsHub({ server, db, eventBus, config }) {
  const wss = new WebSocketServer({ server, path: '/ws' });
  const clientsByMatch = new Map();
  let totalBroadcasts = 0;
  let lastFanoutMs = 0;
  let maxFanoutMs = 0;

  function safeSend(ws, obj) {
    if (ws.readyState !== WebSocket.OPEN) return false;
    try {
      ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj));
      return true;
    } catch {
      return false;
    }
  }

  function addClient(matchId, entry) {
    if (!clientsByMatch.has(matchId)) {
      clientsByMatch.set(matchId, new Set());
    }
    clientsByMatch.get(matchId).add(entry);
  }

  function removeClient(matchId, entry) {
    const set = clientsByMatch.get(matchId);
    if (!set) return;
    set.delete(entry);
    if (set.size === 0) clientsByMatch.delete(matchId);
  }

  function deliverLiveEvent(entry, event) {
    if (event.type === 'ball') {
      const seq = Number(event.seq);
      if (seq <= entry.lastSentSeq) return; // Strict monotonic dedupe
      entry.lastSentSeq = seq;
    }
    safeSend(entry.ws, event);
  }

  // Subscribe to Redis pub/sub (or in-memory EventBus) and fan out to local WS sockets
  const unsubscribe = eventBus.subscribe((event) => {
    const matchId = event?.matchId;
    if (!matchId) return;
    const clients = clientsByMatch.get(matchId);
    if (!clients || clients.size === 0) return;

    const start = performance.now();
    const serialized = JSON.stringify(event);

    for (const entry of clients) {
      if (entry.replaying) {
        entry.buffer.push(event);
        continue;
      }
      if (event.type === 'ball') {
        const seq = Number(event.seq);
        if (seq <= entry.lastSentSeq) continue;
        entry.lastSentSeq = seq;
      }
      safeSend(entry.ws, serialized);
    }

    const elapsed = Number((performance.now() - start).toFixed(2));
    lastFanoutMs = elapsed;
    if (elapsed > maxFanoutMs) maxFanoutMs = elapsed;
    totalBroadcasts += 1;
  });

  wss.on('connection', async (ws, req) => {
    const url = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost'}`);
    const matchId = (url.searchParams.get('matchId') || 'demo').trim();
    const rawSince = url.searchParams.get('since');
    const parsedSince = rawSince !== null && rawSince !== '' ? Number.parseInt(rawSince, 10) : 0;
    const since = Number.isFinite(parsedSince) && parsedSince > 0 ? parsedSince : 0;

    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    // Validate match exists
    let matchRow;
    try {
      matchRow = await db.get('SELECT id, cycle, last_seq FROM matches WHERE id = ?', [matchId]);
    } catch {
      safeSend(ws, { type: 'error', error: 'Database error loading match.' });
      ws.close(1011, 'Database error');
      return;
    }

    if (!matchRow) {
      safeSend(ws, { type: 'error', error: `Unknown matchId: ${matchId}` });
      ws.close(1008, 'Unknown match');
      return;
    }

    // Register immediately in replaying mode so NO live ball is missed while fetching DB history!
    const entry = {
      ws,
      matchId,
      replaying: true,
      buffer: [],
      lastSentSeq: since,
      connectedAt: Date.now(),
    };
    addClient(matchId, entry);

    ws.on('close', () => removeClient(matchId, entry));
    ws.on('error', () => removeClient(matchId, entry));
    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(String(data));
        if (msg?.type === 'ping') {
          safeSend(ws, { type: 'pong', ts: Date.now() });
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    try {
      const missedRows = await db.all(
        'SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC',
        [matchId, since]
      );

      if (ws.readyState !== WebSocket.OPEN) {
        removeClient(matchId, entry);
        return;
      }

      safeSend(ws, {
        type: 'hello',
        matchId,
        since,
        replayCount: missedRows.length,
        latestSeq: Number(matchRow.last_seq ?? 0),
        cycle: Number(matchRow.cycle),
        instanceId: config.instanceId,
        busMode: eventBus.mode,
        serverTime: new Date().toISOString(),
      });

      // 1. Send all missed balls strictly in ascending seq order
      for (const row of missedRows) {
        const ball = serializeBall(row);
        if (ball.seq > entry.lastSentSeq) {
          entry.lastSentSeq = ball.seq;
          safeSend(ws, { type: 'ball', ...ball, replayed: true });
        }
      }

      // 2. Drain buffered live events that arrived during DB replay (balls first in order, then others)
      const bufferedBalls = entry.buffer
        .filter((e) => e.type === 'ball')
        .sort((a, b) => Number(a.seq) - Number(b.seq));
      const bufferedOthers = entry.buffer.filter((e) => e.type !== 'ball');
      entry.buffer = [];

      for (const ev of bufferedBalls) {
        deliverLiveEvent(entry, ev);
      }
      for (const ev of bufferedOthers) {
        deliverLiveEvent(entry, ev);
      }

      entry.replaying = false;
    } catch (err) {
      console.error('[wsHub] Replay failed:', err.message);
      safeSend(ws, { type: 'error', error: 'Failed to replay missed balls.' });
      removeClient(matchId, entry);
      ws.close(1011, 'Replay error');
    }
  });

  // Heartbeat keepalive to reap stale TCP sockets
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.isAlive === false) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, 25000);

  return {
    getStats() {
      let totalClients = 0;
      const byMatch = {};
      for (const [mId, set] of clientsByMatch.entries()) {
        byMatch[mId] = set.size;
        totalClients += set.size;
      }
      return {
        connectedClients: totalClients,
        byMatch,
        totalBroadcasts,
        lastFanoutMs,
        maxFanoutMs,
        busMode: eventBus.mode,
      };
    },
    async close() {
      clearInterval(heartbeat);
      unsubscribe();
      for (const ws of wss.clients) {
        ws.terminate();
      }
      await new Promise((resolve) => wss.close(() => resolve()));
    },
  };
}
