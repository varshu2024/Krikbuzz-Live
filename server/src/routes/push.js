import crypto from 'node:crypto';
import { Router } from 'express';

export function createPushRouter({ db, pushService, optionalAuth }) {
  const router = Router();

  router.get('/vapid-public-key', (_req, res) => {
    return res.status(200).json({
      enabled: pushService.enabled,
      publicKey: pushService.getPublicKey(),
    });
  });

  router.post('/subscribe', optionalAuth, async (req, res, next) => {
    try {
      const matchId = String(req.body?.matchId || 'demo').trim();
      const sub = req.body?.subscription;
      const endpoint = String(sub?.endpoint || '').trim();
      const p256dh = String(sub?.keys?.p256dh || '').trim();
      const auth = String(sub?.keys?.auth || '').trim();

      if (!endpoint || !p256dh || !auth) {
        return res.status(400).json({ error: 'Valid push subscription (endpoint, keys.p256dh, keys.auth) is required.' });
      }

      await db.run(
        `INSERT INTO push_subscriptions (id, match_id, user_id, endpoint, p256dh, auth, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(endpoint) DO UPDATE SET match_id = excluded.match_id, user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`,
        [crypto.randomUUID(), matchId, req.user?.id || null, endpoint, p256dh, auth, new Date().toISOString()]
      );

      return res.status(201).json({ subscribed: true, matchId });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/unsubscribe', async (req, res, next) => {
    try {
      const endpoint = String(req.body?.endpoint || '').trim();
      if (!endpoint) {
        return res.status(400).json({ error: 'endpoint is required.' });
      }
      await db.run('DELETE FROM push_subscriptions WHERE endpoint = ?', [endpoint]);
      return res.status(200).json({ unsubscribed: true });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
