// Workers 版后台路由：Express Router → Hono，文件上传走 R2。
import { Hono } from 'hono'
import { setCookie, deleteCookie, getCookie } from 'hono/cookie'
import * as db from '../db'
import * as repo from '../repo'
import { AUTH_COOKIE, cookieOptions, hashPassword, requireAuth, requireRole, signToken, verifyPassword, type AppContext } from '../auth'
import { HttpError } from '../http'
import { mediaKind, publicUrl, removeUpload, uploadFile, urlToKey } from '../media'
import { getSettings, updateSettings } from '../settings'
import { newId, notFound, nowIso, pageParams } from '../lib/util'
import { bool, int, num, requiredStr, str, strList } from '../lib/validate'
import { bulkInquiries, getInquiry, inquiriesCsv, inquiryCounts, listInquiries, updateInquiry } from '../inquiries'
import { AI_BOTS, healthReport, indexNowPush, siteBase, sitemapEntries } from '../seo'
import { aiCandidates, aiAnchors, aiKeywords, aiLlmsIntro, aiOptimize, aiOutline, aiRobotsRules, aiSuggestRedirect, aiTest } from '../seo-ai'
import { geoReport, internalLinkSuggestions } from '../geo'
import { merchantFeedReport } from '../feed'
import { cached, clearApiCache, ga4Report, gscProperty, parseServiceAccount, searchConsoleReport, testSearchConsole } from '../google'
import { bingStats, submitSitemap, testBing } from '../bing'
import {
  addShipment, deleteOrder, deleteShipment, getCustomer, getOrder, listCustomers, listOrders, listShipments,
  ORDER_STATUS_OPTIONS, orderCounts, orderStats, ordersCsv, parseOrderQuery, recordRefund, sendOrderEmails,
  updateCustomer, updateOrder,
} from '../orders'
import { robotsTest, runAudit } from '../seo-audit'
import { clearMisses, botDaily, botSummary, clearBotHits, clearVitals, listBotHits, vitalsReport } from '../monitor'
import { deleteRevisions, FIELD_LABELS, listRevisions, restoreRevision, revisionDetail } from '../revisions'
import { checkNotFoundAlert, clearAlerts, listAlerts, sendTestAlert, sendWeeklyReport, weeklyReportText } from '../alerts'
import { deleteRedirect, listRedirects, saveRedirect } from '../redirects'
import { analyticsOverview, salesCsv } from '../analytics'
import { deleteCoupon, listCoupons, saveCoupon } from '../coupons'
import { paypalConfigured, refundViaGateway, stripeConfigured, testPaypalCredentials, testStripeCredentials } from '../payments'
import { importProductsCsv, productsCsvTemplate, productsCsvText } from '../csv'
import { globalSearch } from '../search'
import { signPreview } from '../preview'
import { convertAllImages, imageOptimizationStats } from '../images'
import {
  applyContent, diagnoseSite, generateContent, rewriteHtml, runFix,
  type FixAction, type GenKind, type RewriteMode,
} from '../ai-copilot'
import { deleteReview, listReviews, updateReview } from '../reviews'
import { createUser, deleteUser, listUsers, updateUser, USER_ROLES } from '../users'
import { backupDirInfo, createBackup, listBackups } from '../backup'
import type { Env } from '../env'

export const adminRouter: Hono<{ Bindings: Env; Variables: { userId: string; userRole: string } }> = new Hono<{ Bindings: Env; Variables: { userId: string; userRole: string } }>()

// ───────── 登录（不需要鉴权） ─────────

adminRouter.post('/auth/login', async (c) => {
  const body = await c.req.json<{ email?: string; password?: string }>().catch((): { email?: string; password?: string } => ({} as { email?: string; password?: string }))
  const email = requiredStr(body.email, '邮箱', 200)
  const password = requiredStr(body.password, '密码', 200)
  const user = await db.get<{ id: string; password_hash: string; name: string; email: string; role: string }>(
    'SELECT * FROM users WHERE email = ?', email)
  if (!user || !verifyPassword(password, user.password_hash)) throw new HttpError(401, '邮箱或密码错误')
  await db.run('UPDATE users SET last_login_at = ? WHERE id = ?', nowIso(), user.id)
  setCookie(c, AUTH_COOKIE, await signToken(user.id), cookieOptions())
  return c.json({ user: { id: user.id, name: user.name, email: user.email, role: user.role } })
})

adminRouter.post('/auth/logout', (c) => {
  deleteCookie(c, AUTH_COOKIE, { path: '/' })
  return c.json({ ok: true })
})

// 以下所有接口都需要登录
adminRouter.use('*', requireAuth)

adminRouter.get('/auth/me', async (c) => {
  const user = await db.get('SELECT id, name, email, role, last_login_at FROM users WHERE id = ?', (c.get('userId') ?? ''))
  return c.json({ user })
})

adminRouter.post('/auth/password', async (c) => {
  const body = (await c.req.json<Record<string, unknown>>().catch(() => ({}))) as Record<string, unknown>
  const current = requiredStr(body.currentPassword, '当前密码', 200)
  const next = requiredStr(body.newPassword, '新密码', 200)
  if (next.length < 10) throw new HttpError(400, '新密码至少 10 位')
  const user = await db.get<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', (c.get('userId') ?? ''))
  if (!user || !verifyPassword(current, user.password_hash)) throw new HttpError(400, '当前密码不正确')
  await db.run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(next), (c.get('userId') ?? ''))
  return c.json({ ok: true })
})

// ───────── 概览 ─────────

adminRouter.get('/dashboard', async (c) => {
  const counts = await repo.statusCounts()
  const lowStock = await db.all(`SELECT id, name, stock FROM products WHERE status = 'active' AND stock <= 5 ORDER BY stock LIMIT 10`)
  const n = async (sql: string) => (await db.get<{ n: number }>(sql))?.n ?? 0
  const missing = {
    metaDescription: await n(`SELECT COUNT(*) AS n FROM products WHERE status = 'active' AND (meta_description IS NULL OR meta_description = '')`),
    images: await n(`SELECT COUNT(*) AS n FROM products WHERE status = 'active' AND images = '[]'`),
    faq: await n(`SELECT COUNT(*) AS n FROM products WHERE status = 'active' AND faq = '[]'`),
  }
  const recent = await db.all('SELECT id, name, status, updated_at FROM products ORDER BY updated_at DESC LIMIT 6')
  const recentInquiries = await db.all(
    `SELECT id, name, company, product_name, status, created_at FROM inquiries WHERE status != 'spam' ORDER BY created_at DESC LIMIT 6`)
  const recentOrders = await db.all(
    `SELECT id, order_number, user_name, user_email, status, total, currency, created_at
     FROM orders ORDER BY created_at DESC LIMIT 6`)
  return c.json({
    inquiries: await inquiryCounts(),
    recentInquiries,
    products: counts,
    categories: await n('SELECT COUNT(*) AS n FROM categories'),
    pages: await n('SELECT COUNT(*) AS n FROM pages'),
    media: await n('SELECT COUNT(*) AS n FROM media'),
    lowStock, missing, recent,
    orders: await orderStats(),
    recentOrders: recentOrders.map((row) => ({
      id: row.id, number: row.order_number, name: row.user_name, email: row.user_email,
      status: row.status, total: row.total, currency: row.currency, createdAt: row.created_at,
    })),
  })
})

// ───────── 商品 ─────────

adminRouter.get('/products/export.csv', async (c) => {
  const csv = await productsCsvText()
  return new Response(csv, { headers: {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="products-${nowIso().slice(0, 10)}.csv"`,
  }})
})

adminRouter.get('/products/template.csv', (c) =>
  new Response(productsCsvTemplate(), { headers: {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': 'attachment; filename="products-template.csv"',
  }}))

adminRouter.post('/products/import', async (c) => {
  const body = (await c.req.json<{ csv?: string }>().catch((): { csv?: string } => ({} as { csv?: string }))) as { csv?: string }
  const text = String(body.csv ?? '')
  if (!text.trim()) throw new HttpError(400, '没有收到 CSV 内容')
  if (text.length > 8_000_000) throw new HttpError(400, 'CSV 太大（上限 8MB）')
  return c.json(await importProductsCsv(text))
})

adminRouter.get('/products', async (c) => {
  const { page, limit, offset } = pageParams(c.req.query(), 20)
  const q = c.req.query()
  const status = typeof q.status === 'string' && q.status !== 'all' ? q.status : undefined
  const result = await repo.listProducts({
    status,
    search: typeof q.search === 'string' ? q.search.slice(0, 100) : undefined,
    categorySlug: typeof q.category === 'string' ? q.category : undefined,
    sort: typeof q.sort === 'string' ? q.sort : 'updated',
    limit, offset,
  })
  return c.json({ ...result, page, limit, counts: await repo.statusCounts() })
})

adminRouter.get('/products/:id', async (c) => c.json(await repo.getProduct('id', c.req.param('id')) ?? notFound('商品')))

adminRouter.post('/products/:id/duplicate', async (c) => c.json(await repo.duplicateProduct(c.req.param('id')), 201))

adminRouter.get('/products/:id/preview-link', async (c) => {
  const product = await repo.getProduct('id', c.req.param('id')) ?? notFound('商品')
  const token = await signPreview('product', product.id)
  return c.json({ token, path: `/products/${encodeURIComponent(product.slug)}?preview=${token}` })
})

adminRouter.post('/products', async (c) => {
  const body = (await c.req.json<Record<string, unknown>>().catch(() => ({}))) as Record<string, unknown>
  const product = await repo.saveProduct(body)
  if (product.status === 'active') void pingIndexNow([`/products/${product.slug}`, '/products', '/sitemap.xml'])
  return c.json(product, 201)
})

adminRouter.put('/products/:id', async (c) => {
  const body = (await c.req.json<Record<string, unknown>>().catch(() => ({}))) as Record<string, unknown>
  const product = await repo.saveProduct(body, c.req.param('id'))
  if (product.status === 'active') void pingIndexNow([`/products/${product.slug}`, '/products'])
  return c.json(product)
})

adminRouter.delete('/products/:id', async (c) => {
  await repo.deleteProduct(c.req.param('id'))
  return c.json({ ok: true })
})

adminRouter.post('/products/bulk', async (c) => {
  const body = (await c.req.json<Record<string, unknown>>().catch(() => ({}))) as Record<string, unknown>
  const ids = strList(body.ids, 500, 64)
  if (!ids.length) throw new HttpError(400, '请先勾选商品')
  await repo.bulkUpdateProducts(ids, String(body.action ?? ''))
  return c.json({ ok: true })
})

// ───────── 分类 ─────────

adminRouter.get('/categories', async (c) => c.json(await repo.listCategories()))
adminRouter.post('/categories', async (c) => c.json(await repo.saveCategory(await c.req.json<Record<string, unknown>>().catch(() => ({}))), 201))
adminRouter.put('/categories/:id', async (c) => c.json(await repo.saveCategory(await c.req.json<Record<string, unknown>>().catch(() => ({})), c.req.param('id'))))
adminRouter.delete('/categories/:id', async (c) => { await repo.deleteCategory(c.req.param('id')); return c.json({ ok: true }) })

// ───────── 页面 ─────────

adminRouter.get('/pages', async (c) => c.json(await repo.listPages()))
adminRouter.get('/pages/:id', async (c) => c.json(await repo.getPage('id', c.req.param('id')) ?? notFound('页面')))
adminRouter.post('/pages', async (c) => {
  const page = await repo.savePage(await c.req.json<Record<string, unknown>>().catch(() => ({})))
  if (page.status === 'active') void pingIndexNow([`/pages/${page.slug}`])
  return c.json(page, 201)
})
adminRouter.put('/pages/:id', async (c) => {
  const page = await repo.savePage(await c.req.json<Record<string, unknown>>().catch(() => ({})), c.req.param('id'))
  if (page.status === 'active') void pingIndexNow([`/pages/${page.slug}`])
  return c.json(page)
})
adminRouter.delete('/pages/:id', async (c) => { await repo.deletePage(c.req.param('id')); return c.json({ ok: true }) })

adminRouter.get('/pages/:id/preview-link', async (c) => {
  const page = await repo.getPage('id', c.req.param('id')) ?? notFound('页面')
  const token = await signPreview('page', page.id)
  return c.json({ token, path: `/pages/${encodeURIComponent(page.slug)}?preview=${token}` })
})

// ───────── 媒体库 ─────────

adminRouter.get('/media/optimize', async (c) => c.json(await imageOptimizationStats()))
adminRouter.post('/media/optimize', requireRole('owner', 'admin'), async (c) => c.json(await convertAllImages()))

adminRouter.get('/media', async (c) => {
  const { page, limit, offset } = pageParams(c.req.query(), 40)
  const q = c.req.query()
  const kind = q.kind === 'image' || q.kind === 'video' ? q.kind : null
  const search = typeof q.search === 'string' ? q.search.trim().slice(0, 100) : ''
  const where: string[] = []
  const params: db.Param[] = []
  if (kind) { where.push('kind = ?'); params.push(kind) }
  if (search) {
    const like = `%${search.replace(/[%_]/g, '')}%`
    where.push('(original_name LIKE ? OR alt LIKE ? OR url LIKE ?)')
    params.push(like, like, like)
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const total = (await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM media ${whereSql}`, ...params))?.n ?? 0
  const items = (await db.all(`SELECT * FROM media ${whereSql} ORDER BY created_at DESC LIMIT ? OFFSET ?`, ...params, limit, offset))
    .map(repo.mediaOut)
  return c.json({ items, total, page, limit })
})

adminRouter.post('/media', async (c) => {
  const form = await c.req.parseBody({ all: true })
  const rawFiles = form['files']
  const files: File[] = (Array.isArray(rawFiles) ? rawFiles : [rawFiles]).filter((f): f is File => f instanceof File)
  if (!files.length) throw new HttpError(400, '没有收到文件')
  const now = nowIso()
  const saved = await Promise.all(files.map(async (file) => {
    const result = await uploadFile(file)
    const id = newId()
    await db.run('INSERT INTO media (id, url, kind, mime, size, original_name, alt, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      id, result.url, result.kind, result.mime, result.size, result.originalName.slice(0, 255), '', now)
    return repo.mediaOut(await db.get('SELECT * FROM media WHERE id = ?', id) ?? {})
  }))
  return c.json({ items: saved }, 201)
})

adminRouter.put('/media/:id', async (c) => {
  const body = (await c.req.json<Record<string, unknown>>().catch(() => ({}))) as Record<string, unknown>
  const result = await db.run('UPDATE media SET alt = ?, title = ? WHERE id = ?',
    str(body.alt, 300) ?? '', str(body.title, 300) ?? '', c.req.param('id'))
  if ((result.meta.changes ?? 0) === 0) notFound('文件')
  return c.json(repo.mediaOut(await db.get('SELECT * FROM media WHERE id = ?', c.req.param('id')) ?? {}))
})

adminRouter.delete('/media/:id', async (c) => {
  const row = await db.get<{ url: string }>('SELECT url FROM media WHERE id = ?', c.req.param('id')) ?? notFound('文件')
  await db.run('DELETE FROM media WHERE id = ?', c.req.param('id'))
  await removeUpload(row.url)
  return c.json({ ok: true })
})

adminRouter.post('/media/:id/replace', async (c) => {
  const form = await c.req.parseBody()
  const file = form['file']
  if (!(file instanceof File)) throw new HttpError(400, '没有收到文件')
  const row = await db.get<{ id: string; url: string }>('SELECT id, url FROM media WHERE id = ?', c.req.param('id'))
  if (!row) notFound('文件')
  const result = await uploadFile(file)
  const oldExt = row.url.slice(row.url.lastIndexOf('.')).toLowerCase()
  const newExt = result.url.slice(result.url.lastIndexOf('.')).toLowerCase()
  const replacedInPlace = oldExt === newExt
  const finalUrl = replacedInPlace ? row.url : result.url
  if (replacedInPlace) {
    // Same extension: overwrite the R2 key so the URL stays the same
    const { env } = db.current()
    const buffer = await file.arrayBuffer()
    await env.BUCKET.put(urlToKey(row.url), buffer, { httpMetadata: { contentType: file.type } })
    await env.BUCKET.delete(urlToKey(result.url))   // remove the temp object
  } else {
    await removeUpload(row.url)
  }
  await db.run('UPDATE media SET url = ?, kind = ?, mime = ?, size = ?, original_name = ? WHERE id = ?',
    finalUrl, result.kind, result.mime, result.size, file.name.slice(0, 255), row.id)
  return c.json({ ...repo.mediaOut(await db.get('SELECT * FROM media WHERE id = ?', row.id) ?? {}), replacedInPlace, previousUrl: row.url })
})

// ───────── 博客 ─────────

adminRouter.get('/posts', async (c) => {
  const { page, limit, offset } = pageParams(c.req.query(), 20)
  const q = c.req.query()
  const search = typeof q.search === 'string' ? q.search.slice(0, 100) : undefined
  return c.json({ ...await repo.listPosts({ search, limit, offset }), page, limit })
})
adminRouter.get('/posts/:id', async (c) => c.json(await repo.getPost('id', c.req.param('id')) ?? notFound('文章')))
adminRouter.post('/posts', async (c) => {
  const post = await repo.savePost(await c.req.json<Record<string, unknown>>().catch(() => ({})))
  if (post.status === 'active') void pingIndexNow([`/blog/${post.slug}`, '/blog'])
  return c.json(post, 201)
})
adminRouter.put('/posts/:id', async (c) => {
  const post = await repo.savePost(await c.req.json<Record<string, unknown>>().catch(() => ({})), c.req.param('id'))
  if (post.status === 'active') void pingIndexNow([`/blog/${post.slug}`, '/blog'])
  return c.json(post)
})
adminRouter.delete('/posts/:id', async (c) => { await repo.deletePost(c.req.param('id')); return c.json({ ok: true }) })

adminRouter.get('/posts/:id/preview-link', async (c) => {
  const post = await repo.getPost('id', c.req.param('id')) ?? notFound('文章')
  const token = await signPreview('post', post.id)
  return c.json({ token, path: `/blog/${encodeURIComponent(post.slug)}?preview=${token}` })
})

// ───────── 后台账号 ─────────

adminRouter.get('/users', async (c) => c.json({ items: await listUsers(), roles: USER_ROLES }))
adminRouter.post('/users', requireRole('owner'), async (c) =>
  c.json(await createUser(await c.req.json<Record<string, unknown>>().catch(() => ({}))), 201))
adminRouter.put('/users/:id', requireRole('owner'), async (c) =>
  c.json(await updateUser(c.req.param('id') ?? '', await c.req.json<Record<string, unknown>>().catch(() => ({})), (c.get('userId') ?? ''))))
adminRouter.delete('/users/:id', requireRole('owner'), async (c) => {
  await deleteUser(c.req.param('id') ?? '', (c.get('userId') ?? ''))
  return c.json({ ok: true })
})

// ───────── AI 全能助手 ─────────

adminRouter.get('/ai/diagnose', async (c) => c.json(await diagnoseSite()))

adminRouter.post('/ai/fix', requireRole('owner', 'admin'), async (c) => {
  const body = (await c.req.json<Record<string, unknown>>().catch(() => ({}))) as Record<string, unknown>
  const action = String(body.action ?? '')
  const allowed = ['fill_meta', 'fill_keypoints', 'fill_faq', 'fill_body', 'fill_short', 'fill_alt', 'translate_en']
  if (!allowed.includes(action)) throw new HttpError(400, '未知的修复动作')
  const limit = int(body.limit, '数量', 5) || 5
  return c.json(await runFix(action as FixAction, limit))
})

adminRouter.post('/ai/generate', requireRole('owner', 'admin'), async (c) => {
  const body = (await c.req.json<Record<string, unknown>>().catch(() => ({}))) as Record<string, unknown>
  const kind = String(body.kind ?? '')
  if (!['product', 'page', 'post', 'home'].includes(kind)) throw new HttpError(400, '未知的内容类型')
  return c.json(await generateContent({
    kind: kind as GenKind,
    id: str(body.id, 64) ?? undefined,
    brief: str(body.brief, 2000) ?? '',
    fields: Array.isArray(body.fields) ? (body.fields as unknown[]).map(String).slice(0, 12) : undefined,
  }))
})

adminRouter.post('/ai/apply', requireRole('owner', 'admin'), async (c) => {
  const body = (await c.req.json<Record<string, unknown>>().catch(() => ({}))) as Record<string, unknown>
  const kind = String(body.kind ?? '')
  if (!['product', 'page', 'post', 'home'].includes(kind)) throw new HttpError(400, '未知的内容类型')
  return c.json(await applyContent({
    kind: kind as GenKind,
    id: str(body.id, 64) ?? undefined,
    fields: (body.fields ?? {}) as Record<string, unknown>,
    create: bool(body.create),
    status: body.status === 'active' ? 'active' : 'draft',
  }))
})

adminRouter.post('/ai/rewrite', requireRole('owner', 'admin'), async (c) => {
  const body = (await c.req.json<Record<string, unknown>>().catch(() => ({}))) as Record<string, unknown>
  const mode = String(body.mode ?? 'polish')
  if (!['polish', 'expand', 'shorten', 'translate_en', 'custom'].includes(mode)) throw new HttpError(400, '未知的改写方式')
  return c.json(await rewriteHtml({
    html: String(body.html ?? '').slice(0, 40_000),
    mode: mode as RewriteMode,
    instruction: str(body.instruction, 600) ?? '',
  }))
})

// ───────── 商品评价 ─────────

adminRouter.get('/reviews', async (c) => {
  const q = c.req.query()
  return c.json(await listReviews({
    status: typeof q.status === 'string' ? q.status : undefined,
    productId: typeof q.productId === 'string' ? q.productId : undefined,
    search: typeof q.search === 'string' ? q.search.slice(0, 100) : undefined,
    page: Number(q.page ?? 1),
    limit: Number(q.limit ?? 20),
  }))
})

adminRouter.put('/reviews/:id', async (c) =>
  c.json(await updateReview(c.req.param('id'), await c.req.json<Record<string, unknown>>().catch(() => ({})))))

adminRouter.delete('/reviews/:id', async (c) => { await deleteReview(c.req.param('id')); return c.json({ ok: true }) })

// ───────── 库存 ─────────

adminRouter.get('/inventory', async (c) => {
  const q = c.req.query()
  const filter = q.filter === 'low' ? 'low' : q.filter === 'out' ? 'out' : 'all'
  const search = typeof q.search === 'string' ? q.search.trim().slice(0, 100) : ''
  const where: string[] = []
  const params: db.Param[] = []
  if (filter === 'low') where.push('p.stock > 0 AND p.stock <= 5')
  if (filter === 'out') where.push('p.stock <= 0')
  if (search) {
    const like = `%${search.replace(/[%_]/g, '')}%`
    where.push('(p.name LIKE ? OR p.sku LIKE ?)')
    params.push(like, like)
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const items = await db.all(
    `SELECT p.id, p.name, p.slug, p.sku, p.stock, p.status, p.has_variants, p.price, p.images,
       (SELECT COUNT(*) FROM product_variants v WHERE v.product_id = p.id) AS variant_count
     FROM products p ${whereSql}
     ORDER BY p.stock ASC, p.name LIMIT 500`, ...params)
  const counts = {
    all: (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM products'))?.n ?? 0,
    low: (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM products WHERE stock > 0 AND stock <= 5'))?.n ?? 0,
    out: (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM products WHERE stock <= 0'))?.n ?? 0,
  }
  return c.json({ items, counts, filter, search })
})

adminRouter.post('/inventory', async (c) => {
  const body = await c.req.json<{ updates?: { id?: unknown; stock?: unknown }[] }>().catch((): { updates?: { id?: unknown; stock?: unknown }[] } => ({} as { updates?: { id?: unknown; stock?: unknown }[] }))
  const updates = Array.isArray(body.updates) ? body.updates : []
  if (!updates.length) throw new HttpError(400, '没有要更新的库存')
  if (updates.length > 500) throw new HttpError(400, '一次最多更新 500 个商品')
  const now = nowIso()
  let updated = 0
  const skipped: string[] = []
  for (const row of updates) {
    const id = str(row.id, 64)
    if (!id) continue
    const product = await db.get<{ id: string; name: string; has_variants: number }>(
      'SELECT id, name, has_variants FROM products WHERE id = ?', id)
    if (!product) continue
    if (product.has_variants) { skipped.push(product.name); continue }
    const stock = Math.max(0, int(row.stock, '库存'))
    await db.run('UPDATE products SET stock = ?, updated_at = ? WHERE id = ?', stock, now, id)
    updated++
  }
  return c.json({ updated, skipped })
})

// ───────── 全局搜索 ─────────

adminRouter.get('/search', async (c) => c.json(await globalSearch(String(c.req.query('q') ?? ''))))

// ───────── 备份 ─────────

adminRouter.get('/backups', requireRole('owner', 'admin'), async (c) =>
  c.json({ items: await listBackups(), ...backupDirInfo() }))

adminRouter.post('/backups', requireRole('owner', 'admin'), async (c) =>
  c.json(await createBackup(), 201))

// ───────── 询盘 ─────────

const inquiryFilter = (q: Record<string, string | undefined>) => ({
  status: typeof q.status === 'string' ? q.status : undefined,
  search: typeof q.search === 'string' ? q.search.slice(0, 100) : undefined,
})

adminRouter.get('/inquiries', async (c) => {
  const { page, limit, offset } = pageParams(c.req.query(), 20)
  return c.json({ ...await listInquiries({ ...inquiryFilter(c.req.query()), limit, offset }), page, limit })
})

adminRouter.get('/inquiries/export', async (c) => {
  const date = new Date().toISOString().slice(0, 10)
  const csv = await inquiriesCsv(inquiryFilter(c.req.query()))
  return new Response(csv, { headers: {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="inquiries-${date}.csv"`,
  }})
})

adminRouter.get('/inquiries/:id', async (c) => c.json(await getInquiry(c.req.param('id')) ?? notFound('询盘')))
adminRouter.put('/inquiries/:id', async (c) =>
  c.json(await updateInquiry(c.req.param('id'), await c.req.json<Record<string, unknown>>().catch(() => ({})))))
adminRouter.post('/inquiries/bulk', async (c) => {
  const body = (await c.req.json<Record<string, unknown>>().catch(() => ({}))) as Record<string, unknown>
  const ids = strList(body.ids, 500, 64)
  if (!ids.length) throw new HttpError(400, '请先勾选询盘')
  await bulkInquiries(ids, String(body.action ?? ''))
  return c.json({ ok: true })
})

// ───────── SEO / GEO ─────────

/** 发布后主动通知搜索引擎；失败不影响保存本身 */
async function pingIndexNow(paths: string[]) {
  if (!getSettings().indexNowEnabled) return
  const base = siteBase()
  const urls = paths.filter(Boolean).map((p) => `${base}${p}`)
  if (!urls.length) return
  void indexNowPush(urls).catch((error) => console.error('IndexNow 推送失败：', error))
}

adminRouter.get('/seo/overview', async (c) => {
  const s = getSettings()
  return c.json({
    ...await healthReport(),
    indexNow: { enabled: s.indexNowEnabled, key: s.indexNowKey },
    bots: AI_BOTS,
    policy: s.aiCrawlerPolicy,
    robotsExtra: s.robotsCustom,
    llmsIntro: s.llmsIntro,
    siteUrl: s.siteUrl,
    previewUrls: { robots: '/robots.txt', sitemap: '/sitemap.xml', llms: '/llms.txt', llmsFull: '/llms-full.txt' },
  })
})

adminRouter.post('/seo/indexnow', async (c) => {
  const body = (await c.req.json<{ urls?: unknown[] }>().catch((): { urls?: unknown[] } => ({} as { urls?: unknown[] }))) as { urls?: unknown[] }
  const urls = Array.isArray(body.urls) ? body.urls.map(String).slice(0, 10000) : []
  return c.json(await indexNowPush(urls))
})

adminRouter.post('/seo/indexnow-key', async (c) => {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  const key = Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('')
  const s = await updateSettings({ indexNowKey: key })
  return c.json({ key: s.indexNowKey })
})

adminRouter.get('/seo/urls', async (c) => {
  const entries = await sitemapEntries()
  return c.json({ urls: entries.map((e) => e.loc) })
})

adminRouter.get('/seo/audit', async (c) => c.json(await runAudit()))

adminRouter.post('/seo/robots-test', async (c) => {
  const body = (await c.req.json<Record<string, unknown>>().catch(() => ({}))) as Record<string, unknown>
  return c.json(await robotsTest(String(body.path ?? '/'), String(body.bot ?? '*')))
})

adminRouter.delete('/seo/not-found', async (c) => {
  const path = c.req.query('path')
  await clearMisses(typeof path === 'string' ? path : undefined)
  return c.json({ ok: true })
})

adminRouter.get('/seo/bots', async (c) => {
  const q = c.req.query()
  const days = Math.min(Math.max(Number(q.days) || 7, 1), 90)
  const kind = q.kind === 'crawler' || q.kind === 'referral' ? q.kind : undefined
  const bot = typeof q.bot === 'string' ? q.bot.slice(0, 80) : undefined
  const page = Math.max(1, Number(q.page) || 1)
  const limit = Math.min(Math.max(Number(q.limit) || 50, 1), 200)
  return c.json({
    summary: await botSummary(days),
    daily: await botDaily(days),
    log: await listBotHits({ kind, bot, days, limit, offset: (page - 1) * limit }),
    page, limit,
  })
})

adminRouter.delete('/seo/bots', async (c) => { await clearBotHits(); return c.json({ ok: true }) })

adminRouter.get('/seo/vitals', async (c) => {
  const days = Math.min(Math.max(Number(c.req.query('days')) || 28, 1), 180)
  return c.json({ ...await vitalsReport(days), enabled: getSettings().vitalsEnabled })
})

adminRouter.delete('/seo/vitals', async (c) => { await clearVitals(); return c.json({ ok: true }) })

adminRouter.get('/seo/revisions', async (c) => {
  const q = c.req.query()
  const page = Math.max(1, Number(q.page) || 1)
  const limit = Math.min(Math.max(Number(q.limit) || 30, 1), 100)
  return c.json({
    ...await listRevisions({
      entity: typeof q.entity === 'string' ? q.entity : undefined,
      entityId: typeof q.entityId === 'string' ? q.entityId : undefined,
      limit, offset: (page - 1) * limit,
    }),
    page, limit, labels: FIELD_LABELS,
  })
})

adminRouter.get('/seo/revisions/:id', async (c) =>
  c.json(await revisionDetail(Number(c.req.param('id'))) ?? notFound('历史记录')))

adminRouter.delete('/seo/revisions', async (c) => { await deleteRevisions(); return c.json({ ok: true }) })

adminRouter.post('/seo/revisions/:id/restore', async (c) =>
  c.json(await restoreRevision(Number(c.req.param('id')))))

adminRouter.delete('/seo/revisions/:id', async (c) => {
  await deleteRevisions(Number(c.req.param('id')))
  return c.json({ ok: true })
})

// ───────── 告警 / 周报 ─────────

adminRouter.get('/seo/alerts', async (c) => {
  const s = getSettings()
  return c.json({
    items: await listAlerts(100),
    config: {
      enabled: s.alertEnabled, to: s.alertTo, from: s.alertFrom,
      hasKey: !!s.resendApiKey, notFoundHits: s.alertNotFoundHits, weeklyReportEnabled: s.weeklyReportEnabled,
    },
  })
})

adminRouter.post('/seo/alerts/check', async (c) => c.json(await checkNotFoundAlert()))
adminRouter.post('/seo/alerts/test', async (c) => c.json(await sendTestAlert()))
adminRouter.post('/seo/alerts/weekly', async (c) => {
  const body = await c.req.json<{ force?: unknown }>().catch((): { force?: unknown } => ({} as { force?: unknown }))
  return c.json(await sendWeeklyReport(body.force === true))
})
adminRouter.get('/seo/alerts/weekly-preview', async (c) => c.json({ text: await weeklyReportText() }))
adminRouter.delete('/seo/alerts', async (c) => { await clearAlerts(); return c.json({ ok: true }) })

// ───────── Feed / GEO / 内链 ─────────

adminRouter.get('/seo/feed', async (c) => c.json(await merchantFeedReport()))
adminRouter.get('/seo/geo', async (c) => c.json(await geoReport()))
adminRouter.get('/seo/links', async (c) => {
  const limit = Math.min(Math.max(Number(c.req.query('limit')) || 40, 1), 100)
  return c.json({ items: await internalLinkSuggestions(limit) })
})

// ───────── SEO AI ─────────

adminRouter.post('/seo/ai/keywords', async (c) => {
  const body = await c.req.json<{ type?: string; id?: string }>().catch((): { type?: string; id?: string } => ({} as { type?: string; id?: string }))
  const type = String(body.type ?? '')
  const id = String(body.id ?? '')
  if (!id || !['product', 'page', 'post'].includes(type)) throw new HttpError(400, '先选择要分析的内容')
  return c.json(await aiKeywords(type as 'product' | 'page' | 'post', id))
})

adminRouter.post('/seo/ai/outline', async (c) => {
  const body = (await c.req.json<Record<string, unknown>>().catch(() => ({}))) as Record<string, unknown>
  const type = body.type as 'product' | 'page' | 'post' | undefined
  return c.json(await aiOutline({
    type: type && ['product', 'page', 'post'].includes(type) ? type : undefined,
    id: typeof body.id === 'string' ? body.id : undefined,
    topic: typeof body.topic === 'string' ? body.topic.slice(0, 200) : undefined,
  }))
})

adminRouter.post('/seo/ai/anchors', async (c) => {
  const body = await c.req.json<{ items?: unknown[] }>().catch((): { items?: unknown[] } => ({} as { items?: unknown[] }))
  const items = Array.isArray(body.items) ? body.items : []
  return c.json({ items: await aiAnchors(items.map((item) => {
    const e = item as Record<string, unknown>
    return { toLabel: String(e?.toLabel ?? ''), anchor: String(e?.anchor ?? ''), snippet: String(e?.snippet ?? '') }
  })) })
})

adminRouter.get('/seo/search-data/status', async (c) => {
  const s = getSettings()
  let email = ''
  let keyOk = false
  try { const account = parseServiceAccount(s.googleServiceAccount); email = account?.client_email ?? ''; keyOk = !!account } catch { keyOk = false }
  return c.json({
    google: { configured: keyOk, email, property: gscProperty(), ga4PropertyId: s.ga4PropertyId },
    bing: { configured: !!s.bingApiKey.trim() },
  })
})

adminRouter.post('/seo/search-data/google-test', async (c) => c.json(await testSearchConsole()))
adminRouter.get('/seo/search-data/gsc', async (c) => {
  const days = Math.min(Math.max(Number(c.req.query('days')) || 28, 1), 180)
  return c.json(await cached(`gsc:${days}`, 60, () => searchConsoleReport(days)))
})
adminRouter.get('/seo/search-data/ga4', async (c) => {
  const days = Math.min(Math.max(Number(c.req.query('days')) || 28, 1), 180)
  return c.json(await cached(`ga4:${days}`, 60, () => ga4Report(days)))
})
adminRouter.delete('/seo/search-data/cache', async (c) => { await clearApiCache(); return c.json({ ok: true }) })
adminRouter.post('/seo/search-data/bing-test', async (c) => c.json(await testBing()))
adminRouter.post('/seo/search-data/bing-submit', async (c) => c.json(await submitSitemap()))
adminRouter.get('/seo/search-data/bing', async (c) =>
  c.json(await cached('bing:stats', 60, () => bingStats())))

adminRouter.get('/seo/ai/candidates', async (c) => c.json({ items: await aiCandidates() }))
adminRouter.post('/seo/ai/optimize', async (c) => {
  const body = await c.req.json<{ items?: unknown[] }>().catch((): { items?: unknown[] } => ({} as { items?: unknown[] }))
  const raw = Array.isArray(body.items) ? body.items : []
  const items = raw.map((item) => {
    const e = item as { type?: unknown; id?: unknown }
    return { type: String(e?.type ?? '') as 'product' | 'page' | 'post', id: String(e?.id ?? '') }
  }).filter((item) => item.id)
  return c.json(await aiOptimize(items))
})
adminRouter.post('/seo/ai/llms-intro', async (c) => c.json({ text: await aiLlmsIntro() }))
adminRouter.post('/seo/ai/robots-rules', async (c) => c.json({ text: await aiRobotsRules() }))
adminRouter.post('/seo/ai/suggest-redirect', async (c) => {
  const body = (await c.req.json<{ fromPath?: string }>().catch((): { fromPath?: string } => ({} as { fromPath?: string }))) as { fromPath?: string }
  return c.json(await aiSuggestRedirect(String(body.fromPath ?? '')))
})
adminRouter.post('/seo/ai/test', async (c) => c.json(await aiTest()))

// ───────── 重定向 ─────────

adminRouter.get('/redirects', async (c) => {
  const search = c.req.query('search')?.slice(0, 100) ?? ''
  return c.json({ items: await listRedirects(search) })
})
adminRouter.post('/redirects', async (c) =>
  c.json(await saveRedirect((await c.req.json<Record<string, unknown>>().catch(() => ({}))) as Record<string, unknown>), 201))
adminRouter.put('/redirects/:id', async (c) =>
  c.json(await saveRedirect(await c.req.json<Record<string, unknown>>().catch(() => ({})), c.req.param('id'))))
adminRouter.delete('/redirects/:id', async (c) => {
  await deleteRedirect(c.req.param('id'))
  return c.json({ ok: true })
})

// ───────── 订单与客户 ─────────

adminRouter.get('/orders', async (c) => {
  const query = parseOrderQuery(c.req.query() as Record<string, unknown>)
  const { page, limit } = pageParams(c.req.query(), 20)
  return c.json({ ...await listOrders(query), page, limit, counts: await orderCounts(), statusOptions: ORDER_STATUS_OPTIONS })
})

adminRouter.get('/orders/stats', async (c) => c.json(await orderStats()))

adminRouter.get('/orders/export', async (c) => {
  const date = new Date().toISOString().slice(0, 10)
  const csv = await ordersCsv(parseOrderQuery(c.req.query() as Record<string, unknown>))
  return new Response(csv, { headers: {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="orders-${date}.csv"`,
  }})
})

adminRouter.get('/orders/:id', async (c) => c.json(await getOrder(c.req.param('id')) ?? notFound('订单')))
adminRouter.put('/orders/:id', async (c) =>
  c.json(await updateOrder(c.req.param('id'), await c.req.json<Record<string, unknown>>().catch(() => ({})))))
adminRouter.delete('/orders/:id', async (c) => c.json(await deleteOrder(c.req.param('id'))))

adminRouter.post('/orders/:id/resend-email', async (c) => {
  const order = await getOrder(c.req.param('id'))
  if (!order) notFound('订单')
  return c.json({ results: await sendOrderEmails(order) })
})

adminRouter.post('/orders/:id/shipments', async (c) =>
  c.json(await addShipment(c.req.param('id'), await c.req.json<Record<string, unknown>>().catch(() => ({}))), 201))

adminRouter.delete('/orders/:id/shipments/:shipmentId', async (c) => {
  await deleteShipment(c.req.param('shipmentId'))
  return c.json({ ok: true, shipments: await listShipments(c.req.param('id')) })
})

adminRouter.post('/orders/:id/refund', async (c) => {
  const order = await getOrder(c.req.param('id')) ?? notFound('订单')
  const remaining = Math.max(0, Math.round((order.total - order.refundedAmount) * 100) / 100)
  const body = (await c.req.json<Record<string, unknown>>().catch(() => ({}))) as Record<string, unknown>
  const requested = num(body.amount, '退款金额')
  const amount = Math.min(requested !== null && requested > 0 ? requested : remaining, remaining)
  if (amount <= 0) throw new HttpError(400, '这笔订单没有可退的金额')
  const useGateway = bool(body.gateway)
  let via = ''
  if (useGateway) {
    if (order.paymentMethod !== 'stripe' && order.paymentMethod !== 'paypal') {
      throw new HttpError(400, '线下付款方式不能在线退款，请手动转账后退款')
    }
    const row = await db.get<{ payment_transaction_id: string | null }>(
      'SELECT payment_transaction_id FROM orders WHERE id = ?', c.req.param('id'))
    const reference = row?.payment_transaction_id ?? ''
    if (!reference) throw new HttpError(400, '这笔订单没有支付流水号，可能是线下付款或还没付成功')
    const result = await refundViaGateway(order.paymentMethod, reference, amount, order.currency)
    via = `${order.paymentMethod} ${result.reference}`
  }
  return c.json(await recordRefund(c.req.param('id'), amount, { restock: bool(body.restock), note: str(body.note, 300) ?? '', via }))
})

adminRouter.get('/customers', async (c) => {
  const { limit, offset, page } = pageParams(c.req.query(), 20)
  const search = c.req.query('search')?.slice(0, 100)
  return c.json({ ...await listCustomers({ search, limit, offset }), page, limit })
})
adminRouter.get('/customers/:id', async (c) => c.json(await getCustomer(c.req.param('id')) ?? notFound('客户')))
adminRouter.put('/customers/:id', async (c) =>
  c.json(await updateCustomer(c.req.param('id'), await c.req.json<Record<string, unknown>>().catch(() => ({})))))

// ───────── 设置 ─────────

adminRouter.get('/settings', (c) => c.json(getSettings()))
adminRouter.put('/settings', requireRole('owner', 'admin'), async (c) =>
  c.json(await updateSettings(await c.req.json<Record<string, unknown>>().catch(() => ({})))))

// ───────── 数据分析 ─────────

adminRouter.get('/analytics', async (c) =>
  c.json(await analyticsOverview(Number(c.req.query('days')) || 30)))

adminRouter.get('/analytics/export', async (c) => {
  const date = new Date().toISOString().slice(0, 10)
  const csv = await salesCsv(Number(c.req.query('days')) || 30)
  return new Response(csv, { headers: {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="sales-${date}.csv"`,
  }})
})

// ───────── 折扣码 ─────────

adminRouter.get('/coupons', async (c) => {
  const { limit, offset, page } = pageParams(c.req.query(), 50)
  const q = c.req.query()
  const search = typeof q.search === 'string' ? q.search.slice(0, 100) : undefined
  const status = typeof q.status === 'string' ? q.status : undefined
  return c.json({ ...await listCoupons({ search, status, limit, offset }), page, limit })
})
adminRouter.post('/coupons', async (c) =>
  c.json(await saveCoupon(await c.req.json<Record<string, unknown>>().catch(() => ({}))), 201))
adminRouter.put('/coupons/:id', async (c) =>
  c.json(await saveCoupon(await c.req.json<Record<string, unknown>>().catch(() => ({})), c.req.param('id'))))
adminRouter.delete('/coupons/:id', async (c) => { await deleteCoupon(c.req.param('id')); return c.json({ ok: true }) })

// ───────── 支付网关自检 ─────────

adminRouter.post('/payments/test', requireRole('owner'), async (c) => {
  const body = await c.req.json<{ gateway?: string }>().catch((): { gateway?: string } => ({} as { gateway?: string }))
  const gateway = String(body.gateway ?? '')
  if (gateway === 'stripe') return c.json({ ...await testStripeCredentials(), configured: stripeConfigured() })
  if (gateway === 'paypal') return c.json({ ...await testPaypalCredentials(), configured: paypalConfigured() })
  throw new HttpError(400, '未知的支付网关')
})
