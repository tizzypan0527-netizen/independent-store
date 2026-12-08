import { DatabaseSync } from 'node:sqlite'

const db = new DatabaseSync('backend/data/store.db')
const version = db.prepare('PRAGMA user_version').get().user_version
const tables = db
  .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
  .all()
  .map((r) => r.name)
const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n

console.log('user_version =', version)
console.log('tables =', tables.join(', '))
console.log(
  'products =', count('products'),
  '| variants =', count('product_variants'),
  '| orders =', count('orders'),
  '| shipments =', count('order_shipments'),
  '| reviews =', count('reviews'),
  '| users =', count('users'),
  '| redirects =', count('redirects'),
)
