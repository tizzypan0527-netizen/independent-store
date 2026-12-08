'use client'

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, BellRing, Bot, Gauge, History, Mail, RefreshCw, RotateCcw, Trash2 } from 'lucide-react'
import { adminApi } from '@/lib/admin-api'
import type {
  AlertResponse, BotLogResponse, Revision, RevisionDetail, Settings, VitalsReport,
} from '@/lib/types'
import { TextField, errorText, useToast } from '@/components/admin/fields'

// SEO V2 的四个面板：AI 爬虫日志、真实性能、变更历史、告警与周报。
// 拆成独立文件，避免 SeoPanel 继续变大。

const RANGE_OPTIONS = [
  { days: 7, label: '近 7 天' },
  { days: 14, label: '近 14 天' },
  { days: 30, label: '近 30 天' },
  { days: 90, label: '近 90 天' },
]

function RangePicker({ days, onChange }: { days: number; onChange: (days: number) => void }) {
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
      {RANGE_OPTIONS.map((option) => (
        <button
          key={option.days}
          type="button"
          className={`a-btn${days === option.days ? ' a-btn-primary' : ''}`}
          aria-pressed={days === option.days}
          onClick={() => onChange(option.days)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

function StatCards({ cards }: { cards: { label: string; value: number | string; bad?: boolean; hint?: string }[] }) {
  return (
    <div className="a-grid-4" style={{ marginTop: 12 }}>
      {cards.map((card) => (
        <div key={card.label} className="a-card" style={{ padding: 12 }}>
          <div className="a-stat-label">{card.label}</div>
          <div className="a-stat-value" style={{ color: card.bad ? 'var(--a-danger, #c0392b)' : undefined }}>
            {card.value}
          </div>
          {card.hint && <div className="a-hint" style={{ fontSize: 12 }}>{card.hint}</div>}
        </div>
      ))}
    </div>
  )
}

const fmtTime = (iso: string) => (iso ? new Date(iso).toLocaleString('zh-CN') : '—')

// ───────────────────────── AI 爬虫日志 ─────────────────────────

export function SeoBotsPanel() {
  const [days, setDays] = useState(7)
  const [kind, setKind] = useState<'' | 'crawler' | 'referral'>('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<BotLogResponse | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toast = useToast()

  const load = useCallback(async () => {
    setBusy(true)
    setError('')
    try {
      const query = new URLSearchParams({ days: String(days), page: String(page), limit: '40' })
      if (kind) query.set('kind', kind)
      setData(await adminApi.get<BotLogResponse>(`/seo/bots?${query.toString()}`))
    } catch (e) {
      setError(errorText(e, '加载失败'))
    } finally {
      setBusy(false)
    }
  }, [days, kind, page])

  useEffect(() => { void load() }, [load])

  const clearAll = async () => {
    if (!window.confirm('清空所有爬虫日志？这个操作不可撤销。')) return
    try {
      await adminApi.del('/seo/bots')
      toast.show('已清空')
      void load()
    } catch (e) {
      setError(errorText(e, '清空失败'))
    }
  }

  const crawlers = data?.summary.byBot.filter((b) => b.kind === 'crawler') ?? []
  const referrals = data?.summary.byBot.filter((b) => b.kind === 'referral') ?? []
  const maxDaily = Math.max(1, ...(data?.daily ?? []).map((d) => Math.max(d.crawler, d.referral)))
  const totalPages = data ? Math.max(1, Math.ceil(data.log.total / data.limit)) : 1

  return (
    <div role="tabpanel" aria-label="AI 爬虫日志">
      {error && <p className="a-alert a-alert-error" role="alert">{error}</p>}
      {toast.node}

      <section className="a-card">
        <h2><Bot size={18} aria-hidden="true" /> AI 爬虫访问日志</h2>
        <p className="a-hint">
          ChatGPT、Perplexity、Claude 等 AI 的爬虫来过几次、看了哪些页面。
          来的次数越多，说明你的内容越可能被 AI 搜索引用。
        </p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>
          <RangePicker days={days} onChange={(d) => { setDays(d); setPage(1) }} />
          <button type="button" className="a-btn" onClick={() => void load()} disabled={busy}>
            <RefreshCw size={14} aria-hidden="true" /> {busy ? '刷新中…' : '刷新'}
          </button>
          <button type="button" className="a-btn" onClick={() => void clearAll()}>
            <Trash2 size={14} aria-hidden="true" /> 清空日志
          </button>
        </div>

        <StatCards cards={[
          { label: 'AI 爬虫访问', value: crawlers.reduce((sum, b) => sum + b.n, 0), hint: `${crawlers.length} 种爬虫` },
          { label: 'AI 引荐访问', value: referrals.reduce((sum, b) => sum + b.n, 0), hint: `${referrals.length} 个来源` },
          { label: '总记录', value: data?.summary.total ?? 0 },
          { label: '最近访问', value: crawlers[0]?.last ? fmtTime(crawlers[0].last) : '—' },
        ]} />
      </section>

      <section className="a-card">
        <h2>每日趋势</h2>
        {!data?.daily.some((d) => d.crawler || d.referral) ? (
          <p className="a-empty">这段时间还没有 AI 爬虫访问。可以先去 IndexNow 提交网址，或用 llms.txt 引导 AI 发现内容。</p>
        ) : (
          <div style={{ display: 'grid', gap: 6, marginTop: 10 }}>
            {data.daily.map((day) => (
              <div key={day.day} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="a-hint" style={{ width: 84, flexShrink: 0 }}>{day.day.slice(5)}</span>
                <div style={{ flex: 1, display: 'flex', gap: 3, alignItems: 'center' }}>
                  <div style={{ height: 12, borderRadius: 3, background: 'var(--a-accent, #2563eb)', width: `${(day.crawler / maxDaily) * 100}%`, minWidth: day.crawler ? 3 : 0 }} title={`爬虫 ${day.crawler} 次`} />
                  <div style={{ height: 12, borderRadius: 3, background: 'var(--a-ok, #16a34a)', width: `${(day.referral / maxDaily) * 100}%`, minWidth: day.referral ? 3 : 0 }} title={`引荐 ${day.referral} 次`} />
                </div>
                <span className="a-hint" style={{ width: 90, textAlign: 'right', flexShrink: 0 }}>
                  爬虫 {day.crawler} / 引荐 {day.referral}
                </span>
              </div>
            ))}
          </div>
        )}
        <p className="a-hint" style={{ marginTop: 8 }}>蓝色=AI 爬虫，绿色=AI 引荐带来的访问。</p>
      </section>

      <section className="a-card a-card-flush">
        <h2 style={{ padding: '16px 16px 0' }}>爬虫排行</h2>
        {!crawlers.length ? (
          <p className="a-empty">还没有爬虫记录。</p>
        ) : (
          <div className="a-table-wrap">
            <table className="a-table">
              <caption className="sr-only">AI 爬虫访问次数</caption>
              <thead>
                <tr>
                  <th scope="col">爬虫</th>
                  <th scope="col">次数</th>
                  <th scope="col">最近访问</th>
                </tr>
              </thead>
              <tbody>
                {crawlers.map((bot) => (
                  <tr key={`${bot.bot}-${bot.kind}`}>
                    <td><code>{bot.bot}</code></td>
                    <td>{bot.n}</td>
                    <td className="a-hint">{fmtTime(bot.last)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="a-card a-card-flush">
        <h2 style={{ padding: '16px 16px 0' }}>AI 引荐来源</h2>
        <p className="a-hint" style={{ padding: '0 16px' }}>
          从 AI 对话里点进你网站的访问。有记录说明 AI 已经在推荐你了。
        </p>
        {!referrals.length ? (
          <p className="a-empty">暂时没有来自 AI 的引荐访问。</p>
        ) : (
          <div className="a-table-wrap">
            <table className="a-table">
              <caption className="sr-only">AI 引荐来源</caption>
              <thead>
                <tr>
                  <th scope="col">来源</th>
                  <th scope="col">次数</th>
                  <th scope="col">最近</th>
                </tr>
              </thead>
              <tbody>
                {referrals.map((ref) => (
                  <tr key={`${ref.bot}-${ref.kind}`}>
                    <td><code>{ref.bot}</code></td>
                    <td>{ref.n}</td>
                    <td className="a-hint">{fmtTime(ref.last)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="a-card a-card-flush">
        <h2 style={{ padding: '16px 16px 0' }}>访问明细</h2>
        <div style={{ padding: '10px 16px' }}>
          <label className="a-label" htmlFor="bot-kind">筛选</label>
          <select id="bot-kind" className="a-select" value={kind}
            onChange={(e) => { setKind(e.target.value as '' | 'crawler' | 'referral'); setPage(1) }}>
            <option value="">全部</option>
            <option value="crawler">只看 AI 爬虫</option>
            <option value="referral">只看 AI 引荐</option>
          </select>
        </div>
        {!data?.log.items.length ? (
          <p className="a-empty">没有记录。</p>
        ) : (
          <div className="a-table-wrap">
            <table className="a-table">
              <caption className="sr-only">访问明细</caption>
              <thead>
                <tr>
                  <th scope="col">时间</th>
                  <th scope="col">类型</th>
                  <th scope="col">来源</th>
                  <th scope="col">访问页面</th>
                </tr>
              </thead>
              <tbody>
                {data.log.items.map((row) => (
                  <tr key={row.id}>
                    <td className="a-hint">{fmtTime(row.createdAt)}</td>
                    <td><span className="a-badge">{row.kind === 'crawler' ? '爬虫' : '引荐'}</span></td>
                    <td><code>{row.bot}</code></td>
                    <td><code>{row.path}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {totalPages > 1 && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: 12 }}>
            <button type="button" className="a-btn" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>上一页</button>
            <span className="a-hint">第 {page} / {totalPages} 页，共 {data?.log.total ?? 0} 条</span>
            <button type="button" className="a-btn" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>下一页</button>
          </div>
        )}
      </section>
    </div>
  )
}

// ───────────────────────── 性能指标 ─────────────────────────

const ratingText: Record<string, string> = {
  good: '良好',
  'needs-improvement': '待改进',
  poor: '差',
  unknown: '无数据',
}
const ratingColor: Record<string, string> = {
  good: 'var(--a-ok, #16a34a)',
  'needs-improvement': 'var(--a-warn, #d97706)',
  poor: 'var(--a-danger, #c0392b)',
  unknown: 'var(--a-muted, #888)',
}
const metricHint: Record<string, string> = {
  LCP: '主要内容出现的时间，≤2.5 秒为好',
  CLS: '页面跳动程度，≤0.1 为好',
  INP: '点击后响应速度，≤200 毫秒为好',
  FCP: '首次出现文字的时间，≤1.8 秒为好',
  TTFB: '服务器响应时间，≤0.8 秒为好',
}

export function SeoVitalsPanel() {
  const [days, setDays] = useState(28)
  const [data, setData] = useState<VitalsReport | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toast = useToast()

  const load = useCallback(async () => {
    setBusy(true)
    setError('')
    try {
      setData(await adminApi.get<VitalsReport>(`/seo/vitals?days=${days}`))
    } catch (e) {
      setError(errorText(e, '加载失败'))
    } finally {
      setBusy(false)
    }
  }, [days])

  useEffect(() => { void load() }, [load])

  const toggle = async () => {
    if (!data) return
    try {
      const saved = await adminApi.put<Settings>('/settings', { vitalsEnabled: !data.enabled })
      setData({ ...data, enabled: saved.vitalsEnabled })
      toast.show(saved.vitalsEnabled ? '已开启性能采集' : '已关闭性能采集')
    } catch (e) {
      setError(errorText(e, '保存失败'))
    }
  }

  const clear = async () => {
    if (!window.confirm('清空所有性能数据？')) return
    try {
      await adminApi.del('/seo/vitals')
      toast.show('已清空')
      void load()
    } catch (e) {
      setError(errorText(e, '清空失败'))
    }
  }

  const show = (metric: string, value: number) =>
    metric === 'CLS' ? value.toFixed(3) : `${Math.round(value)} ms`

  return (
    <div role="tabpanel" aria-label="性能指标">
      {error && <p className="a-alert a-alert-error" role="alert">{error}</p>}
      {toast.node}

      <section className="a-card">
        <h2><Gauge size={18} aria-hidden="true" /> 真实访问速度（Core Web Vitals）</h2>
        <p className="a-hint">
          数据来自真实访客的浏览器，和 Google 用来评判页面体验的指标一致。
          下面的 p75 表示「75% 的访问都快于这个值」，Google 也用 p75 判断好坏。
        </p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>
          <RangePicker days={days} onChange={setDays} />
          <button type="button" className="a-btn" onClick={() => void load()} disabled={busy}>
            <RefreshCw size={14} aria-hidden="true" /> {busy ? '刷新中…' : '刷新'}
          </button>
          <button type="button" className="a-btn" onClick={() => void toggle()}>
            {data?.enabled ? '暂停采集' : '开启采集'}
          </button>
          <button type="button" className="a-btn" onClick={() => void clear()}>
            <Trash2 size={14} aria-hidden="true" /> 清空
          </button>
        </div>
        {data && !data.enabled && (
          <p className="a-alert" role="status" style={{ marginTop: 10 }}>
            性能采集已关闭，前台不会再记录新数据。想继续收集就点「开启采集」。
          </p>
        )}
      </section>

      {data && data.total === 0 && (
        <section className="a-card">
          <p className="a-empty">
            还没有性能数据。需要有真实访客打开前台页面才会产生记录；
            如果你刚打开开关，先访问几个页面，再回来刷新这里。
          </p>
        </section>
      )}

      {data && data.total > 0 && (
        <>
          <section className="a-card">
            <h2>各指标 p75（{data.total} 条样本）</h2>
            <div className="a-grid-4" style={{ marginTop: 12 }}>
              {data.overall.filter((m) => m.samples > 0).map((m) => (
                <div key={m.metric} className="a-card" style={{ padding: 12 }}>
                  <div className="a-stat-label">{m.metric}</div>
                  <div className="a-stat-value" style={{ color: ratingColor[m.rating] }}>{show(m.metric, m.p75)}</div>
                  <div className="a-hint" style={{ fontSize: 12 }}>
                    {ratingText[m.rating]} · 良好率 {m.goodRate}%
                  </div>
                </div>
              ))}
            </div>
            <div className="a-table-wrap" style={{ marginTop: 12 }}>
              <table className="a-table">
                <caption className="sr-only">性能指标说明</caption>
                <thead>
                  <tr>
                    <th scope="col">指标</th>
                    <th scope="col">p75</th>
                    <th scope="col">中位数</th>
                    <th scope="col">样本</th>
                    <th scope="col">评级</th>
                    <th scope="col">含义</th>
                  </tr>
                </thead>
                <tbody>
                  {data.overall.map((m) => (
                    <tr key={m.metric}>
                      <td><code>{m.metric}</code></td>
                      <td>{m.samples ? show(m.metric, m.p75) : '—'}</td>
                      <td>{m.samples ? show(m.metric, m.median) : '—'}</td>
                      <td>{m.samples}</td>
                      <td style={{ color: ratingColor[m.rating] }}>{ratingText[m.rating]}</td>
                      <td className="a-hint">{metricHint[m.metric] ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="a-card a-card-flush">
            <h2 style={{ padding: '16px 16px 0' }}>手机 vs 电脑</h2>
            <div className="a-table-wrap">
              <table className="a-table">
                <caption className="sr-only">按设备的性能</caption>
                <thead>
                  <tr>
                    <th scope="col">设备</th>
                    <th scope="col">样本</th>
                    <th scope="col">LCP p75</th>
                    <th scope="col">INP p75</th>
                    <th scope="col">CLS p75</th>
                  </tr>
                </thead>
                <tbody>
                  {data.byDevice.map((d) => (
                    <tr key={d.device}>
                      <td>{d.device === 'mobile' ? '手机' : '电脑'}</td>
                      <td>{d.samples}</td>
                      <td>{d.samples ? `${Math.round(d.lcp)} ms` : '—'}</td>
                      <td>{d.samples ? `${Math.round(d.inp)} ms` : '—'}</td>
                      <td>{d.samples ? d.cls.toFixed(3) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="a-card a-card-flush">
            <h2 style={{ padding: '16px 16px 0' }}>最快的页面（按 LCP）</h2>
            <p className="a-hint" style={{ padding: '0 16px' }}>排在前面的就是需要优先优化的页面。</p>
            <div className="a-table-wrap">
              <table className="a-table">
                <caption className="sr-only">各页面 LCP</caption>
                <thead>
                  <tr>
                    <th scope="col">页面</th>
                    <th scope="col">LCP p75</th>
                    <th scope="col">样本</th>
                    <th scope="col">评级</th>
                    <th scope="col">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {data.pages.map((p) => (
                    <tr key={p.path}>
                      <td><code>{p.path}</code></td>
                      <td>{Math.round(p.p75)} ms</td>
                      <td>{p.samples}</td>
                      <td style={{ color: ratingColor[p.rating] }}>{ratingText[p.rating]}</td>
                      <td>
                        <a className="a-btn" href={p.path} target="_blank" rel="noopener">打开页面</a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  )
}

// ───────────────────────── 变更历史 ─────────────────────────

const ENTITY_LABEL: Record<string, string> = { product: '商品', page: '页面', post: '文章' }

export function SeoHistoryPanel() {
  const [entity, setEntity] = useState<'' | 'product' | 'page' | 'post'>('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<{ items: Revision[]; total: number; limit: number } | null>(null)
  const [detail, setDetail] = useState<RevisionDetail | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toast = useToast()

  const load = useCallback(async () => {
    setBusy(true)
    setError('')
    try {
      const query = new URLSearchParams({ page: String(page), limit: '30' })
      if (entity) query.set('entity', entity)
      setData(await adminApi.get<{ items: Revision[]; total: number; limit: number }>(`/seo/revisions?${query.toString()}`))
    } catch (e) {
      setError(errorText(e, '加载失败'))
    } finally {
      setBusy(false)
    }
  }, [entity, page])

  useEffect(() => { void load() }, [load])

  const openDetail = async (id: number) => {
    try {
      setDetail(await adminApi.get<RevisionDetail>(`/seo/revisions/${id}`))
    } catch (e) {
      setError(errorText(e, '打开失败'))
    }
  }

  const restore = async (id: number) => {
    if (!window.confirm('把这几个字段恢复成这一版的内容？恢复后当前内容会被覆盖（也会再记一条历史）。')) return
    try {
      const result = await adminApi.post<{ ok: boolean; message: string }>(`/seo/revisions/${id}/restore`, {})
      toast.show(result.message)
      setDetail(null)
      void load()
    } catch (e) {
      setError(errorText(e, '恢复失败'))
    }
  }

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1

  return (
    <div role="tabpanel" aria-label="变更历史">
      {error && <p className="a-alert a-alert-error" role="alert">{error}</p>}
      {toast.node}

      <section className="a-card">
        <h2><History size={18} aria-hidden="true" /> 内容变更历史</h2>
        <p className="a-hint">
          每次保存商品、页面或文章，都会留下一条记录，写明改了哪几个字段。
          点「对比」能看到改之前的样子，不满意可以一键恢复。
          价格、库存这类业务数据不进历史，避免误恢复。
        </p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>
          <div>
            <label className="a-label" htmlFor="rev-entity">类型</label>
            <select id="rev-entity" className="a-select" value={entity}
              onChange={(e) => { setEntity(e.target.value as '' | 'product' | 'page' | 'post'); setPage(1) }}>
              <option value="">全部</option>
              <option value="product">商品</option>
              <option value="page">页面</option>
              <option value="post">文章</option>
            </select>
          </div>
          <button type="button" className="a-btn" onClick={() => void load()} disabled={busy}>
            <RefreshCw size={14} aria-hidden="true" /> {busy ? '刷新中…' : '刷新'}
          </button>
        </div>
      </section>

      <section className="a-card a-card-flush">
        <h2 style={{ padding: '16px 16px 0' }}>历史记录（{data?.total ?? 0}）</h2>
        {!data?.items.length ? (
          <p className="a-empty">
            还没有记录。去编辑一个商品或页面并保存，这里就会出现改动前的版本。
          </p>
        ) : (
          <div className="a-table-wrap">
            <table className="a-table">
              <caption className="sr-only">内容变更历史</caption>
              <thead>
                <tr>
                  <th scope="col">时间</th>
                  <th scope="col">类型</th>
                  <th scope="col">名称</th>
                  <th scope="col">改了什么</th>
                  <th scope="col">动作</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((row) => (
                  <tr key={row.id}>
                    <td className="a-hint">{fmtTime(row.createdAt)}</td>
                    <td><span className="a-badge">{ENTITY_LABEL[row.entity] ?? row.entity}</span></td>
                    <td>{row.label || '（无标题）'}</td>
                    <td>{row.changed.slice(0, 6).join('、')}{row.changed.length > 6 ? ` 等 ${row.changed.length} 项` : ''}</td>
                    <td>
                      <button type="button" className="a-btn" onClick={() => void openDetail(row.id)}>对比</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {totalPages > 1 && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: 12 }}>
            <button type="button" className="a-btn" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>上一页</button>
            <span className="a-hint">第 {page} / {totalPages} 页</span>
            <button type="button" className="a-btn" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>下一页</button>
          </div>
        )}
      </section>

      {detail && (
        <section className="a-card">
          <h2>对比：{detail.label}</h2>
          <p className="a-hint">
            {ENTITY_LABEL[detail.entity]} · 记录于 {fmtTime(detail.createdAt)}
            {!detail.exists && ' · 原内容已被删除'}
          </p>
          <div className="a-table-wrap" style={{ marginTop: 10 }}>
            <table className="a-table">
              <caption className="sr-only">字段对比</caption>
              <thead>
                <tr>
                  <th scope="col">字段</th>
                  <th scope="col">改之前</th>
                  <th scope="col">现在</th>
                </tr>
              </thead>
              <tbody>
                {detail.fields.map((field) => (
                  <tr key={field.field}>
                    <td>{field.label}</td>
                    <td style={{ maxWidth: 320, wordBreak: 'break-word' }}>
                      {String(field.before || '').slice(0, 400) || <span className="a-hint">（空）</span>}
                    </td>
                    <td style={{ maxWidth: 320, wordBreak: 'break-word' }}>
                      {String(field.current || '').slice(0, 400) || <span className="a-hint">（空）</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button type="button" className="a-btn a-btn-primary" disabled={!detail.exists}
              onClick={() => void restore(detail.id)}>
              <RotateCcw size={14} aria-hidden="true" /> 恢复这一版
            </button>
            <button type="button" className="a-btn" onClick={() => setDetail(null)}>关闭</button>
          </div>
        </section>
      )}
    </div>
  )
}

// ───────────────────────── 告警与周报 ─────────────────────────

const kindLabel: Record<string, string> = { '404': '失效网址', weekly: '周报', test: '测试' }
const statusLabel: Record<string, string> = { sent: '已发送', skipped: '未发信（未配置）', failed: '发送失败', info: '记录' }

export function SeoAlertsPanel() {
  const [data, setData] = useState<AlertResponse | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [preview, setPreview] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toast = useToast()

  const load = useCallback(async () => {
    setError('')
    try {
      const [alerts, s] = await Promise.all([
        adminApi.get<AlertResponse>('/seo/alerts'),
        adminApi.get<Settings>('/settings'),
      ])
      setData(alerts)
      setSettings(s)
    } catch (e) {
      setError(errorText(e, '加载失败'))
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const patch = (next: Partial<Settings>) => setSettings((s) => (s ? { ...s, ...next } : s))

  const save = async () => {
    if (!settings) return
    setBusy(true)
    setError('')
    try {
      await adminApi.put<Settings>('/settings', {
        alertEnabled: settings.alertEnabled,
        alertTo: settings.alertTo,
        alertFrom: settings.alertFrom,
        resendApiKey: settings.resendApiKey,
        alertNotFoundHits: settings.alertNotFoundHits,
        weeklyReportEnabled: settings.weeklyReportEnabled,
      })
      toast.show('已保存')
      void load()
    } catch (e) {
      setError(errorText(e, '保存失败'))
    } finally {
      setBusy(false)
    }
  }

  const run = async (what: 'check' | 'test' | 'weekly') => {
    setBusy(true)
    setError('')
    try {
      if (what === 'check') {
        const r = await adminApi.post<{ checked: number; alerted: string[] }>('/seo/alerts/check', {})
        toast.show(r.alerted.length ? `发现 ${r.alerted.length} 个需要提醒的网址` : `检查了 ${r.checked} 个，暂时不需要提醒`)
      } else if (what === 'test') {
        const r = await adminApi.post<{ status: string; message: string }>('/seo/alerts/test', {})
        toast.show(r.message)
      } else {
        const r = await adminApi.post<{ status: string; message: string; body: string }>('/seo/alerts/weekly', { force: true })
        setPreview(r.body ?? '')
        toast.show(r.message)
      }
      void load()
    } catch (e) {
      setError(errorText(e, '操作失败'))
    } finally {
      setBusy(false)
    }
  }

  const showPreview = async () => {
    try {
      const r = await adminApi.get<{ text: string }>('/seo/alerts/weekly-preview')
      setPreview(r.text)
    } catch (e) {
      setError(errorText(e, '生成失败'))
    }
  }

  return (
    <div role="tabpanel" aria-label="告警与周报">
      {error && <p className="a-alert a-alert-error" role="alert">{error}</p>}
      {toast.node}

      <section className="a-card">
        <h2><BellRing size={18} aria-hidden="true" /> 邮件提醒</h2>
        <p className="a-hint">
          两个用途：失效网址累计命中超过阈值时提醒你加 301；每周把站点诊断汇总发一封。
          发信走 <a href="https://resend.com" target="_blank" rel="noopener">Resend</a>（每月有免费额度）：
          注册后创建 API Key，再把发件人域名验证一下就能用。
          <strong>不填也能用</strong>——只是不发邮件，提醒会留在下面的记录里。
        </p>
        {settings && (
          <div style={{ display: 'grid', gap: 12, marginTop: 12 }}>
            <label className="a-label" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="checkbox" checked={settings.alertEnabled}
                onChange={(e) => patch({ alertEnabled: e.target.checked })} />
              启用失效网址告警
            </label>
            <label className="a-label" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="checkbox" checked={settings.weeklyReportEnabled}
                onChange={(e) => patch({ weeklyReportEnabled: e.target.checked })} />
              每周自动发诊断周报
            </label>
            <TextField id="alert-to" label="收件邮箱" value={settings.alertTo}
              onChange={(v) => patch({ alertTo: v })} placeholder="you@example.com"
              hint="告警和周报都发到这个邮箱" />
            <TextField id="alert-from" label="发件人" value={settings.alertFrom}
              onChange={(v) => patch({ alertFrom: v })} placeholder="Store Alerts <alerts@yourdomain.com>"
              hint="必须是 Resend 里验证过的域名" />
            <TextField id="resend-key" label="Resend API Key" value={settings.resendApiKey}
              onChange={(v) => patch({ resendApiKey: v })} type="password"
              hint="只存在你自己的数据库里，不会外传" />
            <TextField id="alert-hits" label="命中多少次才提醒" value={settings.alertNotFoundHits}
              onChange={(v) => patch({ alertNotFoundHits: v })} placeholder="20"
              hint="同一个失效网址累计被访问这么多次，才发一次邮件（24 小时内不重复）" />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="a-btn a-btn-primary" onClick={() => void save()} disabled={busy}>保存设置</button>
              <button type="button" className="a-btn" onClick={() => void run('test')} disabled={busy}>
                <Mail size={14} aria-hidden="true" /> 发一封测试邮件
              </button>
              <button type="button" className="a-btn" onClick={() => void run('check')} disabled={busy}>
                立即检查失效网址
              </button>
              <button type="button" className="a-btn" onClick={() => void showPreview()} disabled={busy}>
                预览周报
              </button>
              <button type="button" className="a-btn" onClick={() => void run('weekly')} disabled={busy}>
                现在发周报
              </button>
            </div>
          </div>
        )}
        {data && !data.config.hasKey && (
          <p className="a-alert" role="status" style={{ marginTop: 10 }}>
            还没填 Resend API Key，提醒只会记录在下面，不会发邮件。
          </p>
        )}
      </section>

      {preview && (
        <section className="a-card">
          <h2>周报内容预览</h2>
          <pre style={{ whiteSpace: 'pre-wrap', fontSize: 13, lineHeight: 1.7 }}>{preview}</pre>
        </section>
      )}

      <section className="a-card a-card-flush">
        <h2 style={{ padding: '16px 16px 0' }}>提醒记录（最近 100 条）</h2>
        {!data?.items.length ? (
          <p className="a-empty">还没有提醒记录。</p>
        ) : (
          <div className="a-table-wrap">
            <table className="a-table">
              <caption className="sr-only">告警记录</caption>
              <thead>
                <tr>
                  <th scope="col">时间</th>
                  <th scope="col">类型</th>
                  <th scope="col">内容</th>
                  <th scope="col">状态</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((row) => (
                  <tr key={row.id}>
                    <td className="a-hint">{fmtTime(row.createdAt)}</td>
                    <td><span className="a-badge">{kindLabel[row.kind] ?? row.kind}</span></td>
                    <td style={{ maxWidth: 420, wordBreak: 'break-word' }}>{row.subject}</td>
                    <td>
                      <span className={`a-badge${row.status === 'failed' ? ' a-badge-danger' : ''}`}>
                        {statusLabel[row.status] ?? row.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="a-card">
        <h2><AlertTriangle size={18} aria-hidden="true" /> 说明</h2>
        <ul className="a-hint" style={{ lineHeight: 1.9, paddingLeft: 18 }}>
          <li>后台启动后会每 30 分钟自动检查一次，不需要你手动点。</li>
          <li>同一个失效网址 24 小时内只提醒一次，避免刷屏。</li>
          <li>周报最短间隔 6 天，服务器重启也不会重复发。</li>
          <li>所有提醒都会留记录，即使没配邮件也能看到发生过什么。</li>
        </ul>
      </section>
    </div>
  )
}
