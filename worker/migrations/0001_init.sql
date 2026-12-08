-- Select2Feedback Multi-Project Schema (Cloudflare D1 / SQLite)

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  allowed_origins TEXT NOT NULL DEFAULT '*',
  categories_json TEXT,
  notify_config_json TEXT,
  github_repo TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pins (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  page_url TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT 'Anonymous',
  category TEXT NOT NULL,
  category_label TEXT,
  sentiment TEXT CHECK (sentiment IN ('up', 'down')),
  comment TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  anchor_type TEXT NOT NULL CHECK (anchor_type IN ('element', 'text', 'page')),
  anchor_json TEXT NOT NULL,
  context_json TEXT,
  theme TEXT DEFAULT 'light',
  upvotes INTEGER NOT NULL DEFAULT 0,
  github_issue_url TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  resolved_at TEXT,
  notified_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_pins_project_page
  ON pins(project_id, page_url, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_pins_unnotified
  ON pins(notified_at, created_at DESC);

CREATE TABLE IF NOT EXISTS replies (
  id TEXT PRIMARY KEY,
  pin_id TEXT NOT NULL REFERENCES pins(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT 'Anonymous',
  body TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_replies_pin
  ON replies(pin_id, created_at ASC);

CREATE TABLE IF NOT EXISTS ratings (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  page_url TEXT NOT NULL,
  region_label TEXT,
  value TEXT NOT NULL CHECK (value IN ('up', 'down')),
  pin_id TEXT REFERENCES pins(id) ON DELETE SET NULL,
  voter_hash TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ratings_project_time
  ON ratings(project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS notification_logs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  pin_id TEXT,
  channel TEXT NOT NULL,
  status TEXT NOT NULL,
  error TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notification_logs_time
  ON notification_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket_key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 1,
  expires_at INTEGER NOT NULL
);
