'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { Lock } from 'lucide-react'
import { cartCount, cartTotal, clearCart, lineKey, useCart } from '@/lib/cart'
import { money } from '@/lib/format'
import { t } from '@/lib/i18n'
import type { CheckoutQuote } from '@/lib/types'

const errorText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback)

// 结账页：金额全部由后端 /checkout/quote 计算，前端只做展示。

export interface CheckoutConfig {
  enabled: boolean
  currency: string
  shippingFlatRate: number
  freeShippingOver: number
  /** 分区运费规则（后台「运费与税费」里配的） */
  shipping?: {
    zoned: boolean
    zones: { name: string; countries: string[]; rate: number; perItem: number; freeOver: number }[]
    flatRate: number
    freeShippingOver: number
    tax: { enabled: boolean; label: string; included: boolean; rate: number }
  }
  tax?: { enabled: boolean; label: string; included: boolean; rate: number }
  paymentMethods: { id: string; label: string; description: string }[]
  bankTransferNote: string
}

interface Success {
  number: string
  token: string
  total: number
  currency: string
  email: string
  paymentMethod: string
  discount?: number
  couponCode?: string
  redirectUrl?: string | null
  paid?: boolean
}

const COUNTRIES = [
  'United States', 'Canada', 'United Kingdom', 'Australia', 'New Zealand', 'Ireland',
  'Germany', 'France', 'Netherlands', 'Belgium', 'Spain', 'Italy', 'Portugal', 'Sweden',
  'Norway', 'Denmark', 'Finland', 'Switzerland', 'Austria', 'Poland', 'Czechia', 'Greece',
  'Japan', 'South Korea', 'Singapore', 'Malaysia', 'Thailand', 'Vietnam', 'Philippines',
  'Indonesia', 'India', 'United Arab Emirates', 'Saudi Arabia', 'Israel', 'Turkey',
  'Mexico', 'Brazil', 'Chile', 'Argentina', 'Colombia', 'South Africa', 'Egypt', 'Nigeria',
  'Hong Kong SAR', 'Taiwan', 'Other',
]

const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)

export function CheckoutForm({ config }: { config: CheckoutConfig }) {
  const lines = useCart()
  const [form, setForm] = useState({
    email: '', name: '', phone: '', company: '',
    address1: '', address2: '', city: '', state: '', postalCode: '', country: '',
    note: '',
  })
  const [payment, setPayment] = useState(config.paymentMethods[0]?.id ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState<Success | null>(null)
  const [touched, setTouched] = useState<Record<string, boolean>>({})
  const [couponInput, setCouponInput] = useState('')
  const [coupon, setCoupon] = useState<{ code: string; discount: number } | null>(null)
  const [couponBusy, setCouponBusy] = useState(false)
  const [couponError, setCouponError] = useState('')
  // 服务端报价：运费（分区）和税都由后端算，前端只负责显示
  const [quote, setQuote] = useState<CheckoutQuote | null>(null)

  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm((prev) => ({ ...prev, [key]: event.target.value }))

  const subtotal = useMemo(() => cartTotal(lines), [lines])
  const discount = coupon?.discount ?? 0
  const netSubtotal = Math.max(0, Math.round((subtotal - discount) * 100) / 100)

  // 兜底显示：报价还没回来时先按统一运费估一个数，避免金额区闪烁成 0
  const fallbackShipping = useMemo(() => {
    if (!lines.length) return 0
    if (config.shipping?.flatRate && config.shipping.freeShippingOver > 0 && netSubtotal >= config.shipping.freeShippingOver) return 0
    if (config.freeShippingOver > 0 && netSubtotal >= config.freeShippingOver) return 0
    return config.shipping?.flatRate ?? config.shippingFlatRate
  }, [lines.length, netSubtotal, config.freeShippingOver, config.shippingFlatRate, config.shipping?.flatRate, config.shipping?.freeShippingOver])

  const shipping = quote?.shippingFee ?? fallbackShipping
  const taxAmount = quote?.taxAmount ?? 0
  const taxLabel = quote?.taxLabel ?? config.tax?.label ?? 'Tax'
  const total = quote?.total ?? Math.round((netSubtotal + shipping) * 100) / 100

  // 改数量 / 换国家 / 用折扣码都重新问一次后端
  useEffect(() => {
    if (!lines.length) {
      setQuote(null)
      return
    }
    let cancelled = false
    const timer = setTimeout(() => {
      fetch('/api/public/checkout/quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          country: form.country,
          couponCode: coupon?.code ?? '',
          items: lines.map((line) => ({ slug: line.slug, variantId: line.variantId ?? null, qty: line.qty })),
        }),
      })
        .then((res) => (res.ok ? (res.json() as Promise<CheckoutQuote>) : null))
        .then((data) => {
          if (!cancelled && data) setQuote(data)
        })
        .catch(() => {})
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [lines, form.country, coupon?.code])

  const problems = useMemo(() => {
    const list: Record<string, string> = {}
    if (!isEmail(form.email)) list.email = 'Enter a valid email address.'
    if (!form.name.trim()) list.name = 'Enter your name.'
    if (!form.address1.trim()) list.address1 = 'Enter your street address.'
    if (!form.city.trim()) list.city = 'Enter your city.'
    if (!form.postalCode.trim()) list.postalCode = 'Enter your postal code.'
    if (!form.country.trim()) list.country = 'Choose your country.'
    return list
  }, [form])

  // 提交成功后清空购物车（放在渲染后执行，避免购物车清空导致表单组件立刻变成"空车"分支）
  useEffect(() => {
    if (success) clearCart()
  }, [success])

  const applyCoupon = async () => {
    const code = couponInput.trim().toUpperCase()
    if (!code) {
      setCoupon(null)
      setCouponError('')
      return
    }
    setCouponBusy(true)
    setCouponError('')
    try {
      const res = await fetch('/api/public/coupons/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, subtotal }),
      })
      const payload = (await res.json().catch(() => ({}))) as { code?: string; discount?: number; error?: string }
      if (!res.ok) throw new Error(payload.error || t.checkout.couponInvalid)
      setCoupon({ code: payload.code ?? code, discount: payload.discount ?? 0 })
    } catch (e) {
      setCoupon(null)
      setCouponError(errorText(e, t.checkout.couponInvalid))
    } finally {
      setCouponBusy(false)
    }
  }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setTouched(Object.fromEntries(Object.keys(problems).map((key) => [key, true])))
    if (Object.keys(problems).length) {
      setError('Please fix the highlighted fields.')
      return
    }
    if (!lines.length) {
      setError(t.checkout.emptyCart)
      return
    }
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/public/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          paymentMethod: payment,
          couponCode: coupon?.code ?? '',
          items: lines.map((line) => ({ slug: line.slug, variantId: line.variantId ?? null, qty: line.qty })),
          sourceUrl: window.location.href,
          referrer: document.referrer,
        }),
      })
      const payload = (await res.json().catch(() => ({}))) as Partial<Success> & { error?: string }
      if (!res.ok) throw new Error(payload.error || 'We could not place your order. Please try again.')
      // 在线支付：订单已经建好，跳去 Stripe / PayPal 的托管支付页
      if (payload.redirectUrl) {
        clearCart()
        window.location.assign(payload.redirectUrl)
        return
      }
      setSuccess(payload as Success)
    } catch (e) {
      setError(errorText(e, 'We could not place your order. Please try again.'))
    } finally {
      setBusy(false)
    }
  }

  if (!config.enabled) {
    return (
      <div className="empty">
        <p>{t.checkout.closed}</p>
        <Link href="/products" className="btn btn-primary">{t.cart.browse}</Link>
      </div>
    )
  }

  if (success) {
    const isBank = success.paymentMethod === 'bank_transfer'
    const isCod = success.paymentMethod === 'cod'
    return (
      <div className="checkout-done">
        <div className="card" style={{ padding: 28 }}>
          <h2 style={{ marginTop: 0 }}>{t.checkout.successTitle}</h2>
          <p style={{ marginTop: 8 }}>{t.checkout.successBody(success.number)}</p>
          <dl className="summary" style={{ marginTop: 18 }}>
            <div className="summary-row">
              <dt>{t.checkout.orderNumber}</dt>
              <dd><strong>{success.number}</strong></dd>
            </div>
            {success.discount ? (
              <div className="summary-row">
                <dt>
                  {t.checkout.discount}
                  {success.couponCode ? ` (${success.couponCode})` : ''}
                </dt>
                <dd>−{money(success.discount, success.currency, t.locale)}</dd>
              </div>
            ) : null}
            <div className="summary-row summary-total">
              <dt>{t.checkout.total}</dt>
              <dd>{money(success.total, success.currency, t.locale)}</dd>
            </div>
          </dl>

          <h3 style={{ marginTop: 22, fontSize: 17 }}>{t.checkout.paymentNext}</h3>
          {isBank ? (
            <>
              <p style={{ fontWeight: 600, marginTop: 6 }}>{t.checkout.bankTransferTitle}</p>
              <p className="note" style={{ whiteSpace: 'pre-wrap' }}>{config.bankTransferNote}</p>
            </>
          ) : isCod ? (
            <>
              <p style={{ fontWeight: 600, marginTop: 6 }}>{t.checkout.codTitle}</p>
              <p className="note">{t.checkout.codBody}</p>
            </>
          ) : (
            <>
              <p style={{ fontWeight: 600, marginTop: 6 }}>
                {success.paid ? t.checkout.paymentReceived : t.checkout.awaitingPaymentTitle}
              </p>
              <p className="note">
                {success.paid ? t.checkout.onlinePaymentBody : t.checkout.awaitingPaymentBody}
              </p>
            </>
          )}

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 22 }}>
            <Link
              className="btn btn-primary"
              href={`/orders/${encodeURIComponent(success.number)}?token=${encodeURIComponent(success.token)}`}
            >
              {t.checkout.viewOrder}
            </Link>
            <Link className="btn" href="/products">{t.cart.browse}</Link>
          </div>
        </div>
      </div>
    )
  }

  if (!lines.length) {
    return (
      <div className="empty">
        <p>{t.checkout.emptyCart}</p>
        <Link href="/products" className="btn btn-primary">{t.cart.browse}</Link>
      </div>
    )
  }

  const field = (key: keyof typeof form, label: string, options: { required?: boolean; type?: string; autoComplete?: string; placeholder?: string } = {}) => {
    const invalid = touched[key] && problems[key]
    return (
      <div className="field">
        <label htmlFor={`co-${key}`}>
          {label}{options.required ? ' *' : ''}
        </label>
        <input
          id={`co-${key}`}
          type={options.type ?? 'text'}
          value={form[key]}
          placeholder={options.placeholder}
          autoComplete={options.autoComplete}
          aria-invalid={invalid ? true : undefined}
          aria-describedby={invalid ? `co-${key}-error` : undefined}
          onChange={set(key)}
        />
        {invalid && <p id={`co-${key}-error`} className="note" style={{ color: 'var(--danger, #c0392b)' }}>{problems[key]}</p>}
      </div>
    )
  }

  return (
    <form className="checkout-layout" onSubmit={(event) => void submit(event)} noValidate>
      <div className="checkout-main">
        {error && <p className="alert alert-error" role="alert">{error}</p>}

        <section className="card" style={{ padding: 20 }}>
          <h2 style={{ marginTop: 0, fontSize: 18 }}>{t.checkout.contact}</h2>
          <div className="grid-2">
            {field('email', t.checkout.email, { required: true, type: 'email', autoComplete: 'email' })}
            {field('name', t.checkout.name, { required: true, autoComplete: 'name' })}
            {field('phone', t.checkout.phone, { type: 'tel', autoComplete: 'tel' })}
            {field('company', t.checkout.company, { autoComplete: 'organization' })}
          </div>
          <p className="note">{t.checkout.emailHint}</p>
        </section>

        <section className="card" style={{ padding: 20, marginTop: 16 }}>
          <h2 style={{ marginTop: 0, fontSize: 18 }}>{t.checkout.shipping}</h2>
          <div className="grid-2">
            <div style={{ gridColumn: '1 / -1' }}>
              {field('address1', t.checkout.address1, { required: true, autoComplete: 'address-line1' })}
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              {field('address2', t.checkout.address2, { autoComplete: 'address-line2' })}
            </div>
            {field('city', t.checkout.city, { required: true, autoComplete: 'address-level2' })}
            {field('state', t.checkout.state, { autoComplete: 'address-level1' })}
            {field('postalCode', t.checkout.postalCode, { required: true, autoComplete: 'postal-code' })}
            <div className="field">
              <label htmlFor="co-country">{t.checkout.country} *</label>
              <select
                id="co-country"
                value={form.country}
                aria-invalid={touched.country && problems.country ? true : undefined}
                onChange={set('country')}
              >
                <option value="">{t.checkout.countryPlaceholder}</option>
                {COUNTRIES.map((country) => (
                  <option key={country} value={country}>{country}</option>
                ))}
              </select>
              {touched.country && problems.country && (
                <p className="note" style={{ color: 'var(--danger, #c0392b)' }}>{problems.country}</p>
              )}
            </div>
          </div>
        </section>

        <section className="card" style={{ padding: 20, marginTop: 16 }}>
          <h2 style={{ marginTop: 0, fontSize: 18 }}>{t.checkout.payment}</h2>
          <div className="radio-list">
            {config.paymentMethods.map((method) => (
              <label key={method.id} className="radio-row">
                <input
                  type="radio"
                  name="payment"
                  value={method.id}
                  checked={payment === method.id}
                  onChange={() => setPayment(method.id)}
                />
                <span>
                  <strong>{method.label}</strong>
                  <span className="note" style={{ display: 'block' }}>{method.description}</span>
                </span>
              </label>
            ))}
          </div>
          {!config.paymentMethods.length && (
            <p className="note">No payment method is configured. Please contact us to order.</p>
          )}
        </section>

        <section className="card" style={{ padding: 20, marginTop: 16 }}>
          <div className="field">
            <label htmlFor="co-note">{t.checkout.note}</label>
            <textarea id="co-note" rows={3} value={form.note} placeholder={t.checkout.notePlaceholder} onChange={set('note')} />
          </div>
        </section>
      </div>

      <aside className="checkout-summary">
        <div className="card" style={{ padding: 20 }}>
          <h2 style={{ marginTop: 0, fontSize: 18 }}>{t.checkout.summary}</h2>
          <ul className="checkout-lines">
            {lines.map((line) => (
              <li key={lineKey(line)}>
                <span>
                  {line.name}
                  {line.variantTitle && <span className="note"> · {line.variantTitle}</span>}
                  <span className="note"> × {line.qty}</span>
                </span>
                <span>{money(line.price * line.qty, config.currency, t.locale)}</span>
              </li>
            ))}
          </ul>
          <div className="coupon-box">
            <label htmlFor="co-coupon" className="note">{t.checkout.discountCode}</label>
            <div className="coupon-row">
              <input
                id="co-coupon"
                value={couponInput}
                placeholder={t.checkout.discountPlaceholder}
                autoComplete="off"
                onChange={(event) => {
                  setCouponInput(event.target.value.toUpperCase())
                  if (coupon) {
                    setCoupon(null)
                    setCouponError('')
                  }
                }}
              />
              <button type="button" className="btn" onClick={() => void applyCoupon()} disabled={couponBusy}>
                {couponBusy ? t.checkout.applying : t.checkout.apply}
              </button>
            </div>
            {coupon && (
              <p className="note coupon-ok">
                {t.checkout.couponApplied(coupon.code)}{' '}
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    setCoupon(null)
                    setCouponInput('')
                    setCouponError('')
                  }}
                >
                  {t.checkout.remove}
                </button>
              </p>
            )}
            {couponError && <p className="note" style={{ color: 'var(--danger, #f87171)' }}>{couponError}</p>}
          </div>
          <div className="summary-row">
            <span>{t.cart.items}</span>
            <span>{cartCount(lines)}</span>
          </div>
          {discount > 0 && (
            <div className="summary-row">
              <span>{t.checkout.discount}{coupon ? ` (${coupon.code})` : ''}</span>
              <span>−{money(discount, config.currency, t.locale)}</span>
            </div>
          )}
          <div className="summary-row">
            <span>{t.checkout.shippingFee}{quote?.zoneName ? ` (${quote.zoneName})` : ''}</span>
            <span>{shipping === 0 ? t.checkout.freeShipping : money(shipping, config.currency, t.locale)}</span>
          </div>
          {taxAmount > 0 && (
            <div className="summary-row">
              <span>
                {taxLabel}
                {quote?.taxRate ? ` (${quote.taxRate}%)` : ''}
                {quote?.taxIncluded ? ` — ${t.checkout.taxIncluded}` : ''}
              </span>
              <span>{money(taxAmount, config.currency, t.locale)}</span>
            </div>
          )}
          <div className="summary-row summary-total">
            <span>{t.checkout.total}</span>
            <span>{money(total, config.currency, t.locale)}</span>
          </div>
          {config.freeShippingOver > 0 && !config.shipping?.zoned && netSubtotal < config.freeShippingOver && (
            <p className="note">
              {t.checkout.freeShippingHint(money(config.freeShippingOver, config.currency, t.locale))}
            </p>
          )}
          {!form.country && (
            <p className="note">{t.checkout.shippingNeedsCountry}</p>
          )}
          <button type="submit" className="btn btn-primary" style={{ width: '100%', marginTop: 14 }} disabled={busy}>
            <Lock size={15} aria-hidden="true" /> {busy ? t.checkout.placing : t.checkout.placeOrder}
          </button>
          <p className="note">{t.checkout.required} {t.checkout.reviewNote}</p>
          <Link className="note" href="/cart">{t.checkout.backToCart}</Link>
        </div>
      </aside>
    </form>
  )
}
