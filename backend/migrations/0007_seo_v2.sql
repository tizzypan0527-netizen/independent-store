-- Core Web Vitals / 内容变更历史 / 告警与周报日志
CREATE TABLE web_vitals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  path TEXT NOT NULL,
  metric TEXT NOT NULL,
  value REAL NOT NULL,
  rating TEXT NOT NULL DEFAULT 'good',
  device TEXT NOT NULL DEFAULT 'desktop',
  created_at TEXT NOT NULL
);
CREATE INDEX idx_vitals_created ON web_vitals(created_at);
CREATE INDEX idx_vitals_path ON web_vitals(path, metric, created_at);

CREATE TABLE revisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'save',
  snapshot TEXT NOT NULL,
  changed TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);
CREATE INDEX idx_revisions_entity ON revisions(entity, entity_id, id);
CREATE INDEX idx_revisions_created ON revisions(created_at);

CREATE TABLE alert_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'info',
  created_at TEXT NOT NULL
);
CREATE INDEX idx_alert_created ON alert_log(created_at);
CREATE INDEX idx_alert_kind ON alert_log(kind, created_at);
