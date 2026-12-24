import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import crypto from 'node:crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');

dotenv.config({ path: path.join(rootDir, '.env') });
dotenv.config({ path: path.join(__dirname, '../.env') });

function intEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function boolEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(raw.trim().toLowerCase());
}

export function detectAiProvider() {
  const explicit = (process.env.AI_PROVIDER || '').trim().toLowerCase();
  if (explicit && explicit !== 'auto' && explicit !== 'none') return explicit;
  if (explicit === 'none') return 'none';
  if (process.env.GEMINI_API_KEY) return 'gemini';
  if (process.env.GROQ_API_KEY) return 'groq';
  if (process.env.OPENROUTER_API_KEY) return 'openrouter';
  if (process.env.OPENAI_API_KEY) return 'openai';
  return 'none';
}

export function createConfig(overrides = {}) {
  const port = intEnv('PORT', 4000);
  const jwtSecret =
    process.env.JWT_SECRET ||
    (process.env.NODE_ENV === 'production'
      ? ''
      : 'krikbuzz-dev-secret-change-me-in-production-64-chars-minimum');

  if (!jwtSecret) {
    console.warn('[config] WARNING: JWT_SECRET is empty in production; generating ephemeral secret.');
  }

  return {
    rootDir,
    port,
    nodeEnv: process.env.NODE_ENV || 'development',
    instanceId: process.env.INSTANCE_ID || `api-${port}-${crypto.randomBytes(2).toString('hex')}`,
    clientOrigin: process.env.CLIENT_ORIGIN || '*',
    jwtSecret: jwtSecret || crypto.randomBytes(32).toString('hex'),
    jwtExpiresInSeconds: intEnv('JWT_EXPIRES_IN_SECONDS', 86400),
    adminEmail: (process.env.ADMIN_EMAIL || 'admin@krikbuzz.live').trim().toLowerCase(),
    adminPassword: process.env.ADMIN_PASSWORD || 'Admin@12345',
    adminName: process.env.ADMIN_NAME || 'Match Admin',
    databaseUrl: (process.env.DATABASE_URL || '').trim(),
    sqlitePath: process.env.SQLITE_PATH || path.join(rootDir, 'data', 'krikbuzz.db'),
    redisUrl: (process.env.REDIS_URL || '').trim(),
    demoSimIntervalMs: intEnv('DEMO_SIM_INTERVAL_MS', 2500),
    demoMaxOvers: intEnv('DEMO_MAX_OVERS', 6),
    demoInningsBreakMs: intEnv('DEMO_INNINGS_BREAK_MS', 5000),
    demoResetPauseMs: intEnv('DEMO_RESET_PAUSE_MS', 6000),
    autoStartDemoSim: boolEnv('AUTO_START_DEMO_SIM', true),
    aiProvider: detectAiProvider(),
    aiTimeoutMs: intEnv('AI_TIMEOUT_MS', 3500),
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    geminiModel: process.env.GEMINI_MODEL || 'gemini-2.0-flash',
    groqApiKey: process.env.GROQ_API_KEY || '',
    groqModel: process.env.GROQ_MODEL || 'llama-3.1-8b-instant',
    openrouterApiKey: process.env.OPENROUTER_API_KEY || '',
    openrouterModel: process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.1-8b-instruct:free',
    openaiApiKey: process.env.OPENAI_API_KEY || '',
    openaiModel: process.env.OPENAI_MODEL || 'gpt-4o-mini',
    vapidSubject: process.env.VAPID_SUBJECT || 'mailto:admin@krikbuzz.live',
    vapidPublicKey: process.env.VAPID_PUBLIC_KEY || '',
    vapidPrivateKey: process.env.VAPID_PRIVATE_KEY || '',
    chatRateLimitMax: 5,
    chatRateLimitWindowMs: 10000,
    ...overrides,
  };
}
