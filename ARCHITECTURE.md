# Architecture — Krikbuzz Live

A deep dive into the system architecture, real-time replay protocol, relational data model, AI hallucination guardrails, and engineering trade-offs for **Krikbuzz Live**.

## 1. System Architecture Diagram

```mermaid
flowchart TB
  subgraph Client["Mobile-First React 19 PWA (client/)"]
    UI["Scoreboard, Ball Feed, Scorecard SVG Chart, Predict, Leaderboard, Chat, Ask AI"]
    WSClient["useMatchSocket (exponential backoff + lastSeq tracking)"]
    SW["Service Worker (sw.js): app shell cache, /api/matches offline fallback, Web Push"]
    Voice["Web Speech API (mic STT + SpeechSynthesis TTS)"]
  end

  subgraph Edge["Load Balancer (Docker G1)"]
    Nginx["Nginx (:8080) — HTTP & WebSocket round-robin"]
  end

  subgraph App["Stateless Node.js API & WS Hub (api-1, api-2)"]
    Express["Express REST API (auth, matches, predictions, chat, ask, push)"]
    WSHub["wsHub (/ws) — buffer-then-drain ordered replay"]
    Sim["Ball Simulator (demo loop, Redis leader lock, monotonic seq)"]
    AI["AI Service (async commentary, hybrid moderation, grounded Ask + G2 summary)"]
    Push["Web Push Service (VAPID wicket notifications)"]
    RL["Sliding Window Rate Limiter (5 msgs / 10s)"]
  end

  subgraph Infra["Shared Data & Messaging Layer"]
    DB[("SQLite WAL (default) or PostgreSQL (DATABASE_URL)")]
    Redis[("Redis 7 (optional REDIS_URL): pub/sub, rate limit ZSETs, leader lock")]
    LLM["Optional External LLM (Gemini / Groq / OpenRouter / OpenAI)"]
  end

  UI -->|REST + Bearer JWT| Nginx
  WSClient -->|WSS /ws?matchId=...&since=seq| Nginx
  SW -.->|Offline Scorecard| UI
  Voice --> UI

  Nginx --> Express
  Nginx --> WSHub

  Express --> RL
  Express --> AI
  Express --> DB
  RL --> Redis
  Sim --> DB
  Sim -->|1. Publish ball immediately| Redis
  Sim -.->|2. Async fire-and-forget| AI
  Sim -.->|3. Async wicket alert| Push
  Redis -->|Fan-out to every pod| WSHub
  WSHub -->|On connect: catch-up query| DB
  WSHub -->|Ordered balls + live events| WSClient
  AI -.->|Optional timeout-bounded call + numeric verifier| LLM
```

## 2. Reconnect Replay Sequence Diagram

Every delivery gets an atomically incremented `matches.last_seq` inside the same database transaction as the insert. The `demo` match loops forever using a `cycle` column — **`seq` never resets**, guaranteeing strictly monotonic sequence numbers even across loop boundaries.

```mermaid
sequenceDiagram
  participant Fan as Fan Client (lastSeq = 10)
  participant WS as wsHub (/ws)
  participant Bus as EventBus (Memory / Redis)
  participant DB as SQLite / Postgres

  Note over Fan: Network drops while seq 11, 12, 13 are bowled
  Fan->>WS: Connect /ws?matchId=demo&since=10
  WS->>WS: Register socket with replaying=true, buffer=[]
  par Live event arrives during DB read
    Bus-->>WS: Live ball seq 14
    WS->>WS: Append seq 14 to socket buffer
  and Fetch missed balls
    WS->>DB: SELECT * FROM balls WHERE match_id='demo' AND seq > 10 ORDER BY seq ASC
    DB-->>WS: Rows [11, 12, 13, 14]
  end
  WS-->>Fan: { type: "hello", replayCount: 4 }
  WS-->>Fan: { type: "ball", seq: 11..14, replayed: true } (lastSentSeq = 14)
  WS->>WS: Drain buffer where seq > lastSentSeq (seq 14 deduped!)
  WS->>WS: Set replaying = false
  Bus-->>WS: Live ball seq 15
  WS-->>Fan: { type: "ball", seq: 15 }
```

## 3. Data Model

All DDL statements live in `server/src/db/schema.js` and are compatible with both **SQLite** (default zero-config WAL mode via `node:sqlite`) and **PostgreSQL** (`DATABASE_URL`).

| Table | Purpose | Primary / Unique Keys & Indexes |
| --- | --- | --- |
| `users` | Accounts & authoritative server-side roles (`fan`, `admin`). Passwords stored as `scrypt$<salt>$<hash>`. | `PK(id)`, `UNIQUE(email)` |
| `matches` | Match metadata, team rosters/toss JSON, `status` (`upcoming`, `live`, `innings_break`, `completed`), `cycle`, and atomic `last_seq`. | `PK(id)` |
| `balls` | Append-only sequenced delivery log across all cycles, including extras, wicket details, and asynchronously populated `commentary`/`ai_source`. | `PK(id)`, `UNIQUE(match_id, seq)`, `IDX(match_id, seq)`, `IDX(match_id, cycle, innings, over_num)` |
| `predictions` | One prediction per fan per over per cycle (`0-5`, `6-10`, `11+`), plus auto-scored `actual_runs`, `actual_bucket`, `points` (`10`/`3`/`0`), and `scored` flag. | `PK(id)`, `UNIQUE(match_id, cycle, innings, over_num, user_id)`, `IDX(match_id, cycle, innings, over_num)`, `IDX(match_id, user_id)` |
| `chat_messages` | Persisted fan chat history per match for initial load and auditability. | `PK(id)`, `IDX(match_id, created_at)` |
| `innings_summaries` | G2 AI-generated innings summary + JSON array of 3 grounded highlights. | `PK(id)`, `UNIQUE(match_id, cycle, innings)` |
| `push_subscriptions` | Browser Web Push endpoints (`p256dh`, `auth`) for wicket notifications. Stale `404`/`410` rows are pruned automatically. | `PK(id)`, `UNIQUE(endpoint)`, `IDX(match_id)` |
| `settings` | Persisted runtime key-value state (e.g. auto-generated VAPID keypair). | `PK(key)` |

### Cricket Scoring Accuracy Rules
Scoreboards are deterministically derived from `balls` rows of the active `cycle` in `server/src/services/matchStats.js`:
- **Wide (`wd`):** `is_legal = 0`; adds to team total, extras, and bowler runs; does **not** increment legal balls or batter balls faced.
- **No-ball (`nb`):** `is_legal = 0`; adds `1 + runs_batter` to team total and bowler runs; **does** count as a batter ball faced and credits batter runs/4s/6s.
- **Bye / Leg-bye (`b` / `lb`):** `is_legal = 1`; increments legal balls and batter balls faced; **excluded** from bowler runs conceded and maiden checks.
- **Run out:** Increments team wickets and marks batter out, **excluded** from bowler wickets.
- **Overs notation:** `Math.floor(legalBalls / 6) + "." + (legalBalls % 6)`.

## 4. AI Grounding & Guardrails Pipeline

1. **Async Ball Commentary (M6a):** Triggered via `setImmediate` *after* the ball transaction commits and broadcasts over WebSocket — the LLM can never delay live score delivery. Every commentary line is validated against the ball's exact JSON facts; failures fall back to deterministic templates.
2. **Ask the Match (M6b):**
   - **Out-of-Scope Refusal Gate (`detectOutOfScope`):** Refuses questions unanswerable from ball logs (weather, crowd attendance, salaries/personal info, career records, future winners, DRS/ball speed, unrelated trivia) *before* calling an LLM.
   - **Deterministic Fact Sheet (`buildGroundedFacts`):** Computes every aggregate stat verbatim from persisted `balls` rows. If an LLM is configured, it receives only this compact JSON with instructions to return `CANNOT_ANSWER` when insufficient.
   - **Numeric Verifier (`verifyGroundedText`):** Extracts every numeric token from the LLM reply and rejects any number absent from the serialized fact sheet, falling back cleanly to the deterministic DB answer.
3. **Hybrid Chat Moderation (M5):** Fast deterministic rules (`moderation.js`) block English profanity, slurs, Hinglish abuse, threats, leetspeak/spaced obfuscation, and repeated-character spam in `< 1ms`. When an LLM key is set, benign-looking messages undergo a short-timeout secondary LLM check; flagged messages return `HTTP 422`.
4. **Innings Summaries (G2):** Generates 1 concise sentence + 3 grounded highlights at the end of each innings using the same numeric verifier.

## 5. Key Engineering Trade-Offs

| Decision | Chosen Approach | Trade-Off & Rationale |
| --- | --- | --- |
| **Default DB** | SQLite WAL (`node:sqlite`) + optional PostgreSQL (`DATABASE_URL`) | Zero-setup instant local run and fast in-memory tests with zero native C++ addons (`better-sqlite3`/`bcrypt`), while keeping full SQL compatibility with PostgreSQL for multi-container Docker scaling. |
| **Looping `demo` match** | `cycle` counter + monotonic `last_seq` | Slightly more filtering (`WHERE cycle = ?`) when computing the active scoreboard, in exchange for guaranteeing `seq` never resets backward across reconnects or automated tests. |
| **Auth hashing & JWT** | `crypto.scryptSync` + HS256 JWT + DB role lookup | Zero native dependency risk; re-reading `users.role` on every authenticated call adds one primary-key lookup (~0.1ms) so role changes/revocations take effect immediately. |
| **WS delivery vs replay** | Native `ws` + buffer-then-drain replay | Simpler, lighter, and faster than Socket.IO (13ms avg / 28ms max across 50 clients), while closing the exact DB-read-vs-live-broadcast race window. |
| **Commentary latency** | Fire-and-forget `setImmediate` after WS ball frame | Live score never waits 1–3s for an LLM; clients display a brief 3-dot animation and patch commentary smoothly when the `commentary` frame arrives. |
| **AI without API keys** | Deterministic grounded templates & Q&A engine | Zero broken tests or hallucinated mock responses when keys aren't provided, while seamlessly upgrading to Gemini / Groq / OpenRouter / OpenAI via env vars behind the same verifier. |
| **Multi-instance bus (G1)** | Redis pub/sub + ZSET rate limiter + leader lock | Ideal for low-latency ephemeral fan-out at 2–50 pods; trades durable stream replay (provided instead by DB `balls` table) for minimal operational complexity. |

## 6. What Breaks First at 100,000 Fans

1. **SQLite write lock & reconnect replay storm:** SQLite serializes writes on one file, and a mobile carrier blip reconnecting 20k fans at once hits `?since=` simultaneously. **Fix:** Run PostgreSQL with PgBouncer/read replicas and cache the last 200 balls per match in a Redis Stream/List so replays avoid the DB entirely.
2. **Single-process WS sockets & serialization CPU:** 100k concurrent TLS sockets exceed one Node process's memory/CPU buffers. **Fix:** Already serializing each broadcast frame once in `wsHub.js`; scale horizontally with stateless WS gateway pods behind an L4/L7 LB + Redis pub/sub (or NATS/Kafka for backpressure), tune `ulimit -n` and kernel TCP buffers, and isolate simulator/AI workers from edge gateways.
3. **High-velocity chat amplification:** If 5k fans chat at once, O(N²) fan-out dwarfs ball traffic. **Fix:** Coalesce chat into 250–500ms micro-batches, shard chat rooms by region/language, and keep ball deliveries on a dedicated high-priority channel.
