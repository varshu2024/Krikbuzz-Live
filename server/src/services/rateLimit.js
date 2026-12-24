import crypto from 'node:crypto';

export function createRateLimiter({ max = 5, windowMs = 10000, redisClient = null, prefix = 'krikbuzz:rl:' } = {}) {
  const buckets = new Map();

  async function checkInMemory(key, now = Date.now()) {
    const cutoff = now - windowMs;
    const prev = buckets.get(key) || [];
    const active = prev.filter((ts) => ts > cutoff);

    if (active.length >= max) {
      const oldest = active[0];
      const retryAfterMs = Math.max(100, oldest + windowMs - now);
      buckets.set(key, active);
      return {
        allowed: false,
        remaining: 0,
        limit: max,
        retryAfterMs,
        resetAt: oldest + windowMs,
      };
    }

    active.push(now);
    buckets.set(key, active);

    // Opportunistic cleanup when map grows large
    if (buckets.size > 5000) {
      for (const [k, list] of buckets.entries()) {
        if (!list.length || list[list.length - 1] <= cutoff) {
          buckets.delete(k);
        }
      }
    }

    return {
      allowed: true,
      remaining: Math.max(0, max - active.length),
      limit: max,
      retryAfterMs: 0,
      resetAt: active[0] + windowMs,
    };
  }

  async function checkRedis(key, now = Date.now()) {
    const redisKey = `${prefix}${key}`;
    const cutoff = now - windowMs;
    const member = `${now}-${crypto.randomBytes(4).toString('hex')}`;

    await redisClient.zRemRangeByScore(redisKey, 0, cutoff);
    const count = await redisClient.zCard(redisKey);

    if (count >= max) {
      const oldestRows = await redisClient.zRangeWithScores(redisKey, 0, 0);
      const oldestScore = oldestRows?.[0]?.score ?? now;
      const retryAfterMs = Math.max(100, oldestScore + windowMs - now);
      return {
        allowed: false,
        remaining: 0,
        limit: max,
        retryAfterMs,
        resetAt: oldestScore + windowMs,
      };
    }

    await redisClient.zAdd(redisKey, { score: now, value: member });
    await redisClient.pExpire(redisKey, windowMs + 1000);

    return {
      allowed: true,
      remaining: Math.max(0, max - (count + 1)),
      limit: max,
      retryAfterMs: 0,
      resetAt: now + windowMs,
    };
  }

  return {
    async check(key) {
      if (redisClient?.isReady) {
        try {
          return await checkRedis(key);
        } catch (err) {
          console.warn('[rateLimit] Redis fallback to memory:', err.message);
        }
      }
      return checkInMemory(key);
    },
    reset() {
      buckets.clear();
    },
  };
}
