-- 询盘 + 商品销售模式
ALTER TABLE products ADD COLUMN sales_mode TEXT NOT NULL DEFAULT 'both' CHECK (sales_mode IN ('retail', 'inquiry', 'both'));
ALTER TABLE products ADD COLUMN hide_price INTEGER NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN moq INTEGER;

CREATE TABLE inquiries (
  id TEXT PRIMARY KEY,
  product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
  product_name TEXT,
  product_slug TEXT,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  company TEXT,
  phone TEXT,
  country TEXT,
  quantity TEXT,
  message TEXT NOT NULL,
  source_url TEXT,
  referrer TEXT,
  ip TEXT,
  user_agent TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'quoted', 'won', 'lost', 'spam')),
  note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_inquiries_status ON inquiries(status, created_at);
CREATE INDEX idx_inquiries_product ON inquiries(product_id);
