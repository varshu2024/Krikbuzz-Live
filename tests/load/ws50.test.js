import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { startServer } from '../../server/src/index.js';

const CLIENT_COUNT = 50;
const LIVE_BALLS = 10;
const RECONNECT_COUNT = 10;
const MISSED_BALLS = 4;

async function run() {
  const srv = await startServer({
    port: 0,
    sqlitePath: ':memory:',
    autoStartDemoSim: false,
    demoMaxOvers: 6,
    aiProvider: 'none',
    redisUrl: '',
  });

  try {
    // Authenticate as admin
    const loginRes = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: srv.config.adminEmail, password: srv.config.adminPassword }),
    });
    const { token: adminToken } = await loginRes.json();

    const clients = [];
    const receivedByClient = Array.from({ length: CLIENT_COUNT }, () => []);
    const sendTimestamps = new Map(); // seq -> ms
    const latencies = [];

    // 1. Open 50 concurrent WebSocket clients
    await Promise.all(
      Array.from({ length: CLIENT_COUNT }, (_, idx) =>
        new Promise((resolve, reject) => {
          const ws = new WebSocket(`${srv.wsUrl}?matchId=demo&since=0`);
          clients[idx] = ws;
          ws.on('message', (raw) => {
            const msg = JSON.parse(String(raw));
            if (msg.type === 'ball') {
              const now = performance.now();
              receivedByClient[idx].push(msg.seq);
              const sentAt = sendTimestamps.get(msg.seq);
              if (sentAt !== undefined) {
                latencies.push(now - sentAt);
              }
            }
          });
          ws.on('open', resolve);
          ws.on('error', reject);
        })
      )
    );

    console.log(`[load] Connected ${CLIENT_COUNT} concurrent WebSocket clients.`);

    // 2. Simulate 10 live balls and measure fan-out delivery latency across all 50 clients
    const expectedSeqs = [];
    for (let i = 1; i <= LIVE_BALLS; i += 1) {
      sendTimestamps.set(i, performance.now());
      const res = await fetch(`${srv.baseUrl}/api/matches/demo/simulate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ count: 1 }),
      });
      const json = await res.json();
      expectedSeqs.push(json.ball.seq);

      // Wait until all 50 clients receive this ball (timeout 1000ms!)
      const deadline = Date.now() + 1000;
      while (Date.now() < deadline) {
        const allGotIt = receivedByClient.every((list) => list.includes(json.ball.seq));
        if (allGotIt) break;
        await new Promise((r) => setTimeout(r, 10));
      }
      const missing = receivedByClient.filter((list) => !list.includes(json.ball.seq)).length;
      assert.equal(missing, 0, `${missing} clients did not receive seq ${json.ball.seq} within 1000ms`);
    }

    latencies.sort((a, b) => a - b);
    const maxLat = latencies[latencies.length - 1];
    const p95Lat = latencies[Math.floor(latencies.length * 0.95)];
    const avgLat = latencies.reduce((a, b) => a + b, 0) / latencies.length;

    console.log(
      `[load] ${CLIENT_COUNT * LIVE_BALLS} deliveries delivered 100% | avg=${avgLat.toFixed(1)}ms p95=${p95Lat.toFixed(1)}ms max=${maxLat.toFixed(1)}ms (SLA < 1000ms)`
    );
    assert.ok(maxLat < 1000, `Max latency ${maxLat.toFixed(1)}ms exceeded 1000ms SLA`);

    // 3. Verify strict monotonic sequence with zero duplicates on every client
    for (let i = 0; i < CLIENT_COUNT; i += 1) {
      assert.deepEqual(receivedByClient[i], expectedSeqs);
    }

    // 4. Disconnect 10 clients, simulate 4 missed balls, reconnect with ?since=10
    const lastSeqBeforeDrop = expectedSeqs[expectedSeqs.length - 1];
    for (let i = 0; i < RECONNECT_COUNT; i += 1) {
      clients[i].close();
    }
    await new Promise((r) => setTimeout(r, 100));

    const missedSeqs = [];
    for (let j = 0; j < MISSED_BALLS; j += 1) {
      const res = await fetch(`${srv.baseUrl}/api/matches/demo/simulate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ count: 1 }),
      });
      const json = await res.json();
      missedSeqs.push(json.ball.seq);
    }

    // Reconnect those 10 clients with since=lastSeqBeforeDrop
    const replayedByClient = Array.from({ length: RECONNECT_COUNT }, () => []);
    await Promise.all(
      Array.from({ length: RECONNECT_COUNT }, (_, idx) =>
        new Promise((resolve, reject) => {
          const ws = new WebSocket(`${srv.wsUrl}?matchId=demo&since=${lastSeqBeforeDrop}`);
          clients[idx] = ws;
          ws.on('message', (raw) => {
            const msg = JSON.parse(String(raw));
            if (msg.type === 'ball') {
              replayedByClient[idx].push(msg.seq);
            }
          });
          ws.on('open', resolve);
          ws.on('error', reject);
        })
      )
    );

    // Wait briefly for replay drain
    await new Promise((r) => setTimeout(r, 150));

    // Simulate 1 more live ball after reconnect
    const liveRes = await fetch(`${srv.baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ count: 1 }),
    });
    const liveJson = await liveRes.json();
    await new Promise((r) => setTimeout(r, 150));

    const expectedAfterReconnect = [...missedSeqs, liveJson.ball.seq];
    for (let i = 0; i < RECONNECT_COUNT; i += 1) {
      assert.deepEqual(replayedByClient[i], expectedAfterReconnect);
    }
    console.log(
      `[load] Reconnect replay PASSED for ${RECONNECT_COUNT} clients: exact ordered balls [${expectedAfterReconnect.join(', ')}] (zero gaps, zero duplicates).`
    );

    for (const ws of clients) ws.close();
  } finally {
    await new Promise((r) => setTimeout(r, 80));
    await srv.close();
  }
}

run().catch((err) => {
  console.error('[load] FAILED:', err);
  process.exit(1);
});
