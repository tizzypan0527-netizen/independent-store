'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, ExternalLink, KeyRound, Plus, RefreshCw, Send, Sparkles, Trash2, Wand2 } from 'lucide-react'
import { adminApi } from '@/lib/admin-api'
import type { AuditReport, Redirect, SeoOverview, Settings } from '@/lib/types'
import { TextField, errorText, useToast } from '@/components/admin/fields'
import { SeoAlertsPanel, SeoBotsPanel, SeoHistoryPanel, SeoVitalsPanel } from '@/components/admin/SeoInsights'
import { SeoFeedPanel, SeoKeywordsPanel, SeoSearchDataPanel, SeoVisibilityPanel } from '@/components/admin/SeoV3'

export type SeoTab =
  | 'health' | 'audit' | 'content' | 'redirects' | 'robots' | 'crawlers' | 'llms' | 'indexnow' | 'assistant'
  | 'bots' | 'vitals' | 'history' | 'alerts'
  | 'keywords' | 'visibility' | 'search-data' | 'feed'

const TABS: { id: SeoTab; label: string; href: string }[] = [
  { id: 'health', label: '健康检查', href: '/admin/seo' },
  { id: 'audit', label: '问题扫描', href: '/admin/seo/audit' },
  { id: 'content', label: '内容与图片', href: '/admin/seo/content' },
  { id: 'keywords', label: '关键词与内链', href: '/admin/seo/keywords' },
  { id: 'visibility', label: 'AI 可见性', href: '/admin/seo/visibility' },
  { id: 'bots', label: 'AI 爬虫日志', href: '/admin/seo/bots' },
  { id: 'vitals', label: '性能指标', href: '/admin/seo/vitals' },
  { id: 'search-data', label: '搜索数据', href: '/admin/seo/search-data' },
  { id: 'feed', label: '商品 Feed', href: '/admin/seo/feed' },
  { id: 'history', label: '变更历史', href: '/admin/seo/history' },
  { id: 'alerts', label: '告警与周报', href: '/admin/seo/alerts' },
  { id: 'redirects', label: '301 重定向', href: '/admin/seo/redirects' },
  { id: 'robots', label: 'robots.txt', href: '/admin/seo/robots' },
  { id: 'crawlers', label: 'AI 爬虫', href: '/admin/seo/crawlers' },
  { id: 'llms', label: 'llms.txt', href: '/admin/seo/llms' },
  { id: 'indexnow', label: 'IndexNow', href: '/admin/seo/indexnow' },
  { id: 'assistant', label: 'AI 助手', href: '/admin/seo/assistant' },
]

const parsePolicy = (raw: string): Record<string, 'allow' | 'block'> => {
  try {
    const value: unknown = JSON.parse(raw || '{}')
    if (!value || typeof value !== 'object') return {}
    const out: Record<string, 'allow' | 'block'> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === 'allow' || v === 'block') out[k] = v
    }
    return out
  } catch {
    return {}
  }
}

export default function SeoPanel({ initialTab = 'health' }: { initialTab?: SeoTab }) {
  const router = useRouter()
  const tab: SeoTab = TABS.some((t) => t.id === initialTab) ? initialTab : 'health'
  const [overview, setOverview] = useState<SeoOverview | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [redirects, setRedirects] = useState<Redirect[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [pushResult, setPushResult] = useState('')
  const [form, setForm] = useState({ fromPath: '', toPath: '', statusCode: 301, note: '' })
  const [policy, setPolicy] = useState<Record<string, 'allow' | 'block'>>({})
  // AI 助手
  const [aiBusy, setAiBusy] = useState(false)
  const [aiResult, setAiResult] = useState('')
  const [aiItems, setAiItems] = useState<{ type: 'product' | 'page' | 'post'; id: string; label: string }[]>([])
  const [aiPicked, setAiPicked] = useState<Record<string, boolean>>({})
  const [aiOutputs, setAiOutputs] = useState<{ label: string; title: string; description: string }[]>([])
  const [suggestFrom, setSuggestFrom] = useState('')
  const [suggestion, setSuggestion] = useState('')
  // V1 审计
  const [audit, setAudit] = useState<AuditReport | null>(null)
  const [auditBusy, setAuditBusy] = useState(false)
  const [robotsPath, setRobotsPath] = useState('/products')
  const [robotsBot, setRobotsBot] = useState('GPTBot')
  const [robotsResult, setRobotsResult] = useState('')
  const toast = useToast()

  const load = useCallback(async () => {
    setError('')
    try {
      const [o, s, r, c] = await Promise.all([
        adminApi.get<SeoOverview>('/seo/overview'),
        adminApi.get<Settings>('/settings'),
        adminApi.get<{ items: Redirect[] }>('/redirects'),
        adminApi.get<{ items: { type: 'product' | 'page' | 'post'; id: string; label: string }[] }>('/seo/ai/candidates'),
      ])
      setOverview(o)
      setSettings(s)
      setPolicy(parsePolicy(s.aiCrawlerPolicy))
      setRedirects(r.items)
      setAiItems(c.items)
      setAiPicked(Object.fromEntries(c.items.map((item) => [item.id, true])))
    } catch (e) {
      setError(errorText(e, '加载失败'))
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const loadAudit = useCallback(async () => {
    setAuditBusy(true)
    try {
      setAudit(await adminApi.get<AuditReport>('/seo/audit'))
    } catch (e) {
      setError(errorText(e, '扫描失败'))
    } finally {
      setAuditBusy(false)
    }
  }, [])

  // 只有打开这两页时才跑完整扫描，避免每次进后台都扫一遍
  useEffect(() => {
    if ((tab === 'audit' || tab === 'content') && !audit) void loadAudit()
  }, [tab, audit, loadAudit])

  // 从问题扫描点「建重定向」时，把旧网址带过来
  useEffect(() => {
    if (tab !== 'redirects') return
    const from = new URLSearchParams(window.location.search).get('from')
    if (from) setForm((f) => ({ ...f, fromPath: from }))
  }, [tab])

  const saveSettings = async (patch: Partial<Settings>, message = '已保存') => {
    setBusy(true)
    setError('')
    try {
      const saved = await adminApi.put<Settings>('/settings', patch)
      setSettings(saved)
      toast.show(message)
    } catch (e) {
      setError(errorText(e, '保存失败'))
    } finally {
      setBusy(false)
    }
  }

  const addRedirect = async () => {
    setBusy(true)
    setError('')
    try {
      await adminApi.post('/redirects', form)
      setForm({ fromPath: '', toPath: '', statusCode: 301, note: '' })
      const r = await adminApi.get<{ items: Redirect[] }>('/redirects')
      setRedirects(r.items)
      toast.show('重定向已添加')
    } catch (e) {
      setError(errorText(e, '添加失败'))
    } finally {
      setBusy(false)
    }
  }

  const removeRedirect = async (id: string) => {
    setBusy(true)
    try {
      await adminApi.del(`/redirects/${id}`)
      setRedirects((list) => list.filter((r) => r.id !== id))
      toast.show('已删除')
    } catch (e) {
      setError(errorText(e, '删除失败'))
    } finally {
      setBusy(false)
    }
  }

  const generateKey = async () => {
    setBusy(true)
    try {
      const r = await adminApi.post<{ key: string }>('/seo/indexnow-key')
      setSettings((s) => (s ? { ...s, indexNowKey: r.key } : s))
      toast.show('已生成新的 Key')
    } catch (e) {
      setError(errorText(e, '生成失败'))
    } finally {
      setBusy(false)
    }
  }

  const pushIndexNow = async () => {
    setBusy(true)
    setPushResult('')
    try {
      const r = await adminApi.post<{ ok: boolean; status: number; submitted: number; message: string }>('/seo/indexnow', {})
      setPushResult(`${r.message}（提交 ${r.submitted} 个网址）`)
    } catch (e) {
      setPushResult(errorText(e, '推送失败'))
    } finally {
      setBusy(false)
    }
  }

  const runAiOptimize = async () => {
    const picked = aiItems.filter((item) => aiPicked[item.id]).slice(0, 5)
    if (!picked.length) return setAiResult('先勾选要优化内容。每次最多 5 个，避免一次调用太久。')
    setAiBusy(true)
    setAiResult('')
    setAiOutputs([])
    try {
      const r = await adminApi.post<{ optimized: { label: string; title: string; description: string }[]; skipped: string[] }>(
        '/seo/ai/optimize',
        { items: picked.map((item) => ({ type: item.type, id: item.id })) },
      )
      setAiOutputs(r.optimized)
      setAiResult(`已优化 ${r.optimized.length} 个页面${r.skipped.length ? `，跳过 ${r.skipped.length} 个：${r.skipped.join('、')}` : ''}`)
      await load()
    } catch (e) {
      setAiResult(errorText(e, 'AI 优化失败'))
    } finally {
      setAiBusy(false)
    }
  }

  const runAiText = async (kind: 'llms-intro' | 'robots-rules') => {
    setAiBusy(true)
    setAiResult('')
    try {
      const r = await adminApi.post<{ text: string }>(`/seo/ai/${kind}`, {})
      if (kind === 'llms-intro') {
        setSettings((s) => (s ? { ...s, llmsIntro: r.text } : s))
        setAiResult('已生成 llms.txt 介绍，检查后点保存。')
      } else {
        setSettings((s) => (s ? { ...s, robotsCustom: r.text } : s))
        setAiResult('已生成 robots 补充规则，检查后点保存。')
      }
    } catch (e) {
      setAiResult(errorText(e, 'AI 生成失败'))
    } finally {
      setAiBusy(false)
    }
  }

  const suggestRedirect = async () => {
    if (!suggestFrom.trim()) return
    setAiBusy(true)
    setSuggestion('')
    try {
      const r = await adminApi.post<{ toPath: string; reason: string }>('/seo/ai/suggest-redirect', { fromPath: suggestFrom })
      setSuggestion(`${r.toPath} —— ${r.reason}`)
      setForm((f) => ({ ...f, fromPath: suggestFrom, toPath: r.toPath }))
    } catch (e) {
      setSuggestion(errorText(e, 'AI 建议失败'))
    } finally {
      setAiBusy(false)
    }
  }

  const groupedIssues = useMemo(() => {
    if (!overview) return []
    const order = { error: 0, warn: 1, tip: 2 } as const
    return [...overview.issues].sort((a, b) => order[a.level] - order[b.level])
  }, [overview])

  if (!overview || !settings) {
    return error
      ? <p className="a-alert a-alert-error" role="alert">{error}</p>
      : <p className="a-hint" role="status">加载中…</p>
  }

  return (
    <>
      <div className="a-page-head">
        <h1>SEO 与 GEO</h1>
        <span className="a-sub-title">站点地图、robots.txt、301 重定向、给 AI 读的 llms.txt，以及内容检查。</span>
        <div className="a-actions">
          <button type="button" className="a-btn" onClick={() => void load()} disabled={busy}>
            <RefreshCw size={14} aria-hidden="true" /> 刷新检查
          </button>
        </div>
      </div>

      {error && <p className="a-alert a-alert-error" role="alert" style={{ marginBottom: 16 }}>{error}</p>}
      {toast.node}

      <div className="a-tabs" role="tablist" aria-label="SEO 功能">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            className="a-tab"
            aria-selected={tab === t.id}
            onClick={() => router.push(t.href)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'health' && (
        <div role="tabpanel" aria-label="健康检查">
          <section className="a-card" id="health">
            <h2>整体得分：{overview.score} / 100</h2>
            <p className="a-hint">
              已发布 {overview.counts.products} 个商品、{overview.counts.posts} 篇文章、{overview.counts.pages} 个页面，{overview.counts.redirects} 条重定向。
              检查时间为 {new Date(overview.generatedAt).toLocaleString('zh-CN')}。
            </p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '10px 0' }}>
              <button type="button" className="a-btn a-btn-primary" onClick={() => router.push('/admin/seo/assistant')}>
                <Sparkles size={15} aria-hidden="true" /> 用 AI 补全缺失的字段
              </button>
            </div>
            <div className="a-checklist" style={{ marginTop: 12 }}>
              <ul>
                {overview.checks.map((c) => (
                  <li key={c.label} className={c.ok ? 'ok' : 'todo'}>
                    <span className="a-check-mark" aria-hidden="true">{c.ok ? '✓' : '!'}</span>
                    <span className="sr-only">{c.ok ? '通过：' : '待完善：'}</span>
                    <span className="a-badge" style={{ marginRight: 6 }}>{c.kind}</span>
                    {c.label}
                  </li>
                ))}
              </ul>
            </div>
          </section>

          <section className="a-card">
            <h2>需要处理的问题（{overview.issues.length}）</h2>
            {groupedIssues.length === 0 ? (
              <p className="a-empty">没有发现问题，继续保持。</p>
            ) : (
              <div className="a-table-wrap">
                <table className="a-table">
                  <caption className="sr-only">SEO 与 GEO 检查结果</caption>
                  <thead>
                    <tr>
                      <th scope="col">级别</th>
                      <th scope="col">分类</th>
                      <th scope="col">问题</th>
                      <th scope="col">怎么改</th>
                    </tr>
                  </thead>
                  <tbody>
                    {groupedIssues.map((issue, i) => (
                      <tr key={`${issue.title}-${i}`}>
                        <td>
                          <span className={`a-badge ${issue.level === 'error' ? 'a-badge-danger' : issue.level === 'warn' ? 'a-badge-warn' : ''}`}>
                            {issue.level === 'error' ? '必须修' : issue.level === 'warn' ? '建议修' : '可选'}
                          </span>
                        </td>
                        <td>{issue.area}</td>
                        <td>
                          <strong>{issue.title}</strong>
                          <div className="a-hint">{issue.problem}</div>
                        </td>
                        <td>{issue.fix}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'audit' && (
        <div role="tabpanel" aria-label="问题扫描">
          <section className="a-card">
            <h2>站点扫描</h2>
            <p className="a-hint">
              检查失效网址、断链、重复标题描述、标题结构、结构化数据缺失和 sitemap 问题。全部在本地计算，不会访问外部网站。
            </p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
              <button type="button" className="a-btn a-btn-primary" onClick={() => void loadAudit()} disabled={auditBusy}>
                <RefreshCw size={14} aria-hidden="true" /> {auditBusy ? '扫描中…' : '重新扫描'}
              </button>
              {audit && <span className="a-hint">扫描时间：{new Date(audit.generatedAt).toLocaleString('zh-CN')}</span>}
            </div>
            {!audit ? (
              <p className="a-hint" role="status" style={{ marginTop: 12 }}>{auditBusy ? '正在扫描…' : '还没有扫描结果'}</p>
            ) : (
              <div className="a-grid-4" style={{ marginTop: 12 }}>
                {[
                  { label: '失效网址', value: audit.notFound.length, bad: audit.notFound.length > 0 },
                  { label: '断链', value: audit.brokenLinks.length, bad: audit.brokenLinks.length > 0 },
                  { label: '重复 TKD', value: audit.duplicates.length, bad: audit.duplicates.length > 0 },
                  { label: '结构化缺失', value: audit.structured.length, bad: audit.structured.length > 0 },
                ].map((card) => (
                  <div key={card.label} className="a-card" style={{ padding: 12 }}>
                    <div className="a-stat-label">{card.label}</div>
                    <div className="a-stat-value" style={{ color: card.bad ? 'var(--a-danger, #c0392b)' : undefined }}>{card.value}</div>
                  </div>
                ))}
              </div>
            )}
            {audit?.warnings.map((warning) => (
              <p key={warning} className="a-alert" role="status" style={{ marginTop: 10 }}>{warning}</p>
            ))}
          </section>

          {audit && (
            <>
              <section className="a-card a-card-flush">
                <h2 style={{ padding: '16px 16px 0' }}>404 失效网址（{audit.notFound.length}）</h2>
                {audit.notFound.length === 0 ? (
                  <p className="a-empty">没有记录到失效访问。</p>
                ) : (
                  <div className="a-table-wrap">
                    <table className="a-table">
                      <caption className="sr-only">404 失效网址</caption>
                      <thead>
                        <tr>
                          <th scope="col">地址</th>
                          <th scope="col">次数</th>
                          <th scope="col">最近一次</th>
                          <th scope="col">操作</th>
                        </tr>
                      </thead>
                      <tbody>
                        {audit.notFound.map((row) => (
                          <tr key={row.path}>
                            <td><code>{row.path}</code></td>
                            <td>{row.hits}</td>
                            <td>{new Date(row.lastSeen).toLocaleString('zh-CN')}</td>
                            <td style={{ whiteSpace: 'nowrap' }}>
                              <button type="button" className="a-btn" style={{ marginRight: 6 }}
                                onClick={() => router.push(`/admin/seo/redirects?from=${encodeURIComponent(row.path)}`)}>
                                建重定向
                              </button>
                              <button type="button" className="a-icon-btn" aria-label={`删除 ${row.path} 的记录`}
                                onClick={async () => {
                                  try {
                                    await adminApi.del(`/seo/not-found?path=${encodeURIComponent(row.path)}`)
                                    setAudit((a) => (a ? { ...a, notFound: a.notFound.filter((x) => x.path !== row.path) } : a))
                                  } catch (e) {
                                    setError(errorText(e, '删除失败'))
                                  }
                                }}>
                                <Trash2 size={14} aria-hidden="true" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="a-card a-card-flush">
                <h2 style={{ padding: '16px 16px 0' }}>断链（{audit.brokenLinks.length}）</h2>
                {audit.brokenLinks.length === 0 ? (
                  <p className="a-empty">正文里的站内链接和图片都正常。</p>
                ) : (
                  <div className="a-table-wrap">
                    <table className="a-table">
                      <caption className="sr-only">断链清单</caption>
                      <thead>
                        <tr>
                          <th scope="col">出现位置</th>
                          <th scope="col">失效目标</th>
                          <th scope="col">类型</th>
                          <th scope="col">原因</th>
                        </tr>
                      </thead>
                      <tbody>
                        {audit.brokenLinks.map((row, i) => (
                          <tr key={`${row.pageUrl}-${row.target}-${i}`}>
                            <td>{row.page}</td>
                            <td><code>{row.target}</code></td>
                            <td>{row.kind}</td>
                            <td>{row.reason}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="a-card a-card-flush">
                <h2 style={{ padding: '16px 16px 0' }}>重复标题 / 描述（{audit.duplicates.length}）</h2>
                {audit.duplicates.length === 0 ? (
                  <p className="a-empty">没有重复，每个页面的标题和描述都是唯一的。</p>
                ) : (
                  <div className="a-table-wrap">
                    <table className="a-table">
                      <caption className="sr-only">重复的标题和描述</caption>
                      <thead>
                        <tr>
                          <th scope="col">字段</th>
                          <th scope="col">内容</th>
                          <th scope="col">重复的页面</th>
                        </tr>
                      </thead>
                      <tbody>
                        {audit.duplicates.map((row, i) => (
                          <tr key={`${row.field}-${i}`}>
                            <td>{row.field}</td>
                            <td>{row.value.slice(0, 80)}</td>
                            <td>{row.pages.join('、')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="a-card a-card-flush">
                <h2 style={{ padding: '16px 16px 0' }}>标题结构与结构化数据</h2>
                {audit.headings.length === 0 && audit.structured.length === 0 ? (
                  <p className="a-empty">标题层级和结构化数据都没问题。</p>
                ) : (
                  <div className="a-table-wrap">
                    <table className="a-table">
                      <caption className="sr-only">标题结构与结构化数据问题</caption>
                      <thead>
                        <tr>
                          <th scope="col">页面</th>
                          <th scope="col">问题</th>
                        </tr>
                      </thead>
                      <tbody>
                        {audit.headings.map((row) => (
                          <tr key={`h-${row.pageUrl}`}>
                            <td>{row.page}</td>
                            <td>{row.issues.join('；')}</td>
                          </tr>
                        ))}
                        {audit.structured.map((row) => (
                          <tr key={`s-${row.pageUrl}`}>
                            <td>{row.page}</td>
                            <td>结构化数据缺少：{row.missing.join('、')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="a-card a-card-flush">
                <h2 style={{ padding: '16px 16px 0' }}>sitemap 检查</h2>
                <p className="a-hint" style={{ padding: '0 16px' }}>
                  当前 sitemap 收录 {audit.sitemap.total} 个地址。
                </p>
                {audit.sitemap.problems.length === 0 ? (
                  <p className="a-empty">没有发现问题。</p>
                ) : (
                  <ul className="a-list" style={{ padding: '0 16px 16px' }}>
                    {audit.sitemap.problems.map((row) => (
                      <li key={row.url}>
                        <code>{row.url}</code> — {row.reason}
                      </li>
                    ))}
                  </ul>
                )}
                <h3 style={{ padding: '0 16px' }}>canonical / 网址规范（{audit.canonical.length}）</h3>
                {audit.canonical.length === 0 ? (
                  <p className="a-empty">网址和 canonical 都没有问题。</p>
                ) : (
                  <ul className="a-list" style={{ padding: '0 16px 16px' }}>
                    {audit.canonical.map((row) => (
                      <li key={`${row.url}-${row.problem}`}>
                        <code>{row.url}</code> — {row.problem}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </div>
      )}

      {tab === 'content' && (
        <div role="tabpanel" aria-label="内容与图片">
          <section className="a-card">
            <h2>内容评分</h2>
            <p className="a-hint">按标题、描述、正文长度、要点、FAQ、图片 Alt、内链和更新时间打分，分数低的优先改。</p>
            {!audit ? (
              <p className="a-hint" role="status">{auditBusy ? '正在扫描…' : '还没有扫描结果'}</p>
            ) : (
              <div className="a-table-wrap" style={{ marginTop: 12 }}>
                <table className="a-table">
                  <caption className="sr-only">内容评分</caption>
                  <thead>
                    <tr>
                      <th scope="col">页面</th>
                      <th scope="col">分数</th>
                      <th scope="col">扣分项</th>
                    </tr>
                  </thead>
                  <tbody>
                    {audit.scores.map((row) => (
                      <tr key={row.pageUrl}>
                        <td>{row.page}</td>
                        <td>
                          <span className={`a-badge ${row.score < 60 ? 'a-badge-danger' : row.score < 85 ? 'a-badge-warn' : 'a-badge-success'}`}>
                            {row.score}
                          </span>
                        </td>
                        <td>{row.deductions.length ? row.deductions.join('；') : '没有扣分项'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {audit && (
            <>
              <section className="a-card">
                <h2>图片 SEO</h2>
                <p className="a-hint">
                  共 {audit.images.total} 张图，缺 Alt {audit.images.missingAlt} 张，超过 300KB 的 {audit.images.heavy} 张，非 WebP/AVIF 的 {audit.images.nonModern} 张。
                </p>
                {audit.images.rows.length === 0 ? (
                  <p className="a-empty">图片都没问题。</p>
                ) : (
                  <div className="a-table-wrap" style={{ marginTop: 12 }}>
                    <table className="a-table">
                      <caption className="sr-only">需要处理的图片</caption>
                      <thead>
                        <tr>
                          <th scope="col">图片</th>
                          <th scope="col">所在页面</th>
                          <th scope="col">大小</th>
                          <th scope="col">格式</th>
                          <th scope="col">Alt</th>
                        </tr>
                      </thead>
                      <tbody>
                        {audit.images.rows.map((row) => (
                          <tr key={`${row.page}-${row.url}`}>
                            <td><code>{(row.url.split('/').pop() ?? row.url).slice(0, 40)}</code></td>
                            <td>{row.page}</td>
                            <td>{row.size ? `${Math.round(row.size / 1024)} KB` : '—'}</td>
                            <td>{row.mime || '—'}</td>
                            <td>{row.alt || <span className="a-badge a-badge-warn">缺 Alt</span>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="a-card">
                <h2>内链与孤儿页</h2>
                <p className="a-hint">
                  孤儿页 = 其他页面正文里没有链接指向它。导航和页脚不算在内。
                </p>
                {audit.orphans.length === 0 ? (
                  <p className="a-empty">每个页面都至少有一个正文内链指向。</p>
                ) : (
                  <ul className="a-list" style={{ marginTop: 10 }}>
                    {audit.orphans.map((row) => (
                      <li key={row.pageUrl}>
                        <a href={row.pageUrl} target="_blank" rel="noopener">{row.page}</a>
                      </li>
                    ))}
                  </ul>
                )}
                {audit.links.length > 0 && (
                  <>
                    <h3 style={{ marginTop: 16 }}>现有内链（前 {audit.links.length} 条）</h3>
                    <div className="a-table-wrap">
                      <table className="a-table">
                        <caption className="sr-only">内链清单</caption>
                        <thead>
                          <tr>
                            <th scope="col">从</th>
                            <th scope="col">到</th>
                          </tr>
                        </thead>
                        <tbody>
                          {audit.links.slice(0, 40).map((row, i) => (
                            <tr key={`${row.from}-${row.to}-${i}`}>
                              <td><code>{row.from}</code></td>
                              <td><code>{row.to}</code></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </section>
            </>
          )}
        </div>
      )}

      {tab === 'bots' && <SeoBotsPanel />}
      {tab === 'vitals' && <SeoVitalsPanel />}
      {tab === 'history' && <SeoHistoryPanel />}
      {tab === 'alerts' && <SeoAlertsPanel />}
      {tab === 'keywords' && <SeoKeywordsPanel />}
      {tab === 'visibility' && <SeoVisibilityPanel />}
      {tab === 'search-data' && <SeoSearchDataPanel />}
      {tab === 'feed' && <SeoFeedPanel />}

      {tab === 'redirects' && (
        <div role="tabpanel" aria-label="301 重定向">
          <section className="a-card" id="redirects">
            <h2>新增重定向</h2>
            <p className="a-hint">
              改了商品或文章的网址后，旧链接会 404。在这里把旧网址指向新网址，访问者会被 301 永久跳转过去，搜索引擎也会把权重转过去。
              站内链接以 / 开头，外部链接写完整网址。
            </p>
            <div className="a-grid-2" style={{ marginTop: 12 }}>
              <TextField id="r-from" label="旧网址" value={form.fromPath} placeholder="/products/old-name"
                onChange={(v) => setForm((f) => ({ ...f, fromPath: v }))} />
              <TextField id="r-to" label="新网址" value={form.toPath} placeholder="/products/new-name"
                onChange={(v) => setForm((f) => ({ ...f, toPath: v }))} />
            </div>
            <div className="a-grid-2">
              <div className="a-field">
                <label className="a-label" htmlFor="r-code">跳转类型</label>
                <select id="r-code" className="a-select" value={form.statusCode}
                  onChange={(e) => setForm((f) => ({ ...f, statusCode: Number(e.target.value) }))}>
                  <option value={301}>301 永久跳转（推荐，SEO 权重会转移）</option>
                  <option value={302}>302 临时跳转</option>
                </select>
              </div>
              <TextField id="r-note" label="备注（可选）" value={form.note} max={500}
                onChange={(v) => setForm((f) => ({ ...f, note: v }))} />
            </div>
            <button type="button" className="a-btn a-btn-primary" onClick={() => void addRedirect()} disabled={busy || !form.fromPath || !form.toPath}>
              <Plus size={15} aria-hidden="true" /> 添加
            </button>
          </section>

          <section className="a-card a-card-flush">
            <h2 style={{ padding: '16px 16px 0' }}>已有重定向（{redirects.length}）</h2>
            {redirects.length === 0 ? (
              <p className="a-empty">还没有重定向。</p>
            ) : (
              <div className="a-table-wrap">
                <table className="a-table">
                  <caption className="sr-only">已配置的重定向</caption>
                  <thead>
                    <tr>
                      <th scope="col">旧网址</th>
                      <th scope="col">新网址</th>
                      <th scope="col">类型</th>
                      <th scope="col">命中次数</th>
                      <th scope="col">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {redirects.map((r) => (
                      <tr key={r.id}>
                        <td><code>{r.fromPath}</code></td>
                        <td><code>{r.toPath}</code></td>
                        <td>{r.statusCode}</td>
                        <td>{r.hits}</td>
                        <td>
                          <button type="button" className="a-icon-btn" aria-label={`删除 ${r.fromPath} 的重定向`}
                            onClick={() => void removeRedirect(r.id)} disabled={busy}>
                            <Trash2 size={15} aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'robots' && (
        <div role="tabpanel" aria-label="robots.txt">
          <section className="a-card" id="robots">
            <h2>robots.txt</h2>
            <p className="a-hint">
              文件会自动生成：先禁止后台和购物车，再按「AI 爬虫」里的开关逐个放行或屏蔽，最后列出 sitemap 地址。
              这里填写的规则会追加在末尾（每行一条，例如 <code>Disallow: /search</code>）。
            </p>
            <div className="a-field" style={{ marginTop: 12 }}>
              <label className="a-label" htmlFor="robots-extra">自定义规则</label>
              <textarea id="robots-extra" className="a-textarea" rows={6} value={settings.robotsCustom}
                onChange={(e) => setSettings({ ...settings, robotsCustom: e.target.value })} />
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="a-btn a-btn-primary" disabled={busy}
                onClick={() => void saveSettings({ robotsCustom: settings.robotsCustom })}>保存</button>
              <a className="a-btn" href={overview.previewUrls.robots} target="_blank" rel="noopener">
                查看生成的 robots.txt <ExternalLink size={14} aria-hidden="true" /><span className="sr-only">（新标签页）</span>
              </a>
              <a className="a-btn" href={overview.previewUrls.sitemap} target="_blank" rel="noopener">
                查看 sitemap.xml <ExternalLink size={14} aria-hidden="true" /><span className="sr-only">（新标签页）</span>
              </a>
            </div>
          </section>

          <section className="a-card">
            <h2>规则测试器</h2>
            <p className="a-hint">
              输入一个网址和爬虫名字，看它能不能抓。判断方式和 Google 一致：最长匹配优先，长度相同时 Allow 优先。
            </p>
            <div className="a-grid-2" style={{ marginTop: 12 }}>
              <TextField id="rb-path" label="网址路径" value={robotsPath} placeholder="/products/sample-product"
                onChange={setRobotsPath} />
              <div className="a-field">
                <label className="a-label" htmlFor="rb-bot">爬虫</label>
                <select id="rb-bot" className="a-select" value={robotsBot} onChange={(e) => setRobotsBot(e.target.value)}>
                  <option value="*">所有爬虫（*）</option>
                  {overview.bots.map((bot) => (
                    <option key={bot.name} value={bot.name}>{bot.name}</option>
                  ))}
                </select>
              </div>
            </div>
            <button type="button" className="a-btn a-btn-primary"
              onClick={async () => {
                try {
                  const r = await adminApi.post<{ path: string; bot: string; allowed: boolean; rule: string }>(
                    '/seo/robots-test', { path: robotsPath, bot: robotsBot })
                  setRobotsResult(`${r.bot} 访问 ${r.path}：${r.allowed ? '允许抓取' : '禁止抓取'}（命中 ${r.rule}）`)
                } catch (e) {
                  setRobotsResult(errorText(e, '测试失败'))
                }
              }}>
              测试
            </button>
            {robotsResult && <p className="a-alert" role="status" style={{ marginTop: 12 }}>{robotsResult}</p>}
          </section>
        </div>
      )}

      {tab === 'crawlers' && (
        <div role="tabpanel" aria-label="AI 爬虫">
          <section className="a-card" id="crawlers">
            <h2>AI 爬虫开关</h2>
            <p className="a-hint">
              「搜索类」爬虫决定你的页面能不能被 ChatGPT、Perplexity 等引用，建议保持允许；
              「训练类」爬虫只影响是否被用于训练模型，不影响被推荐。
            </p>
            <div className="a-table-wrap" style={{ marginTop: 12 }}>
              <table className="a-table">
                <caption className="sr-only">AI 爬虫访问策略</caption>
                <thead>
                  <tr>
                    <th scope="col">爬虫</th>
                    <th scope="col">说明</th>
                    <th scope="col">策略</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.bots.map((bot) => (
                    <tr key={bot.name}>
                      <td><code>{bot.name}</code></td>
                      <td>{bot.label}</td>
                      <td>
                        <label className="sr-only" htmlFor={`bot-${bot.name}`}>{bot.name} 的策略</label>
                        <select id={`bot-${bot.name}`} className="a-select"
                          value={policy[bot.name] ?? 'allow'}
                          onChange={(e) => setPolicy((p) => ({ ...p, [bot.name]: e.target.value as 'allow' | 'block' }))}>
                          <option value="allow">允许抓取</option>
                          <option value="block">禁止抓取</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <button type="button" className="a-btn a-btn-primary" disabled={busy}
                onClick={() => void saveSettings({ aiCrawlerPolicy: JSON.stringify(policy) }, '爬虫策略已保存，robots.txt 立即生效')}>
                保存策略
              </button>
              <a className="a-btn" href={overview.previewUrls.robots} target="_blank" rel="noopener">
                查看 robots.txt <ExternalLink size={14} aria-hidden="true" /><span className="sr-only">（新标签页）</span>
              </a>
            </div>
          </section>
        </div>
      )}

      {tab === 'llms' && (
        <div role="tabpanel" aria-label="llms.txt">
          <section className="a-card" id="llms">
            <h2>llms.txt / llms-full.txt</h2>
            <p className="a-hint">
              这两个文件把店铺内容和结构整理成 AI 容易读的格式。商品、分类、页面、文章发布后会自动更新。
              llms.txt 是索引，llms-full.txt 是全文合集。每个页面还有自己的 Markdown 版本，例如商品页后面加 .md。
            </p>
            <div className="a-field" style={{ marginTop: 12 }}>
              <label className="a-label" htmlFor="llms-intro">开头介绍（留空则用店铺简介）</label>
              <textarea id="llms-intro" className="a-textarea" rows={4} maxLength={1000} value={settings.llmsIntro}
                onChange={(e) => setSettings({ ...settings, llmsIntro: e.target.value })} />
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="a-btn a-btn-primary" disabled={busy}
                onClick={() => void saveSettings({ llmsIntro: settings.llmsIntro })}>保存</button>
              <a className="a-btn" href={overview.previewUrls.llms} target="_blank" rel="noopener">
                llms.txt <ExternalLink size={14} aria-hidden="true" /><span className="sr-only">（新标签页）</span>
              </a>
              <a className="a-btn" href={overview.previewUrls.llmsFull} target="_blank" rel="noopener">
                llms-full.txt <ExternalLink size={14} aria-hidden="true" /><span className="sr-only">（新标签页）</span>
              </a>
              <a className="a-btn" href="/products/sample-product.md" target="_blank" rel="noopener">
                Markdown 示例 <ExternalLink size={14} aria-hidden="true" /><span className="sr-only">（新标签页）</span>
              </a>
            </div>
          </section>
        </div>
      )}

      {tab === 'indexnow' && (
        <div role="tabpanel" aria-label="IndexNow">
          <section className="a-card" id="indexnow">
            <h2>IndexNow 推送</h2>
            <p className="a-hint">
              发布或修改内容时主动通知 Bing 等搜索引擎，通常比等它自己来抓快很多。Copilot 的搜索结果来自 Bing，所以这个功能对 AI 曝光也有帮助。
              需要先在后台打开开关并生成 Key，Key 会自动通过 /api/public/indexnow-key.txt 提供给搜索引擎校验。
            </p>
            <label className="a-check" style={{ marginTop: 12 }}>
              <input type="checkbox" checked={settings.indexNowEnabled}
                onChange={(e) => setSettings({ ...settings, indexNowEnabled: e.target.checked })} />
              发布内容时自动推送（也可以手动推送一次）
            </label>
            <div className="a-field" style={{ marginTop: 12 }}>
              <label className="a-label" htmlFor="indexnow-key">Key</label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input id="indexnow-key" className="a-input" value={settings.indexNowKey} readOnly placeholder="还没有生成" style={{ flex: 1 }} />
                <button type="button" className="a-btn" onClick={() => void generateKey()} disabled={busy}>
                  <KeyRound size={15} aria-hidden="true" /> {settings.indexNowKey ? '重新生成' : '生成 Key'}
                </button>
              </div>
              <span className="a-hint">
                Key 文件地址：{overview.siteUrl.replace(/\/+$/, '')}/api/public/indexnow-key.txt（需要先在「设置」里把站点网址填成正式域名）
              </span>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
              <button type="button" className="a-btn a-btn-primary" disabled={busy}
                onClick={() => void saveSettings({ indexNowEnabled: settings.indexNowEnabled, indexNowKey: settings.indexNowKey }, 'IndexNow 设置已保存')}>
                保存设置
              </button>
              <button type="button" className="a-btn" onClick={() => void pushIndexNow()} disabled={busy || !settings.indexNowEnabled || !settings.indexNowKey}>
                <Send size={15} aria-hidden="true" /> 立即推送全站网址
              </button>
            </div>
            {pushResult && <p className="a-alert" role="status" style={{ marginTop: 12 }}>{pushResult}</p>}
          </section>
        </div>
      )}

      {tab === 'assistant' && (
        <div role="tabpanel" aria-label="AI 助手">
          <section className="a-card" id="assistant">
            <h2><Sparkles size={16} aria-hidden="true" /> AI 自动优化</h2>
            <p className="a-hint">
              用 AI 补全缺失的 SEO 字段：标题、描述、H1、要点摘要和 FAQ。生成的是英文文案（前台是英文站），写入前会先展示结果，你可以直接改。
              需要先在下方填写 AI 接口信息。
            </p>

            <div className="a-grid-2" style={{ marginTop: 12 }}>
              <TextField id="ai-base" label="接口地址" value={settings.aiBaseUrl}
                hint="兼容 OpenAI 格式，例如 https://api.deepseek.com 或 https://api.openai.com/v1"
                onChange={(v) => setSettings({ ...settings, aiBaseUrl: v })} />
              <TextField id="ai-model" label="模型" value={settings.aiModel} placeholder="deepseek-chat"
                onChange={(v) => setSettings({ ...settings, aiModel: v })} />
            </div>
            <div className="a-field">
              <label className="a-label" htmlFor="ai-key">API Key</label>
              <input id="ai-key" className="a-input" type="password" value={settings.aiApiKey} placeholder="sk-..."
                onChange={(e) => setSettings({ ...settings, aiApiKey: e.target.value })} />
              <span className="a-hint">Key 只保存在你自己的数据库里，不会发给前台访客。</span>
            </div>
            <label className="a-check">
              <input type="checkbox" checked={settings.aiEnabled}
                onChange={(e) => setSettings({ ...settings, aiEnabled: e.target.checked })} />
              启用 AI 功能
            </label>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
              <button type="button" className="a-btn a-btn-primary" disabled={busy}
                onClick={() => void saveSettings({
                  aiEnabled: settings.aiEnabled, aiBaseUrl: settings.aiBaseUrl,
                  aiModel: settings.aiModel, aiApiKey: settings.aiApiKey,
                }, 'AI 设置已保存')}>
                保存 AI 设置
              </button>
              <button type="button" className="a-btn" disabled={aiBusy}
                onClick={async () => {
                  setAiBusy(true)
                  try {
                    const r = await adminApi.post<{ ok: boolean; message: string }>('/seo/ai/test', {})
                    setAiResult(r.message)
                  } catch (e) {
                    setAiResult(errorText(e, '连接失败'))
                  } finally {
                    setAiBusy(false)
                  }
                }}>
                测试连接
              </button>
            </div>
          </section>

          <section className="a-card">
            <h2>一键优化缺失的字段</h2>
            <p className="a-hint">只处理勾选的内容，每次最多 5 个。已经填好的字段不会被覆盖，只会补空的和明显过短的。</p>
            {aiItems.length === 0 ? (
              <p className="a-empty">已发布的内容都补齐了，没有需要优化的小节。</p>
            ) : (
              <ul className="a-checklist" style={{ marginTop: 10 }}>
                {aiItems.map((item) => (
                  <li key={item.id}>
                    <label className="a-check">
                      <input type="checkbox" checked={!!aiPicked[item.id]}
                        onChange={(e) => setAiPicked((p) => ({ ...p, [item.id]: e.target.checked }))} />
                      <span className="a-badge" style={{ marginRight: 6 }}>
                        {item.type === 'product' ? '商品' : item.type === 'post' ? '文章' : '页面'}
                      </span>
                      {item.label}
                    </label>
                  </li>
                ))}
              </ul>
            )}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
              <button type="button" className="a-btn a-btn-primary" disabled={aiBusy || aiItems.length === 0}
                onClick={() => void runAiOptimize()}>
                <Wand2 size={15} aria-hidden="true" /> {aiBusy ? 'AI 生成中…' : '用 AI 补全'}
              </button>
              <button type="button" className="a-btn" disabled={aiBusy}
                onClick={() => void runAiText('llms-intro')}>
                生成 llms.txt 介绍
              </button>
              <button type="button" className="a-btn" disabled={aiBusy}
                onClick={() => void runAiText('robots-rules')}>
                生成 robots 补充规则
              </button>
            </div>
            {aiResult && <p className="a-alert" role="status" style={{ marginTop: 12 }}>{aiResult}</p>}
            {aiOutputs.length > 0 && (
              <div className="a-table-wrap" style={{ marginTop: 12 }}>
                <table className="a-table">
                  <caption className="sr-only">AI 生成结果</caption>
                  <thead>
                    <tr>
                      <th scope="col">页面</th>
                      <th scope="col">标题</th>
                      <th scope="col">描述</th>
                    </tr>
                  </thead>
                  <tbody>
                    {aiOutputs.map((o) => (
                      <tr key={o.label}>
                        <td>{o.label}</td>
                        <td>{o.title}</td>
                        <td>{o.description}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="a-card">
            <h2>AI 帮忙找重定向目标</h2>
            <p className="a-hint">把失效的旧网址贴进来，AI 会从当前已发布的页面里挑一个最接近的作为跳转目标。</p>
            <TextField id="ai-from" label="失效的旧网址" value={suggestFrom} placeholder="/products/old-name"
              onChange={setSuggestFrom} />
            <button type="button" className="a-btn" disabled={aiBusy} onClick={() => void suggestRedirect()}>
              让 AI 找目标
            </button>
            {suggestion && <p className="a-alert" role="status" style={{ marginTop: 12 }}>{suggestion}</p>}
          </section>
        </div>
      )}
    </>
  )
}
