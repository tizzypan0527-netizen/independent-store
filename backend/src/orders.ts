import * as db from './db'
import { getSettings } from './settings'
import { HttpError } from './http'
import { newId, nowIso, pageParams } from './lib/util'
import { requiredStr, str } from './lib/validate'
import { sendMail } from './mailer'
import { releaseCoupon, redeemCoupon, validateCoupon } from './coupons'
import { shippingSummary, totalsFor } from './shipping'

// 阶段 5：订单与客户
// 关键安全点：价格、库存、运费全部在服务端按数据库重新计算，
// 前端传上来的单价一律不采信（否则任何人改一下 localStorage 就能一元买走）。

export const ORDER_STATUS = ['pending', 'paid', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded'] as const
export type OrderStatus = (typeof ORDER_STATUS)[number]

export const PAYMENT_STATUS = ['unpaid', 'paid', 'refunded', 'failed'] as const
export type PaymentStatus = (typeof PAYMENT_STATUS)[number]

export const PAYMENT_METHODS = ['bank_transfer', 'cod', 'stripe', 'paypal'] as const
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]

const STATUS_LABEL: Record<OrderStatus, string> = {
  pending: '待处理',
  paid: '已付款',
  processing: '备货中',
  shipped: '已发货',
  delivered: '已送达',
  cancelled: '已取消',
  refunded: '已退款',
}

/** 已经占用过库存的状态：取消或退款时要还回去 */
const STOCK_HOLDING: OrderStatus[] = ['pending', 'paid', 'processing', 'shipped', 'delivered']

const MAX_LINES = 50
const MAX_QTY_PER_LINE = 99

// ───────── 金额与运费 ─────────

export function shippingFeeFor(subtotal: number) {
  const s = getSettings()
  const flat = Math.max(0, Number(s.shippingFlatRate) || 0)
  const freeOver = Number(s.freeShippingOver) || 0
  if (freeOver > 0 && subtotal >= freeOver) return 0
  return Math.round(flat * 100) / 100
}

/** 结账页展示用：把运费与税规则也告诉前端，避免前端自己算 */
export function checkoutConfig() {
  const s = getSettings()
  return {
    enabled: s.checkoutEnabled,
    currency: s.currency,
    shippingFlatRate: Math.max(0, Number(s.shippingFlatRate) || 0),
    freeShippingOver: Number(s.freeShippingOver) || 0,
    shipping: shippingSummary(),
    tax: { enabled: !!s.taxEnabled, label: s.taxLabel, included: !!s.taxIncluded, rate: Number(s.taxRate) || 0 },
    paymentMethods: [
      ...(s.paymentStripe && s.stripeSecretKey ? [{ id: 'stripe', label: 'Credit / debit card', description: 'Secure payment by card. You will be redirected to Stripe to pay.' }] : []),
      ...(s.paymentPaypal && s.paypalClientId && s.paypalClientSecret ? [{ id: 'paypal', label: 'PayPal', description: 'Pay with your PayPal balance or a linked card.' }] : []),
      ...(s.paymentBankTransfer ? [{ id: 'bank_transfer', label: 'Bank transfer', description: 'We email you the account details and ship once payment clears.' }] : []),
      ...(s.paymentCod ? [{ id: 'cod', label: 'Cash on delivery', description: 'Pay the courier when your parcel arrives.' }] : []),
    ],
    bankTransferNote: s.bankTransferNote,
  }
}

const money = (value: number) => Math.round(value * 100) / 100

// ───────── 下单 ─────────

export interface CheckoutLine {
  slug: string
  qty: number
  /** 有规格的商品必须指定变体 */
  variantId?: string | null
}

export interface CheckoutInput {
  email: string
  name: string
  phone?: string
  company?: string
  address1: string
  address2?: string
  city: string
  state?: string
  postalCode: string
  country: string
  note?: string
  paymentMethod: string
  /** 折扣码（只传码，抵扣金额由服务端算） */
  couponCode?: string
  items: CheckoutLine[]
  sourceUrl?: string
  referrer?: string
  ip?: string
  userAgent?: string
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

function normalizeLines(raw: unknown): CheckoutLine[] {
  if (!Array.isArray(raw) || !raw.length) throw new HttpError(400, 'Your cart is empty.')
  if (raw.length > MAX_LINES) throw new HttpError(400, 'Too many different items in one order.')
  const seen = new Map<string, CheckoutLine>()
  for (const entry of raw) {
    const item = entry as { slug?: unknown; qty?: unknown; variantId?: unknown }
    const slug = str(item?.slug, 200)?.trim()
    if (!slug) continue
    const variantId = str(item?.variantId, 64) ?? null
    const qty = Math.max(1, Math.min(MAX_QTY_PER_LINE, Math.trunc(Number(item?.qty) || 1)))
    const key = variantId ? `${slug}::${variantId}` : slug
    const previous = seen.get(key)
    seen.set(key, { slug, variantId, qty: Math.min(MAX_QTY_PER_LINE, (previous?.qty ?? 0) + qty) })
  }
  if (!seen.size) throw new HttpError(400, 'Your cart is empty.')
  return [...seen.values()]
}

interface PricedLine extends CheckoutLine {
  productId: string
  name: string
  sku: string
  image: string
  unitPrice: number
  total: number
  stock: number
  variantTitle: string
}

/** 按数据库里的商品重新算价、查库存（有变体时用变体的价格和库存） */
async function priceLines(lines: CheckoutLine[], opts: { skipStockCheck?: boolean } = {}): Promise<PricedLine[]> {
  const priced: PricedLine[] = []
  for (const line of lines) {
    const row = await db.get<{
      id: string; name: string; sku: string | null; price: number; stock: number;
      images: string; status: string; sales_mode: string; hide_price: number; moq: number | null; has_variants: number;
    }>('SELECT id,name,sku,price,stock,images,status,sales_mode,hide_price,moq,has_variants FROM products WHERE slug = ?', line.slug)

    if (!row || row.status !== 'active') throw new HttpError(400, `An item in your cart is no longer available (${line.slug}).`)
    if (row.sales_mode === 'inquiry') throw new HttpError(400, `${row.name} is available by quote only. Please send an inquiry instead.`)
    if (row.hide_price) throw new HttpError(400, `${row.name} is priced on request and cannot be ordered online.`)

    let unitPrice = money(row.price)
    let stock = row.stock
    let variantTitle = ''
    let variantId: string | null = null

    if (row.has_variants) {
      if (!line.variantId) throw new HttpError(400, `Please choose an option for ${row.name}.`)
      const variant = await db.get<{
        id: string; option1: string; option2: string; option3: string; price: number | null; stock: number;
      }>('SELECT id,option1,option2,option3,price,stock FROM product_variants WHERE id = ? AND product_id = ?',
        line.variantId, row.id)
      if (!variant) throw new HttpError(400, `${row.name}: the selected option is no longer available. Please pick again.`)
      variantId = variant.id
      variantTitle = [variant.option1, variant.option2, variant.option3].filter(Boolean).join(' / ')
      if (variant.price !== null) unitPrice = money(variant.price)
      stock = variant.stock
    }

    if (!opts.skipStockCheck && stock < line.qty) {
      const label = variantTitle ? `${row.name} (${variantTitle})` : row.name
      throw new HttpError(409, `Only ${Math.max(stock, 0)} left of ${label}. Please adjust the quantity.`)
    }

    let images: { url?: string }[] = []
    try { images = JSON.parse(row.images || '[]') as { url?: string }[] } catch { images = [] }

    priced.push({
      ...line, variantId, variantTitle,
      productId: row.id, name: row.name, sku: row.sku ?? '',
      image: images[0]?.url ?? '', unitPrice, total: money(unitPrice * line.qty), stock,
    })
  }
  return priced
}

/** 订单号：前缀 + 日期 + 4 位序号 */
async function nextOrderNumber(): Promise<string> {
  const prefix = (getSettings().storeName || 'Shop').replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase() || 'OD'
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, '')
  const like = `${prefix}-${day}-%`
  const last = await db.get<{ order_number: string }>(
    'SELECT order_number FROM orders WHERE order_number LIKE ? ORDER BY order_number DESC LIMIT 1', like)
  const seq = last ? (Number(last.order_number.split('-').pop()) || 0) + 1 : 1
  return `${prefix}-${day}-${String(seq).padStart(4, '0')}`
}

/** 按邮箱维护客户档案 */
async function upsertCustomer(email: string, name: string, phone: string, company: string, total: number): Promise<string> {
  const now = nowIso()
  const existing = await db.get<{ id: string; orders_count: number; total_spent: number }>(
    'SELECT id, orders_count, total_spent FROM customers WHERE email = ?', email)
  if (existing) {
    await db.run(
      `UPDATE customers SET name = COALESCE(NULLIF(?,''), name), phone = COALESCE(NULLIF(?,''), phone),
        company = COALESCE(NULLIF(?,''), company), orders_count = orders_count + 1,
        total_spent = ?, last_order_at = ?, updated_at = ? WHERE id = ?`,
      name, phone, company, money(existing.total_spent + total), now, now, existing.id,
    )
    return existing.id
  }
  const id = newId()
  await db.run(
    `INSERT INTO customers (id, email, name, phone, company, orders_count, total_spent, first_order_at, last_order_at, note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, '', ?, ?)`,
    id, email, name, phone, company, money(total), now, now, now, now,
  )
  return id
}

async function recordEvent(orderId: string, type: string, message: string, by = 'system'): Promise<void> {
  await db.run('INSERT INTO order_tracking (id, order_id, status, location, note, created_by, created_at) VALUES (?, ?, ?, NULL, ?, ?, ?)',
    newId(), orderId, type, message.slice(0, 500), by, nowIso())
}

export async function createOrder(input: CheckoutInput) {
  const s = getSettings()
  if (!s.checkoutEnabled) throw new HttpError(400, 'Checkout is currently closed.')

  const email = requiredStr(input.email, 'Email', 200).trim()
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Please enter a valid email address.')
  const name = requiredStr(input.name, 'Full name', 120).trim()
  const address1 = requiredStr(input.address1, 'Address', 300).trim()
  const city = requiredStr(input.city, 'City', 120).trim()
  const postalCode = requiredStr(input.postalCode, 'Postal code', 40).trim()
  const country = requiredStr(input.country, 'Country', 80).trim()
  const phone = str(input.phone, 60)?.trim() ?? ''
  const company = str(input.company, 120)?.trim() ?? ''

  const method = String(input.paymentMethod ?? '')
  if (!(PAYMENT_METHODS as readonly string[]).includes(method)) throw new HttpError(400, 'Please choose a payment method.')
  if (method === 'bank_transfer' && !s.paymentBankTransfer) throw new HttpError(400, 'Bank transfer is not available.')
  if (method === 'cod' && !s.paymentCod) throw new HttpError(400, 'Cash on delivery is not available.')
  if (method === 'stripe' && !s.paymentStripe) throw new HttpError(400, 'Card payment is not available.')
  if (method === 'paypal' && !s.paymentPaypal) throw new HttpError(400, 'PayPal is not available.')

  const lines = normalizeLines(input.items)
  const priced = await priceLines(lines)
  const subtotal = money(priced.reduce((sum, line) => sum + line.total, 0))
  const couponCheck = input.couponCode ? await validateCoupon(input.couponCode, subtotal) : null
  const discount = couponCheck?.discount ?? 0
  const netSubtotal = money(subtotal - discount)
  const itemCount = priced.reduce((n, line) => n + line.qty, 0)
  const totals = totalsFor(netSubtotal, country, itemCount)
  const shippingFee = totals.shippingFee
  const total = totals.total

  const orderId = newId()
  const orderNumber = await nextOrderNumber()
  const token = newId()
  const now = nowIso()
  const customerId = await upsertCustomer(email, name, phone, company, total)

  await db.tx(async (q) => {
    q.run(
      `INSERT INTO orders (
        id, order_number, user_email, user_name, user_phone, status, payment_status, payment_method,
        subtotal, discount_amount, coupon_id, coupon_code, shipping_fee, total, currency,
        shipping_name, shipping_address_line1, shipping_address_line2, shipping_city, shipping_state,
        shipping_country, shipping_postal_code, note, customer_id, company, source_url, referrer,
        view_token, ip, user_agent, tax_amount, tax_rate, tax_label, shipping_zone, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'pending', 'unpaid', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      orderId, orderNumber, email, name, phone, method,
      subtotal, discount, couponCheck?.coupon.id ?? null, couponCheck?.code ?? null, shippingFee, total,
      (s.currency || 'USD').toUpperCase(),
      name, address1, str(input.address2, 300) ?? '', city, str(input.state, 120) ?? '',
      country, postalCode, str(input.note, 1000) ?? '', customerId, company,
      str(input.sourceUrl, 500) ?? '', str(input.referrer, 500) ?? '',
      token, str(input.ip, 60) ?? '', str(input.userAgent, 300) ?? '',
      totals.taxAmount, totals.taxRate, totals.taxLabel, totals.zoneName, now, now,
    )
    for (const line of priced) {
      q.run(
        `INSERT INTO order_items (id, order_id, product_id, product_name, product_slug, product_image, sku,
           variant_id, variant_title, quantity, unit_price, total_price, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        newId(), orderId, line.productId, line.name, line.slug, line.image, line.sku,
        line.variantId ?? null, line.variantTitle || null, line.qty, line.unitPrice, line.total, now,
      )
      if (line.variantId) {
        q.run('UPDATE product_variants SET stock = MAX(stock - ?, 0), updated_at = ? WHERE id = ?', line.qty, now, line.variantId)
      }
      q.run('UPDATE products SET stock = MAX(stock - ?, 0), updated_at = ? WHERE id = ?', line.qty, now, line.productId)
    }
    if (couponCheck) await redeemCoupon(couponCheck.coupon.id)
  })
  await recordEvent(orderId, 'created', `订单创建，共 ${priced.length} 件商品`, 'customer')
  if (couponCheck) {
    await recordEvent(orderId, 'discount', `使用折扣码 ${couponCheck.code}，抵扣 ${discount}`, 'customer')
  }

  const order = await getOrder(orderId)
  if (!order) throw new HttpError(500, '订单创建失败')
  void sendOrderEmails(order).catch((err) => console.error('[order] email failed:', err))
  return { order, token }
}

// ───────── 查询 ─────────

export interface OrderRow {
  id: string
  number: string
  email: string
  name: string
  phone: string
  company: string
  status: OrderStatus
  paymentStatus: PaymentStatus
  paymentMethod: string
  subtotal: number
  shippingFee: number
  discount: number
  couponCode: string
  total: number
  currency: string
  shipping: {
    name: string
    address1: string
    address2: string
    city: string
    state: string
    country: string
    postalCode: string
  }
  note: string
  adminNote: string
  trackingNumber: string
  trackingUrl: string
  customerId: string | null
  createdAt: string
  paidAt: string | null
  shippedAt: string | null
  taxAmount: number
  taxRate: number
  taxLabel: string
  shippingZone: string
  refundedAmount: number
}

interface RawOrder {
  id: string
  order_number: string
  user_email: string
  user_name: string
  user_phone: string | null
  company: string | null
  status: string
  payment_status: string
  payment_method: string | null
  subtotal: number
  shipping_fee: number
  discount_amount: number
  total: number
  currency: string
  shipping_name: string | null
  shipping_address_line1: string
  shipping_address_line2: string | null
  shipping_city: string
  shipping_state: string | null
  shipping_country: string
  shipping_postal_code: string
  note: string | null
  admin_note: string | null
  tracking_number: string | null
  tracking_url: string | null
  customer_id: string | null
  coupon_id: string | null
  coupon_code: string | null
  created_at: string
  paid_at: string | null
  shipped_at: string | null
  tax_amount: number | null
  tax_rate: number | null
  tax_label: string | null
  shipping_zone: string | null
  refunded_amount: number | null
}

const toOrder = (r: RawOrder): OrderRow => ({
  id: r.id,
  number: r.order_number,
  email: r.user_email,
  name: r.user_name,
  phone: r.user_phone ?? '',
  company: r.company ?? '',
  status: r.status as OrderStatus,
  paymentStatus: r.payment_status as PaymentStatus,
  paymentMethod: r.payment_method ?? '',
  subtotal: r.subtotal,
  shippingFee: r.shipping_fee,
  discount: r.discount_amount,
  couponCode: r.coupon_code ?? '',
  total: r.total,
  currency: r.currency,
  shipping: {
    name: r.shipping_name || r.user_name,
    address1: r.shipping_address_line1,
    address2: r.shipping_address_line2 ?? '',
    city: r.shipping_city,
    state: r.shipping_state ?? '',
    country: r.shipping_country,
    postalCode: r.shipping_postal_code,
  },
  note: r.note ?? '',
  adminNote: r.admin_note ?? '',
  trackingNumber: r.tracking_number ?? '',
  trackingUrl: r.tracking_url ?? '',
  customerId: r.customer_id,
  createdAt: r.created_at,
  paidAt: r.paid_at,
  shippedAt: r.shipped_at,
  taxAmount: r.tax_amount ?? 0,
  taxRate: r.tax_rate ?? 0,
  taxLabel: r.tax_label ?? '',
  shippingZone: r.shipping_zone ?? '',
  refundedAmount: r.refunded_amount ?? 0,
})

export async function getOrder(id: string) {
  const row = await db.get<RawOrder>('SELECT * FROM orders WHERE id = ?', id)
  if (!row) return null
  const items = (await db.all<{
    id: string; product_id: string | null; product_name: string; product_slug: string | null; product_image: string | null;
    sku: string | null; variant_id: string | null; variant_title: string | null;
    quantity: number; unit_price: number; total_price: number
  }>('SELECT * FROM order_items WHERE order_id = ? ORDER BY created_at', id)).map((item) => ({
    id: item.id,
    productId: item.product_id,
    name: item.product_name,
    slug: item.product_slug ?? '',
    image: item.product_image ?? '',
    sku: item.sku ?? '',
    variantId: item.variant_id,
    variantTitle: item.variant_title ?? '',
    qty: item.quantity,
    unitPrice: item.unit_price,
    total: item.total_price,
  }))
  const timeline = (await db.all<{ id: string; status: string; note: string | null; created_by: string | null; created_at: string }>(
    'SELECT id, status, note, created_by, created_at FROM order_tracking WHERE order_id = ? ORDER BY created_at', id))
    .map((event) => ({
      id: event.id,
      type: event.status,
      message: event.note ?? '',
      by: event.created_by ?? 'system',
      at: event.created_at,
    }))
  return {
    ...toOrder(row),
    items,
    shipments: await listShipments(id),
    timeline,
    statusLabel: STATUS_LABEL[(row.status as OrderStatus)] ?? row.status,
  }
}

/** 顾客查单：必须同时知道订单号和一个随机 token（或邮箱），防止被人遍历 */
export async function getOrderForCustomer(number: string, secret: string) {
  const row = await db.get<{ id: string; view_token: string | null; user_email: string }>(
    'SELECT id, view_token, user_email FROM orders WHERE order_number = ?', number)
  if (!row) return null
  const given = secret.trim().toLowerCase()
  if (!given) return null
  if (given === (row.view_token ?? '').toLowerCase() || given === row.user_email.toLowerCase()) {
    return getOrder(row.id)
  }
  return null
}

export interface OrderQuery {
  status?: string
  paymentStatus?: string
  search?: string
  from?: string
  to?: string
  limit: number
  offset: number
}

export async function listOrders(q: OrderQuery) {
  const where: string[] = []
  const params: db.Param[] = []
  if (q.status && (ORDER_STATUS as readonly string[]).includes(q.status)) { where.push('status = ?'); params.push(q.status) }
  if (q.paymentStatus && (PAYMENT_STATUS as readonly string[]).includes(q.paymentStatus)) {
    where.push('payment_status = ?'); params.push(q.paymentStatus)
  }
  if (q.search) {
    where.push('(order_number LIKE ? OR user_email LIKE ? OR user_name LIKE ?)')
    const like = `%${q.search.replace(/[%_]/g, '')}%`
    params.push(like, like, like)
  }
  if (q.from) { where.push('created_at >= ?'); params.push(`${q.from}T00:00:00.000Z`) }
  if (q.to) { where.push('created_at <= ?'); params.push(`${q.to}T23:59:59.999Z`) }
  const sql = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const total = (await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM orders ${sql}`, ...params))?.n ?? 0
  const rows = await db.all<RawOrder>(`SELECT * FROM orders ${sql} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    ...params, q.limit, q.offset)
  const items = await Promise.all(rows.map(async (row) => {
    const count = await db.get<{ n: number; q: number }>(
      'SELECT COUNT(*) AS n, COALESCE(SUM(quantity),0) AS q FROM order_items WHERE order_id = ?', row.id)
    return { ...toOrder(row), lineCount: count?.n ?? 0, itemCount: count?.q ?? 0, statusLabel: STATUS_LABEL[(row.status as OrderStatus)] ?? row.status }
  }))
  return { items, total }
}

export async function orderCounts() {
  const rows = await db.all<{ status: string; n: number }>('SELECT status, COUNT(*) AS n FROM orders GROUP BY status')
  const counts: Record<string, number> = { all: 0 }
  for (const status of ORDER_STATUS) counts[status] = 0
  for (const row of rows) {
    counts[row.status] = row.n
    counts.all += row.n
  }
  counts.unpaid = (await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM orders WHERE payment_status = 'unpaid' AND status NOT IN ('cancelled','refunded')"))?.n ?? 0
  counts.toShip = (await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM orders WHERE status IN ('paid','processing')"))?.n ?? 0
  return counts
}

/** 仪表盘用：营业额只算已付款且没退款的 */
export async function orderStats() {
  const paidFilter = "status IN ('paid','processing','shipped','delivered')"
  const sum = async (extra = '') => (await db.get<{ n: number; total: number }>(
    `SELECT COUNT(*) AS n, COALESCE(SUM(total),0) AS total FROM orders WHERE ${paidFilter} ${extra}`))!
  const today = new Date().toISOString().slice(0, 10)
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString()
  const monthAgo = new Date(Date.now() - 30 * 86400000).toISOString()
  return {
    allTime: await sum(),
    today: await sum(`AND created_at >= '${today}T00:00:00.000Z'`),
    last7: await sum(`AND created_at >= '${weekAgo}'`),
    last30: await sum(`AND created_at >= '${monthAgo}'`),
    currency: (getSettings().currency || 'USD').toUpperCase(),
    counts: await orderCounts(),
  }
}

// ───────── 后台操作 ─────────

const restoreStock = async (orderId: string) => {
  const items = await db.all<{ product_id: string | null; variant_id: string | null; quantity: number }>(
    'SELECT product_id, variant_id, quantity FROM order_items WHERE order_id = ?', orderId)
  const now = nowIso()
  for (const item of items) {
    if (!item.product_id) continue
    await db.run('UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?', item.quantity, now, item.product_id)
    if (item.variant_id) {
      await db.run('UPDATE product_variants SET stock = stock + ?, updated_at = ? WHERE id = ?', item.quantity, now, item.variant_id)
    }
  }
}

export async function updateOrder(id: string, body: Record<string, unknown>, by = 'admin') {
  const current = await db.get<RawOrder>('SELECT * FROM orders WHERE id = ?', id)
  if (!current) throw new HttpError(404, '订单不存在')

  const patch: Record<string, db.Param> = {}
  const nextStatus = str(body.status, 30)
  if (nextStatus && nextStatus !== current.status) {
    if (!(ORDER_STATUS as readonly string[]).includes(nextStatus)) throw new HttpError(400, '订单状态不合法')
    if (current.status === 'cancelled' && nextStatus !== 'refunded') {
      throw new HttpError(400, '已取消的订单不能改回其他状态')
    }
    patch.status = nextStatus
    if (nextStatus === 'paid') { patch.payment_status = 'paid'; patch.paid_at = nowIso() }
    if (nextStatus === 'shipped') patch.shipped_at = nowIso()
    if (nextStatus === 'cancelled') patch.cancelled_at = nowIso()
    if (nextStatus === 'refunded') patch.payment_status = 'refunded'
    if (nextStatus === 'cancelled' && (STOCK_HOLDING as string[]).includes(current.status)) {
      await restoreStock(id)
      if (current.coupon_id) await releaseCoupon(current.coupon_id)
    }
  }

  const paymentStatus = str(body.paymentStatus, 30)
  if (paymentStatus && paymentStatus !== current.payment_status) {
    if (!(PAYMENT_STATUS as readonly string[]).includes(paymentStatus)) throw new HttpError(400, '付款状态不合法')
    patch.payment_status = paymentStatus
    if (paymentStatus === 'paid') patch.paid_at = current.paid_at ?? nowIso()
  }

  for (const [field, column, max] of [
    ['trackingNumber', 'tracking_number', 120],
    ['trackingUrl', 'tracking_url', 500],
    ['adminNote', 'admin_note', 2000],
  ] as const) {
    if (field in body) patch[column] = str(body[field], max) ?? ''
  }

  if (!Object.keys(patch).length) return getOrder(id)
  patch.updated_at = nowIso()
  const keys = Object.keys(patch)
  await db.run(`UPDATE orders SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...keys.map((k) => patch[k]), id)

  if (patch.status && patch.status !== current.status) {
    await recordEvent(id, String(patch.status), `状态从「${STATUS_LABEL[current.status as OrderStatus]}」改为「${STATUS_LABEL[patch.status as OrderStatus]}」`, by)
  }
  if (paymentStatus && paymentStatus !== current.payment_status) {
    await recordEvent(id, 'payment', `付款状态改为 ${paymentStatus}`, by)
  }
  return getOrder(id)
}

/** 在线支付回调的统一入口（Stripe / PayPal 都走这里）。幂等：重复回调不会重复记账。 */
export async function markOrderPaid(reference: string, transactionId: string, provider: PaymentMethod): Promise<boolean> {
  const row = await db.get<RawOrder>('SELECT * FROM orders WHERE id = ? OR order_number = ?', reference, reference)
  if (!row) return false
  if (row.payment_status === 'paid') return false
  if (row.status === 'cancelled' || row.status === 'refunded') {
    await recordEvent(
      row.id, 'payment_ignored',
      `收到 ${provider} 的付款回调，但订单已${row.status === 'cancelled' ? '取消' : '退款'}，需要人工核对退款`,
      'payment',
    )
    return false
  }
  const now = nowIso()
  await db.tx(async (q) => {
    q.run(
      `UPDATE orders SET payment_status = 'paid',
        status = CASE WHEN status = 'pending' THEN 'paid' ELSE status END,
        paid_at = ?, payment_transaction_id = ?, payment_method = ?, updated_at = ? WHERE id = ?`,
      now, transactionId.slice(0, 200), provider, now, row.id,
    )
  })
  await recordEvent(row.id, 'paid', `在线支付成功（${provider}），交易号 ${transactionId.slice(0, 60)}`, 'payment')
  if (row.customer_id) await recalcCustomer(row.customer_id)
  return true
}

export async function deleteOrder(id: string) {
  const current = await db.get<RawOrder>('SELECT * FROM orders WHERE id = ?', id)
  if (!current) throw new HttpError(404, '订单不存在')
  if ((STOCK_HOLDING as string[]).includes(current.status)) {
    await restoreStock(id)
    if (current.coupon_id) await releaseCoupon(current.coupon_id)
  }
  await db.tx(async (q) => {
    q.run('DELETE FROM order_items WHERE order_id = ?', id)
    q.run('DELETE FROM order_tracking WHERE order_id = ?', id)
    q.run('DELETE FROM order_shipments WHERE order_id = ?', id)
    q.run('DELETE FROM orders WHERE id = ?', id)
  })
  const customer = await db.get<{ id: string }>('SELECT id FROM customers WHERE email = ?', current.user_email)
  if (customer) await recalcCustomer(customer.id)
  return { ok: true }
}

async function recalcCustomer(customerId: string): Promise<void> {
  const stats = await db.get<{ n: number; total: number; first: string | null; last: string | null }>(
    `SELECT COUNT(*) AS n, COALESCE(SUM(total),0) AS total, MIN(created_at) AS first, MAX(created_at) AS last
     FROM orders WHERE customer_id = ? AND status IN ('paid','processing','shipped','delivered')`, customerId)
  await db.run(
    'UPDATE customers SET orders_count = ?, total_spent = ?, first_order_at = ?, last_order_at = ?, updated_at = ? WHERE id = ?',
    stats?.n ?? 0, money(stats?.total ?? 0), stats?.first ?? null, stats?.last ?? null, nowIso(), customerId,
  )
}

// ───────── 客户 ─────────

export async function listCustomers(q: { search?: string; limit: number; offset: number }) {
  const where: string[] = []
  const params: db.Param[] = []
  if (q.search) {
    where.push('(email LIKE ? OR name LIKE ? OR company LIKE ?)')
    const like = `%${q.search.replace(/[%_]/g, '')}%`
    params.push(like, like, like)
  }
  const sql = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const total = (await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM customers ${sql}`, ...params))?.n ?? 0
  const items = (await db.all<{
    id: string; email: string; name: string; phone: string; company: string;
    orders_count: number; total_spent: number; first_order_at: string | null; last_order_at: string | null; created_at: string
  }>(`SELECT * FROM customers ${sql} ORDER BY COALESCE(last_order_at, created_at) DESC LIMIT ? OFFSET ?`,
    ...params, q.limit, q.offset))
    .map((row) => ({
      id: row.id, email: row.email, name: row.name, phone: row.phone, company: row.company,
      ordersCount: row.orders_count, totalSpent: row.total_spent,
      firstOrderAt: row.first_order_at, lastOrderAt: row.last_order_at, createdAt: row.created_at,
    }))
  return { items, total }
}

export async function getCustomer(id: string) {
  const row = await db.get<{
    id: string; email: string; name: string; phone: string; company: string; note: string;
    orders_count: number; total_spent: number; first_order_at: string | null; last_order_at: string | null; created_at: string
  }>('SELECT * FROM customers WHERE id = ?', id)
  if (!row) return null
  const orders = (await db.all<RawOrder>('SELECT * FROM orders WHERE customer_id = ? ORDER BY created_at DESC LIMIT 50', id))
    .map((order) => ({ ...toOrder(order), statusLabel: STATUS_LABEL[(order.status as OrderStatus)] ?? order.status }))
  return {
    id: row.id, email: row.email, name: row.name, phone: row.phone,
    company: row.company, note: row.note,
    ordersCount: row.orders_count, totalSpent: row.total_spent,
    firstOrderAt: row.first_order_at, lastOrderAt: row.last_order_at,
    createdAt: row.created_at, orders,
  }
}

export async function updateCustomer(id: string, body: Record<string, unknown>) {
  const patch: Record<string, db.Param> = {}
  if ('note' in body) patch.note = str(body.note, 2000) ?? ''
  if ('name' in body) patch.name = str(body.name, 120) ?? ''
  if ('phone' in body) patch.phone = str(body.phone, 60) ?? ''
  if (!Object.keys(patch).length) return getCustomer(id)
  patch.updated_at = nowIso()
  const keys = Object.keys(patch)
  const result = await db.run(`UPDATE customers SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`,
    ...keys.map((k) => patch[k]), id)
  if (result.meta.changes === 0) throw new HttpError(404, '客户不存在')
  return getCustomer(id)
}

// ───────── 邮件 ─────────

function orderLines(order: Awaited<ReturnType<typeof getOrder>>) {
  return (order?.items ?? []).map((item) => `· ${item.name} × ${item.qty} — ${item.unitPrice.toFixed(2)}`).join('\n')
}

export async function sendOrderEmails(order: NonNullable<Awaited<ReturnType<typeof getOrder>>>) {
  const s = getSettings()
  const currency = order.currency
  const lines = [
    `Order ${order.number}`,
    '',
    orderLines(order),
    '',
    `Subtotal: ${order.subtotal.toFixed(2)} ${currency}`,
    `Shipping: ${order.shippingFee.toFixed(2)} ${currency}`,
    `Total: ${order.total.toFixed(2)} ${currency}`,
    '',
    `Ship to:`,
    order.shipping.name,
    order.shipping.address1,
    order.shipping.address2,
    `${order.shipping.city} ${order.shipping.state} ${order.shipping.postalCode}`,
    order.shipping.country,
    '',
  ].filter((line) => line !== '' || true).join('\n')

  const paymentText = order.paymentMethod === 'bank_transfer'
    ? `Payment: bank transfer\n${s.bankTransferNote}\n${s.bankDetails}`
    : 'Payment: cash on delivery'

  const results = await Promise.all([
    sendMail({
      to: order.email,
      subject: `Order ${order.number} confirmed — ${s.storeName}`,
      text: `Thanks for your order!\n\n${lines}\n${paymentText}\n\nWe'll email you again when it ships.`,
      template: 'order_confirmation',
    }),
    (async () => {
      const notify = (s.orderNotifyEmail || s.alertTo || s.contactEmail || '').trim()
      if (!notify) return { status: 'skipped' as const, message: '没有配置新订单通知邮箱' }
      return sendMail({
        to: notify,
        subject: `New order ${order.number} — ${order.total.toFixed(2)} ${currency}`,
        text: `New order from ${order.name} <${order.email}>\n\n${lines}\n\n${paymentText}`,
        template: 'order_alert',
      })
    })(),
  ])
  return results
}

// ───────── 导出 ─────────

const csvCell = (value: unknown) => {
  const text = String(value ?? '')
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text
  return `"${safe.replace(/"/g, '""')}"`
}

export async function ordersCsv(q: OrderQuery) {
  const { items } = await listOrders({ ...q, limit: 5000, offset: 0 })
  const header = ['订单号', '日期', '状态', '付款状态', '付款方式', '客户', '邮箱', '电话', '公司',
    '地址1', '地址2', '城市', '省/州', '国家', '邮编', '商品数', '小计', '运费', '合计', '币种', '物流单号', '备注']
  const rows = items.map((order) => [
    order.number, order.createdAt.slice(0, 19).replace('T', ' '), order.statusLabel, order.paymentStatus,
    order.paymentMethod, order.name, order.email, order.phone, order.company,
    order.shipping.address1, order.shipping.address2, order.shipping.city, order.shipping.state,
    order.shipping.country, order.shipping.postalCode, order.itemCount,
    order.subtotal.toFixed(2), order.shippingFee.toFixed(2), order.total.toFixed(2), order.currency,
    order.trackingNumber, order.note,
  ])
  return `﻿${[header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`
}

export function parseOrderQuery(query: Record<string, unknown>): OrderQuery {
  const { limit, offset } = pageParams(query as Record<string, never>, 20)
  return {
    status: typeof query.status === 'string' && query.status !== 'all' ? query.status : undefined,
    paymentStatus: typeof query.paymentStatus === 'string' && query.paymentStatus !== 'all' ? query.paymentStatus : undefined,
    search: typeof query.search === 'string' ? query.search.slice(0, 100) : undefined,
    from: typeof query.from === 'string' ? query.from.slice(0, 10) : undefined,
    to: typeof query.to === 'string' ? query.to.slice(0, 10) : undefined,
    limit,
    offset,
  }
}

export { STATUS_LABEL as ORDER_STATUS_LABEL }
export const ORDER_STATUS_OPTIONS = ORDER_STATUS.map((status) => ({ id: status, label: STATUS_LABEL[status] }))

// ───────── 多次发货 ─────────

export interface ShipmentRow {
  id: string
  carrier: string
  trackingNumber: string
  trackingUrl: string
  note: string
  shippedAt: string
}

const toShipment = (r: db.Row): ShipmentRow => ({
  id: r.id as string,
  carrier: (r.carrier ?? '') as string,
  trackingNumber: (r.tracking_number ?? '') as string,
  trackingUrl: (r.tracking_url ?? '') as string,
  note: (r.note ?? '') as string,
  shippedAt: (r.shipped_at ?? '') as string,
})

export async function listShipments(orderId: string): Promise<ShipmentRow[]> {
  return (await db.all('SELECT * FROM order_shipments WHERE order_id = ? ORDER BY shipped_at', orderId)).map(toShipment)
}

/** 加一条发货记录：一个订单可以分多次、多个包裹发出去 */
export async function addShipment(orderId: string, body: Record<string, unknown>, by = 'admin'): Promise<ShipmentRow> {
  if (!(await db.get('SELECT 1 FROM orders WHERE id = ?', orderId))) throw new HttpError(404, '订单不存在')
  const trackingNumber = str(body.trackingNumber, 120) ?? ''
  const carrier = str(body.carrier, 80) ?? ''
  if (!trackingNumber && !carrier) throw new HttpError(400, '至少填写承运商或运单号')
  const id = newId()
  const now = nowIso()
  await db.run(
    `INSERT INTO order_shipments (id, order_id, carrier, tracking_number, tracking_url, note, shipped_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    id, orderId, carrier, trackingNumber, str(body.trackingUrl, 500) ?? '', str(body.note, 500) ?? '', now, now,
  )
  const count = (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM order_shipments WHERE order_id = ?', orderId))!.n
  const current = (await db.get<{ status: string }>('SELECT status FROM orders WHERE id = ?', orderId))!
  const canShip = ['paid', 'processing'].includes(current.status)
  await db.run(
    `UPDATE orders SET tracking_number = COALESCE(NULLIF(?, ''), tracking_number),
       tracking_url = COALESCE(NULLIF(?, ''), tracking_url),
       status = CASE WHEN ? = 1 AND ? = 1 THEN 'shipped' ELSE status END,
       shipped_at = CASE WHEN ? = 1 AND ? = 1 THEN ? ELSE shipped_at END,
       updated_at = ? WHERE id = ?`,
    trackingNumber, str(body.trackingUrl, 500) ?? '', count, canShip ? 1 : 0, count, canShip ? 1 : 0, now, now, orderId,
  )
  await recordEvent(orderId, 'shipment', `发货：${carrier || '未填承运商'} ${trackingNumber}`.trim(), by)
  return toShipment((await db.get('SELECT * FROM order_shipments WHERE id = ?', id))!)
}

export async function deleteShipment(id: string): Promise<void> {
  const row = await db.get<{ order_id: string }>('SELECT order_id FROM order_shipments WHERE id = ?', id)
  if (!row) throw new HttpError(404, '发货记录不存在')
  await db.run('DELETE FROM order_shipments WHERE id = ?', id)
}

// ───────── 退款 ─────────

export async function recordRefund(
  orderId: string,
  amount: number,
  options: { by?: string; restock?: boolean; note?: string; via?: string } = {},
) {
  const order = await getOrder(orderId)
  if (!order) throw new HttpError(404, '订单不存在')
  const already = order.refundedAmount || 0
  const remaining = Math.max(0, Math.round((order.total - already) * 100) / 100)
  if (remaining <= 0) throw new HttpError(400, '这笔订单已经全额退款')
  const value = Math.min(Math.max(0.01, Math.round(amount * 100) / 100), remaining)
  const totalRefunded = Math.round((already + value) * 100) / 100
  const full = totalRefunded >= order.total - 0.005
  const now = nowIso()

  await db.tx(async (q) => {
    q.run(
      `UPDATE orders SET refunded_amount = ?, payment_status = ?, status = ?,
         updated_at = ? WHERE id = ?`,
      totalRefunded, full ? 'refunded' : order.paymentStatus, full ? 'refunded' : order.status, now, orderId,
    )
  })
  if (options.restock) await restoreStock(orderId)
  await recordEvent(
    orderId, 'refund',
    `退款 ${value.toFixed(2)} ${order.currency}${options.via ? `（${options.via}）` : ''}${options.note ? `：${options.note}` : ''}${options.restock ? '，库存已归还' : ''}`,
    options.by ?? 'admin',
  )

  return { refundedAmount: totalRefunded, refundedNow: value, full }
}

/** 结账报价：只算钱，不建单 */
export async function quoteCheckout(input: { items: CheckoutLine[]; country: string; couponCode?: string }) {
  const s = getSettings()
  if (!s.checkoutEnabled) return { enabled: false as const }
  const lines = normalizeLines(input.items)
  const priced = await priceLines(lines, { skipStockCheck: true })
  const subtotal = money(priced.reduce((sum, line) => sum + line.total, 0))

  let discount = 0
  let couponCode = ''
  let couponError = ''
  if (input.couponCode) {
    try {
      const check = await validateCoupon(input.couponCode, subtotal)
      discount = check.discount
      couponCode = check.code
    } catch (error) {
      couponError = error instanceof Error ? error.message : 'This discount code cannot be used.'
    }
  }

  const netSubtotal = money(subtotal - discount)
  const itemCount = priced.reduce((n, line) => n + line.qty, 0)
  const totals = totalsFor(netSubtotal, input.country, itemCount)

  return {
    enabled: true as const,
    currency: (s.currency || 'USD').toUpperCase(),
    ...totals,
    subtotal,
    netSubtotal,
    discount,
    couponCode,
    couponError,
    itemCount,
  }
}
