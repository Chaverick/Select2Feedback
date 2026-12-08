-- Privacy-first multi-project visit funnel (GoodVisits)
-- Zero IP addresses, zero cookies, zero user IDs.

CREATE TABLE IF NOT EXISTS visits (
  project_id TEXT NOT NULL,
  visit_id TEXT NOT NULL,
  page_url TEXT NOT NULL DEFAULT '/',
  day_key TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  referrer TEXT NOT NULL DEFAULT 'direct',
  country TEXT NOT NULL DEFAULT 'unknown',
  device TEXT NOT NULL DEFAULT 'desktop',
  is_explorer INTEGER NOT NULL DEFAULT 0,
  is_good INTEGER NOT NULL DEFAULT 0,
  is_retained INTEGER NOT NULL DEFAULT 0,
  active_sec INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (project_id, visit_id)
);

CREATE INDEX IF NOT EXISTS idx_visits_day_project ON visits(day_key, project_id);
CREATE INDEX IF NOT EXISTS idx_visits_started_at ON visits(started_at);
