'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Send } from 'lucide-react'
import { t } from '@/lib/i18n'

interface Props {
  productId?: string
  productName?: string
  moq?: number | null
  title: string
  intro: string
  successText: string
  whatsapp?: string
}

type State = { kind: 'idle' } | { kind: 'sending' } | { kind: 'done' } | { kind: 'error'; message: string }

/** 商品页询盘表单：零售访客看不到也不影响购买；B2B 访客直接留需求 */
export function InquiryForm({ productId, productName, moq, title, intro, successText, whatsapp }: Props) {
  const [state, setState] = useState<State>({ kind: 'idle' })
  const startedAt = useRef(0)
  const statusRef = useRef<HTMLParagraphElement>(null)

  useEffect(() => {
    startedAt.current = Date.now()
  }, [])

  useEffect(() => {
    if (state.kind === 'done' || state.kind === 'error') statusRef.current?.focus()
  }, [state])

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const formEl = e.currentTarget
    if (!formEl.reportValidity()) return
    const f = new FormData(formEl)
    setState({ kind: 'sending' })
    try {
      const res = await fetch('/api/public/inquiries', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          productId,
          name: f.get('name'),
          email: f.get('email'),
          company: f.get('company'),
          phone: f.get('phone'),
          country: f.get('country'),
          quantity: f.get('quantity'),
          message: f.get('message'),
          website: f.get('website'), // 防垃圾隐藏字段
          elapsedMs: Date.now() - startedAt.current,
          sourceUrl: window.location.href,
          referrer: document.referrer,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error((data as { error?: string }).error || t.inquiry.failed)
      formEl.reset()
      setState({ kind: 'done' })
    } catch (err) {
      setState({ kind: 'error', message: err instanceof Error ? err.message : t.inquiry.failed })
    }
  }

  const waDigits = (whatsapp ?? '').replace(/[^\d]/g, '')
  const waText = encodeURIComponent(t.inquiry.whatsappText(productName))

  return (
    <section className="inquiry" id="inquiry" aria-labelledby="inquiry-title">
      <h2 id="inquiry-title">{title}</h2>
      {intro && <p className="muted">{intro}</p>}
      {moq ? <p className="inquiry-moq">{t.product.moq(moq)}</p> : null}

      {state.kind === 'done' ? (
        <p ref={statusRef} tabIndex={-1} className="inquiry-done" role="status">
          {successText}
        </p>
      ) : (
        <form onSubmit={onSubmit} className="inquiry-form">
          {productName && (
            <p className="muted" style={{ fontSize: 14 }}>
              {t.inquiry.product}: <strong>{productName}</strong>
            </p>
          )}
          <div className="inquiry-grid">
            <Field id="iq-name" name="name" label={t.inquiry.name} required autoComplete="name" maxLength={100} />
            <Field id="iq-email" name="email" label={t.inquiry.email} type="email" required autoComplete="email" maxLength={254} />
            <Field id="iq-company" name="company" label={t.inquiry.company} autoComplete="organization" maxLength={200} />
            <Field id="iq-phone" name="phone" label={t.inquiry.phone} type="tel" autoComplete="tel" maxLength={50} />
            <Field id="iq-country" name="country" label={t.inquiry.country} autoComplete="country-name" maxLength={100} />
            <Field id="iq-qty" name="quantity" label={t.inquiry.quantity} maxLength={100} placeholder={t.inquiry.qtyPlaceholder(moq)} />
          </div>
          <div className="inquiry-field">
            <label htmlFor="iq-msg">
              {t.inquiry.message}<span aria-hidden="true"> *</span>
            </label>
            <textarea id="iq-msg" name="message" required minLength={10} maxLength={5000} rows={5}
              placeholder={t.inquiry.messagePlaceholder} />
          </div>
          {/* 隐藏字段：真人看不到，机器人会自动填写 */}
          <div className="inquiry-hp" aria-hidden="true">
            <label htmlFor="iq-website">{t.inquiry.honeypot}</label>
            <input id="iq-website" name="website" type="text" tabIndex={-1} autoComplete="off" />
          </div>
          <p className="muted" style={{ fontSize: 13 }}>{t.inquiry.required}</p>
          <div className="inquiry-actions">
            <button type="submit" className="btn btn-primary" disabled={state.kind === 'sending'}>
              <Send size={17} aria-hidden="true" />
              {state.kind === 'sending' ? t.inquiry.sending : t.inquiry.submit}
            </button>
            {waDigits.length >= 6 && (
              <a className="btn btn-ghost" href={`https://wa.me/${waDigits}?text=${waText}`} target="_blank" rel="noopener noreferrer">
                {t.inquiry.whatsapp}<span className="sr-only"> {t.newTab}</span>
              </a>
            )}
          </div>
          {state.kind === 'error' && (
            <p ref={statusRef} tabIndex={-1} className="inquiry-error" role="alert">
              {state.message}
            </p>
          )}
        </form>
      )}
    </section>
  )
}

function Field({ id, label, required, ...rest }: { id: string; label: string; required?: boolean } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="inquiry-field">
      <label htmlFor={id}>
        {label}
        {required && <span aria-hidden="true"> *</span>}
      </label>
      <input id={id} required={required} {...rest} />
    </div>
  )
}
