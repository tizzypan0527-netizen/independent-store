// 启动后的状态速览
import { DatabaseSync } from 'node:sqlite'

const db = new DatabaseSync('backend/data/store.db')
const get = (key) => db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value ?? ''
const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n

console.log('AI 开关 :', get('aiEnabled'))
console.log('AI 接口 :', get('aiBaseUrl'))
console.log('AI 模型 :', get('aiModel') || '(未设置)')
console.log('有 Key  :', !!get('aiApiKey'))
console.log('')
console.log('商品:', count('products'), '| 变体:', count('product_variants'), '| 订单:', count('orders'))
console.log('图片:', count('media'), '| 评价:', count('reviews'), '| 询盘:', count('inquiries'))
console.log('后台账号:', count('users'))
