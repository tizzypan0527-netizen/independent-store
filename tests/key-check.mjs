import { DatabaseSync } from 'node:sqlite'

const db = new DatabaseSync('backend/data/store.db')
const get = (key) => db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value ?? ''
const key = get('aiApiKey')
console.log('key 长度:', key.length)
console.log('是不是测试用的 test-key:', key === 'test-key')
console.log('前 4 位:', key.slice(0, 4) + '…')
console.log('模型:', get('aiModel'))
console.log('接口:', get('aiBaseUrl'))
