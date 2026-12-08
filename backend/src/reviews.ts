import * as db from './db'
import { HttpError } from './http'
import { newId, nowIso, pageParams } from './lib/util'
import { int, oneOf, requiredStr, str } from './lib/validate'
import { getSettings } from './settings'

/**
 * 商品评价
 *
 * 为什么要做：Google 搜索结果里的星级（Rich Results）直接吃 Review / AggregateRating
 * 结构化数据；没有评价的详情页，转化率和点击率都吃亏。
 *
 * 防刷：
 * - 蜜罐字段（website 有值就是机器人）
 * - 邮箱 + 商品 30 天内只能评一次
 * - 提交太快（<2.5 秒）认为是脚本
 * - 路由层还有 IP 限流
 *
 * 审核：默认进「待审核」，后台点通过才显示；也可以在设置里开「自动通过」。
 */

export const REVIEW_STATUS = ['pending', 'approved', 'rejected'] as const
export type ReviewStatus = (typeof REVIEW_STATUS)[number]

const DAY = 24 * 60 * 60 * 1000

export interface Review {
  id: string
  productId: string
  productName: string
  productSlug: string
  name: string
  email: string
  rating: number
  title: string
  comment: string
  status: ReviewStatus
  verified: boolean
  reply: string
  createdAt: string
}

const toReview = (r: db.Row): Review => ({
  id: r.id as string,
  productId: r.product_id as string,
  productName: (r.product_name ?? '') as string,
  productSlug: (r.product_slug ?? '') as string,
  name: (r.user_name ?? '') as string,
  email: (r.user_email ?? '') as string,
  rating: Number(r.rating ?? 5),
  title: (r.title ?? '') as string,
  comment: (r.comment ?? '') as string,
  status: (r.status ?? 'pending') as ReviewStatus,
  verified: !!r.verified_purchase,
  reply: (r.admin_reply ?? '') as string,
  createdAt: r.created_at as string,
})

const SELECT = `SELECT r.*, p.name AS product_name, p.slug AS product_slug
  FROM reviews r LEFT JOIN products p ON p.id = r.product_id`

export interface ReviewInput {
  /** 商品 id 或 slug 都行（前台用 slug 更方便） */
  product: string
  name: string
  email: string
  rating: number
  title?: string
  comment: string
  /** 蜜罐 + 提交耗时，用于挡机器人 */
  website?: string
  elapsedMs?: number
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/** 顾客提交评价 */
export async function createReview(input: ReviewInput) {
  const s = getSettings()

  // 蜜罐：真人看不到这个字段
  if (str(input.website, 200)) throw new HttpError(400, 'Submission blocked.')
  if (Number(input.elapsedMs) > 0 && Number(input.elapsedMs) < 2500) {
    throw new HttpError(400, 'Please take a moment to write your review, then submit again.')
  }

  const product = await db.get<{ id: string; name: string; status: string }>(
    'SELECT id, name, status FROM products WHERE id = ? OR slug = ?', input.product, input.product)
  if (!product || product.status !== 'active') throw new HttpError(404, 'Product not found.')

  const name = requiredStr(input.name, 'Name', 80).trim()
  const email = requiredStr(input.email, 'Email', 200).trim()
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Please enter a valid email address.')
  const rating = Math.min(5, Math.max(1, int(input.rating, 'Rating', 5)))
  const comment = requiredStr(input.comment, 'Review', 4000).trim()
  if (comment.length < 10) throw new HttpError(400, 'Please write at least 10 characters.')

  // 同一邮箱同一商品 30 天内只能评一次
  const recent = await db.get<{ id: string }>(
    `SELECT id FROM reviews WHERE product_id = ? AND lower(user_email) = lower(?) AND created_at > ?`,
    product.id, email, new Date(Date.now() - 30 * DAY).toISOString(),
  )
  if (recent) throw new HttpError(409, 'You have already reviewed this product. Thank you!')

  // 买过才显示「已验证购买」标记
  const bought = (await db.get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM order_items oi
     JOIN orders o ON o.id = oi.order_id
     WHERE oi.product_id = ? AND lower(o.user_email) = lower(?)
       AND o.status NOT IN ('cancelled', 'refunded')`,
    product.id, email,
  ))?.n ?? 0

  const now = nowIso()
  const id = newId()
  const status: ReviewStatus = s.reviewAutoApprove ? 'approved' : 'pending'
  await db.run(
    `INSERT INTO reviews (id, product_id, user_name, user_email, rating, title, comment, images, status,
       helpful_count, verified_purchase, admin_reply, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, '[]', ?, 0, ?, '', ?, ?)`,
    id, product.id, name, email, rating, str(input.title, 200) ?? '', comment, status, bought > 0 ? 1 : 0, now, now,
  )

  return { id, status }
}

/** 某个商品已通过的评价 */
export async function reviewsForProduct(productId: string, limit = 50): Promise<Review[]> {
  const rows = await db.all(
    `${SELECT} WHERE r.product_id = ? AND r.status = 'approved' ORDER BY r.created_at DESC LIMIT ?`, productId, limit)
  return rows.map(toReview)
}

/** 评分汇总：结构化数据里的 AggregateRating 用它 */
export async function ratingFor(productId: string) {
  const row = await db.get<{ count: number; avg: number | null }>(
    `SELECT COUNT(*) AS count, AVG(rating) AS avg FROM reviews WHERE product_id = ? AND status = 'approved'`,
    productId,
  )
  const count = row?.count ?? 0
  const average = count ? Math.round((row?.avg ?? 0) * 10) / 10 : 0
  return { count, average }
}

export async function listReviews(query: { status?: string; productId?: string; search?: string; page?: number; limit?: number }) {
  const { limit, offset } = pageParams(
    { page: String(query.page ?? 1), limit: String(query.limit ?? 20) },
    20,
  )
  const where: string[] = []
  const params: db.Param[] = []
  if (query.status && query.status !== 'all') {
    where.push('r.status = ?')
    params.push(query.status)
  }
  if (query.productId) {
    where.push('r.product_id = ?')
    params.push(query.productId)
  }
  if (query.search) {
    const like = `%${query.search.replace(/[%_]/g, '')}%`
    where.push('(r.user_name LIKE ? OR r.user_email LIKE ? OR r.comment LIKE ? OR p.name LIKE ?)')
    params.push(like, like, like, like)
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const total = (await db.get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM reviews r LEFT JOIN products p ON p.id = r.product_id ${whereSql}`, ...params))?.n ?? 0
  const items = (await db.all(`${SELECT} ${whereSql} ORDER BY r.created_at DESC LIMIT ? OFFSET ?`, ...params, limit, offset))
    .map(toReview)
  return { items, total, counts: await reviewCounts() }
}

export async function reviewCounts() {
  const rows = await db.all<{ status: string; n: number }>('SELECT status, COUNT(*) AS n FROM reviews GROUP BY status')
  const counts: Record<string, number> = { all: 0, pending: 0, approved: 0, rejected: 0 }
  for (const r of rows) {
    counts[r.status] = r.n
    counts.all += r.n
  }
  return counts
}

export async function updateReview(id: string, body: Record<string, unknown>) {
  const row = await db.get('SELECT id FROM reviews WHERE id = ?', id)
  if (!row) throw new HttpError(404, '评价不存在')
  const patch: Record<string, db.Param> = {}
  if ('status' in body) patch.status = oneOf(body.status, REVIEW_STATUS, 'pending')
  if ('reply' in body) patch.admin_reply = str(body.reply, 2000) ?? ''
  if (!Object.keys(patch).length) throw new HttpError(400, '没有要更新的内容')
  await db.run(
    `UPDATE reviews SET ${Object.keys(patch).map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`,
    ...Object.values(patch), nowIso(), id,
  )
  return toReview((await db.get(`${SELECT} WHERE r.id = ?`, id))!)
}

export async function deleteReview(id: string) {
  const result = await db.run('DELETE FROM reviews WHERE id = ?', id)
  if (result.meta.changes === 0) throw new HttpError(404, '评价不存在')
}
