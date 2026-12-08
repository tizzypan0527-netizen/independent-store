import type { Metadata } from 'next'
import { CartView } from '@/components/store/CartView'
import { getSettings } from '@/lib/server-api'
import { t } from '@/lib/i18n'

export const metadata: Metadata = { title: t.cart.title, robots: { index: false } }

export default async function CartPage() {
  const settings = await getSettings()
  return (
    <div className="wrap">
      <header className="page-head">
        <h1>{t.cart.title}</h1>
      </header>
      <div style={{ marginTop: 24 }}>
        <CartView currency={settings.currency} />
      </div>
    </div>
  )
}
