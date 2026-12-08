'use client'

import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { Printer } from 'lucide-react'
import { adminApi } from '@/lib/admin-api'
import { money } from '@/lib/format'
import type { OrderDetail, Settings } from '@/lib/types'
import { errorText } from '@/components/admin/fields'

/**
 * 打印发票 / 装箱单
 *
 * 放在后台面板里（登录态由外壳统一处理），但页面上只保留纸张内容：
 * @media print 会把侧边栏、顶栏和按钮全部隐藏，直接打出来就是 A4 单据。
 * 装箱单模式不显示金额，适合随包裹寄出。
 */
export default function OrderPrintPage() {
  const params = useParams<{ id: string }>()
  const id = params?.id ?? ''
  const [order, setOrder] = useState<OrderDetail | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [mode, setMode] = useState<'invoice' | 'packing'>('invoice')
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!id) return
    try {
      const [o, s] = await Promise.all([adminApi.get<OrderDetail>(`/orders/${id}`), adminApi.get<Settings>('/settings')])
      setOrder(o)
      setSettings(s)
    } catch (e) {
      setError(errorText(e, '加载订单失败'))
    }
  }, [id])

  useEffect(() => { void load() }, [load])

  if (error) return <p className="a-alert a-alert-error" role="alert">{error}</p>
  if (!order || !settings) return <p className="a-hint" role="status">加载中…</p>

  const currency = order.currency
  const fmt = (value: number) => money(value, currency, 'en-US')

  return (
    <>
      <div className="a-page-head a-print-toolbar">
        <h1>打印单据</h1>
        <div className="a-actions">
          <button type="button" className={`a-btn${mode === 'invoice' ? ' a-btn-primary' : ''}`} onClick={() => setMode('invoice')}>
            发票（含金额）
          </button>
          <button type="button" className={`a-btn${mode === 'packing' ? ' a-btn-primary' : ''}`} onClick={() => setMode('packing')}>
            装箱单（不含金额）
          </button>
          <button type="button" className="a-btn" onClick={() => window.print()}>
            <Printer size={15} aria-hidden="true" /> 打印
          </button>
        </div>
      </div>

      <div className="a-print-sheet">
        <header className="a-print-head">
          <div>
            <div className="a-print-store">{settings.storeName}</div>
            {settings.storeTagline && <div className="a-print-muted">{settings.storeTagline}</div>}
            <div className="a-print-muted">
              {settings.contactEmail}
              {settings.contactPhone ? ` · ${settings.contactPhone}` : ''}
            </div>
            {settings.siteUrl && <div className="a-print-muted">{settings.siteUrl}</div>}
          </div>
          <div className="a-print-meta">
            <div className="a-print-title">{mode === 'invoice' ? 'INVOICE' : 'PACKING SLIP'}</div>
            <div>Order {order.number}</div>
            <div>{new Date(order.createdAt).toLocaleDateString('en-US', { dateStyle: 'medium' })}</div>
            <div>Payment: {order.paymentMethod || '—'}</div>
          </div>
        </header>

        <section className="a-print-addresses">
          <div>
            <div className="a-print-label">Ship to</div>
            <div>{order.shipping.name}</div>
            <div>{order.shipping.address1}</div>
            {order.shipping.address2 && <div>{order.shipping.address2}</div>}
            <div>
              {order.shipping.city}
              {order.shipping.state ? `, ${order.shipping.state}` : ''} {order.shipping.postalCode}
            </div>
            <div>{order.shipping.country}</div>
            {order.phone && <div className="a-print-muted">{order.phone}</div>}
          </div>
          <div>
            <div className="a-print-label">Contact</div>
            <div>{order.name}</div>
            <div>{order.email}</div>
            {order.company && <div>{order.company}</div>}
          </div>
        </section>

        <table className="a-print-table">
          <thead>
            <tr>
              <th scope="col">Item</th>
              <th scope="col">SKU</th>
              <th scope="col" className="num">Qty</th>
              {mode === 'invoice' && <th scope="col" className="num">Unit</th>}
              {mode === 'invoice' && <th scope="col" className="num">Amount</th>}
            </tr>
          </thead>
          <tbody>
            {order.items.map((item) => (
              <tr key={item.id}>
                <td>
                  {item.name}
                  {item.variantTitle && <div className="a-print-muted">{item.variantTitle}</div>}
                </td>
                <td>{item.sku || '—'}</td>
                <td className="num">{item.qty}</td>
                {mode === 'invoice' && <td className="num">{fmt(item.unitPrice)}</td>}
                {mode === 'invoice' && <td className="num">{fmt(item.total)}</td>}
              </tr>
            ))}
          </tbody>
        </table>

        {mode === 'invoice' && (
          <div className="a-print-totals">
            <div><span>Subtotal</span><span>{fmt(order.subtotal)}</span></div>
            {order.discount > 0 && (
              <div><span>Discount{order.couponCode ? ` (${order.couponCode})` : ''}</span><span>−{fmt(order.discount)}</span></div>
            )}
            <div><span>Shipping</span><span>{fmt(order.shippingFee)}</span></div>
            {order.taxAmount > 0 && (
              <div>
                <span>{order.taxLabel || 'Tax'}{order.taxRate ? ` ${order.taxRate}%` : ''}</span>
                <span>{fmt(order.taxAmount)}</span>
              </div>
            )}
            {order.refundedAmount > 0 && (
              <div><span>Refunded</span><span>−{fmt(order.refundedAmount)}</span></div>
            )}
            <div className="a-print-grand"><span>Total</span><span>{fmt(order.total)}</span></div>
          </div>
        )}

        {order.note && (
          <section className="a-print-note">
            <div className="a-print-label">Customer note</div>
            <div>{order.note}</div>
          </section>
        )}

        {order.shipments.length > 0 && (
          <section className="a-print-note">
            <div className="a-print-label">Tracking</div>
            {order.shipments.map((s) => (
              <div key={s.id}>
                {s.carrier || 'Carrier'} {s.trackingNumber}
                {s.trackingUrl ? ` — ${s.trackingUrl}` : ''}
              </div>
            ))}
          </section>
        )}

        <footer className="a-print-foot">
          Thank you for your order. Questions? Email {settings.contactEmail || 'us'}.
        </footer>
      </div>
    </>
  )
}
