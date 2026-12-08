import { all } from './db'

/**
 * 后台顶栏的全局搜索
 *
 * 一次查询横跨 6 类对象，每类最多取 5 条，返回时带上「点进去是哪个页面」的链接。
 * 只做 LIKE 匹配、只读，不会因为搜到敏感内容而额外暴露什么 ——
 * 这个接口本身要求已登录。
 */

export interface SearchHit {
  id: string
  title: string
  subtitle: string
  href: string
  /** 右侧的灰色小标签，例如状态、金额、日期 */
  meta: string
}

export interface SearchGroup {
  key: string
  label: string
  items: SearchHit[]
}

const LIMIT = 5

/** 把用户输入里的 % 和 _ 去掉，避免变成通配符 */
const like = (q: string) => `%${q.replace(/[%_]/g, '')}%`

const dateOnly = (value: unknown) => (typeof value === 'string' ? value.slice(0, 10) : '')

export async function globalSearch(rawQuery: string): Promise<{ query: string; total: number; groups: SearchGroup[] }> {
  const query = rawQuery.trim().slice(0, 80)
  if (query.length < 2) return { query, total: 0, groups: [] }
  const pattern = like(query)

  const groups: SearchGroup[] = []

  // 订单：单号 / 邮箱 / 姓名
  const orders = await all<Record<string, string | number>>(
    `SELECT id, order_number, user_name, user_email, status, total, currency, created_at FROM orders
     WHERE order_number LIKE ? OR user_email LIKE ? OR user_name LIKE ?
     ORDER BY created_at DESC LIMIT ${LIMIT}`,
    pattern, pattern, pattern,
  )
  if (orders.length) {
    groups.push({
      key: 'orders',
      label: '订单',
      items: orders.map((r) => ({
        id: String(r.id),
        title: String(r.order_number),
        subtitle: `${r.user_name || '—'} · ${r.user_email || ''}`,
        href: `/admin/orders/${r.id}`,
        meta: `${r.currency} ${Number(r.total).toFixed(2)} · ${String(r.status)}`,
      })),
    })
  }

  // 商品：名称 / SKU / URL 别名
  const products = await all<Record<string, string | number>>(
    `SELECT id, name, sku, slug, status, price, stock FROM products
     WHERE name LIKE ? OR sku LIKE ? OR slug LIKE ?
     ORDER BY updated_at DESC LIMIT ${LIMIT}`,
    pattern, pattern, pattern,
  )
  if (products.length) {
    groups.push({
      key: 'products',
      label: '商品',
      items: products.map((r) => ({
        id: String(r.id),
        title: String(r.name),
        subtitle: `/${r.slug}${r.sku ? ` · ${r.sku}` : ''}`,
        href: `/admin/products/${r.id}`,
        meta: `${String(r.status)} · ${r.stock} in stock`,
      })),
    })
  }

  // 客户：邮箱 / 姓名 / 公司
  const customers = await all<Record<string, string | number>>(
    `SELECT id, email, name, company, orders_count, total_spent FROM customers
     WHERE email LIKE ? OR name LIKE ? OR company LIKE ?
     ORDER BY last_order_at DESC LIMIT ${LIMIT}`,
    pattern, pattern, pattern,
  )
  if (customers.length) {
    groups.push({
      key: 'customers',
      label: '客户',
      items: customers.map((r) => ({
        id: String(r.id),
        title: String(r.name || r.email),
        subtitle: String(r.email),
        href: `/admin/customers/${r.id}`,
        meta: `${r.orders_count} orders`,
      })),
    })
  }

  // 询盘：姓名 / 邮箱 / 商品名
  const inquiries = await all<Record<string, string | number>>(
    `SELECT id, name, email, company, product_name, status, created_at FROM inquiries
     WHERE name LIKE ? OR email LIKE ? OR company LIKE ? OR product_name LIKE ?
     ORDER BY created_at DESC LIMIT ${LIMIT}`,
    pattern, pattern, pattern, pattern,
  )
  if (inquiries.length) {
    groups.push({
      key: 'inquiries',
      label: '询盘',
      items: inquiries.map((r) => ({
        id: String(r.id),
        title: String(r.name || r.email),
        subtitle: [r.company, r.product_name].filter(Boolean).join(' · ') || String(r.email),
        href: `/admin/inquiries?q=${encodeURIComponent(String(r.email || r.name || ''))}`,
        meta: `${String(r.status)} · ${dateOnly(r.created_at)}`,
      })),
    })
  }

  // 内容：页面 + 文章
  const pages = await all<Record<string, string | number>>(
    `SELECT id, title, slug, status FROM pages WHERE title LIKE ? OR slug LIKE ? ORDER BY updated_at DESC LIMIT ${LIMIT}`,
    pattern, pattern,
  )
  if (pages.length) {
    groups.push({
      key: 'pages',
      label: '页面',
      items: pages.map((r) => ({
        id: String(r.id),
        title: String(r.title),
        subtitle: `/${r.slug}`,
        href: `/admin/content/pages/${r.id}`,
        meta: String(r.status),
      })),
    })
  }

  const posts = await all<Record<string, string | number>>(
    `SELECT id, title, slug, status FROM posts WHERE title LIKE ? OR slug LIKE ? ORDER BY updated_at DESC LIMIT ${LIMIT}`,
    pattern, pattern,
  )
  if (posts.length) {
    groups.push({
      key: 'posts',
      label: '文章',
      items: posts.map((r) => ({
        id: String(r.id),
        title: String(r.title),
        subtitle: `/blog/${r.slug}`,
        href: `/admin/content/blog/${r.id}`,
        meta: String(r.status),
      })),
    })
  }

  const total = groups.reduce((n, g) => n + g.items.length, 0)
  return { query, total, groups }
}
