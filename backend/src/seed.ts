// Workers 版初始化：无文件 IO。
// 初始密码写进 console（wrangler tail / Dashboard 日志可见）和 email_logs 表。
// 生产部署建议通过 wrangler secret put 设置 ADMIN_EMAIL / ADMIN_PASSWORD，避免使用随机密码。
import * as db from './db'
import { hashPassword } from './auth'
import { newId, nowIso } from './lib/util'

let initialized = false   // 在 Worker 隔离进程内只执行一次

export async function ensureOwner(): Promise<void> {
  if (initialized) return
  const row = await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM users')
  if ((row?.n ?? 0) > 0) { initialized = true; return }

  const env = db.current().env
  const email = env.ADMIN_EMAIL || 'admin@example.com'
  const rawPass = env.ADMIN_PASSWORD || generatePassword()
  const now = nowIso()

  await db.tx(async (q) => {
    q.run(
      'INSERT INTO users (id, email, password_hash, name, role, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      newId(), email, hashPassword(rawPass), 'Owner', 'owner', now,
    )
  })
  await seedDemoContent(now)

  console.log(`[setup] Admin account created. Email: ${email}  Password: ${rawPass}`)
  console.log('[setup] Log in at /admin, change the password, then delete this record from email_logs.')

  // 也存一份到 email_logs，后台「设置 → 工具」可以查到
  await db.run(
    `INSERT OR IGNORE INTO email_logs (id, to_email, subject, template, status, error, sent_at)
     VALUES (?, ?, ?, 'setup', 'sent', ?, ?)`,
    newId(), email,
    'Initial admin credentials (read once then delete this row)',
    `Email: ${email} | Password: ${rawPass}`,
    now,
  )

  initialized = true
}

function generatePassword(): string {
  const bytes = new Uint8Array(9)
  crypto.getRandomValues(bytes)
  return btoa(String.fromCharCode(...bytes)).replace(/[+/=]/g, 'x')
}

async function seedDemoContent(now: string): Promise<void> {
  const catId = newId()
  await db.run(
    `INSERT INTO categories (id, name, slug, description, sort_order, meta_title, meta_description, created_at, updated_at)
     VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?)`,
    catId, 'Sample Collection', 'sample',
    'A sample collection. Edit or delete it in Admin → Products → Categories.',
    'Sample Collection',
    'Sample collection description, used by search engines and AI summaries.',
    now, now,
  )

  const faq = JSON.stringify([
    { question: 'Is this a sample product?', answer: 'Yes. Edit or delete it in Admin → Products and add your own products.' },
    { question: 'How long does shipping take?', answer: 'This is a sample answer. Replace it with your real shipping times.' },
  ])
  const keyPoints = JSON.stringify([
    'Sample point one: materials and build',
    'Sample point two: where to use it',
    'Sample point three: warranty and support',
  ])
  await db.run(
    `INSERT INTO products
       (id, name, slug, status, featured, price, compare_at_price, sku, stock, category_id,
        tags, short_description, content_html, key_points, faq, meta_title, meta_description,
        h1, created_at, updated_at, published_at)
     VALUES (?, ?, ?, 'active', 1, 49.9, 69.9, 'DEMO-001', 100, ?,
             '["sample"]', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    newId(), 'Sample Product', 'sample-product', catId,
    'One-line pitch: a short description of this sample product.',
    '<h2>About this product</h2><p>This is the product description. In the admin you can add images, tables and videos with the editor.</p>',
    keyPoints, faq,
    'Sample Product | My Store',
    'Meta description for the sample product. Aim for 120–160 characters.',
    'Sample Product', now, now, now,
  )

  const pages: [string, string, string][] = [
    ['About Us', 'about', '<p>Tell your brand story, your team and what you stand for.</p>'],
    ['Shipping Policy', 'shipping', '<p>Describe where you ship, delivery times and shipping costs.</p>'],
    ['Returns & Refunds', 'returns', '<p>Explain your return conditions and refund process.</p>'],
    ['Privacy Policy', 'privacy', '<p>Explain how you collect and use customer data.</p>'],
  ]
  for (const [title, slug, html] of pages) {
    await db.run(
      `INSERT INTO pages (id, title, slug, status, content_html, created_at, updated_at, published_at)
       VALUES (?, ?, ?, 'active', ?, ?, ?, ?)`,
      newId(), title, slug, html, now, now, now,
    )
  }

  await db.run(
    `INSERT INTO posts (id, title, slug, status, excerpt, author, tags, content_html, created_at, updated_at, published_at)
     VALUES (?, ?, ?, 'active', ?, ?, '["news"]', ?, ?, ?, ?)`,
    newId(), 'Welcome to our blog', 'welcome',
    'A sample post. Use the blog for buying guides, how-tos and company news.',
    'My Store',
    '<p>Blog posts help customers, search engines and AI assistants understand what you sell. Edit or delete this sample in Admin → Content → Blog.</p>',
    now, now, now,
  )
}
