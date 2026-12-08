'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { ArrowLeft, Mail, Plus, Printer, Trash2 } from 'lucide-react'
import { adminApi } from '@/lib/admin-api'
import { dateTime, money } from '@/lib/format'
import type { OrderDetail, OrderShipment, OrderStatus } from '@/lib/types'
import { TextField, errorText, useToast } from '@/components/admin/fields'

const STATUS_OPTIONS: { id: OrderStatus; label: string }[] = [
  { id: 'pending', label: '待处理' },
  { id: 'paid', label: '已付款' },
  { id: 'processing', label: '备货中' },
  { id: 'shipped', label: '已发货' },
  { id: 'delivered', label: '已送达' },
  { id: 'cancelled', label: '已取消' },
  { id: 'refunded', label: '已退款' },
]

const PAYMENT_OPTIONS = [
  { id: 'unpaid', label: '未付款' },
  { id: 'paid', label: '已付款' },
  { id: 'refunded', label: '已退款' },
  { id: 'failed', label: '付款失败' },
]

const METHOD_LABEL: Record<string, string> = {
  bank_transfer: '银行转账',
  cod: '货到付款',
  stripe: '信用卡（Stripe）',
  paypal: 'PayPal',
}

export default function OrderDetailPage() {
  const params = useParams<{ id: string }>()
  const router = useRouter()
  const id = params?.id ?? ''
  const [order, setOrder] = useState<OrderDetail | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [tracking, setTracking] = useState('')
  const [trackingUrl, setTrackingUrl] = useState('')
  const [adminNote, setAdminNote] = useState('')
  const [shipCarrier, setShipCarrier] = useState('')
  const [shipNumber, setShipNumber] = useState('')
  const [refundAmount, setRefundAmount] = useState('')
  const [refundNote, setRefundNote] = useState('')
  const [refundRestock, setRefundRestock] = useState(true)
  const [refundGateway, setRefundGateway] = useState(false)
  const toast = useToast()

  const load = useCallback(async () => {
    if (!id) return
    try {
      const data = await adminApi.get<OrderDetail>(`/orders/${id}`)
      setOrder(data)
      setTracking(data.trackingNumber)
      setTrackingUrl(data.trackingUrl)
      setAdminNote(data.adminNote)
    } catch (e) {
      setError(errorText(e, '加载订单失败'))
    }
  }, [id])

  useEffect(() => { void load() }, [load])

  const patch = async (body: Record<string, unknown>, message: string) => {
    setBusy(true)
    setError('')
    try {
      const saved = await adminApi.put<OrderDetail>(`/orders/${id}`, body)
      setOrder(saved)
      toast.show(message)
    } catch (e) {
      setError(errorText(e, '保存失败'))
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!window.confirm('确定删除这个订单？库存会还回去，删除后无法恢复。')) return
    try {
      await adminApi.del(`/orders/${id}`)
      router.push('/admin/orders')
    } catch (e) {
      setError(errorText(e, '删除失败'))
    }
  }

  /** 加一条发货记录（多个包裹分批发） */
  const addShipmentRow = async () => {
    setBusy(true)
    setError('')
    try {
      const created = await adminApi.post<OrderShipment>(`/orders/${id}/shipments`, {
        carrier: shipCarrier.trim(),
        trackingNumber: shipNumber.trim(),
      })
      setOrder((o) => (o ? { ...o, shipments: [...o.shipments, created] } : o))
      setShipCarrier('')
      setShipNumber('')
      toast.show('已添加发货记录')
      void load()
    } catch (e) {
      setError(errorText(e, '添加发货记录失败'))
    } finally {
      setBusy(false)
    }
  }

  const removeShipment = async (shipmentId: string) => {
    if (!window.confirm('删除这条发货记录？')) return
    try {
      await adminApi.del(`/orders/${id}/shipments/${shipmentId}`)
      setOrder((o) => (o ? { ...o, shipments: o.shipments.filter((s) => s.id !== shipmentId) } : o))
      toast.show('已删除')
    } catch (e) {
      setError(errorText(e, '删除失败'))
    }
  }

  const doRefund = async () => {
    if (!order) return
    const remaining = Math.max(0, order.total - order.refundedAmount)
    const amount = refundAmount.trim() ? Number(refundAmount) : remaining
    if (!Number.isFinite(amount) || amount <= 0) return setError('退款金额要大于 0')
    const label = refundGateway ? `通过 ${order.paymentMethod} 真实退款 ${amount.toFixed(2)}` : `记录退款 ${amount.toFixed(2)}`
    if (!window.confirm(`确定${label}？${refundGateway ? '这会把钱真的退回买家，无法撤销。' : ''}`)) return
    setBusy(true)
    setError('')
    try {
      await adminApi.post(`/orders/${id}/refund`, {
        amount,
        note: refundNote.trim(),
        restock: refundRestock,
        gateway: refundGateway,
      })
      toast.show('退款已处理')
      setRefundAmount('')
      setRefundNote('')
      setRefundGateway(false)
      void load()
    } catch (e) {
      setError(errorText(e, '退款失败'))
    } finally {
      setBusy(false)
    }
  }

  const resend = async () => {    setBusy(true)
    setError('')
    try {
      const result = await adminApi.post<{ results: { status: string; message: string }[] }>(`/orders/${id}/resend-email`, {})
      toast.show(result.results.map((r) => r.message).join('；'))
    } catch (e) {
      setError(errorText(e, '发送失败'))
    } finally {
      setBusy(false)
    }
  }

  if (!order) {
    return (
      <>
        <div className="a-page-head">
          <h1>订单</h1>
        </div>
        {error ? <p className="a-alert a-alert-error" role="alert">{error}</p> : <p className="a-empty">加载中…</p>}
      </>
    )
  }

  const money2 = (value: number) => money(value, order.currency, 'zh-CN')

  return (
    <>
      <div className="a-page-head">
        <h1>订单 {order.number}</h1>
        <span className="a-sub-title">
          {dateTime(order.createdAt)} 下单 · {METHOD_LABEL[order.paymentMethod] ?? (order.paymentMethod || '—')}
        </span>
        <div className="a-actions">
          <Link className="a-btn" href="/admin/orders"><ArrowLeft size={15} aria-hidden="true" /> 返回列表</Link>
          <a className="a-btn" href={`/admin/orders/${order.id}/print`} target="_blank" rel="noopener">
            <Printer size={15} aria-hidden="true" /> 打印发票 / 装箱单
          </a>
          <button type="button" className="a-btn" onClick={() => void resend()} disabled={busy}>
            <Mail size={15} aria-hidden="true" /> 重发邮件
          </button>
          <button type="button" className="a-btn" onClick={() => void remove()}>
            <Trash2 size={15} aria-hidden="true" /> 删除
          </button>
        </div>
      </div>

      {error && <p className="a-alert a-alert-error" role="alert" style={{ marginBottom: 12 }}>{error}</p>}
      {toast.node}

      <div className="a-two-col">
        <div>
          <section className="a-card">
            <h2>商品（{order.items.length}）</h2>
            <div className="a-table-wrap">
              <table className="a-table">
                <caption className="sr-only">订单商品</caption>
                <thead>
                  <tr>
                    <th scope="col">商品</th>
                    <th scope="col">SKU</th>
                    <th scope="col">单价</th>
                    <th scope="col">数量</th>
                    <th scope="col" style={{ textAlign: 'right' }}>小计</th>
                  </tr>
                </thead>
                <tbody>
                  {order.items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        {item.productId ? (
                          <Link href={`/admin/products/${item.productId}`}>{item.name}</Link>
                        ) : item.name}
                        {item.variantTitle && <div className="a-hint">{item.variantTitle}</div>}
                      </td>
                      <td className="a-hint">{item.sku || '—'}</td>
                      <td>{money2(item.unitPrice)}</td>
                      <td>× {item.qty}</td>
                      <td style={{ textAlign: 'right' }}>{money2(item.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ display: 'grid', gap: 6, marginTop: 14, maxWidth: 320, marginLeft: 'auto' }}>
              <div className="summary-row" style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span className="a-hint">小计</span><span>{money2(order.subtotal)}</span>
              </div>
              {order.discount > 0 && (
                <div className="summary-row" style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span className="a-hint">折扣{order.couponCode ? `（${order.couponCode}）` : ''}</span>
                  <span>−{money2(order.discount)}</span>
                </div>
              )}
              <div className="summary-row" style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span className="a-hint">
                  运费
                  {order.shippingZone && <span className="a-hint">（{order.shippingZone}）</span>}
                </span>
                <span>{money2(order.shippingFee)}</span>
              </div>
              {order.taxAmount > 0 && (
                <div className="summary-row" style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span className="a-hint">
                    {order.taxLabel || 'Tax'} {order.taxRate ? `(${order.taxRate}%)` : ''}
                    {Math.abs(order.total - (order.subtotal - order.discount + order.shippingFee)) < 0.01
                      ? '（已含在商品价格里）'
                      : ''}
                  </span>
                  <span>{money2(order.taxAmount)}</span>
                </div>
              )}
              {order.refundedAmount > 0 && (
                <div className="summary-row" style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span className="a-hint">已退款</span><span>−{money2(order.refundedAmount)}</span>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, borderTop: '1px solid var(--border)', paddingTop: 8 }}>
                <span>合计</span><span>{money2(order.total)}</span>
              </div>
            </div>
          </section>

          <section className="a-card">
            <h2>顾客与收货信息</h2>
            <div style={{ display: 'grid', gap: 8 }}>
              <div>
                <div className="a-stat-label">顾客</div>
                <div>{order.name} {order.company ? <span className="a-hint">（{order.company}）</span> : null}</div>
                <div className="a-hint">
                  {order.customerId ? (
                    <Link href={`/admin/customers/${order.customerId}`}>{order.email}</Link>
                  ) : order.email}
                  {order.phone ? ` · ${order.phone}` : ''}
                </div>
              </div>
              <div>
                <div className="a-stat-label">收货地址</div>
                <div className="a-hint" style={{ lineHeight: 1.8 }}>
                  {order.shipping.name}<br />
                  {order.shipping.address1}{order.shipping.address2 ? `，${order.shipping.address2}` : ''}<br />
                  {order.shipping.city}{order.shipping.state ? `，${order.shipping.state}` : ''} {order.shipping.postalCode}<br />
                  {order.shipping.country}
                </div>
              </div>
              {order.note && (
                <div>
                  <div className="a-stat-label">顾客备注</div>
                  <div>{order.note}</div>
                </div>
              )}
            </div>
          </section>

          <section className="a-card">
            <h2>操作记录</h2>
            {!order.timeline.length ? (
              <p className="a-empty">没有记录。</p>
            ) : (
              <ul className="a-hint" style={{ listStyle: 'none', padding: 0, display: 'grid', gap: 8 }}>
                {order.timeline.map((event) => (
                  <li key={event.id} style={{ borderLeft: '2px solid var(--border)', paddingLeft: 10 }}>
                    <div>{event.message || event.type}</div>
                    <div style={{ fontSize: 12 }}>{dateTime(event.at)} · {event.by === 'customer' ? '顾客' : event.by === 'system' ? '系统' : event.by}</div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div>
          <section className="a-card">
            <h2>订单状态</h2>
            <div className="a-field">
              <label className="a-label" htmlFor="order-status">发货状态</label>
              <select
                id="order-status"
                className="a-select"
                value={order.status}
                disabled={busy}
                onChange={(e) => void patch({ status: e.target.value }, '状态已更新')}
              >
                {STATUS_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>{option.label}</option>
                ))}
              </select>
              <p className="a-hint">改成「已取消」会自动把库存还回去。</p>
            </div>
            <div className="a-field">
              <label className="a-label" htmlFor="order-payment">付款状态</label>
              <select
                id="order-payment"
                className="a-select"
                value={order.paymentStatus}
                disabled={busy}
                onChange={(e) => void patch({ paymentStatus: e.target.value }, '付款状态已更新')}
              >
                {PAYMENT_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>{option.label}</option>
                ))}
              </select>
            </div>
            {order.paidAt && <p className="a-hint">付款时间：{dateTime(order.paidAt)}</p>}
            {order.shippedAt && <p className="a-hint">发货时间：{dateTime(order.shippedAt)}</p>}
          </section>

          <section className="a-card">
            <h2>物流</h2>
            <TextField id="tracking-number" label="物流单号" value={tracking} onChange={setTracking} max={120} />
            <TextField id="tracking-url" label="查询链接" value={trackingUrl} onChange={setTrackingUrl}
              max={500} hint="顾客能在订单页点开查看进度" placeholder="https://..." />
            <button
              type="button"
              className="a-btn a-btn-primary"
              disabled={busy}
              onClick={() => void patch({ trackingNumber: tracking, trackingUrl }, '物流信息已保存')}
            >
              保存物流信息
            </button>
          </section>

          <section className="a-card">
            <h2>发货记录（{order.shipments.length}）</h2>
            <p className="a-hint" style={{ marginTop: 0 }}>
              一个订单可以分多个包裹发。加第一条发货记录时，订单会自动变成「已发货」。
            </p>
            {order.shipments.length > 0 && (
              <ul className="a-ship-list">
                {order.shipments.map((shipment) => (
                  <li key={shipment.id}>
                    <div>
                      <strong>{shipment.carrier || '未填承运商'}</strong>
                      <div className="a-hint">
                        {shipment.trackingNumber || '—'} · {dateTime(shipment.shippedAt)}
                      </div>
                      {shipment.note && <div className="a-hint">{shipment.note}</div>}
                    </div>
                    <button
                      type="button"
                      className="a-icon-btn"
                      aria-label="删除这条发货记录"
                      onClick={() => void removeShipment(shipment.id)}
                    >
                      <Trash2 size={15} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="a-row" style={{ marginTop: 8 }}>
              <TextField id="ship-carrier" label="承运商" value={shipCarrier} onChange={setShipCarrier} max={80} placeholder="DHL / FedEx / UPS" />
              <TextField id="ship-number" label="运单号" value={shipNumber} onChange={setShipNumber} max={120} />
            </div>
            <button type="button" className="a-btn" disabled={busy || (!shipCarrier.trim() && !shipNumber.trim())}
              onClick={() => void addShipmentRow()}>
              <Plus size={15} aria-hidden="true" /> 添加发货记录
            </button>
          </section>

          <section className="a-card">
            <h2>退款</h2>
            <p className="a-hint" style={{ marginTop: 0 }}>
              已退 {money2(order.refundedAmount)} / 合计 {money2(order.total)}。
              {order.paymentMethod === 'stripe' || order.paymentMethod === 'paypal'
                ? ' 勾选「通过支付网关退款」会真的把钱退回买家卡/账户；不勾选只记录一笔退款。'
                : ' 这个订单是线下付款（银行转账/货到付款），系统只能记录退款，钱需要你自己转回去。'}
            </p>
            <div className="a-row">
              <div className="a-field">
                <label htmlFor="refund-amount">退款金额</label>
                <input id="refund-amount" className="a-input" type="number" min={0} step="0.01"
                  value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)}
                  placeholder={String(Math.max(0, order.total - order.refundedAmount).toFixed(2))} />
              </div>
              <div className="a-field">
                <label htmlFor="refund-note">备注</label>
                <input id="refund-note" className="a-input" value={refundNote} maxLength={300}
                  onChange={(e) => setRefundNote(e.target.value)} placeholder="例如 商品破损，全额退" />
              </div>
            </div>
            <label style={{ display: 'block', margin: '8px 0' }}>
              <input type="checkbox" checked={refundRestock} onChange={(e) => setRefundRestock(e.target.checked)} /> 把商品退回库存
            </label>
            {(order.paymentMethod === 'stripe' || order.paymentMethod === 'paypal') && (
              <label style={{ display: 'block', marginBottom: 8 }}>
                <input type="checkbox" checked={refundGateway} onChange={(e) => setRefundGateway(e.target.checked)} /> 通过支付网关退款（真的退钱）
              </label>
            )}
            <button type="button" className="a-btn a-btn-danger" disabled={busy || order.total - order.refundedAmount <= 0}
              onClick={() => void doRefund()}>
              确认退款
            </button>
          </section>

          <section className="a-card">
            <h2>内部备注</h2>
            <TextField id="admin-note" label="只有后台能看到" value={adminNote} onChange={setAdminNote} multiline rows={4} max={2000} />
            <button
              type="button"
              className="a-btn a-btn-primary"
              disabled={busy}
              onClick={() => void patch({ adminNote }, '备注已保存')}
            >
              保存备注
            </button>
          </section>
        </div>
      </div>
    </>
  )
}
