'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { ArrowDownRight, ArrowUpRight, Download, Minus, RefreshCw } from 'lucide-react'
import { adminApi } from '@/lib/admin-api'
import { money } from '@/lib/format'
import type { AnalyticsOverview } from '@/lib/types'
import { errorText } from '@/components/admin/fields'

const PERIODS = [
  { days: 7, label: '近 7 天' },
  { days: 30, label: '近 30 天' },
  { days: 90, label: '近 90 天' },
]

const METHOD_LABEL: Record<string, string> = {
  stripe: '信用卡（Stripe）',
  paypal: 'PayPal',
  bank_transfer: '银行转账',
  cod: '货到付款',
  unknown: '未记录',
}

function Delta({ value, suffix = '%' }: { value: number; suffix?: string }) {
  if (!Number.isFinite(value) || value === 0) {
    return (
      <span className="a-delta is-flat">
        <Minus size={12} aria-hidden="true" /> 持平
      </span>
    )
  }
  const up = value > 0
  const Icon = up ? ArrowUpRight : ArrowDownRight
  return (
    <span className={`a-delta ${up ? 'is-up' : 'is-down'}`}>
      <Icon size={12} aria-hidden="true" />
      {up ? '+' : ''}{value}{suffix}
    </span>
  )
}

export default function AnalyticsPage() {
  const [days, setDays] = useState(30)
  const [data, setData] = useState<AnalyticsOverview | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [metric, setMetric] = useState<'revenue' | 'orders'>('revenue')

  const load = useCallback(() => {
    setBusy(true)
    setError('')
    adminApi.get<AnalyticsOverview>(`/analytics?days=${days}`)
      .then(setData)
      .catch((e) => setError(errorText(e, '加载经营数据失败')))
      .finally(() => setBusy(false))
  }, [days])

  useEffect(load, [load])

  const currency = 'USD'
  const series = data?.series ?? []
  const peak = Math.max(1, ...series.map((p) => (metric === 'revenue' ? p.revenue : p.orders)))
  const totalRevenue = series.reduce((sum, p) => sum + p.revenue, 0)
  const kpi = data?.kpi

  return (
    <>
      <div className="a-page-head">
        <h1>数据分析</h1>
        <span className="a-sub-title">销售额、转化和商品表现。口径说明：收入只算已付款及之后的状态，取消和退款不计入。</span>
      </div>

      <div className="a-toolbar">
        <div className="a-seg" role="group" aria-label="时间范围">
          {PERIODS.map((p) => (
            <button
              key={p.days}
              type="button"
              className={p.days === days ? 'is-active' : ''}
              aria-pressed={p.days === days}
              onClick={() => setDays(p.days)}
            >
              {p.label}
            </button>
          ))}
        </div>
        <button type="button" className="a-btn" onClick={load} disabled={busy}>
          <RefreshCw size={14} aria-hidden="true" /> {busy ? '刷新中…' : '刷新'}
        </button>
        <a className="a-btn" href={`/api/admin/analytics/export?days=${days}`} download>
          <Download size={14} aria-hidden="true" /> 导出 CSV
        </a>
      </div>

      {error && <p className="a-alert a-alert-error" role="alert" style={{ marginBottom: 12 }}>{error}</p>}

      {!data ? (
        <p className="a-empty">{busy ? '加载中…' : '暂无数据'}</p>
      ) : (
        <>
          <div className="a-grid a-grid-4" style={{ marginBottom: 16 }}>
            <div className="a-card a-kpi">
              <span className="a-kpi-label">销售额</span>
              <strong className="a-kpi-value">{money(kpi!.revenue, currency, 'zh-CN')}</strong>
              <Delta value={kpi!.revenueChange} />
            </div>
            <div className="a-card a-kpi">
              <span className="a-kpi-label">订单数</span>
              <strong className="a-kpi-value">{kpi!.orders}</strong>
              <Delta value={kpi!.ordersChange} />
            </div>
            <div className="a-card a-kpi">
              <span className="a-kpi-label">客单价</span>
              <strong className="a-kpi-value">{money(kpi!.aov, currency, 'zh-CN')}</strong>
              <Delta value={kpi!.aovChange} />
            </div>
            <div className="a-card a-kpi">
              <span className="a-kpi-label">付款率</span>
              <strong className="a-kpi-value">{kpi!.paidRate}%</strong>
              <span className="a-hint">{kpi!.orders} 单里 {data.funnel.paid} 单已付款</span>
            </div>
          </div>

          <section className="a-card" style={{ marginBottom: 16 }}>
            <div className="a-card-head">
              <h2>每日趋势</h2>
              <div className="a-seg" role="group" aria-label="指标">
                <button type="button" className={metric === 'revenue' ? 'is-active' : ''} aria-pressed={metric === 'revenue'} onClick={() => setMetric('revenue')}>销售额</button>
                <button type="button" className={metric === 'orders' ? 'is-active' : ''} aria-pressed={metric === 'orders'} onClick={() => setMetric('orders')}>订单数</button>
              </div>
            </div>
            {data.kpi.orders === 0 ? (
              <p className="a-empty">这段时间还没有订单。有人下单后，这里会显示每天的成交曲线。</p>
            ) : (
              <>
                <div className="a-chart" role="img" aria-label={`每日${metric === 'revenue' ? '销售额' : '订单数'}柱状图`}>
                  {series.map((point) => {
                    const value = metric === 'revenue' ? point.revenue : point.orders
                    const height = Math.round((value / peak) * 100)
                    return (
                      <div key={point.date} className="a-chart-col" title={`${point.date}：${metric === 'revenue' ? money(point.revenue, currency, 'zh-CN') : `${point.orders} 单`}`}>
                        <div className={`a-chart-bar${value === 0 ? ' is-zero' : ''}`} style={{ height: `${Math.max(value === 0 ? 2 : 6, height)}%` }} />
                      </div>
                    )
                  })}
                </div>
                <div className="a-chart-axis">
                  <span>{data.period.start}</span>
                  <span>{data.activeDays} 天有成交 · 合计 {money(totalRevenue, currency, 'zh-CN')}</span>
                  <span>{data.period.end}</span>
                </div>
              </>
            )}
          </section>

          <div className="a-grid a-grid-2" style={{ marginBottom: 16 }}>
            <section className="a-card">
              <div className="a-card-head"><h2>订单转化</h2></div>
              <ul className="a-funnel">
                {[
                  { label: '已下单', value: data.funnel.created },
                  { label: '已付款', value: data.funnel.paid },
                  { label: '已发货', value: data.funnel.shipped },
                  { label: '已送达', value: data.funnel.delivered },
                ].map((step) => (
                  <li key={step.label}>
                    <span className="a-funnel-label">{step.label}</span>
                    <span className="a-funnel-track">
                      <span className="a-funnel-fill" style={{ width: `${data.funnel.created ? Math.max(2, (step.value / data.funnel.created) * 100) : 0}%` }} />
                    </span>
                    <span className="a-funnel-value">{step.value}</span>
                  </li>
                ))}
              </ul>
              <p className="a-hint" style={{ marginTop: 10 }}>
                待付款 {data.funnel.awaitingPayment} 单 · 已取消 {data.funnel.cancelled} 单 · 发货率 {data.funnel.fulfilledRate}%
              </p>
            </section>

            <section className="a-card">
              <div className="a-card-head"><h2>付款方式</h2></div>
              {!data.payments.length ? (
                <p className="a-empty">这段时间还没有已付款订单。</p>
              ) : (
                <div className="a-table-wrap">
                  <table className="a-table">
                    <caption className="sr-only">付款方式分布</caption>
                    <thead><tr><th scope="col">方式</th><th scope="col">订单</th><th scope="col" style={{ textAlign: 'right' }}>金额</th></tr></thead>
                    <tbody>
                      {data.payments.map((row) => (
                        <tr key={row.method}>
                          <td>{METHOD_LABEL[row.method] ?? row.method}</td>
                          <td>{row.orders}</td>
                          <td style={{ textAlign: 'right' }}>{money(row.revenue, currency, 'zh-CN')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          <div className="a-grid a-grid-2" style={{ marginBottom: 16 }}>
            <section className="a-card a-card-flush">
              <div className="a-card-head" style={{ padding: '14px 16px 0' }}><h2>热销商品</h2></div>
              {!data.topProducts.length ? (
                <p className="a-empty">这段时间还没有销量。</p>
              ) : (
                <div className="a-table-wrap">
                  <table className="a-table">
                    <caption className="sr-only">商品销量排行</caption>
                    <thead><tr><th scope="col">商品</th><th scope="col">件数</th><th scope="col" style={{ textAlign: 'right' }}>销售额</th></tr></thead>
                    <tbody>
                      {data.topProducts.map((product) => (
                        <tr key={product.slug}>
                          <td><Link href={`/admin/products/${product.slug}`}>{product.name}</Link></td>
                          <td>{product.units}</td>
                          <td style={{ textAlign: 'right' }}>{money(product.revenue, currency, 'zh-CN')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="a-card a-card-flush">
              <div className="a-card-head" style={{ padding: '14px 16px 0' }}><h2>折扣码效果</h2></div>
              {!data.coupons.length ? (
                <p className="a-empty">这段时间没有用过折扣码。<Link href="/admin/discounts">去创建</Link></p>
              ) : (
                <div className="a-table-wrap">
                  <table className="a-table">
                    <caption className="sr-only">折扣码使用情况</caption>
                    <thead><tr><th scope="col">折扣码</th><th scope="col">订单</th><th scope="col" style={{ textAlign: 'right' }}>让利</th><th scope="col" style={{ textAlign: 'right' }}>成交额</th></tr></thead>
                    <tbody>
                      {data.coupons.map((row) => (
                        <tr key={row.code}>
                          <td><code>{row.code}</code></td>
                          <td>{row.orders}</td>
                          <td style={{ textAlign: 'right' }}>−{money(row.discount, currency, 'zh-CN')}</td>
                          <td style={{ textAlign: 'right' }}>{money(row.revenue, currency, 'zh-CN')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          <div className="a-grid a-grid-2">
            <section className="a-card a-card-flush">
              <div className="a-card-head" style={{ padding: '14px 16px 0' }}><h2>国家/地区</h2></div>
              {!data.countries.length ? (
                <p className="a-empty">还没有已付款订单。</p>
              ) : (
                <div className="a-table-wrap">
                  <table className="a-table">
                    <caption className="sr-only">各国家销售额</caption>
                    <thead><tr><th scope="col">国家</th><th scope="col">订单</th><th scope="col" style={{ textAlign: 'right' }}>金额</th></tr></thead>
                    <tbody>
                      {data.countries.map((row) => (
                        <tr key={row.country}>
                          <td>{row.country}</td>
                          <td>{row.orders}</td>
                          <td style={{ textAlign: 'right' }}>{money(row.revenue, currency, 'zh-CN')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="a-card a-card-flush">
              <div className="a-card-head" style={{ padding: '14px 16px 0' }}>
                <h2>库存预警</h2>
                <Link href="/admin/products" className="a-hint">管理商品</Link>
              </div>
              {!data.lowStock.length ? (
                <p className="a-empty">库存都还够。</p>
              ) : (
                <div className="a-table-wrap">
                  <table className="a-table">
                    <caption className="sr-only">低库存商品</caption>
                    <thead><tr><th scope="col">商品</th><th scope="col" style={{ textAlign: 'right' }}>剩余库存</th></tr></thead>
                    <tbody>
                      {data.lowStock.map((product) => (
                        <tr key={product.id}>
                          <td><Link href={`/admin/products/${product.slug}`}>{product.name}</Link></td>
                          <td style={{ textAlign: 'right' }}>
                            <span className={product.stock <= 0 ? 'a-badge a-badge-danger' : 'a-badge a-badge-warn'}>{product.stock}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          <p className="a-hint" style={{ marginTop: 16 }}>
            新增客户 {kpi!.newCustomers} 位 · 卖出 {kpi!.units} 件 · 让利 {money(kpi!.discount, currency, 'zh-CN')}。
            想看搜索流量和关键词，去 <Link href="/admin/seo">SEO 分析</Link>。
          </p>
        </>
      )}
    </>
  )
}
