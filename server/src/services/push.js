import webpush from 'web-push';

export async function createPushService(db, config) {
  let publicKey = config.vapidPublicKey;
  let privateKey = config.vapidPrivateKey;
  let enabled = false;

  try {
    if (!publicKey || !privateKey) {
      const pubRow = await db.get('SELECT value FROM settings WHERE key = ?', ['vapid_public_key']);
      const privRow = await db.get('SELECT value FROM settings WHERE key = ?', ['vapid_private_key']);
      if (pubRow?.value && privRow?.value) {
        publicKey = pubRow.value;
        privateKey = privRow.value;
      } else {
        const keys = webpush.generateVAPIDKeys();
        publicKey = keys.publicKey;
        privateKey = keys.privateKey;
        const now = new Date().toISOString();
        await db.run(
          'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
          ['vapid_public_key', publicKey, now]
        );
        await db.run(
          'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
          ['vapid_private_key', privateKey, now]
        );
      }
    }

    webpush.setVapidDetails(config.vapidSubject, publicKey, privateKey);
    enabled = true;
  } catch (err) {
    console.warn('[push] Web Push disabled:', err.message);
  }

  return {
    enabled,
    getPublicKey() {
      return publicKey || null;
    },
    async notifyWicket(matchId, payload) {
      if (!enabled) return;
      const subs = await db.all(
        'SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE match_id = ? OR match_id = ?',
        [matchId, '*']
      );
      if (subs.length === 0) return;

      const body = JSON.stringify({
        type: 'wicket',
        title: `WICKET! ${payload.title}`,
        body: payload.body,
        url: `/?match=${encodeURIComponent(matchId)}`,
        tag: `wicket-${matchId}-${payload.seq}`,
        seq: payload.seq,
      });

      await Promise.allSettled(
        subs.map(async (sub) => {
          try {
            await webpush.sendNotification(
              {
                endpoint: sub.endpoint,
                keys: { p256dh: sub.p256dh, auth: sub.auth },
              },
              body,
              { TTL: 60 }
            );
          } catch (err) {
            if (err?.statusCode === 404 || err?.statusCode === 410) {
              await db.run('DELETE FROM push_subscriptions WHERE id = ?', [sub.id]);
            }
          }
        })
      );
    },
  };
}
