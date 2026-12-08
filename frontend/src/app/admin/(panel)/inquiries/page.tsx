'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Download, Mail } from 'lucide-react'
import { adminApi } from '@/lib/admin-api'
import { dateTime } from '@/lib/format'
import type { Inquiry, InquiryStatus, Paged } from '@/lib/types'
import { errorText, useToast } from '@/components/admin/fields'

type Tab = 'all' | InquiryStatus
const STATUS: Record<InquiryStatus, [string, string]> = {
  new: ['新询盘', 'a-badge-warn'],
  contacted: ['已联系', ''],
  quoted: ['已报价', ''],
  won: ['已成交', 'a-badge-success'],
  lost: ['未成交', ''],
  spam: ['垃圾', 'a-badge-danger'],
}
const TABS: Tab[] = ['all', 'new', 'contacted', 'quoted', 'won', 'lost', 'spam']

interface ListResult extends Paged<Inquiry> {
  counts: Record<Tab, number>
}

export default function InquiriesPage() {
  const [tab, setTab] = useState<Tab>('all')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<ListResult | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [openId, setOpenId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const toast = useToast()

  const load = useCallback(() => {
    const p = new URLSearchParams({ status: tab, page: String(page), limit: '20' })
    if (query) p.set('search', query)
    adminApi.get<ListResult>(`/inquiries?${p}`).then((r) => {
      setData(r)
      setSelected([])
    }).catch((e) => setError(errorText(e)))
  }, [tab, query, page])

  useEffect(load, [load])

  const onSearch = (e: FormEvent) => {
    e.preventDefault()
    setPage(1)
    setQuery(search.trim())
  }

  const bulk = async (action: string, label: string) => {
    if (!selected.length) return
    if (action === 'delete' && !confirm(`确定删除选中的 ${selected.length} 条询盘？删除后无法恢复。`)) return
    try {
      await adminApi.post('/inquiries/bulk', { ids: selected, action })
      toast.show(`已${label} ${selected.length} 条`)
      load()
    } catch (e) {
      setError(errorText(e))
    }
  }

  const exportHref = `/api/admin/inquiries/export?${new URLSearchParams({ status: tab, ...(query ? { search: query } : {}) })}`
  const items = data?.items ?? []
  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1
  const open = items.find((i) => i.id === openId) ?? null

  return (
    <>
      <div className="a-page-head">
        <h1>询盘</h1>
        <span className="a-sub-title">来自商品页询盘表单的 B2B 需求</span>
        <div className="a-actions">
          <a href={exportHref} className="a-btn" download>
            <Download size={16} aria-hidden="true" /> 导出 CSV
          </a>
        </div>
      </div>

      {error && <p className="a-alert a-alert-error" role="alert" style={{ marginBottom: 12 }}>{error}</p>}

      <div className="a-two-col">
        <div className="a-card a-card-flush">
          <div className="a-tabs" role="tablist" aria-label="询盘状态">
            {TABS.map((t) => (
              <button key={t} type="button" role="tab" className="a-tab" aria-selected={tab === t}
                onClick={() => { setTab(t); setPage(1); setOpenId(null) }}>
                {t === 'all' ? '全部' : STATUS[t][0]}{data ? ` (${data.counts[t] ?? 0})` : ''}
              </button>
            ))}
          </div>
          <form className="a-filters" onSubmit={onSearch} role="search">
            <label className="sr-only" htmlFor="iq-search">搜索询盘</label>
            <input id="iq-search" className="a-input" type="search" placeholder="搜索姓名、邮箱、公司、商品、内容"
              value={search} onChange={(e) => setSearch(e.target.value)} />
            <button type="submit" className="a-btn">搜索</button>
          </form>

          {selected.length > 0 && (
            <div className="a-bulkbar" role="region" aria-label="批量操作">
              <strong>已选 {selected.length} 条</strong>
              <button type="button" className="a-btn" onClick={() => bulk('status_contacted', '标记为已联系')}>标记已联系</button>
              <button type="button" className="a-btn" onClick={() => bulk('status_spam', '标记为垃圾')}>标记垃圾</button>
              <button type="button" className="a-btn a-btn-danger" onClick={() => bulk('delete', '删除')}>删除</button>
            </div>
          )}

          <div className="a-table-wrap">
            <table className="a-table">
              <caption className="sr-only">询盘列表</caption>
              <thead>
                <tr>
                  <th scope="col" style={{ width: 40 }}>
                    <input type="checkbox" aria-label="全选本页询盘" checked={items.length > 0 && selected.length === items.length}
                      onChange={(e) => setSelected(e.target.checked ? items.map((i) => i.id) : [])} />
                  </th>
                  <th scope="col">客户</th>
                  <th scope="col">商品</th>
                  <th scope="col">状态</th>
                  <th scope="col">时间</th>
                </tr>
              </thead>
              <tbody>
                {!data ? (
                  <tr><td colSpan={5} className="a-hint" role="status">加载中…</td></tr>
                ) : items.length === 0 ? (
                  <tr><td colSpan={5} className="a-empty">暂无询盘</td></tr>
                ) : items.map((i) => (
                  <tr key={i.id} aria-current={openId === i.id ? 'true' : undefined}>
                    <td>
                      <input type="checkbox" aria-label={`选择 ${i.name} 的询盘`} checked={selected.includes(i.id)}
                        onChange={(e) => setSelected((s) => (e.target.checked ? [...s, i.id] : s.filter((x) => x !== i.id)))} />
                    </td>
                    <td>
                      <button type="button" className="a-link-btn a-name-link" onClick={() => setOpenId(i.id)}>
                        {i.name}{i.company ? ` · ${i.company}` : ''}
                      </button>
                      <div className="a-hint">{i.email}{i.country ? ` · ${i.country}` : ''}</div>
                    </td>
                    <td>{i.productName || <span className="a-hint">—</span>}{i.quantity && <div className="a-hint">数量：{i.quantity}</div>}</td>
                    <td><span className={`a-badge ${STATUS[i.status][1]}`}>{STATUS[i.status][0]}</span></td>
                    <td className="a-hint">{dateTime(i.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data && data.total > data.limit && (
            <nav className="a-pager" aria-label="分页">
              <span className="a-hint">第 {page} / {pages} 页，共 {data.total} 条</span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="a-btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>上一页</button>
                <button type="button" className="a-btn" disabled={page >= pages} onClick={() => setPage(page + 1)}>下一页</button>
              </div>
            </nav>
          )}
        </div>

        <aside>
          {open ? (
            <InquiryDetail key={open.id} inquiry={open} onSaved={(msg) => { toast.show(msg); load() }} onError={setError} />
          ) : (
            <div className="a-card">
              <h2>询盘详情</h2>
              <p className="a-hint">点击左侧客户名称查看详情、修改跟进状态和写备注。新询盘会显示在概览页。</p>
            </div>
          )}
        </aside>
      </div>
      {toast.node}
    </>
  )
}

function InquiryDetail({ inquiry, onSaved, onError }: { inquiry: Inquiry; onSaved: (msg: string) => void; onError: (msg: string) => void }) {
  const [status, setStatus] = useState<InquiryStatus>(inquiry.status)
  const [note, setNote] = useState(inquiry.note)
  const [saving, setSaving] = useState(false)

  const save = async () => {
    setSaving(true)
    try {
      await adminApi.put(`/inquiries/${inquiry.id}`, { status, note })
      onSaved('已保存')
    } catch (e) {
      onError(errorText(e, '保存失败'))
    } finally {
      setSaving(false)
    }
  }

  const subject = encodeURIComponent(`回复：${inquiry.productName || '您的询价'}`)
  const body = encodeURIComponent(`${inquiry.name} 您好，\n\n感谢您的询价。\n\n————\n您的需求：\n${inquiry.message}`)
  const rows: [string, string][] = [
    ['邮箱', inquiry.email], ['公司', inquiry.company], ['电话 / WhatsApp', inquiry.phone], ['国家 / 地区', inquiry.country],
    ['采购数量', inquiry.quantity], ['商品', inquiry.productName], ['提交时间', dateTime(inquiry.createdAt)],
  ]

  return (
    <section className="a-card" aria-labelledby="iq-detail-title">
      <h2 id="iq-detail-title">{inquiry.name}</h2>
      <dl className="a-dl">
        {rows.filter(([, v]) => v).map(([k, v]) => (
          <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
        ))}
        {inquiry.productSlug && (
          <div><dt>商品页</dt><dd><a href={`/products/${inquiry.productSlug}`} target="_blank" rel="noopener" className="a-name-link">打开<span className="sr-only">（新标签页）</span></a></dd></div>
        )}
      </dl>
      <h3 style={{ margin: '14px 0 6px', fontSize: 13 }}>需求说明</h3>
      <p className="a-message">{inquiry.message}</p>

      <a href={`mailto:${inquiry.email}?subject=${subject}&body=${body}`} className="a-btn a-btn-primary" style={{ marginTop: 14 }}>
        <Mail size={15} aria-hidden="true" /> 用邮件回复
      </a>

      <div className="a-field" style={{ marginTop: 16 }}>
        <label className="a-label" htmlFor="iq-status">跟进状态</label>
        <select id="iq-status" className="a-select" value={status} onChange={(e) => setStatus(e.target.value as InquiryStatus)}>
          {(Object.keys(STATUS) as InquiryStatus[]).map((s) => <option key={s} value={s}>{STATUS[s][0]}</option>)}
        </select>
      </div>
      <div className="a-field">
        <label className="a-label" htmlFor="iq-note">内部备注</label>
        <textarea id="iq-note" className="a-textarea" value={note} maxLength={5000} onChange={(e) => setNote(e.target.value)}
          placeholder="报价、沟通记录等（客户看不到）" />
      </div>
      <button type="button" className="a-btn" style={{ marginTop: 12 }} disabled={saving} onClick={save}>{saving ? '保存中…' : '保存'}</button>
    </section>
  )
}
