-- 404 监控 + AI 爬虫访问日志
CREATE TABLE not_found_log (
  path TEXT PRIMARY KEY,
  hits INTEGER NOT NULL DEFAULT 1,
  referrer TEXT NOT NULL DEFAULT '',
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL
);

CREATE TABLE bot_hits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bot TEXT NOT NULL,
  path TEXT NOT NULL,
  referrer TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'crawler',
  created_at TEXT NOT NULL
);
CREATE INDEX idx_bot_hits_created ON bot_hits(created_at);
CREATE INDEX idx_bot_hits_bot ON bot_hits(bot, created_at);
