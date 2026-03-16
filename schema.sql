-- GradeFlow SQLite schema
-- This is run automatically on server startup (idempotent).

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  photo_data_url TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- One row per subject per user.
CREATE TABLE IF NOT EXISTS grades (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  subject_key TEXT NOT NULL,            -- e.g. bible, english, geo, science, math
  subject_name TEXT NOT NULL,           -- display label
  instructor_name TEXT NOT NULL,        -- display label
  score INTEGER,                        -- 0-100, NULL means "no grade set"
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, subject_key),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Lock state: when locked, the API refuses grade writes.
CREATE TABLE IF NOT EXISTS grade_locks (
  user_id INTEGER PRIMARY KEY,
  locked INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

