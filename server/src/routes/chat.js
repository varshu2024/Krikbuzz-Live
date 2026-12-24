import crypto from 'node:crypto';
import { Router } from 'express';

function serializeMessage(row) {
  return {
    id: row.id,
    matchId: row.match_id,
    userId: row.user_id,
    userName: row.user_name,
    role: row.role,
    text: row.text,
    createdAt: row.created_at,
  };
}

export function createChatRouter({ db, eventBus, aiService, rateLimiter, requireAuth }) {
  const router = Router();

  router.get('/:id/chat', async (req, res, next) => {
    try {
      const matchId = req.params.id;
      const matchRow = await db.get('SELECT id FROM matches WHERE id = ?', [matchId]);
      if (!matchRow) {
        return res.status(404).json({ error: `Match '${matchId}' not found.` });
      }
      const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
      const rows = await db.all(
        `SELECT * FROM chat_messages WHERE match_id = ? ORDER BY created_at DESC LIMIT ?`,
        [matchId, limit]
      );
      return res.status(200).json({
        matchId,
        messages: rows.reverse().map(serializeMessage),
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/:id/chat', requireAuth, async (req, res, next) => {
    try {
      const matchId = req.params.id;
      const matchRow = await db.get('SELECT id FROM matches WHERE id = ?', [matchId]);
      if (!matchRow) {
        return res.status(404).json({ error: `Match '${matchId}' not found.` });
      }

      const text = String(req.body?.text ?? '').trim();
      if (!text) {
        return res.status(400).json({ error: 'Chat message text cannot be empty.' });
      }
      if (text.length > 400) {
        return res.status(400).json({ error: 'Chat message must be 400 characters or fewer.' });
      }

      // 1. Sliding window rate limit: 5 messages per 10 seconds per user
      const rl = await rateLimiter.check(`chat:${req.user.id}`);
      res.setHeader('X-RateLimit-Limit', String(rl.limit));
      res.setHeader('X-RateLimit-Remaining', String(rl.remaining));
      if (!rl.allowed) {
        res.setHeader('Retry-After', String(Math.ceil(rl.retryAfterMs / 1000)));
        return res.status(429).json({
          error: `Slow down! Rate limit is ${rl.limit} messages per 10 seconds.`,
          retryAfterMs: rl.retryAfterMs,
        });
      }

      // 2. Hybrid AI moderation (instant rules + optional LLM)
      const mod = await aiService.moderateChat(text);
      if (mod.blocked) {
        return res.status(422).json({
          error: 'Message blocked by AI moderation.',
          reason: mod.reason || 'Abusive or disrespectful content is not allowed.',
          flagged: true,
          moderationSource: mod.source,
        });
      }

      // 3. Persist & broadcast in realtime
      const row = {
        id: crypto.randomUUID(),
        match_id: matchId,
        user_id: req.user.id,
        user_name: req.user.name,
        role: req.user.role,
        text,
        created_at: new Date().toISOString(),
      };

      await db.run(
        `INSERT INTO chat_messages (id, match_id, user_id, user_name, role, text, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [row.id, row.match_id, row.user_id, row.user_name, row.role, row.text, row.created_at]
      );

      const message = serializeMessage(row);
      await eventBus.publish({
        type: 'chat',
        matchId,
        message,
      });

      return res.status(201).json({
        message,
        remainingInWindow: rl.remaining,
      });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
