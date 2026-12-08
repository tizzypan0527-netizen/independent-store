import { DatabaseSync } from 'node:sqlite'

const db = new DatabaseSync('backend/data/store.db')
const rows = db.prepare("SELECT url, size FROM media WHERE kind = 'image' ORDER BY size DESC LIMIT 6").all()
console.log('最大的几张图片：')
for (const row of rows) console.log(' ', row.url, `${Math.round(row.size / 1024)}KB`)
const pending = db.prepare("SELECT COUNT(*) AS n FROM media WHERE kind = 'image' AND url NOT LIKE '%.webp'").get().n
const total = db.prepare("SELECT COUNT(*) AS n FROM media WHERE kind = 'image'").get().n
console.log(`\n图片总数 ${total}，其中非 WebP：${pending}`)
const products = db.prepare("SELECT name, images FROM products WHERE status = 'active'").all()
for (const p of products) {
  const imgs = JSON.parse(p.images || '[]')
  console.log(`${p.name}: ${imgs.length} 张，第一张 ${imgs[0]?.url ?? '(无)'}`)
}
