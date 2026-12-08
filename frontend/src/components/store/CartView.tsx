'use client'

import Link from 'next/link'
import { Minus, Plus, Trash2 } from 'lucide-react'
import { cartCount, cartTotal, lineKey, removeLine, setQty, useCart } from '@/lib/cart'
import { money } from '@/lib/format'
import { t } from '@/lib/i18n'

export function CartView({ currency }: { currency: string }) {
  const lines = useCart()

  if (!lines.length) {
    return (
      <div className="empty" style={{ marginBottom: 'var(--section)' }}>
        <p>{t.cart.empty}</p>
        <Link href="/products" className="btn btn-primary">
          {t.cart.browse}
        </Link>
      </div>
    )
  }

  return (
    <div className="cart-layout">
      <ul className="cart-lines" aria-label={t.cart.lines}>
        {lines.map((l) => (
          <li key={lineKey(l)} className="cart-line">
            {l.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={l.image} alt="" />
            ) : (
              <div className="media-empty" aria-hidden="true">
                {l.name.slice(0, 1)}
              </div>
            )}
            <div>
              <Link href={`/products/${l.slug}`} style={{ fontWeight: 600 }}>
                {l.name}
              </Link>
              {l.variantTitle && (
                <p className="muted" style={{ fontSize: 13, marginTop: 2 }}>
                  {l.variantTitle}
                </p>
              )}
              <p className="price" style={{ marginTop: 4, fontSize: 16 }}>
                {money(l.price, currency, t.locale)}
              </p>
            </div>
            <div className="cart-line-actions">
              <button type="button" className="icon-btn" onClick={() => removeLine(lineKey(l))} aria-label={t.cart.remove(l.name)}>
                <Trash2 size={18} aria-hidden="true" />
              </button>
              <div className="qty" role="group" aria-label={t.cart.qtyOf(l.name)}>
                <button type="button" onClick={() => setQty(lineKey(l), l.qty - 1)} disabled={l.qty <= 1} aria-label={t.product.decrease}>
                  <Minus size={16} aria-hidden="true" />
                </button>
                <input type="number" value={l.qty} readOnly aria-label={t.product.quantity} />
                <button
                  type="button"
                  onClick={() => setQty(lineKey(l), l.qty + 1)}
                  disabled={l.qty >= Math.min(Math.max(l.stock, 1), 99)}
                  aria-label={t.product.increase}
                >
                  <Plus size={16} aria-hidden="true" />
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>
      <aside className="summary" aria-label={t.cart.summary}>
        <div className="summary-row">
          <span>{t.cart.items}</span>
          <span>{cartCount(lines)}</span>
        </div>
        <div className="summary-row summary-total">
          <span>{t.cart.subtotal}</span>
          <span>{money(cartTotal(lines), currency, t.locale)}</span>
        </div>
        <Link href="/checkout" className="btn btn-primary">
          {t.cart.checkout}
        </Link>
        <p className="note">{t.cart.note}</p>
        <Link className="note" href="/orders">
          {t.checkout.lookupTitle}
        </Link>
      </aside>
    </div>
  )
}
