import type { Metadata } from 'next'
import { t } from '@/lib/i18n'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: t.checkout.lookupTitle, robots: { index: false, follow: false } }

/** 查单入口：订单号 + 邮箱 */
export default function OrderLookupPage() {
  return (
    <div className="wrap">
      <div className="order-lookup">
        <div className="card" style={{ padding: 24 }}>
          <h1 style={{ fontSize: 20 }}>{t.checkout.lookupTitle}</h1>
          <p className="note" style={{ marginTop: 8 }}>{t.checkout.lookupHint}</p>
          <form action="/orders/find" method="get" style={{ marginTop: 18 }}>
            <div className="field">
              <label htmlFor="lookup-number">{t.checkout.orderNumber}</label>
              <input id="lookup-number" name="number" required placeholder="AB-20250101-0001" />
            </div>
            <div className="field">
              <label htmlFor="lookup-email">{t.checkout.email}</label>
              <input id="lookup-email" name="email" type="email" required autoComplete="email" />
            </div>
            <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>{t.checkout.lookup}</button>
          </form>
        </div>
      </div>
    </div>
  )
}
