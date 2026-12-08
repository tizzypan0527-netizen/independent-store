-- 商品评价扩展
ALTER TABLE reviews ADD COLUMN verified_purchase INTEGER NOT NULL DEFAULT 0;
ALTER TABLE reviews ADD COLUMN admin_reply TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_reviews_created ON reviews(created_at);
