-- 分区运费 / 税费 / 多次发货 / 退款
ALTER TABLE orders ADD COLUMN tax_amount REAL NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN tax_rate REAL;
ALTER TABLE orders ADD COLUMN tax_label TEXT;
ALTER TABLE orders ADD COLUMN shipping_zone TEXT;
ALTER TABLE orders ADD COLUMN refunded_amount REAL NOT NULL DEFAULT 0;

CREATE TABLE order_shipments (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  carrier TEXT NOT NULL DEFAULT '',
  tracking_number TEXT NOT NULL DEFAULT '',
  tracking_url TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  shipped_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_shipments_order ON order_shipments(order_id, shipped_at);
