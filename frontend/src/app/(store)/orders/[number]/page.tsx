import type { Metadata } from 'next'
import Link from 'next/link'
import { money } from '@/lib/format'
import { t } from '@/lib/i18n'
import { PaymentSync } from '@/components/store/PaymentSync'

const BACKEND = process.env.BACKEND_URL || 'http://127.0.0.1:4000'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: t.checkout.orderNumber, robots: { index: false, follow: false } }

interface PublicOrder {
  number: string
  status: string
  paymentStatus: string
  paymentMethod: string
  currency: string
  subtotal: number
  discount: number
  couponCode: string
  shippingFee: number
  total: number
  createdAt: string
  trackingNumber: string
  trackingUrl: string
  email: string
  name: string
  shipping: { name: string; address1: string; address2: string; city: string; state: string; country: string; postalCode: string }
  items: { name: string; qty: number; unitPrice: number; total: number; variantTitle?: string }[]
  timeline: { type: string; message: string; at: string }[]
}

async function loadOrder(number: string, secret: string): Promise<PublicOrder | null> {
  if (!secret) return null
  try {
    const query = new URLSearchParams({ token: secret })
    const res = await fetch(`${BACKEND}/api/public/orders/${encodeURIComponent(number)}?${query}`, { cache: 'no-store' })
    if (!res.ok) return null
    return (await res.json()) as PublicOrder
  } catch {
    return null
  }
}

export default async function OrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ number: string }>
  searchParams: Promise<{ token?: string; email?: string; session_id?: string; paypal?: string }>
}) {
  const { number } = await params
  const { token, email, session_id: sessionId, paypal } = await searchParams
  const order = await loadOrder(number, token || email || '')

  if (!order) {
    return (
      <div className="wrap">
        <div className="order-lookup">
          <div className="card" style={{ padding: 24 }}>
            <h1 style={{ fontSize: 20 }}>{t.order.notFound}</h1>
            <p className="note" style={{ marginTop: 8 }}>{t.order.notFoundBody}</p>
            <form action="/orders/find" method="get" style={{ marginTop: 18 }}>
              <div className="field">
                <label htmlFor="find-number">{t.checkout.orderNumber}</label>
                <input id="find-number" name="number" defaultValue={number} required />
              </div>
              <div className="field">
                <label htmlFor="find-email">{t.checkout.email}</label>
                <input id="find-email" name="email" type="email" required />
              </div>
              <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>{t.checkout.lookup}</button>
            </form>
          </div>
        </div>
      </div>
    )
  }

  const date = new Date(order.createdAt).toLocaleDateString(t.locale, { dateStyle: 'medium' })

  return (
    <div className="wrap">
      <PaymentSync sessionId={sessionId} enabled={order.paymentStatus !== 'paid'} />
      <div className="checkout-done">
        <div className="card" style={{ padding: 24 }}>
          <h1 style={{ fontSize: 22 }}>{t.checkout.orderNumber} {order.number}</h1>
          <p className="note" style={{ marginTop: 6 }}>
            {date} · {order.status} · {order.paymentStatus === 'paid' ? 'Paid' : 'Awaiting payment'}
          </p>
          {paypal === 'failed' && (
            <p className="alert alert-error" role="alert" style={{ marginTop: 12 }}>
              PayPal payment was not completed. Your order is still waiting for payment — reply to our email and we can send a new payment link.
            </p>
          )}

          <h2 style={{ fontSize: 16, marginTop: 22 }}>{t.checkout.orderItems}</h2>
          <ul className="checkout-lines" style={{ marginTop: 8 }}>
            {order.items.map((item, index) => (
              <li key={`${item.name}-${index}`}>
                <span>
                  {item.name}
                  {item.variantTitle && <span className="note"> · {item.variantTitle}</span>}
                  <span className="note"> × {item.qty}</span>
                </span>
                <span>{money(item.total, order.currency, t.locale)}</span>
              </li>
            ))}
          </ul>
          <div className="summary-row">
            <span>{t.cart.subtotal}</span>
            <span>{money(order.subtotal, order.currency, t.locale)}</span>
          </div>
          {order.discount > 0 && (
            <div className="summary-row">
              <span>{t.checkout.discount}{order.couponCode ? ` (${order.couponCode})` : ''}</span>
              <span>−{money(order.discount, order.currency, t.locale)}</span>
            </div>
          )}
          <div className="summary-row">
            <span>{t.checkout.shippingFee}</span>
            <span>{order.shippingFee === 0 ? t.checkout.freeShipping : money(order.shippingFee, order.currency, t.locale)}</span>
          </div>
          <div className="summary-row summary-total">
            <span>{t.checkout.total}</span>
            <span>{money(order.total, order.currency, t.locale)}</span>
          </div>

          <h2 style={{ fontSize: 16, marginTop: 22 }}>{t.checkout.shipping}</h2>
          <p className="note" style={{ marginTop: 6 }}>
            {order.shipping.name}<br />
            {order.shipping.address1}{order.shipping.address2 ? `, ${order.shipping.address2}` : ''}<br />
            {order.shipping.city}{order.shipping.state ? `, ${order.shipping.state}` : ''} {order.shipping.postalCode}<br />
            {order.shipping.country}
          </p>

          {order.trackingNumber && (
            <>
              <h2 style={{ fontSize: 16, marginTop: 22 }}>{t.checkout.trackingNumber}</h2>
              <p style={{ marginTop: 6 }}>
                {order.trackingUrl ? (
                  <a href={order.trackingUrl} target="_blank" rel="noopener noreferrer">{order.trackingNumber}</a>
                ) : order.trackingNumber}
              </p>
            </>
          )}

          {order.timeline.length > 0 && (
            <>
              <h2 style={{ fontSize: 16, marginTop: 22 }}>{t.checkout.orderStatus}</h2>
              <ul className="note" style={{ marginTop: 6, paddingLeft: 18 }}>
                {order.timeline.map((event, index) => (
                  <li key={`${event.type}-${index}`}>
                    {new Date(event.at).toLocaleString(t.locale, { dateStyle: 'medium', timeStyle: 'short' })} — {event.message || event.type}
                  </li>
                ))}
              </ul>
            </>
          )}

          <Link className="btn" href="/products" style={{ marginTop: 22 }}>{t.cart.browse}</Link>
        </div>
      </div>
    </div>
  )
}
