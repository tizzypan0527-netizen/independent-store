import { DatabaseSync } from 'node:sqlite'

const db = new DatabaseSync('backend/data/store.db')
const show = (label, rows) => {
  console.log(`\n${label} (${rows.length})`)
  for (const row of rows) console.log(' ', JSON.stringify(row))
}

show('products', db.prepare('SELECT id, name, slug, status, stock FROM products ORDER BY created_at').all())
show('orders', db.prepare('SELECT id, order_number, user_email, status, total, created_at FROM orders').all())
show('shipments', db.prepare('SELECT id, order_id, carrier, tracking_number FROM order_shipments').all())
show('reviews', db.prepare('SELECT id, product_id, user_email, status, rating FROM reviews').all())
show('customers', db.prepare('SELECT id, email, orders_count FROM customers').all())
show('users', db.prepare('SELECT id, email, role FROM users').all())
