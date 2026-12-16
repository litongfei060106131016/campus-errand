-- 校园跑腿 D1 数据库结构

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'both',
  campus TEXT NOT NULL DEFAULT 'east',
  phone TEXT NOT NULL DEFAULT '',
  nickname TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL DEFAULT 'other',
  from_campus TEXT NOT NULL DEFAULT 'east',
  from_location TEXT NOT NULL,
  to_campus TEXT NOT NULL DEFAULT 'east',
  to_location TEXT NOT NULL,
  reward REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  creator_id TEXT NOT NULL,
  creator_name TEXT NOT NULL DEFAULT '',
  runner_id TEXT,
  runner_name TEXT,
  created_at TEXT NOT NULL,
  accepted_at TEXT,
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);
