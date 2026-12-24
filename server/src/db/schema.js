export const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('fan', 'admin')) DEFAULT 'fan',
    created_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS matches (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    short_title TEXT NOT NULL,
    venue TEXT NOT NULL,
    format TEXT NOT NULL,
    max_overs INTEGER NOT NULL,
    team_a_json TEXT NOT NULL,
    team_b_json TEXT NOT NULL,
    toss_json TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('upcoming', 'live', 'innings_break', 'completed')) DEFAULT 'live',
    cycle INTEGER NOT NULL DEFAULT 1,
    last_seq INTEGER NOT NULL DEFAULT 0,
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS balls (
    id TEXT PRIMARY KEY,
    match_id TEXT NOT NULL,
    cycle INTEGER NOT NULL,
    seq INTEGER NOT NULL,
    innings INTEGER NOT NULL CHECK (innings IN (1, 2)),
    over_num INTEGER NOT NULL,
    ball_in_over INTEGER NOT NULL,
    display_over TEXT NOT NULL,
    is_legal INTEGER NOT NULL,
    batting_team TEXT NOT NULL,
    bowling_team TEXT NOT NULL,
    batter TEXT NOT NULL,
    non_striker TEXT NOT NULL,
    bowler TEXT NOT NULL,
    runs_batter INTEGER NOT NULL DEFAULT 0,
    extras_type TEXT,
    extras_runs INTEGER NOT NULL DEFAULT 0,
    total_runs INTEGER NOT NULL DEFAULT 0,
    is_wicket INTEGER NOT NULL DEFAULT 0,
    wicket_type TEXT,
    dismissed_batter TEXT,
    fielder TEXT,
    commentary TEXT,
    ai_source TEXT,
    created_at TEXT NOT NULL,
    UNIQUE (match_id, seq)
  )`,

  `CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls (match_id, seq)`,
  `CREATE INDEX IF NOT EXISTS idx_balls_match_cycle_inn_over ON balls (match_id, cycle, innings, over_num)`,

  `CREATE TABLE IF NOT EXISTS predictions (
    id TEXT PRIMARY KEY,
    match_id TEXT NOT NULL,
    cycle INTEGER NOT NULL,
    innings INTEGER NOT NULL CHECK (innings IN (1, 2)),
    over_num INTEGER NOT NULL,
    user_id TEXT NOT NULL,
    bucket TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
    points INTEGER NOT NULL DEFAULT 0,
    actual_runs INTEGER,
    actual_bucket TEXT,
    scored INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    scored_at TEXT,
    UNIQUE (match_id, cycle, innings, over_num, user_id)
  )`,

  `CREATE INDEX IF NOT EXISTS idx_predictions_match_lookup ON predictions (match_id, cycle, innings, over_num)`,
  `CREATE INDEX IF NOT EXISTS idx_predictions_match_user ON predictions (match_id, user_id)`,

  `CREATE TABLE IF NOT EXISTS chat_messages (
    id TEXT PRIMARY KEY,
    match_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    user_name TEXT NOT NULL,
    role TEXT NOT NULL,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,

  `CREATE INDEX IF NOT EXISTS idx_chat_match_time ON chat_messages (match_id, created_at)`,

  `CREATE TABLE IF NOT EXISTS innings_summaries (
    id TEXT PRIMARY KEY,
    match_id TEXT NOT NULL,
    cycle INTEGER NOT NULL,
    innings INTEGER NOT NULL CHECK (innings IN (1, 2)),
    summary TEXT NOT NULL,
    highlights_json TEXT NOT NULL,
    ai_source TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (match_id, cycle, innings)
  )`,

  `CREATE TABLE IF NOT EXISTS push_subscriptions (
    id TEXT PRIMARY KEY,
    match_id TEXT NOT NULL,
    user_id TEXT,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,

  `CREATE INDEX IF NOT EXISTS idx_push_match ON push_subscriptions (match_id)`,

  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
];
