'use client'

import Link from 'next/link'
import { ShoppingBag } from 'lucide-react'
import { cartCount, useCart } from '@/lib/cart'
import { t } from '@/lib/i18n'

export function CartLink() {
  const count = cartCount(useCart())
  return (
    <Link href="/cart" className="cart-link" aria-label={count ? t.nav.cartWithCount(count) : t.nav.cart}>
      <ShoppingBag size={20} aria-hidden="true" />
      {count > 0 && (
        <span className="cart-count" aria-hidden="true">
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Link>
  )
}
