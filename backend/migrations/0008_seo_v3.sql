-- AI 建议结果 + 外部接口缓存
CREATE TABLE seo_ai_results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_seo_ai_lookup ON seo_ai_results(entity, entity_id, kind, id);

CREATE TABLE api_cache (
  key TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  fetched_at TEXT NOT NULL
);
