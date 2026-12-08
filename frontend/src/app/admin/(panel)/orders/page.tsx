'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Download, RefreshCw, Search } from 'lucide-react'
import { adminApi } from '@/lib/admin-api'
import { dateTime, money } from '@/lib/format'
import type { Order, OrderCounts, OrderListResult, OrderStats } from '@/lib/types'
import { errorText, useToast } from '@/components/admin/fields'

// 订单列表：按状态分组查看、搜索、日期筛选、导出 CSV

const TABS: { id: string; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'pending', label: '待处理' },
  { id: 'paid', label: '已付款' },
  { id: 'processing', label: '备货中' },
  { id: 'shipped', label: '已发货' },
  { id: 'delivered', label: '已送达' },
  { id: 'cancelled', label: '已取消' },
  { id: 'refunded', label: '已退款' },
]

const PAYMENT_LABEL: Record<string, string> = {
  unpaid: '未付款',
  paid: '已付款',
  refunded: '已退款',
  failed: '付款失败',
}

export default function OrdersPage() {
  const [tab, setTab] = useState('all')
  const [paymentStatus, setPaymentStatus] = useState('')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<OrderListResult | null>(null)
  const [stats, setStats] = useState<OrderStats | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toast = useToast()

  const load = useCallback(() => {
    const params = new URLSearchParams({ status: tab, page: String(page), limit: '20' })
    if (query) params.set('search', query)
    if (paymentStatus) params.set('paymentStatus', paymentStatus)
    if (from) params.set('from', from)
    if (to) params.set('to', to)
    setBusy(true)
    Promise.all([
      adminApi.get<OrderListResult>(`/orders?${params}`),
      adminApi.get<OrderStats>('/orders/stats'),
    ])
      .then(([list, summary]) => {
        setData(list)
        setStats(summary)
      })
      .catch((e) => setError(errorText(e, '加载订单失败')))
      .finally(() => setBusy(false))
  }, [tab, query, page, paymentStatus, from, to])

  useEffect(load, [load])

  const onSearch = (event: FormEvent) => {
    event.preventDefault()
    setPage(1)
    setQuery(search.trim())
  }

  const counts: OrderCounts | null = data?.counts ?? null
  const exportParams = new URLSearchParams({ status: tab })
  if (query) exportParams.set('search', query)
  if (paymentStatus) exportParams.set('paymentStatus', paymentStatus)
  if (from) exportParams.set('from', from)
  if (to) exportParams.set('to', to)

  const items = data?.items ?? []
  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1
  const currency = stats?.currency ?? 'USD'

  return (
    <>
      <div className="a-page-head">
        <h1>订单</h1>
        <span className="a-sub-title">顾客下单、付款与发货在这里处理</span>
        <div className="a-actions">
          <button type="button" className="a-btn" onClick={() => load()} disabled={busy}>
            <RefreshCw size={15} aria-hidden="true" /> {busy ? '刷新中…' : '刷新'}
          </button>
          <a href={`/api/admin/orders/export?${exportParams.toString()}`} className="a-btn" download>
            <Download size={15} aria-hidden="true" /> 导出 CSV
          </a>
        </div>
      </div>

      {error && <p className="a-alert a-alert-error" role="alert" style={{ marginBottom: 12 }}>{error}</p>}
      {toast.node}

      {stats && (
        <div className="a-grid-4" style={{ marginBottom: 16 }}>
          {[
            { label: '今日成交', value: money(stats.today.total, currency, 'zh-CN'), hint: `${stats.today.n} 单` },
            { label: '近 7 天', value: money(stats.last7.total, currency, 'zh-CN'), hint: `${stats.last7.n} 单` },
            { label: '近 30 天', value: money(stats.last30.total, currency, 'zh-CN'), hint: `${stats.last30.n} 单` },
            { label: '待发货', value: String(counts?.toShip ?? 0), hint: `未付款 ${counts?.unpaid ?? 0} 单` },
          ].map((card) => (
            <div key={card.label} className="a-card" style={{ padding: 12 }}>
              <div className="a-stat-label">{card.label}</div>
              <div className="a-stat-value">{card.value}</div>
              <div className="a-hint" style={{ fontSize: 12 }}>{card.hint}</div>
            </div>
          ))}
        </div>
      )}

      <section className="a-card a-card-flush">
        <div className="a-tabs" role="tablist" aria-label="订单状态">
          {TABS.map((option) => (
            <button
              key={option.id}
              type="button"
              role="tab"
              className="a-tab"
              aria-selected={tab === option.id}
              onClick={() => { setTab(option.id); setPage(1) }}
            >
              {option.label}
              {counts ? ` (${(counts as unknown as Record<string, number>)[option.id] ?? 0})` : ''}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', padding: '12px 16px' }}>
          <form onSubmit={onSearch} style={{ display: 'flex', gap: 6, alignItems: 'flex-end' }}>
            <div>
              <label className="a-label" htmlFor="order-search">搜索订单号 / 邮箱 / 姓名</label>
              <input
                id="order-search"
                className="a-input"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="例如 AB-20250101-0001"
              />
            </div>
            <button type="submit" className="a-btn">
              <Search size={15} aria-hidden="true" /> 搜索
            </button>
          </form>
          <div>
            <label className="a-label" htmlFor="order-payment">付款状态</label>
            <select
              id="order-payment"
              className="a-select"
              value={paymentStatus}
              onChange={(e) => { setPaymentStatus(e.target.value); setPage(1) }}
            >
              <option value="">全部</option>
              <option value="unpaid">未付款</option>
              <option value="paid">已付款</option>
              <option value="refunded">已退款</option>
            </select>
          </div>
          <div>
            <label className="a-label" htmlFor="order-from">下单日期从</label>
            <input id="order-from" className="a-input" type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1) }} />
          </div>
          <div>
            <label className="a-label" htmlFor="order-to">到</label>
            <input id="order-to" className="a-input" type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1) }} />
          </div>
        </div>

        {!items.length ? (
          <p className="a-empty">
            {busy ? '加载中…' : tab === 'all' ? '还没有订单。顾客在前台结账后，订单会出现在这里。' : '这个状态下没有订单。'}
          </p>
        ) : (
          <div className="a-table-wrap">
            <table className="a-table">
              <caption className="sr-only">订单列表</caption>
              <thead>
                <tr>
                  <th scope="col">订单号</th>
                  <th scope="col">下单时间</th>
                  <th scope="col">客户</th>
                  <th scope="col">商品</th>
                  <th scope="col">状态</th>
                  <th scope="col">付款</th>
                  <th scope="col" style={{ textAlign: 'right' }}>合计</th>
                </tr>
              </thead>
              <tbody>
                {items.map((order: Order) => (
                  <tr key={order.id}>
                    <td>
                      <Link href={`/admin/orders/${order.id}`}><strong>{order.number}</strong></Link>
                    </td>
                    <td className="a-hint">{dateTime(order.createdAt)}</td>
                    <td>
                      {order.name}
                      <div className="a-hint" style={{ fontSize: 12 }}>{order.email}</div>
                    </td>
                    <td>{order.itemCount ?? 0} 件</td>
                    <td>
                      <span className={`a-badge${order.status === 'cancelled' || order.status === 'refunded' ? ' a-badge-danger' : order.status === 'pending' ? ' a-badge-warn' : ''}`}>
                        {order.statusLabel}
                      </span>
                    </td>
                    <td>
                      <span className={`a-badge${order.paymentStatus === 'paid' ? ' a-badge-success' : order.paymentStatus === 'unpaid' ? ' a-badge-warn' : ''}`}>
                        {PAYMENT_LABEL[order.paymentStatus] ?? order.paymentStatus}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right', fontWeight: 600 }}>
                      {money(order.total, order.currency, 'zh-CN')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {pages > 1 && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: 12 }}>
            <button type="button" className="a-btn" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>上一页</button>
            <span className="a-hint">第 {page} / {pages} 页，共 {data?.total ?? 0} 单</span>
            <button type="button" className="a-btn" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>下一页</button>
          </div>
        )}
      </section>
    </>
  )
}
