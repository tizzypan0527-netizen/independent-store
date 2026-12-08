'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { Check, Search, Star, Trash2, X } from 'lucide-react'
import { adminApi } from '@/lib/admin-api'
import { dateTime } from '@/lib/format'
import type { Review, ReviewListResult } from '@/lib/types'
import { errorText, useToast } from '@/components/admin/fields'

const TABS: { key: string; label: string }[] = [
  { key: 'pending', label: '待审核' },
  { key: 'approved', label: '已通过' },
  { key: 'rejected', label: '已拒绝' },
  { key: 'all', label: '全部' },
]

/** 商品评价审核：通过后才在前台显示，也会进入 AggregateRating 结构化数据 */
export default function ReviewsPage() {
  const [status, setStatus] = useState('pending')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<ReviewListResult | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [replyFor, setReplyFor] = useState<string | null>(null)
  const [replyText, setReplyText] = useState('')
  const toast = useToast()

  const load = useCallback(() => {
    const p = new URLSearchParams({ status, page: String(page), limit: '20' })
    if (query) p.set('search', query)
    adminApi.get<ReviewListResult>(`/reviews?${p}`).then(setData).catch((e) => setError(errorText(e)))
  }, [status, query, page])

  useEffect(load, [load])

  const onSearch = (e: FormEvent) => {
    e.preventDefault()
    setPage(1)
    setQuery(search.trim())
  }

  const patch = async (review: Review, body: Record<string, unknown>, message: string) => {
    setBusy(true)
    setError('')
    try {
      await adminApi.put(`/reviews/${review.id}`, body)
      toast.show(message)
      load()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (review: Review) => {
    if (!window.confirm(`确定删除 ${review.name} 的评价？删除后无法恢复。`)) return
    try {
      await adminApi.del(`/reviews/${review.id}`)
      toast.show('已删除')
      load()
    } catch (e) {
      setError(errorText(e))
    }
  }

  const saveReply = async (review: Review) => {
    await patch(review, { reply: replyText }, '回复已保存')
    setReplyFor(null)
    setReplyText('')
  }

  const items = data?.items ?? []
  const pages = data ? Math.max(1, Math.ceil(data.total / 20)) : 1

  return (
    <>
      <div className="a-page-head">
        <h1>商品评价</h1>
        <span className="a-sub-title">通过后的评价才显示在前台，并计入 Google 星级评分</span>
      </div>

      {error && <p className="a-alert a-alert-error" role="alert" style={{ marginBottom: 12 }}>{error}</p>}

      <div className="a-card a-card-flush">
        <div className="a-tabs" role="tablist" aria-label="评价状态">
          {TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              className="a-tab"
              aria-selected={status === tab.key}
              onClick={() => { setStatus(tab.key); setPage(1) }}
            >
              {tab.label}{data ? ` (${data.counts[tab.key] ?? 0})` : ''}
            </button>
          ))}
        </div>

        <form className="a-filters" onSubmit={onSearch} role="search">
          <label className="sr-only" htmlFor="review-search">搜索评价</label>
          <input id="review-search" className="a-input" type="search" placeholder="搜索顾客、邮箱、内容或商品名"
            value={search} onChange={(e) => setSearch(e.target.value)} />
          <button type="submit" className="a-btn"><Search size={15} aria-hidden="true" /> 搜索</button>
          {query && <button type="button" className="a-btn" onClick={() => { setSearch(''); setQuery(''); setPage(1) }}>清除</button>}
        </form>

        {!data ? (
          <p className="a-hint" role="status" style={{ padding: 16 }}>加载中…</p>
        ) : items.length === 0 ? (
          <p className="a-empty">{status === 'pending' ? '没有待审核的评价' : '没有评价'}</p>
        ) : (
          <ul className="a-review-list">
            {items.map((review) => (
              <li key={review.id} className="a-card" style={{ margin: 14 }}>
                <div className="a-review-head">
                  <span className="a-review-stars" aria-label={`${review.rating} 星`}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star key={n} size={14} aria-hidden="true" fill={n <= review.rating ? 'currentColor' : 'none'} />
                    ))}
                  </span>
                  <strong>{review.title || '（无标题）'}</strong>
                  <span className="a-badge">{review.status === 'pending' ? '待审核' : review.status === 'approved' ? '已通过' : '已拒绝'}</span>
                  {review.verified && <span className="a-badge a-badge-success">已验证购买</span>}
                </div>
                <p style={{ margin: '8px 0', whiteSpace: 'pre-wrap' }}>{review.comment}</p>
                <p className="a-hint" style={{ margin: '0 0 10px' }}>
                  {review.name} · {review.email} · {dateTime(review.createdAt)}
                  {review.productSlug && (
                    <>
                      {' · '}
                      <Link href={`/products/${review.productSlug}`} target="_blank" rel="noopener">{review.productName}</Link>
                    </>
                  )}
                </p>

                {review.reply && (
                  <p className="a-hint" style={{ borderLeft: '3px solid var(--accent)', paddingLeft: 10, margin: '0 0 10px' }}>
                    商家回复：{review.reply}
                  </p>
                )}

                {replyFor === review.id ? (
                  <div style={{ display: 'grid', gap: 8 }}>
                    <label className="sr-only" htmlFor={`reply-${review.id}`}>回复内容</label>
                    <textarea
                      id={`reply-${review.id}`}
                      className="a-input"
                      rows={3}
                      maxLength={2000}
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder="公开回复会显示在评价下方"
                    />
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" className="a-btn a-btn-primary" disabled={busy} onClick={() => void saveReply(review)}>保存回复</button>
                      <button type="button" className="a-btn" onClick={() => { setReplyFor(null); setReplyText('') }}>取消</button>
                    </div>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {review.status !== 'approved' && (
                      <button type="button" className="a-btn a-btn-primary" disabled={busy}
                        onClick={() => void patch(review, { status: 'approved' }, '已通过')}>
                        <Check size={15} aria-hidden="true" /> 通过
                      </button>
                    )}
                    {review.status !== 'rejected' && (
                      <button type="button" className="a-btn" disabled={busy}
                        onClick={() => void patch(review, { status: 'rejected' }, '已拒绝')}>
                        <X size={15} aria-hidden="true" /> 拒绝
                      </button>
                    )}
                    <button type="button" className="a-btn" onClick={() => { setReplyFor(review.id); setReplyText(review.reply) }}>
                      回复
                    </button>
                    <button type="button" className="a-btn a-btn-danger" onClick={() => void remove(review)}>
                      <Trash2 size={15} aria-hidden="true" /> 删除
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        {data && data.total > 20 && (
          <nav className="a-pager" aria-label="分页" style={{ padding: '0 14px 14px' }}>
            <span className="a-hint">第 {page} / {pages} 页，共 {data.total} 条</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="a-btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>上一页</button>
              <button type="button" className="a-btn" disabled={page >= pages} onClick={() => setPage(page + 1)}>下一页</button>
            </div>
          </nav>
        )}
      </div>
      {toast.node}
    </>
  )
}
