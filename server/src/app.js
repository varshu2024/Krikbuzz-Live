import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import { createAuthMiddleware } from './middleware/auth.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import { createAuthRouter } from './routes/auth.js';
import { createMatchesRouter } from './routes/matches.js';
import { createPredictionsRouter } from './routes/predictions.js';
import { createChatRouter } from './routes/chat.js';
import { createAskRouter } from './routes/ask.js';
import { createPushRouter } from './routes/push.js';
import { createRateLimiter } from './services/rateLimit.js';

export function createApp({ db, eventBus, aiService, simulator, pushService, config, getWsStats }) {
  const app = express();

  app.set('trust proxy', 1);
  app.use(
    cors({
      origin: config.clientOrigin === '*' ? true : config.clientOrigin.split(',').map((s) => s.trim()),
      credentials: true,
    })
  );
  app.use(express.json({ limit: '100kb' }));

  const { requireAuth, optionalAuth, requireRole } = createAuthMiddleware(db, config);
  const chatRateLimiter = createRateLimiter({
    max: config.chatRateLimitMax,
    windowMs: config.chatRateLimitWindowMs,
    redisClient: eventBus.redisClient,
    prefix: 'krikbuzz:rl:chat:',
  });
  const askRateLimiter = createRateLimiter({
    max: 30,
    windowMs: 60000,
    redisClient: eventBus.redisClient,
    prefix: 'krikbuzz:rl:ask:',
  });

  // Health contract endpoint
  app.get('/api/health', (_req, res) => {
    const ws = getWsStats ? getWsStats() : { connectedClients: 0, busMode: eventBus.mode };
    res.status(200).json({
      status: 'ok',
      instanceId: config.instanceId,
      db: db.dialect,
      busMode: eventBus.mode,
      aiProvider: aiService.provider,
      wsClients: ws.connectedClients,
      uptimeSeconds: Math.round(process.uptime()),
    });
  });

  app.use('/api/auth', createAuthRouter({ db, config, requireAuth }));
  app.use('/api/matches', createMatchesRouter({ db, simulator, requireAuth, requireRole, getWsStats }));
  app.use('/api/matches', createPredictionsRouter({ db, simulator, requireAuth, optionalAuth }));
  app.use('/api/matches', createChatRouter({ db, eventBus, aiService, rateLimiter: chatRateLimiter, requireAuth }));
  app.use('/api/matches', createAskRouter({ simulator, aiService, askLimiter: askRateLimiter, optionalAuth }));
  app.use('/api/push', createPushRouter({ db, pushService, optionalAuth }));

  app.use('/api', notFoundHandler);

  // Serve built React PWA when client/dist exists
  const clientDist = path.join(config.rootDir, 'client', 'dist');
  if (fs.existsSync(clientDist)) {
    app.use(
      express.static(clientDist, {
        index: false,
        setHeaders(res, filePath) {
          if (filePath.endsWith('sw.js')) {
            res.setHeader('Cache-Control', 'no-cache');
            res.setHeader('Service-Worker-Allowed', '/');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res.json({
        name: 'Krikbuzz Live API',
        status: 'ok',
        hint: 'Run "npm run build" to serve the PWA frontend, or start the Vite client dev server on :5173.',
      });
    });
  }

  app.use(errorHandler);
  return { app, chatRateLimiter, askRateLimiter };
}
