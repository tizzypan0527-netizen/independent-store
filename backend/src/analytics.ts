import * as db from './db'
import { couponPerformance } from './coupons'

// 阶段 6：经营数据
// 只读统计，全部按 UTC 日切分。口径：
//   收入 = 已付款及之后的状态（paid/processing/shipped/delivered）的订单总额，不含运费之外的费用
//   订单数 = 期间创建的所有订单（含未付款），用来算「付款率」
// 取消和退款的订单不计入收入，但仍在订单数里，这样付款率会如实反映流失。

const PAID_STATUSES = "('paid','processing','shipped','delivered')"
const money = (v: number) => Math.round((v ?? 0) * 100) / 100

const dayKey = (d: Date) => d.toISOString().slice(0, 10)

function range(days: number, offsetDays = 0) {
  const end = new Date(Date.now() - offsetDays * 86400000)
  const start = new Date(end.getTime() - (days - 1) * 86400000)
  // 从当天 00:00 UTC 起算，避免「今天」只统计了半天
  const startIso = `${dayKey(start)}T00:00:00.000Z`
  const endIso = `${dayKey(end)}T23:59:59.999Z`
  return { startIso, endIso, start: dayKey(start), end: dayKey(end) }
}

interface Totals {
  orders: number
  paidOrders: number
  revenue: number
  units: number
  discount: number
  newCustomers: number
}

async function totals(startIso: string, endIso: string): Promise<Totals> {
  const row = await db.get<{ orders: number; paid_orders: number; revenue: number; discount: number }>(
    `SELECT COUNT(*) AS orders,
       SUM(CASE WHEN status IN ${PAID_STATUSES} THEN 1 ELSE 0 END) AS paid_orders,
       COALESCE(SUM(CASE WHEN status IN ${PAID_STATUSES} THEN total ELSE 0 END), 0) AS revenue,
       COALESCE(SUM(CASE WHEN status IN ${PAID_STATUSES} THEN discount_amount ELSE 0 END), 0) AS discount
     FROM orders WHERE created_at BETWEEN ? AND ?`, startIso, endIso)
  const units = await db.get<{ units: number }>(
    `SELECT COALESCE(SUM(oi.quantity), 0) AS units
     FROM order_items oi JOIN orders o ON o.id = oi.order_id
     WHERE o.created_at BETWEEN ? AND ? AND o.status IN ${PAID_STATUSES}`, startIso, endIso)
  const customers = await db.get<{ n: number }>(
    'SELECT COUNT(*) AS n FROM customers WHERE created_at BETWEEN ? AND ?', startIso, endIso)
  return {
    orders: row?.orders ?? 0,
    paidOrders: row?.paid_orders ?? 0,
    revenue: money(row?.revenue ?? 0),
    units: units?.units ?? 0,
    discount: money(row?.discount ?? 0),
    newCustomers: customers?.n ?? 0,
  }
}

function delta(current: number, previous: number) {
  if (!previous) return current ? 100 : 0
  return Math.round(((current - previous) / previous) * 1000) / 10
}

async function dailySeries(start: string, end: string) {
  const rows = await db.all<{ day: string; orders: number; revenue: number; paid: number }>(
    `SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS orders,
       COALESCE(SUM(CASE WHEN status IN ${PAID_STATUSES} THEN total ELSE 0 END), 0) AS revenue,
       SUM(CASE WHEN status IN ${PAID_STATUSES} THEN 1 ELSE 0 END) AS paid
     FROM orders WHERE created_at BETWEEN ? AND ?
     GROUP BY day ORDER BY day`,
    `${start}T00:00:00.000Z`, `${end}T23:59:59.999Z`)
  const byDay = new Map(rows.map((r) => [r.day, r]))
  const out: { date: string; orders: number; paidOrders: number; revenue: number }[] = []
  const cursor = new Date(`${start}T00:00:00.000Z`)
  const last = new Date(`${end}T00:00:00.000Z`)
  // 补齐没有订单的日子，图表才不会被压缩
  for (let i = 0; i < 400 && cursor <= last; i += 1) {
    const key = dayKey(cursor)
    const row = byDay.get(key)
    out.push({
      date: key,
      orders: row?.orders ?? 0,
      paidOrders: row?.paid ?? 0,
      revenue: money(row?.revenue ?? 0),
    })
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  return out
}

async function topProducts(startIso: string, endIso: string, limit = 10) {
  return (await db.all<{ name: string; slug: string; units: number; revenue: number }>(
    `SELECT oi.product_name AS name, oi.product_slug AS slug,
       SUM(oi.quantity) AS units, SUM(oi.total_price) AS revenue
     FROM order_items oi JOIN orders o ON o.id = oi.order_id
     WHERE o.created_at BETWEEN ? AND ? AND o.status IN ${PAID_STATUSES}
     GROUP BY oi.product_slug ORDER BY units DESC LIMIT ?`, startIso, endIso, limit,
  )).map((r) => ({ name: r.name, slug: r.slug, units: r.units, revenue: money(r.revenue) }))
}

async function funnel(startIso: string, endIso: string) {
  const row = await db.get<Record<string, number>>(
    `SELECT COUNT(*) AS created,
       SUM(CASE WHEN status IN ${PAID_STATUSES} THEN 1 ELSE 0 END) AS paid,
       SUM(CASE WHEN status IN ('shipped','delivered') THEN 1 ELSE 0 END) AS shipped,
       SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) AS delivered,
       SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled,
       SUM(CASE WHEN status = 'pending' AND payment_status = 'unpaid' THEN 1 ELSE 0 END) AS awaitingPayment
     FROM orders WHERE created_at BETWEEN ? AND ?`, startIso, endIso)
  const created = row?.created ?? 0
  return {
    created,
    paid: row?.paid ?? 0,
    shipped: row?.shipped ?? 0,
    delivered: row?.delivered ?? 0,
    cancelled: row?.cancelled ?? 0,
    awaitingPayment: row?.awaitingPayment ?? 0,
    paidRate: created ? Math.round(((row?.paid ?? 0) / created) * 1000) / 10 : 0,
    fulfilledRate: created ? Math.round(((row?.shipped ?? 0) / created) * 1000) / 10 : 0,
  }
}

async function paymentBreakdown(startIso: string, endIso: string) {
  return (await db.all<{ method: string; orders: number; revenue: number }>(
    `SELECT COALESCE(NULLIF(payment_method, ''), 'unknown') AS method, COUNT(*) AS orders,
       COALESCE(SUM(total), 0) AS revenue
     FROM orders WHERE created_at BETWEEN ? AND ? AND status IN ${PAID_STATUSES}
     GROUP BY method ORDER BY revenue DESC`, startIso, endIso,
  )).map((r) => ({ method: r.method, orders: r.orders, revenue: money(r.revenue) }))
}

async function countryBreakdown(startIso: string, endIso: string, limit = 8) {
  return (await db.all<{ country: string; orders: number; revenue: number }>(
    `SELECT COALESCE(NULLIF(shipping_country, ''), 'Unknown') AS country, COUNT(*) AS orders,
       COALESCE(SUM(total), 0) AS revenue
     FROM orders WHERE created_at BETWEEN ? AND ? AND status IN ${PAID_STATUSES}
     GROUP BY country ORDER BY revenue DESC LIMIT ?`, startIso, endIso, limit,
  )).map((r) => ({ country: r.country, orders: r.orders, revenue: money(r.revenue) }))
}

/** 低库存提醒：后台首页和数据分析页都会用 */
export async function lowStock(threshold = 5, limit = 8) {
  return db.all<{ id: string; name: string; slug: string; stock: number }>(
    `SELECT id, name, slug, stock FROM products
     WHERE status = 'active' AND stock <= ? ORDER BY stock ASC, updated_at ASC LIMIT ?`, threshold, limit,
  )
}

export interface AnalyticsPeriod {
  days: number
  start: string
  end: string
}

/** 数据分析页一次拿全：带「与上一个周期对比」 */
export async function analyticsOverview(days = 30) {
  const safeDays = Math.min(365, Math.max(7, Math.trunc(days) || 30))
  const current = range(safeDays)
  const previous = range(safeDays, safeDays)
  const [cur, prev, series, topProds, funnelData, payments, countries, coupons] = await Promise.all([
    totals(current.startIso, current.endIso),
    totals(previous.startIso, previous.endIso),
    dailySeries(current.start, current.end),
    topProducts(current.startIso, current.endIso),
    funnel(current.startIso, current.endIso),
    paymentBreakdown(current.startIso, current.endIso),
    countryBreakdown(current.startIso, current.endIso),
    couponPerformance(safeDays),
  ])
  const lowStockItems = await lowStock()

  return {
    period: { days: safeDays, start: current.start, end: current.end } satisfies AnalyticsPeriod,
    kpi: {
      revenue: cur.revenue,
      revenueChange: delta(cur.revenue, prev.revenue),
      orders: cur.orders,
      ordersChange: delta(cur.orders, prev.orders),
      aov: cur.paidOrders ? money(cur.revenue / cur.paidOrders) : 0,
      aovChange: delta(
        cur.paidOrders ? cur.revenue / cur.paidOrders : 0,
        prev.paidOrders ? prev.revenue / prev.paidOrders : 0,
      ),
      units: cur.units,
      unitsChange: delta(cur.units, prev.units),
      discount: cur.discount,
      newCustomers: cur.newCustomers,
      newCustomersChange: delta(cur.newCustomers, prev.newCustomers),
      paidRate: cur.orders ? Math.round((cur.paidOrders / cur.orders) * 1000) / 10 : 0,
    },
    previous: { revenue: prev.revenue, orders: prev.orders },
    series,
    topProducts: topProds,
    funnel: funnelData,
    payments,
    countries,
    coupons,
    lowStock: lowStockItems,
    /** 有销量的天数和最好的那一天，用来一句话总结 */
    activeDays: series.filter((d) => d.orders > 0).length,
  }
}

/** 报表导出（CSV，Excel 直接打开；防公式注入） */
export async function salesCsv(days = 30): Promise<string> {
  const safeDays = Math.min(365, Math.max(7, Math.trunc(days) || 30))
  const r = range(safeDays)
  const cell = (value: unknown) => {
    let s = String(value ?? '')
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
    return `"${s.replace(/"/g, '""')}"`
  }
  const series = await dailySeries(r.start, r.end)
  const lines = series.map((d) => [d.date, d.orders, d.paidOrders, d.revenue.toFixed(2)].map(cell).join(','))
  return '﻿' + [['日期', '订单数', '已付款订单', '收入'].map(cell).join(','), ...lines].join('\r\n')
}
