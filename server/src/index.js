import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createConfig } from './config.js';
import { createDatabase } from './db/index.js';
import { createEventBus } from './services/eventBus.js';
import { createAiService } from './services/ai.js';
import { createPushService } from './services/push.js';
import { createSimulator } from './services/simulator.js';
import { seedDatabase } from './services/seed.js';
import { createWsHub } from './services/wsHub.js';
import { createApp } from './app.js';

export async function startServer(overrides = {}) {
  const config = createConfig(overrides);
  const db = await createDatabase(config);
  const eventBus = await createEventBus(config);
  const aiService = createAiService(config);
  const pushService = await createPushService(db, config);
  const simulator = createSimulator({ db, eventBus, aiService, pushService, config });

  await seedDatabase(db, config, simulator);

  let wsHub = null;
  const { app, chatRateLimiter, askRateLimiter } = createApp({
    db,
    eventBus,
    aiService,
    simulator,
    pushService,
    config,
    getWsStats: () => wsHub?.getStats() || { connectedClients: 0, busMode: eventBus.mode },
  });

  const server = http.createServer(app);
  wsHub = createWsHub({ server, db, eventBus, config });

  const host = overrides.host || process.env.HOST || '0.0.0.0';
  await new Promise((resolve) => server.listen(config.port, host, resolve));
  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : config.port;

  if (config.autoStartDemoSim) {
    simulator.startDemoLoop();
  }

  console.log(
    `[krikbuzz] ${config.instanceId} listening on http://localhost:${actualPort} (db=${db.dialect}, bus=${eventBus.mode}, ai=${aiService.provider}, push=${pushService.enabled})`
  );

  async function close() {
    simulator.stopDemoLoop();
    await wsHub.close();
    await new Promise((resolve) => server.close(() => resolve()));
    await eventBus.close();
    await db.close();
  }

  return {
    config,
    db,
    eventBus,
    aiService,
    pushService,
    simulator,
    wsHub,
    app,
    server,
    port: actualPort,
    baseUrl: `http://127.0.0.1:${actualPort}`,
    wsUrl: `ws://127.0.0.1:${actualPort}/ws`,
    chatRateLimiter,
    askRateLimiter,
    close,
  };
}

// Direct CLI entrypoint
const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  startServer().then((instance) => {
    const onSignal = () => {
      console.log('\n[krikbuzz] Shutting down gracefully...');
      instance.close().finally(() => process.exit(0));
    };
    process.on('SIGINT', onSignal);
    process.on('SIGTERM', onSignal);
  }).catch((err) => {
    console.error('[krikbuzz] Fatal startup error:', err);
    process.exit(1);
  });
}
