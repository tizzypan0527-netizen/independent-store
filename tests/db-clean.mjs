// 清理测试遗留数据（只删明显的测试账号/订单，不碰真实内容）
import { DatabaseSync } from 'node:sqlite'

const db = new DatabaseSync('backend/data/store.db')
const TEST_EMAILS = ['buyer@example.com', 'c-test@example.com', 'c-test2@example.com', 'd-review@example.com']

const tx = (fn) => {
  db.exec('BEGIN')
  try {
    fn()
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

tx(() => {
  // 孤儿发货记录（订单已经不在了）
  const orphans = db
    .prepare('DELETE FROM order_shipments WHERE order_id NOT IN (SELECT id FROM orders)')
    .run()
  console.log('清理孤儿发货记录：', orphans.changes)

  // 测试评价
  const reviews = db
    .prepare("DELETE FROM reviews WHERE user_email LIKE '%example.com' AND user_email != 'admin@example.com'")
    .run()
  console.log('清理测试评价：', reviews.changes)

  // 测试订单（连带明细/时间线/发货记录）
  for (const id of db.prepare('SELECT id FROM orders WHERE user_email LIKE ?').all('%example.com')) {
    db.prepare('DELETE FROM order_items WHERE order_id = ?').run(id.id)
    db.prepare('DELETE FROM order_tracking WHERE order_id = ?').run(id.id)
    db.prepare('DELETE FROM order_shipments WHERE order_id = ?').run(id.id)
    db.prepare('DELETE FROM orders WHERE id = ?').run(id.id)
  }
  console.log('清理测试订单：', db.prepare('SELECT COUNT(*) AS n FROM orders').get().n)

  // 测试客户档案
  const customers = db
    .prepare("DELETE FROM customers WHERE email LIKE '%example.com' AND email != 'admin@example.com'")
    .run()
  console.log('清理测试客户：', customers.changes)

  // 测试商品（保留 3 个灯泡与已归档的 Sample Product）
  const products = db
    .prepare("DELETE FROM products WHERE slug IN ('inv-variant-test', 'variant-test-product', 'csv-test-product')")
    .run()
  console.log('清理测试商品：', products.changes)
})

const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n
console.log('\n剩余：products =', count('products'), '| orders =', count('orders'), '| reviews =', count('reviews'), '| customers =', count('customers'), '| shipments =', count('order_shipments'))
