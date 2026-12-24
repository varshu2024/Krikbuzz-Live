import { EventEmitter } from 'node:events';

const CHANNEL = 'krikbuzz:events';

export async function createEventBus(config) {
  const emitter = new EventEmitter();
  emitter.setMaxListeners(100);

  let mode = 'memory';
  let pubClient = null;
  let subClient = null;

  if (config.redisUrl) {
    try {
      const { createClient } = await import('redis');
      pubClient = createClient({ url: config.redisUrl });
      subClient = pubClient.duplicate();

      pubClient.on('error', (err) => console.error('[redis-pub] error:', err.message));
      subClient.on('error', (err) => console.error('[redis-sub] error:', err.message));

      await Promise.all([pubClient.connect(), subClient.connect()]);
      await subClient.subscribe(CHANNEL, (raw) => {
        try {
          const event = JSON.parse(raw);
          emitter.emit('event', event);
        } catch (err) {
          console.warn('[eventBus] Invalid pub/sub payload:', err.message);
        }
      });
      mode = 'redis';
      console.log(`[eventBus] Connected to Redis pub/sub (${CHANNEL}) on ${config.instanceId}`);
    } catch (err) {
      console.warn(`[eventBus] Failed to connect Redis (${err.message}); falling back to in-memory bus.`);
      try {
        await pubClient?.quit();
      } catch {
        // ignore
      }
      try {
        await subClient?.quit();
      } catch {
        // ignore
      }
      pubClient = null;
      subClient = null;
    }
  }

  return {
    mode,
    get redisClient() {
      return pubClient?.isReady ? pubClient : null;
    },
    async publish(event) {
      const payload = {
        ...event,
        originInstance: config.instanceId,
        publishedAt: Date.now(),
      };
      if (mode === 'redis' && pubClient?.isReady) {
        await pubClient.publish(CHANNEL, JSON.stringify(payload));
        return;
      }
      emitter.emit('event', payload);
    },
    subscribe(handler) {
      emitter.on('event', handler);
      return () => emitter.off('event', handler);
    },
    async acquireLeaderLock(lockKey, ttlMs = 9000) {
      if (mode !== 'redis' || !pubClient?.isReady) {
        return true; // Single-instance mode is always leader
      }
      try {
        const fullKey = `krikbuzz:lock:${lockKey}`;
        const current = await pubClient.get(fullKey);
        if (current === config.instanceId) {
          await pubClient.pExpire(fullKey, ttlMs);
          return true;
        }
        const ok = await pubClient.set(fullKey, config.instanceId, { NX: true, PX: ttlMs });
        return ok === 'OK';
      } catch (err) {
        console.warn('[eventBus] Leader lock check error:', err.message);
        return false;
      }
    },
    async close() {
      await Promise.allSettled([
        subClient?.unsubscribe?.(CHANNEL),
        subClient?.quit?.(),
        pubClient?.quit?.(),
      ]);
    },
  };
}
