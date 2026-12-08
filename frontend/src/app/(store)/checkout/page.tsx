import type { Metadata } from 'next'
import { CheckoutForm, type CheckoutConfig } from '@/components/store/CheckoutForm'
import { t } from '@/lib/i18n'

const BACKEND = process.env.BACKEND_URL || 'http://127.0.0.1:4000'

// 结账页不收录，也不需要缓存（运费规则改动要立即生效）
export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: t.checkout.title, robots: { index: false, follow: false } }

async function loadConfig(): Promise<CheckoutConfig | null> {
  try {
    const res = await fetch(`${BACKEND}/api/public/checkout-config`, { cache: 'no-store' })
    if (!res.ok) return null
    return (await res.json()) as CheckoutConfig
  } catch {
    return null
  }
}

export default async function CheckoutPage() {
  const config = await loadConfig()
  return (
    <div className="wrap">
      <header className="page-head">
        <h1>{t.checkout.title}</h1>
      </header>
      {config ? (
        <CheckoutForm config={config} />
      ) : (
        <div className="empty">
          <p>{t.checkout.closed}</p>
        </div>
      )}
    </div>
  )
}
