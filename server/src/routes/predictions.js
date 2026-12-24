import crypto from 'node:crypto';
import { Router } from 'express';
import { BUCKETS, isOverLocked } from '../services/matchStats.js';
import { getLeaderboard } from '../services/simulator.js';

function serializePrediction(row) {
  return {
    id: row.id,
    matchId: row.match_id,
    cycle: Number(row.cycle),
    innings: Number(row.innings),
    over: Number(row.over_num),
    userId: row.user_id,
    bucket: row.bucket,
    points: Number(row.points ?? 0),
    actualRuns: row.actual_runs !== null && row.actual_runs !== undefined ? Number(row.actual_runs) : null,
    actualBucket: row.actual_bucket || null,
    scored: Boolean(row.scored),
    createdAt: row.created_at,
    scoredAt: row.scored_at || null,
  };
}

export function createPredictionsRouter({ db, simulator, requireAuth, optionalAuth }) {
  const router = Router();

  router.post('/:id/predictions', requireAuth, async (req, res, next) => {
    try {
      const matchId = req.params.id;
      const innings = Number(req.body?.innings);
      const over = Number(req.body?.over);
      const bucket = String(req.body?.bucket || '').trim();

      if (!Number.isInteger(innings) || ![1, 2].includes(innings)) {
        return res.status(400).json({ error: 'innings must be 1 or 2.' });
      }
      if (!Number.isInteger(over) || over < 1) {
        return res.status(400).json({ error: 'over must be a positive integer.' });
      }
      if (!BUCKETS.includes(bucket)) {
        return res.status(400).json({ error: 'bucket must be one of: "0-5", "6-10", "11+".' });
      }

      const state = await simulator.loadMatchState(matchId);
      if (!state) {
        return res.status(404).json({ error: `Match '${matchId}' not found.` });
      }

      const lockCheck = isOverLocked(state.snapshot, innings, over);
      if (lockCheck.locked) {
        return res.status(409).json({ error: lockCheck.reason, locked: true });
      }

      const cycle = state.snapshot.match.cycle;
      const now = new Date().toISOString();
      const predRow = {
        id: crypto.randomUUID(),
        match_id: matchId,
        cycle,
        innings,
        over_num: over,
        user_id: req.user.id,
        bucket,
        points: 0,
        actual_runs: null,
        actual_bucket: null,
        scored: 0,
        created_at: now,
        scored_at: null,
      };

      try {
        await db.run(
          `INSERT INTO predictions (
            id, match_id, cycle, innings, over_num, user_id, bucket, points, scored, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`,
          [predRow.id, predRow.match_id, predRow.cycle, predRow.innings, predRow.over_num, predRow.user_id, predRow.bucket, predRow.created_at]
        );
      } catch (err) {
        if (db.isUniqueViolation(err)) {
          return res.status(409).json({
            error: `You have already submitted a prediction for Innings ${innings} Over ${over}.`,
            duplicate: true,
          });
        }
        throw err;
      }

      return res.status(201).json({ prediction: serializePrediction(predRow) });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:id/predictions/me', requireAuth, async (req, res, next) => {
    try {
      const matchId = req.params.id;
      const matchRow = await db.get('SELECT id, cycle FROM matches WHERE id = ?', [matchId]);
      if (!matchRow) {
        return res.status(404).json({ error: `Match '${matchId}' not found.` });
      }
      const rows = await db.all(
        `SELECT * FROM predictions
         WHERE match_id = ? AND user_id = ?
         ORDER BY cycle DESC, innings DESC, over_num DESC
         LIMIT 50`,
        [matchId, req.user.id]
      );
      return res.status(200).json({
        matchId,
        cycle: Number(matchRow.cycle),
        predictions: rows.map(serializePrediction),
      });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:id/leaderboard', optionalAuth, async (req, res, next) => {
    try {
      const matchId = req.params.id;
      const matchRow = await db.get('SELECT id FROM matches WHERE id = ?', [matchId]);
      if (!matchRow) {
        return res.status(404).json({ error: `Match '${matchId}' not found.` });
      }
      const leaderboard = await getLeaderboard(db, matchId);
      const currentUser = req.user
        ? leaderboard.find((entry) => entry.userId === req.user.id) || null
        : null;
      return res.status(200).json({ matchId, leaderboard, currentUser });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
