import * as db from './db'
import { HttpError } from './http'
import { newId, nowIso } from './lib/util'
import { bool, oneOf, str } from './lib/validate'

// 阶段 7：折扣码
// 安全要点：
// 1. 折扣金额一律服务端按数据库里的券算，前端只传「码」，绝不传「优惠多少钱」。
// 2. 核销用带条件的 UPDATE（used_count < max_uses），两个人同时用最后一张券不会超发。
// 3. 管理端报错用中文，前台报错用英文（都是顾客能看到的）。

export const COUPON_TYPES = ['percentage', 'fixed_amount'] as const
export type CouponType = (typeof COUPON_TYPES)[number]

const money = (value: number) => Math.round(value * 100) / 100
const CODE_RE = /^[A-Z0-9_-]{2,40}$/

export function couponOut(r: db.Row) {
  return {
    id: r.id as string,
    code: r.code as string,
    type: r.type as CouponType,
    value: r.value as number,
    minOrderAmount: (r.min_order_amount as number | null) ?? null,
    maxDiscountAmount: (r.max_discount_amount as number | null) ?? null,
    maxUses: (r.max_uses as number | null) ?? null,
    usedCount: r.used_count as number,
    validFrom: r.valid_from as string,
    validUntil: r.valid_until as string,
    active: r.active === 1,
    description: r.description ?? '',
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
  }
}

export type Coupon = ReturnType<typeof couponOut>

/** 时间边界：允许 `2026-12-31`（当天有效到 23:59:59 UTC）或完整 ISO 时间 */
function parseBound(raw: string, isEnd: boolean): number | null {
  const value = raw.trim()
  if (!value) return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return Date.parse(`${value}T${isEnd ? '23:59:59.999' : '00:00:00.000'}Z`)
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? ms : null
}

export interface CouponQuery {
  search?: string
  status?: string
  limit: number
  offset: number
}

function whereFor(q: Pick<CouponQuery, 'search' | 'status'>) {
  const where: string[] = []
  const params: db.Param[] = []
  const now = Date.now()
  if (q.status === 'active') {
    where.push('active = 1 AND valid_until >= ?')
    params.push(new Date(now).toISOString())
  } else if (q.status === 'scheduled') {
    where.push('active = 1 AND valid_from > ?')
    params.push(new Date(now).toISOString())
  } else if (q.status === 'expired') {
    where.push('valid_until < ?')
    params.push(new Date(now).toISOString())
  } else if (q.status === 'inactive') {
    where.push('active = 0')
  }
  if (q.search) {
    const like = `%${q.search.replace(/[%_]/g, '')}%`
    where.push('(code LIKE ? OR description LIKE ?)')
    params.push(like, like)
  }
  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', params }
}

export async function listCoupons(q: CouponQuery) {
  const w = whereFor(q)
  const total = (await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM coupons ${w.sql}`, ...w.params))?.n ?? 0
  const items = (await db.all(`SELECT * FROM coupons ${w.sql} ORDER BY created_at DESC LIMIT ? OFFSET ?`, ...w.params, q.limit, q.offset)).map(couponOut)
  return { items, total, counts: await couponCounts() }
}

export async function couponCounts() {
  const now = new Date().toISOString()
  // 注意：别名不能用 all / active 这类 SQL 关键字
  const row = await db.get<{ total_count: number; active_count: number; scheduled_count: number; expired_count: number; inactive_count: number }>(
    `SELECT COUNT(*) AS total_count,
      SUM(CASE WHEN active = 1 AND valid_from <= ? AND valid_until >= ? THEN 1 ELSE 0 END) AS active_count,
      SUM(CASE WHEN active = 1 AND valid_from > ? THEN 1 ELSE 0 END) AS scheduled_count,
      SUM(CASE WHEN valid_until < ? THEN 1 ELSE 0 END) AS expired_count,
      SUM(CASE WHEN active = 0 THEN 1 ELSE 0 END) AS inactive_count
     FROM coupons`, now, now, now, now)
  return {
    all: row?.total_count ?? 0,
    active: row?.active_count ?? 0,
    scheduled: row?.scheduled_count ?? 0,
    expired: row?.expired_count ?? 0,
    inactive: row?.inactive_count ?? 0,
  }
}

export async function getCoupon(id: string) {
  const r = await db.get('SELECT * FROM coupons WHERE id = ?', id)
  return r ? couponOut(r) : null
}

function nullableNumber(value: unknown, label: string): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  if (!Number.isFinite(n)) throw new HttpError(400, `${label}必须是数字`)
  return n
}

export async function saveCoupon(input: Record<string, unknown>, id?: string) {
  const current = id ? await getCoupon(id) : null
  if (id && !current) throw new HttpError(404, '折扣码不存在')

  const code = (str(input.code, 40) ?? '').trim().toUpperCase()
  if (!code) throw new HttpError(400, '请填写折扣码')
  if (!CODE_RE.test(code)) throw new HttpError(400, '折扣码只能用字母、数字、下划线和短横线，2–40 位')

  const type = oneOf(input.type, COUPON_TYPES, current?.type ?? 'percentage')
  const rawValue = Number(input.value)
  if (!Number.isFinite(rawValue) || rawValue <= 0) throw new HttpError(400, '折扣值必须大于 0')
  if (type === 'percentage' && rawValue > 100) throw new HttpError(400, '百分比折扣不能超过 100')
  const value = money(rawValue)

  const minOrderAmount = nullableNumber(input.minOrderAmount, '最低订单金额')
  if (minOrderAmount !== null && minOrderAmount < 0) throw new HttpError(400, '最低订单金额不能为负')
  const maxDiscountAmount = nullableNumber(input.maxDiscountAmount, '最多抵扣')
  if (maxDiscountAmount !== null && maxDiscountAmount < 0) throw new HttpError(400, '最多抵扣不能为负')
  if (type === 'fixed_amount' && maxDiscountAmount !== null && maxDiscountAmount < value) {
    throw new HttpError(400, '固定金额券的「最多抵扣」不能小于折扣值')
  }
  const maxUsesRaw = nullableNumber(input.maxUses, '可用次数')
  const maxUses = maxUsesRaw === null ? null : Math.max(0, Math.trunc(maxUsesRaw)) || null

  const validFrom = (str(input.validFrom, 40) ?? '').trim() || nowIso()
  const validUntil = (str(input.validUntil, 40) ?? '').trim()
  if (!validUntil) throw new HttpError(400, '请填写结束时间')
  const fromMs = parseBound(validFrom, false)
  const untilMs = parseBound(validUntil, true)
  if (fromMs === null) throw new HttpError(400, '开始时间格式不对')
  if (untilMs === null) throw new HttpError(400, '结束时间格式不对')
  if (untilMs <= fromMs) throw new HttpError(400, '结束时间必须晚于开始时间')

  const clash = await db.get<{ id: string }>('SELECT id FROM coupons WHERE code = ?', code)
  if (clash && clash.id !== id) throw new HttpError(409, '这个折扣码已经存在了')

  const now = nowIso()
  const description = str(input.description, 300) ?? ''
  const active = input.active === undefined ? (current?.active ?? true) : bool(input.active)

  if (current) {
    await db.run(
      `UPDATE coupons SET code = ?, type = ?, value = ?, min_order_amount = ?, max_discount_amount = ?, max_uses = ?,
        valid_from = ?, valid_until = ?, active = ?, description = ?, updated_at = ? WHERE id = ?`,
      code, type, value, minOrderAmount, maxDiscountAmount, maxUses,
      new Date(fromMs).toISOString(), new Date(untilMs).toISOString(), active ? 1 : 0, description, now, current.id,
    )
    return getCoupon(current.id)
  }
  const newCouponId = newId()
  await db.run(
    `INSERT INTO coupons (id, code, type, value, min_order_amount, max_discount_amount, max_uses, used_count,
      valid_from, valid_until, active, description, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`,
    newCouponId, code, type, value, minOrderAmount, maxDiscountAmount, maxUses,
    new Date(fromMs).toISOString(), new Date(untilMs).toISOString(), active ? 1 : 0, description, now, now,
  )
  return getCoupon(newCouponId)
}

export async function deleteCoupon(id: string) {
  if (!(await getCoupon(id))) throw new HttpError(404, '折扣码不存在')
  await db.run('DELETE FROM coupons WHERE id = ?', id)
}

/** 按券面规则算抵扣金额（不含校验） */
function amountFor(coupon: Coupon, subtotal: number) {
  let discount =
    coupon.type === 'percentage' ? (subtotal * Math.min(coupon.value, 100)) / 100 : coupon.value
  if (coupon.maxDiscountAmount !== null && coupon.maxDiscountAmount > 0) {
    discount = Math.min(discount, coupon.maxDiscountAmount)
  }
  // 抵扣不能超过商品小计，也不能为负
  return money(Math.max(0, Math.min(discount, subtotal)))
}

export interface CouponCheck {
  coupon: Coupon
  code: string
  discount: number
}

/**
 * 前台校验折扣码。错误信息会直接显示给海外买家，所以用英文。
 * @param rawCode 顾客输入的码
 * @param subtotal 商品小计（已按数据库价格算好）
 */
export async function validateCoupon(rawCode: string, subtotal: number): Promise<CouponCheck> {
  const code = (rawCode || '').trim().toUpperCase()
  if (!code) throw new HttpError(400, 'Please enter a discount code.')
  if (!CODE_RE.test(code)) throw new HttpError(400, 'That discount code is not valid.')

  const row = await db.get('SELECT * FROM coupons WHERE code = ?', code)
  if (!row) throw new HttpError(400, 'That discount code is not valid.')
  const coupon = couponOut(row)
  if (!coupon.active) throw new HttpError(400, 'That discount code is no longer available.')

  const now = Date.now()
  const fromMs = parseBound(coupon.validFrom, false)
  const untilMs = parseBound(coupon.validUntil, true)
  if (fromMs !== null && now < fromMs) throw new HttpError(400, 'That discount code is not active yet.')
  if (untilMs !== null && now > untilMs) throw new HttpError(400, 'That discount code has expired.')

  if (coupon.maxUses !== null && coupon.usedCount >= coupon.maxUses) {
    throw new HttpError(400, 'That discount code has reached its usage limit.')
  }
  if (coupon.minOrderAmount !== null && coupon.minOrderAmount > 0 && subtotal < coupon.minOrderAmount) {
    throw new HttpError(400, `This code requires a minimum order of ${coupon.minOrderAmount}.`)
  }

  const discount = amountFor(coupon, subtotal)
  if (discount <= 0) throw new HttpError(400, 'That discount code cannot be applied to this order.')
  return { coupon, code: coupon.code, discount }
}

/**
 * 核销一次。必须在下单事务里调用：
 * 条件 UPDATE 保证「最后一张」不会被两个人同时用掉，没抢到就抛错回滚整单。
 */
export async function redeemCoupon(couponId: string): Promise<void> {
  const result = await db.run(
    'UPDATE coupons SET used_count = used_count + 1, updated_at = ? WHERE id = ? AND (max_uses IS NULL OR used_count < max_uses)',
    nowIso(), couponId,
  )
  if (!result.meta.changes) throw new HttpError(409, 'That discount code was just used up. Please try another one.')
}

/** 订单取消/删除时把券还回去 */
export async function releaseCoupon(couponId: string): Promise<void> {
  await db.run('UPDATE coupons SET used_count = MAX(used_count - 1, 0), updated_at = ? WHERE id = ?', nowIso(), couponId)
}

/** 数据看板用：近 N 天各折扣码带来的订单与优惠金额 */
export async function couponPerformance(days = 30) {
  const since = new Date(Date.now() - days * 86400000).toISOString()
  return (await db.all<{ code: string; orders: number; discount: number; revenue: number }>(
    `SELECT coupon_code AS code, COUNT(*) AS orders, SUM(discount_amount) AS discount, SUM(total) AS revenue
     FROM orders
     WHERE coupon_code IS NOT NULL AND coupon_code != '' AND created_at >= ?
       AND status NOT IN ('cancelled', 'refunded')
     GROUP BY coupon_code ORDER BY orders DESC LIMIT 20`, since,
  )).map((r) => ({ code: r.code, orders: r.orders, discount: money(r.discount ?? 0), revenue: money(r.revenue ?? 0) }))
}
