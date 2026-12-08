'use client'

import { useState, type FormEvent } from 'react'
import { Star } from 'lucide-react'
import type { Review } from '@/lib/types'
import { t } from '@/lib/i18n'

/**
 * 商品评价：星级汇总 + 列表 + 提交表单
 *
 * 提交走 /api/public/products/:slug/reviews，后端有蜜罐、耗时和限流三重防刷；
 * 是否直接显示由后台的「自动通过」开关决定。
 */
export function ReviewsSection({
  slug,
  productName,
  reviews,
  rating,
  enabled,
}: {
  slug: string
  productName: string
  reviews: Review[]
  rating: { count: number; average: number }
  enabled: boolean
}) {
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ name: '', email: '', rating: 5, title: '', comment: '', website: '' })
  const [startedAt] = useState(() => Date.now())
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  if (!enabled) return null

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const res = await fetch(`/api/public/products/${encodeURIComponent(slug)}/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, elapsedMs: Date.now() - startedAt }),
      })
      const payload = (await res.json().catch(() => ({}))) as { status?: string; error?: string }
      if (!res.ok) throw new Error(payload.error || t.reviews.failed)
      setMessage(payload.status === 'approved' ? t.reviews.published : t.reviews.pending)
      setForm({ name: '', email: '', rating: 5, title: '', comment: '', website: '' })
      setOpen(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : t.reviews.failed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="reviews" id="reviews" aria-labelledby="reviews-title">
      <div className="reviews-head">
        <div>
          <h2 id="reviews-title">{t.reviews.title}</h2>
          {rating.count > 0 ? (
            <p className="reviews-summary">
              <Stars value={rating.average} />
              <strong>{rating.average.toFixed(1)}</strong>
              <span className="muted">{t.reviews.basedOn(rating.count)}</span>
            </p>
          ) : (
            <p className="muted">{t.reviews.none}</p>
          )}
        </div>
        <button type="button" className="btn" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {open ? t.reviews.cancel : t.reviews.write}
        </button>
      </div>

      {message && <p className="reviews-message" role="status">{message}</p>}
      {error && <p className="reviews-message is-error" role="alert">{error}</p>}

      {open && (
        <form className="review-form" onSubmit={submit}>
          {/* 蜜罐：真人看不见，机器人会填 */}
          <input
            type="text"
            name="website"
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            className="review-honeypot"
            value={form.website}
            onChange={(e) => setForm((f) => ({ ...f, website: e.target.value }))}
          />
          <div className="review-row">
            <label>
              {t.reviews.rating}
              <select
                value={form.rating}
                onChange={(e) => setForm((f) => ({ ...f, rating: Number(e.target.value) }))}
              >
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>{`${'★'.repeat(n)} ${n}`}</option>
                ))}
              </select>
            </label>
            <label>
              {t.reviews.name}
              <input required maxLength={80} value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
            </label>
            <label>
              {t.reviews.email}
              <input required type="email" maxLength={200} value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
            </label>
          </div>
          <label className="review-full">
            {t.reviews.headline}
            <input maxLength={200} value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} />
          </label>
          <label className="review-full">
            {t.reviews.body}
            <textarea
              required
              minLength={10}
              maxLength={4000}
              rows={4}
              placeholder={t.reviews.placeholder(productName)}
              value={form.comment}
              onChange={(e) => setForm((f) => ({ ...f, comment: e.target.value }))}
            />
          </label>
          <p className="note">{t.reviews.note}</p>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? t.reviews.submitting : t.reviews.submit}
          </button>
        </form>
      )}

      {reviews.length > 0 && (
        <ul className="review-list">
          {reviews.map((review) => (
            <li key={review.id}>
              <div className="review-meta">
                <Stars value={review.rating} />
                <strong>{review.title || t.reviews.anonymousTitle}</strong>
                <span className="muted">
                  {review.name}
                  {review.verified && <span className="review-verified">{t.reviews.verified}</span>}
                  {' · '}
                  {new Date(review.createdAt).toLocaleDateString(t.locale, { dateStyle: 'medium' })}
                </span>
              </div>
              <p>{review.comment}</p>
              {review.reply && (
                <p className="review-reply">
                  <strong>{t.reviews.reply}</strong> {review.reply}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Stars({ value }: { value: number }) {
  const rounded = Math.round(value)
  return (
    <span className="stars" aria-label={t.reviews.stars(value)} role="img">
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          size={15}
          aria-hidden="true"
          className={n <= rounded ? 'is-on' : 'is-off'}
          fill={n <= rounded ? 'currentColor' : 'none'}
        />
      ))}
    </span>
  )
}
