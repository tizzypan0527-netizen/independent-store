'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { adminApi } from '@/lib/admin-api'
import { dateTime, money } from '@/lib/format'
import type { OrderStats } from '@/lib/types'

interface Dashboard {
  products: Record<'all' | 'draft' | 'active' | 'archived', number>
  categories: number
  pages: number
  media: number
  lowStock: { id: string; name: string; stock: number }[]
  missing: { metaDescription: number; images: number; faq: number }
  recent: { id: string; name: string; status: string; updated_at: string }[]
  inquiries: Record<string, number>
  recentInquiries: { id: string; name: string; company: string | null; product_name: string | null; status: string; created_at: string }[]
  orders: OrderStats
  recentOrders: { id: string; number: string; name: string; email: string; status: string; total: number; currency: string; createdAt: string }[]
}

const STATUS: Record<string, [string, string]> = {
  active: ['已上架', 'a-badge-success'],
  draft: ['草稿', ''],
  archived: ['已归档', 'a-badge-warn'],
}

export default function DashboardPage() {
  const [data, setData] = useState<Dashboard | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    adminApi.get<Dashboard>('/dashboard').then(setData).catch((e: Error) => setError(e.message))
  }, [])

  if (error) return <p className="a-alert a-alert-error" role="alert">{error}</p>
  if (!data) return <p className="a-hint" role="status">加载中…</p>

  const todos = [
    (data.orders?.counts.toShip ?? 0) > 0 && `${data.orders.counts.toShip} 个订单待发货`,
    (data.orders?.counts.unpaid ?? 0) > 0 && `${data.orders.counts.unpaid} 个订单还没收到付款`,
    data.missing.metaDescription > 0 && `${data.missing.metaDescription} 个已上架商品缺少 Meta 描述`,
    data.missing.images > 0 && `${data.missing.images} 个已上架商品没有图片`,
    data.missing.faq > 0 && `${data.missing.faq} 个已上架商品没有 FAQ（影响 AI 引用）`,
    data.lowStock.length > 0 && `${data.lowStock.length} 个商品库存不足 5 件`,
    (data.inquiries.new ?? 0) > 0 && `${data.inquiries.new} 条新询盘待跟进`,
  ].filter(Boolean) as string[]

  const revenue = data.orders
  const currency = revenue?.currency ?? 'USD'

  return (
    <>
      <div className="a-page-head">
        <h1>概览</h1>
        <span className="a-sub-title">销售、订单与待办事项</span>
      </div>

      <div className="a-grid a-grid-4">
        <div className="a-card">
          <div className="a-stat-label">近 7 天成交</div>
          <div className="a-stat-value">{money(revenue?.last7.total ?? 0, currency, 'zh-CN')}</div>
          <div className="a-hint" style={{ fontSize: 12 }}>{revenue?.last7.n ?? 0} 单</div>
        </div>
        <div className="a-card">
          <div className="a-stat-label">今日成交</div>
          <div className="a-stat-value">{money(revenue?.today.total ?? 0, currency, 'zh-CN')}</div>
          <div className="a-hint" style={{ fontSize: 12 }}>{revenue?.today.n ?? 0} 单</div>
        </div>
        <div className="a-card">
          <div className="a-stat-label">待发货 / 未付款</div>
          <div className="a-stat-value">
            {revenue?.counts.toShip ?? 0} / {revenue?.counts.unpaid ?? 0}
          </div>
        </div>
        <div className="a-card">
          <div className="a-stat-label">已上架商品</div>
          <div className="a-stat-value">{data.products.active}</div>
        </div>
      </div>

      <div className="a-card" style={{ marginTop: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 8 }}>
          <h2 style={{ margin: 0, flex: 1 }}>最新订单</h2>
          <Link href="/admin/orders" className="a-name-link">查看全部</Link>
        </div>
        {data.recentOrders.length ? (
          <div className="a-table-wrap">
            <table className="a-table">
              <caption className="sr-only">最新订单</caption>
              <thead>
                <tr>
                  <th scope="col">订单号</th>
                  <th scope="col">客户</th>
                  <th scope="col">状态</th>
                  <th scope="col">时间</th>
                  <th scope="col" style={{ textAlign: 'right' }}>合计</th>
                </tr>
              </thead>
              <tbody>
                {data.recentOrders.map((order) => (
                  <tr key={order.id}>
                    <td><Link href={`/admin/orders/${order.id}`}>{order.number}</Link></td>
                    <td>{order.name}<div className="a-hint" style={{ fontSize: 12 }}>{order.email}</div></td>
                    <td><span className="a-badge">{order.status}</span></td>
                    <td className="a-hint">{dateTime(order.createdAt)}</td>
                    <td style={{ textAlign: 'right' }}>{money(order.total, order.currency, 'zh-CN')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="a-empty">还没有订单。顾客在前台结账后，订单会显示在这里。</p>
        )}
      </div>

      <div className="a-card" style={{ marginTop: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 8 }}>
          <h2 style={{ margin: 0, flex: 1 }}>最新询盘</h2>
          <Link href="/admin/inquiries" className="a-name-link">查看全部</Link>
        </div>
        {data.recentInquiries.length ? (
          <ul className="a-list">
            {data.recentInquiries.map((i) => (
              <li key={i.id}>
                <span style={{ flex: 1 }}>
                  {i.name}{i.company ? ` · ${i.company}` : ''}
                  {i.product_name && <span className="a-hint"> — {i.product_name}</span>}
                </span>
                {i.status === 'new' && <span className="a-badge a-badge-warn">新询盘</span>}
                <span className="a-hint">{dateTime(i.created_at)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="a-hint">还没有询盘。把商品的销售方式设为「只询盘」或「零售 + 询盘」，商品页就会显示询盘表单。</p>
        )}
      </div>

      <div className="a-two-col" style={{ marginTop: 16 }}>
        <div className="a-card">
          <h2>最近更新的商品</h2>
          {data.recent.length ? (
            <ul className="a-list">
              {data.recent.map((p) => {
                const [label, cls] = STATUS[p.status] ?? [p.status, '']
                return (
                  <li key={p.id}>
                    <span style={{ flex: 1 }}>{p.name}</span>
                    <span className={`a-badge ${cls}`}>{label}</span>
                    <span className="a-hint">{dateTime(p.updated_at)}</span>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="a-empty">还没有商品</p>
          )}
        </div>

        <div>
          <div className="a-card">
            <h2>待办</h2>
            {todos.length ? (
              <ul className="a-list">
                {todos.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            ) : (
              <p className="a-hint">暂时没有需要处理的事项。</p>
            )}
          </div>
          <div className="a-card">
            <h2>快速入口</h2>
            <ul className="a-list">
              <li><Link href="/admin/content/media">上传图片和视频</Link></li>
              <li><Link href="/admin/settings">填写店铺信息、首页文案和 Google 验证</Link></li>
              <li><a href="/" target="_blank" rel="noopener">查看前台店铺<span className="sr-only">（新标签页）</span></a></li>
            </ul>
          </div>
        </div>
      </div>
    </>
  )
}
