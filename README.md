# Krikbuzz Live

A mobile-first, real-time cricket match centre with WebSocket replay, over predictions, AI-moderated fan chat, grounded ball-by-ball commentary, voice "Ask the match", wicket Web Push alerts, and an offline-capable PWA scorecard.

For system diagrams, database schema, replay sequence, AI guardrail internals, and engineering trade-offs, see **[ARCHITECTURE.md](./ARCHITECTURE.md)**.

## Quick Start (Zero External Services)

Requires **Node.js >= 22.5** (uses built-in `node:sqlite` in WAL mode and `node:crypto`).

```bash
npm install
cp .env.example .env      # optional — works out of the box with zero secrets
npm run build             # builds the React PWA into client/dist
npm start                 # serves API + WebSocket + built PWA at http://localhost:4000
```

For hot-reload development (API on `:4000`, Vite client on `:5173` with `/api` & `/ws` proxied):

```bash
npm run dev
```

## Environment Variables (`.env.example`)

Copy [`.env.example`](./.env.example) to `.env` to customize:
- **Core:** `PORT`, `INSTANCE_ID`, `CLIENT_ORIGIN`, `JWT_SECRET`, `JWT_EXPIRES_IN_SECONDS`
- **Seeded Admin:** `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`
- **Persistence & Scaling (optional):** `SQLITE_PATH` (default `./data/krikbuzz.db`), `DATABASE_URL` (switches to PostgreSQL), `REDIS_URL` (enables G1 multi-instance WS pub/sub, distributed rate limiting, and simulator leader lock)
- **Simulator:** `DEMO_SIM_INTERVAL_MS` (`2500`), `DEMO_MAX_OVERS` (`6`), `DEMO_INNINGS_BREAK_MS` (`5000`), `DEMO_RESET_PAUSE_MS` (`6000`), `AUTO_START_DEMO_SIM` (`true`)
- **AI Providers (optional):** `AI_PROVIDER` (`gemini` | `groq` | `openrouter` | `openai`), `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `OPENAI_API_KEY` (leave blank to run deterministic zero-hallucination fallbacks)
- **Web Push (optional):** `VAPID_SUBJECT`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (auto-generated and stored in DB `settings` if omitted)

## Test Logins

| Role | Email | Password | Permissions |
| --- | --- | --- | --- |
| **Admin** (seeded on boot) | `admin@krikbuzz.live` | `Admin@12345` | Full fan features + admin simulator controls (`POST /api/matches/:id/simulate`) |
| **Fan** | Create via **Sign up** in UI or `POST /api/auth/signup` | Any 6+ char password | Predictions, leaderboard, moderated fan chat, Ask the match (server always forces `role: "fan"`) |

> Change `ADMIN_PASSWORD` and `JWT_SECRET` in production before deploying publicly.

## Feature Status

| Area | Status | Details |
| --- | --- | --- |
| **M1** Auth & server-side roles | Done | `scrypt` + random salt + `timingSafeEqual`, HS256 JWT, signup forces `fan`, DB role lookup on every protected route |
| **M2** Live feed & accurate scoreboard | Done | Atomic monotonic `seq`, wides/no-balls/byes/leg-byes/run-outs/maidens/CRR/RRR, `demo` loops forever via `cycle` without resetting `seq` |
| **M3** Realtime WS + ordered replay | Done | Native `ws`, buffer-then-drain replay before live frames; **50 clients × 10 balls = 500/500 delivered (`avg 13.2ms`, `max 28.0ms`)**, 10/10 reconnect replay exact |
| **M4** Predictions & leaderboard | Done | `0-5`, `6-10`, `11+`, locked when over starts (`409`), DB `UNIQUE` prevents duplicates (`409`), scored `10`/`3`/`0` on 6th legal ball |
| **M5** Fan chat, rate limit & AI moderation | Done | Realtime WS, sliding window `5 msgs / 10s` (`HTTP 429` + `Retry-After`), English/Hinglish/leetspeak rules + optional LLM (`HTTP 422`) |
| **M6** Grounded AI commentary & Q&A | Done | Async 1-line commentary never blocks live feed; "Ask the match" enforces refusal gate + DB fact sheet + post-generation numeric verifier |
| **M7** Responsive UI, a11y & animations | Done | Mobile-first bottom tabs + desktop 3-column layout, floodlight & event-reactive SIX/FOUR/WICKET animations, `prefers-reduced-motion`, loading/empty/error states, `aria-live`, keyboard Arrow tab nav |
| **G1** 2-instance Redis pub/sub hub | Code & Docker ready | `eventBus.js`, `docker-compose.yml`, `nginx.conf` implemented (requires Docker/Redis to run live multi-instance cluster) |
| **G2** AI innings summary (3 highlights) | Done | Auto-generated asynchronously, verified, persisted in `innings_summaries`, broadcast & rendered as Innings Break card |
| **Bonus 1** Push notifications for wickets | Done | Auto-generated VAPID keys, `/api/push/*`, Service Worker `push` + `notificationclick`, foreground toast fallback |
| **Bonus 2** Offline PWA scorecard | Done | `manifest.webmanifest`, `icon-192.png`, `icon-512.png`, `icon.svg`, `sw.js` network-first cache + `localStorage` snapshot fallback |
| **Bonus 3** Voice "Ask the match" | Done | Web Speech API (`en-IN`) mic input with animated waveform + `SpeechSynthesis` read-aloud toggle |

## Required API & WebSocket Contract

| Endpoint | Auth | Notes |
| --- | --- | --- |
| `GET /api/health` | Public | Returns `{ "status": "ok", instanceId, db, busMode, aiProvider, wsClients }` |
| `POST /api/auth/signup` | Public | `{email, password, name}` → `201 { token, user }` (role always `fan`) |
| `POST /api/auth/login` | Public | `{email, password}` → `200 { token, user }` |
| `GET /api/matches` | Public | Lists matches (`demo`, `ind-aus-t20`) with live scoreboard summary |
| `GET /api/matches/:id` | Public | Full snapshot, batting/bowling tables, prediction window, innings summaries |
| `GET /api/matches/:id/balls?since=<seq>` | Public | Returns `{ balls: [...] }` strictly after `seq`, ascending (defaults to `0`) |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Every ball frame has `"type": "ball"` and increasing integer `"seq"` |
| `POST /api/matches/:id/predictions` | Bearer | `{innings, over, bucket}` (`0-5`, `6-10`, `11+`); `409` if locked or duplicate |
| `GET /api/matches/:id/leaderboard` | Public | Live ranked prediction leaderboard |
| `GET /api/matches/:id/chat?limit=50` | Public | Recent fan chat history |
| `POST /api/matches/:id/chat` | Bearer | `{text}`; `429` over 5 msgs/10s; `422` if abusive |
| `POST /api/matches/:id/ask` | Optional | `{question}` → `{ answer, grounded, refused, aiSource }` |
| `POST /api/matches/:id/simulate` | Admin | `401` unauth, `403` fan, `200` admin (`action`: `ball`/`over`/`innings`/`reset`) |
| `GET /api/push/vapid-public-key` | Public | VAPID public key for Web Push subscriptions |
| `POST /api/push/subscribe` | Optional | Registers a browser PushSubscription for wicket alerts |

## Multi-Instance Redis Demo (G1) & Deployment

```bash
docker compose up --build
```

Open `http://localhost:8080` (Nginx round-robins HTTP & WebSockets across `api-1` on `:4001` and `api-2` on `:4002`, synced via Redis pub/sub and backed by PostgreSQL).

To deploy a **public live link** (works in incognito with zero login required for viewing/Q&A):
- Deploy the repo root via [`Dockerfile`](./Dockerfile) on Render, Railway, or Fly.io (exposes port `4000`, serves API + WS + built React PWA on one origin).
- Set `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and optionally `DATABASE_URL`, `REDIS_URL`, and `GEMINI_API_KEY` (or `GROQ_API_KEY`).

## Testing & Verification

```bash
npm test             # Unit tests + full HTTP/WS contract integration suite (11/11 passing)
npm run test:load    # 50 concurrent WS clients (<1s SLA) + 10-client reconnect replay
npm run build        # Production Vite build check
```

## AI Usage Log

### Development AI Usage
- **Assistant:** Google Antigravity coding agent (used for architecture scaffolding, code generation, UI animation polish, test authoring, and debugging).
- **Bugs caught & fixed during verification:**
  - Trailing `\b` regex bug in `answerDeterministically` (`top scorer` / `best bowler` matching) caught by `aiGuardrails.test.js`.
  - Query routing priority bug where `"highest scoring over"` matched `top scorer`, and missing plural `s?` in `"fall of wickets"`, caught by runtime audit.
  - Keyed `<section>` remount polish in `Scoreboard.jsx` so clearing the event flash timer wouldn't replay the score-tick animation.
  - Clean orphan-branch separation after discovering the starter folder's old `origin` pointed to an unrelated repo.

### Runtime AI Integration (`server/src/services/ai.js`)
- **Supported LLM providers:** Gemini (`gemini-2.0-flash`), Groq (`llama-3.1-8b-instant`), OpenRouter, and OpenAI via `AI_PROVIDER` / API key env vars.
- **Guardrails:** Out-of-scope refusal gate + deterministic DB-computed fact sheet + post-generation numeric verifier (`verifyGroundedText`).
- **Default offline mode:** When no LLM API key is configured, commentary, innings summaries, moderation, and Q&A run deterministically with zero external calls and zero hallucinated stats.
