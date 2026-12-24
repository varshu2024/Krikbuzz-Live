import { Router } from 'express';
import { computeMatchSnapshot, serializeBall } from '../services/matchStats.js';

export function createMatchesRouter({ db, simulator, requireAuth, requireRole, getWsStats }) {
  const router = Router();

  router.get('/', async (_req, res, next) => {
    try {
      const rows = await db.all('SELECT * FROM matches ORDER BY is_demo DESC, created_at ASC');
      const matches = [];
      for (const row of rows) {
        const cycleBalls = await db.all(
          'SELECT * FROM balls WHERE match_id = ? AND cycle = ? ORDER BY seq ASC',
          [row.id, row.cycle]
        );
        const snap = computeMatchSnapshot(row, cycleBalls, []);
        matches.push({
          ...snap.match,
          scoreboard: {
            innings: snap.scoreboard.innings,
            battingTeam: snap.scoreboard.battingTeam,
            bowlingTeam: snap.scoreboard.bowlingTeam,
            runs: snap.scoreboard.runs,
            wickets: snap.scoreboard.wickets,
            overs: snap.scoreboard.overs,
            runRate: snap.scoreboard.runRate,
            target: snap.scoreboard.target,
            resultText: snap.scoreboard.resultText,
            lastSeq: snap.scoreboard.lastSeq,
          },
        });
      }
      return res.status(200).json({ matches });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const state = await simulator.loadMatchState(req.params.id);
      if (!state) {
        return res.status(404).json({ error: `Match '${req.params.id}' not found.` });
      }
      const { _internal, ...publicSnapshot } = state.snapshot;
      return res.status(200).json({
        ...publicSnapshot,
        wsStats: getWsStats ? getWsStats() : undefined,
      });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:id/balls', async (req, res, next) => {
    try {
      const matchId = req.params.id;
      const matchRow = await db.get('SELECT id, cycle, last_seq FROM matches WHERE id = ?', [matchId]);
      if (!matchRow) {
        return res.status(404).json({ error: `Match '${matchId}' not found.` });
      }

      const rawSince = req.query.since;
      let since = 0;
      if (rawSince !== undefined && rawSince !== '') {
        const parsed = Number(rawSince);
        if (!Number.isInteger(parsed) || parsed < 0) {
          return res.status(400).json({ error: 'Query param "since" must be a non-negative integer.' });
        }
        since = parsed;
      }

      const rows = await db.all(
        'SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC',
        [matchId, since]
      );
      const balls = rows.map(serializeBall);
      return res.status(200).json({
        matchId,
        since,
        latestSeq: Number(matchRow.last_seq ?? 0),
        cycle: Number(matchRow.cycle),
        balls,
      });
    } catch (err) {
      return next(err);
    }
  });

  // Admin-only simulation endpoint
  router.post('/:id/simulate', requireAuth, requireRole('admin'), async (req, res, next) => {
    try {
      const matchId = req.params.id;
      const action = String(req.body?.action || 'ball').toLowerCase();
      if (!['ball', 'over', 'innings', 'reset'].includes(action)) {
        return res.status(400).json({ error: 'action must be one of: ball, over, innings, reset.' });
      }
      const count = req.body?.count ?? 1;
      const result = await simulator.simulateAction(matchId, { action, count });

      if (result?.error === 'not_found') {
        return res.status(404).json({ error: `Match '${matchId}' not found.` });
      }
      if (result?.error === 'completed') {
        return res.status(409).json({
          error: 'Match is completed. Send { "action": "reset" } to start a new match cycle.',
        });
      }

      return res.status(200).json({ ok: true, matchId, ...result });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
