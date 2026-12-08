import { DatabaseSync } from 'node:sqlite'

const db = new DatabaseSync('backend/data/store.db')
const get = (key) => db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value ?? ''

console.log('heroTitle  =', get('heroTitle') || '(空)')
console.log('homeStats  =', get('homeStats').slice(0, 100) || '(空)')
console.log('aiEnabled  =', get('aiEnabled'), '| 有 Key:', !!get('aiApiKey'), '| 接口:', get('aiBaseUrl'))
console.log('')
for (const row of db.prepare("SELECT name, meta_title FROM products WHERE status = 'active'").all()) {
  console.log(`${row.name} | meta: ${row.meta_title || '(空)'}`)
}
