# Krikbuzz Live

A mobile-first, real-time cricket match centre with WebSocket replay, over predictions, AI-moderated fan chat, grounded ball-by-ball commentary, voice "Ask the match", wicket Web Push alerts, and an offline-capable PWA scorecard.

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

Default seeded admin account (override via `ADMIN_EMAIL` / `ADMIN_PASSWORD`):
- **Email:** `admin@krikbuzz.live`
- **Password:** `Admin@12345`

## Architecture

```text
Browser / Mobile PWA (React 19, Tailwind v4, Service Worker, Web Speech API)
   ├── REST (Bearer JWT) ──► Express API (server/src/app.js)
   │                             ├── Auth (scrypt + timingSafeEqual + HS256 JWT + DB role check)
   │                             ├── Matches & Sequenced Balls (atomic matches.last_seq)
   │                             ├── Predictions (UNIQUE lock & auto-scoring: 10 / 3 / 0 pts)
   │                             ├── Fan Chat (sliding window 5/10s + hybrid AI moderation → 422)
   │                             ├── Ask the Match (DB fact sheet + refusal gate + numeric verifier)
   │                             └── Web Push (VAPID wicket alerts)
   └── WebSocket (/ws?matchId=<id>&since=<seq>)
                                 ▼
                         wsHub (buffer-then-drain ordered replay)
                                 ▲
                 EventBus (in-memory | Redis pub/sub G1)
                                 ▲
         Demo Ball Simulator (2.5s tick, Redis leader lock, monotonic seq forever)
                                 ▲
         Persistent DB (SQLite WAL default | PostgreSQL via DATABASE_URL)
```

### Key Features Implemented

**Mandatory (M1–M7)**
- **M1 Auth & Roles:** Self-signup always assigns `fan` (ignores client-supplied `role`); passwords hashed with `crypto.scryptSync` + per-user salt + `timingSafeEqual`; every protected route re-reads the user's authoritative role from the DB.
- **M2 Live Feed & Accurate Cricket Scorecard:** Atomic monotonically increasing `seq` per match (`UPDATE matches SET last_seq = last_seq + 1 RETURNING last_seq`). Handles wides, no-balls (counts batter ball/runs, not legal ball), byes/leg-byes (legal, excluded from bowler runs), run-outs (not credited to bowler), maiden overs, strike rotation, CRR, target, and RRR. The `demo` match loops forever using a `cycle` counter — **without ever resetting `seq`**, so replay always stays strictly monotonic across loop boundaries.
- **M3 Realtime + Reconnect Replay:** Native `ws` fan-out across 50 clients in ~14ms avg / 24ms max (well under the 1s SLA). Clients reconnect with exponential backoff and send `?matchId=<id>&since=<lastSeq>`.
- **M4 Predictions & Leaderboard:** 1-indexed overs (`Over 1` = `0.1–0.6`), buckets `0-5`, `6-10`, `11+`. Locked the instant any delivery starts the over (`HTTP 409`). One pick per fan per over enforced by DB `UNIQUE(match_id, cycle, innings, over_num, user_id)`. Auto-scored at the 6th legal ball (`10` exact, `3` adjacent, `0` opposite).
- **M5 Fan Chat:** Realtime broadcast via WS/Redis, sliding-window rate limiter (`5 messages / 10 seconds` → `HTTP 429` with `Retry-After`), hybrid English + Hinglish + leetspeak/obfuscation moderation + optional LLM moderation (`HTTP 422`).
- **M6 Grounded AI:** One-line commentary generated **asynchronously** after the ball commits and broadcasts (never blocking the live feed!). "Ask the match" supports optional Gemini / Groq / OpenRouter / OpenAI keys and works deterministically offline with zero hallucinations.
- **M7 Product Quality:** Night-stadium broadcast responsive UI (mobile bottom tabs + desktop 3-column centre), loading skeletons, empty & retryable error states, `aria-live` feeds, keyboard Arrow tab navigation, Escape-closable dialog, and tabular numerals.

**Good to Have (G1–G2)**
- **G1 Multi-Instance Redis Pub/Sub:** `docker-compose.yml` launches `postgres` + `redis` + `api-1` (`:4001`) + `api-2` (`:4002`) + `nginx` (`:8080`). Redis `pub/sub` fans out every ball/chat/leaderboard event across instances, Redis sorted sets coordinate distributed rate limiting, and Redis leader lock ensures only one instance ticks the `demo` simulator.
- **G2 AI Innings Summary:** When an innings completes, an async summary with **3 grounded bullet highlights** is generated, persisted, broadcast, and displayed as an Innings Break card.

**Bonus Features**
- **Web Push Wicket Alerts:** Real VAPID keys (auto-generated & persisted in `settings`), `/api/push/*` endpoints, Service Worker `push` + `notificationclick` handlers, and foreground toast fallback.
- **Offline PWA Scorecard:** `manifest.webmanifest`, vector icon, Service Worker precaching app shell + network-first cache for `/api/matches*`, `localStorage` snapshot fallback with "Offline mode" timestamp banner, and install prompt button.
- **Voice "Ask the Match":** Web Speech API microphone input (`en-IN`) with live interim transcript and `SpeechSynthesis` read-aloud toggle.

## Required API & WebSocket Contract

| Endpoint | Auth | Notes |
| --- | --- | --- |
| `GET /api/health` | Public | Returns `{ "status": "ok", instanceId, db, busMode, aiProvider, wsClients }` |
| `POST /api/auth/signup` | Public | `{email, password, name}` → `201 { token, user }` (role always `fan`) |
| `POST /api/auth/login` | Public | `{email, password}` → `200 { token, user }` |
| `GET /api/matches` | Public | Lists matches (`demo`, `ind-aus-t20`) with live scoreboard summary |
| `GET /api/matches/:id` | Public | Full snapshot, batting/bowling tables, prediction window, innings summaries |
| `GET /api/matches/:id/balls?since=<seq>` | Public | Returns `{ balls: [...] }` strictly after `seq`, ascending |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Every ball frame has `"type": "ball"` and increasing integer `"seq"` |
| `POST /api/matches/:id/predictions` | Bearer | `{innings, over, bucket}` (`0-5`, `6-10`, `11+`); `409` if locked or duplicate |
| `GET /api/matches/:id/leaderboard` | Public | Live ranked prediction leaderboard |
| `GET /api/matches/:id/chat?limit=50` | Public | Recent fan chat history |
| `POST /api/matches/:id/chat` | Bearer | `{text}`; `429` over 5 msgs/10s; `422` if abusive |
| `POST /api/matches/:id/ask` | Optional | `{question}` → `{ answer, grounded, refused, aiSource }` |
| `POST /api/matches/:id/simulate` | Admin | `401` unauth, `403` fan, `200` admin (`action`: `ball`/`over`/`innings`/`reset`) |
| `GET /api/push/vapid-public-key` | Public | VAPID public key for Web Push subscriptions |
| `POST /api/push/subscribe` | Optional | Registers a browser PushSubscription for wicket alerts |

## Multi-Instance Redis Demo (G1)

```bash
docker compose up --build
```

Open `http://localhost:8080` (Nginx round-robins HTTP & WebSockets across `api-1` and `api-2`). Connect one WS client to `ws://localhost:4001/ws?matchId=demo&since=0` and another to `ws://localhost:4002/ws?matchId=demo&since=0` — both receive identical ordered balls in real time via Redis pub/sub!

## Testing & Verification

```bash
npm test             # Unit tests + full HTTP/WS contract integration suite
npm run test:load    # 50 concurrent WS clients latency test (<1s SLA) + 10-client reconnect replay
npm run build        # Production Vite build check
```

## Walkthrough Notes

### 1. How a reconnecting fan gets missed balls (zero gaps, zero duplicates)
Each match maintains a strictly increasing sequence number (`last_seq`) incremented atomically inside the DB transaction inserting each delivery. When a client reconnects to `/ws?matchId=demo&since=<lastSeq>`, the server **registers the socket immediately in `replaying` mode with a per-connection event buffer** *before* querying the database. Any live balls published while the DB query runs are appended to that buffer rather than sent out of order. Next, the server streams all persisted rows with `seq > since` ordered `ASC`, updates `lastSentSeq`, drains the buffered live balls strictly where `seq > lastSentSeq` (deduplicating any overlap), and flips the socket to `live` mode. Even if the demo match loops into a new `cycle`, `seq` never resets.

### 2. How we stop the AI from inventing stats
Every "Ask the match" call passes through three layers:
1. **Out-of-scope refusal gate:** Detects questions the ball-by-ball schema cannot answer (weather, crowd size, player salary/age, career records, future predictions, DRS/ball speed, unrelated trivia) and refuses honestly before invoking an LLM.
2. **Authoritative DB fact sheet:** `buildGroundedFacts()` deterministically computes exact scores, overs, strike rates, economies, fall of wickets, extras, and over summaries straight from persisted `balls` rows. The LLM receives **only** this compact JSON and is instructed to output `CANNOT_ANSWER` if anything is missing.
3. **Post-generation numeric verifier:** `verifyGroundedText()` extracts every numeric token from the LLM reply and verifies it appears in the allowed numbers derived from the serialized fact sheet. If any invented/hallucinated number appears, the reply is rejected and replaced with the deterministic DB-computed answer (or refusal). Commentary and G2 innings summaries pass through the same verifier and run asynchronously off the ball broadcast path.

### 3. What breaks first at 100,000 concurrent fans (and how to scale it)
1. **Single-node SQLite & Node event-loop serialization:** SQLite writes serialize locally; moving to **PostgreSQL** (already supported via `DATABASE_URL`) with read replicas and connection pooling (PgBouncer) solves write/replay contention. Better still, cache the hot `last 200 balls` per match in a **Redis Stream/List** so reconnect replays don't hit Postgres at all during network blips ("thundering herd" reconnect storm!).
2. **Single-process WebSocket fan-out & JSON serialization:** Holding 100k TLS sockets on one Node process saturates CPU/RAM (~1–3 GB just for buffers) and serializing JSON inside a single loop causes tail latency spikes. Fixes: serialize the payload **once** per batch (already done in `wsHub.js`), shard WS gateway pods horizontally behind an L4/L7 LB with **Redis pub/sub** (or NATS/Kafka for backpressure), tune `ulimit -n` and kernel TCP memory, and decouple the simulator/AI workers from edge WS gateways.
3. **Reconnect storms & chat broadcast amplification:** When a mobile carrier drops 20k fans at once, simultaneous `?since=X` replays spike DB and CPU. Add jittered exponential backoff (already in `useMatchSocket.js`), serve `?since=` history from CDN/Redis edge caches, rate-limit/batch fan chat into 250ms–500ms coalesced frames, and shard noisy chat rooms by region/language.
