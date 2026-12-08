'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Copy, ExternalLink, Globe, Link2, RefreshCw, Search, ShoppingBag, Sparkles, Wand2 } from 'lucide-react'
import { adminApi } from '@/lib/admin-api'
import type {
  BingReport, Ga4Report, GeoReport, GscReport, KeywordPlan, LinkSuggestion, MerchantFeedReport,
  OutlinePlan, Page, Post, Product, SearchDataStatus, Settings,
} from '@/lib/types'
import { TextField, errorText, useToast } from '@/components/admin/fields'

// SEO V3 面板：关键词与内链、AI 可见性自检、搜索数据（GSC/GA4/Bing）、商品 Feed。
// 与 V2 一样拆成独立文件，保持 SeoPanel 可读。

type EntityKind = 'product' | 'page' | 'post'
interface Target { kind: EntityKind; id: string; label: string }

const KIND_LABEL: Record<EntityKind, string> = { product: '商品', page: '页面', post: '文章' }

const fmtInt = (value: number) => (value >= 1000 ? `${(value / 1000).toFixed(1)}k` : String(Math.round(value)))
const fmtPct = (value: number) => `${(value * 100).toFixed(1)}%`
const fmtTime = (iso?: string) => (iso ? new Date(iso).toLocaleString('zh-CN') : '—')

function copyText(text: string, onDone: () => void) {
  void navigator.clipboard.writeText(text).then(onDone).catch(() => onDone())
}

/** 统一的内容选择器：商品 / 页面 / 文章 */
function useTargets() {
  const [targets, setTargets] = useState<Target[]>([])
  const [error, setError] = useState('')
  useEffect(() => {
    void (async () => {
      try {
        const [products, pages, posts] = await Promise.all([
          adminApi.get<{ items: Product[] }>('/products?limit=200&status=all'),
          adminApi.get<Page[]>('/pages'),
          adminApi.get<{ items: Post[] }>('/posts?limit=200'),
        ])
        const list: Target[] = [
          ...products.items.map((p) => ({ kind: 'product' as const, id: p.id, label: p.name })),
          ...posts.items.map((p) => ({ kind: 'post' as const, id: p.id, label: p.title })),
          ...pages.map((p) => ({ kind: 'page' as const, id: p.id, label: p.title })),
        ]
        setTargets(list)
      } catch (e) {
        setError(errorText(e, '加载内容列表失败'))
      }
    })()
  }, [])
  return { targets, error }
}

function TargetPicker({ targets, value, onChange }: { targets: Target[]; value: Target | null; onChange: (t: Target | null) => void }) {
  const key = value ? `${value.kind}:${value.id}` : ''
  return (
    <div className="a-field">
      <label className="a-label" htmlFor="v3-target">选择要分析的内容</label>
      <select
        id="v3-target"
        className="a-select"
        value={key}
        onChange={(e) => {
          const found = targets.find((t) => `${t.kind}:${t.id}` === e.target.value)
          onChange(found ?? null)
        }}
      >
        <option value="">— 请选择 —</option>
        {(['product', 'post', 'page'] as EntityKind[]).map((kind) => {
          const group = targets.filter((t) => t.kind === kind)
          if (!group.length) return null
          return (
            <optgroup key={kind} label={KIND_LABEL[kind]}>
              {group.map((t) => (
                <option key={`${t.kind}:${t.id}`} value={`${t.kind}:${t.id}`}>{t.label}</option>
              ))}
            </optgroup>
          )
        })}
      </select>
    </div>
  )
}

// ───────────────────────── 关键词 / 大纲 / 内链 ─────────────────────────

export function SeoKeywordsPanel() {
  const { targets, error: targetError } = useTargets()
  const [target, setTarget] = useState<Target | null>(null)
  const [plan, setPlan] = useState<KeywordPlan | null>(null)
  const [outline, setOutline] = useState<OutlinePlan | null>(null)
  const [topic, setTopic] = useState('')
  const [links, setLinks] = useState<LinkSuggestion[]>([])
  const [linksBusy, setLinksBusy] = useState(false)
  const [aiBusy, setAiBusy] = useState<'' | 'keywords' | 'outline' | 'anchors'>('')
  const [error, setError] = useState('')
  const toast = useToast()

  const loadLinks = useCallback(async () => {
    setLinksBusy(true)
    setError('')
    try {
      const r = await adminApi.get<{ items: LinkSuggestion[] }>('/seo/links?limit=40')
      setLinks(r.items)
    } catch (e) {
      setError(errorText(e, '加载内链建议失败'))
    } finally {
      setLinksBusy(false)
    }
  }, [])

  useEffect(() => { void loadLinks() }, [loadLinks])

  const runKeywords = async () => {
    if (!target) { setError('先选一个内容'); return }
    setAiBusy('keywords')
    setError('')
    try {
      setPlan(await adminApi.post<KeywordPlan>('/seo/ai/keywords', { type: target.kind, id: target.id }))
    } catch (e) {
      setError(errorText(e, 'AI 生成失败'))
    } finally {
      setAiBusy('')
    }
  }

  const runOutline = async () => {
    setAiBusy('outline')
    setError('')
    try {
      const body: Record<string, unknown> = {}
      if (target) { body.type = target.kind; body.id = target.id }
      if (topic.trim()) body.topic = topic.trim()
      setOutline(await adminApi.post<OutlinePlan>('/seo/ai/outline', body))
    } catch (e) {
      setError(errorText(e, 'AI 生成失败'))
    } finally {
      setAiBusy('')
    }
  }

  const improveAnchors = async () => {
    if (!links.length) return
    setAiBusy('anchors')
    setError('')
    try {
      const r = await adminApi.post<{ items: LinkSuggestion[] }>('/seo/ai/anchors', {
        items: links.slice(0, 20).map((l) => ({ toLabel: l.toLabel, anchor: l.anchor, snippet: l.snippet })),
      })
      // AI 只改锚文本，其余字段按顺序回填
      setLinks((prev) => prev.map((item, index) => ({ ...item, suggested: r.items[index]?.suggested ?? item.anchor })))
      toast.show('已生成更自然的锚文本')
    } catch (e) {
      setError(errorText(e, 'AI 改写失败'))
    } finally {
      setAiBusy('')
    }
  }

  const outlineText = useMemo(() => {
    if (!outline) return ''
    return [`# ${outline.title}`, ...outline.outline.map((s) => `\n## ${s.heading}\n${s.points.map((p) => `- ${p}`).join('\n')}`)].join('\n')
  }, [outline])

  return (
    <div role="tabpanel" aria-label="关键词与内链">
      {error && <p className="a-alert a-alert-error" role="alert">{error}</p>}
      {targetError && <p className="a-alert a-alert-error" role="alert">{targetError}</p>}
      {toast.node}

      <section className="a-card">
        <h2><Search size={18} aria-hidden="true" /> 关键词建议</h2>
        <p className="a-hint">
          AI 会根据这一页实际写的内容，给出买家真的会搜的词、长尾词、搜索意图，以及可以直接用的标题和描述。
          需要先在「AI 助手」里配好接口。
        </p>
        <div style={{ display: 'grid', gap: 12, marginTop: 12 }}>
          <TargetPicker targets={targets} value={target} onChange={setTarget} />
          <div>
            <button type="button" className="a-btn a-btn-primary" onClick={() => void runKeywords()} disabled={aiBusy !== '' || !target}>
              <Sparkles size={14} aria-hidden="true" /> {aiBusy === 'keywords' ? '分析中…' : '分析关键词'}
            </button>
          </div>
        </div>

        {plan && (
          <div style={{ marginTop: 14, display: 'grid', gap: 12 }}>
            <p className="a-hint">搜索意图：<strong>{plan.intent}</strong>（generated {fmtTime(plan.createdAt)}）</p>
            <div>
              <div className="a-stat-label">核心关键词</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
                {plan.primary.map((kw) => (
                  <span key={kw} className="a-badge">{kw}</span>
                ))}
              </div>
            </div>
            <div>
              <div className="a-stat-label">长尾关键词（更容易排上去）</div>
              <ul className="a-hint" style={{ marginTop: 6, paddingLeft: 18, lineHeight: 1.9 }}>
                {plan.longTail.map((kw) => <li key={kw}>{kw}</li>)}
              </ul>
            </div>
            {plan.suggestedTitle && (
              <div>
                <div className="a-stat-label">建议标题 / 描述</div>
                <p style={{ marginTop: 6 }}>{plan.suggestedTitle}</p>
                <p className="a-hint">{plan.suggestedDescription}</p>
                <button type="button" className="a-btn" onClick={() => copyText(`${plan.suggestedTitle}\n${plan.suggestedDescription}`, () => toast.show('已复制'))}>
                  <Copy size={14} aria-hidden="true" /> 复制
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      <section className="a-card">
        <h2><Wand2 size={18} aria-hidden="true" /> 内容大纲建议</h2>
        <p className="a-hint">
          选一个已有页面让 AI 按现有内容补充结构，或者直接填一个主题从零生成。
          大纲会包含一个「回答具体买家问题」的小节和一个「怎么选」的小节——这两类内容最容易被搜索和 AI 引用。
        </p>
        <div style={{ display: 'grid', gap: 12, marginTop: 12 }}>
          <TargetPicker targets={targets} value={target} onChange={setTarget} />
          <TextField id="outline-topic" label="或者直接写主题（可选）" value={topic} onChange={setTopic}
            placeholder="例如：how to choose a stainless steel water bottle" max={200} />
          <div>
            <button type="button" className="a-btn a-btn-primary" onClick={() => void runOutline()} disabled={aiBusy !== '' || (!target && !topic.trim())}>
              <Sparkles size={14} aria-hidden="true" /> {aiBusy === 'outline' ? '生成中…' : '生成大纲'}
            </button>
          </div>
        </div>
        {outline && (
          <div style={{ marginTop: 14 }}>
            <h3>{outline.title}</h3>
            {outline.outline.map((section, i) => (
              <div key={`${section.heading}-${i}`} style={{ marginTop: 10 }}>
                <strong>H2｜{section.heading}</strong>
                <ul className="a-hint" style={{ paddingLeft: 18, lineHeight: 1.9 }}>
                  {section.points.map((point, j) => <li key={j}>{point}</li>)}
                </ul>
              </div>
            ))}
            <button type="button" className="a-btn" style={{ marginTop: 10 }} onClick={() => copyText(outlineText, () => toast.show('大纲已复制（Markdown）'))}>
              <Copy size={14} aria-hidden="true" /> 复制大纲
            </button>
          </div>
        )}
      </section>

      <section className="a-card a-card-flush">
        <h2 style={{ padding: '16px 16px 0' }}><Link2 size={18} aria-hidden="true" /> 内链建议（{links.length}）</h2>
        <p className="a-hint" style={{ padding: '0 16px' }}>
          找的是「正文里已经提到了某个页面，但没有链接过去」的地方。加上链接既帮用户，也帮搜索引擎理解页面关系。
        </p>
        <div style={{ padding: '10px 16px', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="a-btn" onClick={() => void loadLinks()} disabled={linksBusy}>
            <RefreshCw size={14} aria-hidden="true" /> {linksBusy ? '扫描中…' : '重新扫描'}
          </button>
          <button type="button" className="a-btn" onClick={() => void improveAnchors()} disabled={aiBusy !== '' || !links.length}>
            <Sparkles size={14} aria-hidden="true" /> {aiBusy === 'anchors' ? '改写中…' : '用 AI 优化锚文本'}
          </button>
        </div>
        {!links.length ? (
          <p className="a-empty">没有发现可以补的内链。内容更多时这里会有建议。</p>
        ) : (
          <div className="a-table-wrap">
            <table className="a-table">
              <caption className="sr-only">内链建议</caption>
              <thead>
                <tr>
                  <th scope="col">在哪个页面</th>
                  <th scope="col">链到哪里</th>
                  <th scope="col">锚文本</th>
                  <th scope="col">操作</th>
                </tr>
              </thead>
              <tbody>
                {links.map((row, i) => {
                  const anchor = row.suggested ?? row.anchor
                  return (
                    <tr key={`${row.fromUrl}-${row.toUrl}-${i}`}>
                      <td><code>{row.fromUrl}</code></td>
                      <td>
                        <code>{row.toUrl}</code>
                        <div className="a-hint" style={{ fontSize: 12 }}>{row.toLabel}</div>
                      </td>
                      <td>
                        <div>{anchor}</div>
                        <div className="a-hint" style={{ fontSize: 12 }}>…{row.snippet}…</div>
                      </td>
                      <td>
                        <button type="button" className="a-btn"
                          onClick={() => copyText(`<a href="${row.toUrl}">${anchor}</a>`, () => toast.show('已复制链接代码'))}>
                          <Copy size={14} aria-hidden="true" /> 复制链接
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

// ───────────────────────── AI 可见性自检 ─────────────────────────

export function SeoVisibilityPanel() {
  const [data, setData] = useState<GeoReport | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setBusy(true)
    setError('')
    try {
      setData(await adminApi.get<GeoReport>('/seo/geo'))
    } catch (e) {
      setError(errorText(e, '自检失败'))
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  return (
    <div role="tabpanel" aria-label="AI 可见性">
      {error && <p className="a-alert a-alert-error" role="alert">{error}</p>}

      <section className="a-card">
        <h2><Globe size={18} aria-hidden="true" /> AI 可见性自检</h2>
        <p className="a-hint">
          检查「AI 助手能不能读懂并且愿意引用你」。ChatGPT、Perplexity 这类工具回答问题时，
          会优先引用结构清楚、有 FAQ、有具体事实的页面。全部在本地检查，不会访问外部网站。
        </p>
        <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'center' }}>
          <button type="button" className="a-btn a-btn-primary" onClick={() => void load()} disabled={busy}>
            <RefreshCw size={14} aria-hidden="true" /> {busy ? '检查中…' : '重新检查'}
          </button>
          {data && <span className="a-hint">检查时间：{fmtTime(data.generatedAt)}</span>}
        </div>

        {data && (
          <>
            <div className="a-grid-4" style={{ marginTop: 12 }}>
              <div className="a-card" style={{ padding: 12 }}>
                <div className="a-stat-label">AI 可见性得分</div>
                <div className="a-stat-value" style={{ color: data.score >= 80 ? 'var(--a-ok, #16a34a)' : data.score >= 50 ? 'var(--a-warn, #d97706)' : 'var(--a-danger, #c0392b)' }}>
                  {data.score}
                </div>
              </div>
              <div className="a-card" style={{ padding: 12 }}>
                <div className="a-stat-label">通过项</div>
                <div className="a-stat-value">{data.passed} / {data.total}</div>
              </div>
              <div className="a-card" style={{ padding: 12 }}>
                <div className="a-stat-label">有 FAQ 的页面</div>
                <div className="a-stat-value">{data.stats.withFaq}</div>
              </div>
              <div className="a-card" style={{ padding: 12 }}>
                <div className="a-stat-label">有要点的页面</div>
                <div className="a-stat-value">{data.stats.withKeyPoints}</div>
              </div>
            </div>
          </>
        )}
      </section>

      {data && (
        <section className="a-card a-card-flush">
          <h2 style={{ padding: '16px 16px 0' }}>逐项结果</h2>
          <div className="a-table-wrap">
            <table className="a-table">
              <caption className="sr-only">AI 可见性检查项</caption>
              <thead>
                <tr>
                  <th scope="col">状态</th>
                  <th scope="col">检查项</th>
                  <th scope="col">当前情况</th>
                  <th scope="col">怎么改</th>
                  <th scope="col">去修改</th>
                </tr>
              </thead>
              <tbody>
                {data.checks.map((check) => (
                  <tr key={check.id}>
                    <td>
                      <span className={`a-badge${check.ok ? '' : ' a-badge-warn'}`}>{check.ok ? '通过' : '待完善'}</span>
                    </td>
                    <td>{check.label}</td>
                    <td className="a-hint">{check.detail}</td>
                    <td className="a-hint">{check.ok ? '—' : check.fix}</td>
                    <td>
                      {!check.ok && (
                        <a className="a-btn" href={check.fixUrl}>去修改</a>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}

// ───────────────────────── 搜索数据（GSC / GA4 / Bing） ─────────────────────────

export function SeoSearchDataPanel() {
  const [status, setStatus] = useState<SearchDataStatus | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [days, setDays] = useState(28)
  const [gsc, setGsc] = useState<GscReport | null>(null)
  const [ga4, setGa4] = useState<Ga4Report | null>(null)
  const [bing, setBing] = useState<BingReport | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const toast = useToast()

  const loadStatus = useCallback(async () => {
    try {
      const [s, cfg] = await Promise.all([
        adminApi.get<SearchDataStatus>('/seo/search-data/status'),
        adminApi.get<Settings>('/settings'),
      ])
      setStatus(s)
      setSettings(cfg)
    } catch (e) {
      setError(errorText(e, '加载配置失败'))
    }
  }, [])

  useEffect(() => { void loadStatus() }, [loadStatus])

  const patch = (next: Partial<Settings>) => setSettings((s) => (s ? { ...s, ...next } : s))

  const save = async () => {
    if (!settings) return
    setBusy('save')
    setError('')
    try {
      await adminApi.put<Settings>('/settings', {
        googleServiceAccount: settings.googleServiceAccount,
        gscProperty: settings.gscProperty,
        ga4PropertyId: settings.ga4PropertyId,
        bingApiKey: settings.bingApiKey,
      })
      toast.show('已保存')
      void loadStatus()
    } catch (e) {
      setError(errorText(e, '保存失败'))
    } finally {
      setBusy('')
    }
  }

  const run = async (what: 'google-test' | 'gsc' | 'ga4' | 'bing-test' | 'bing-submit' | 'bing') => {
    setBusy(what)
    setError('')
    setNote('')
    try {
      if (what === 'google-test') {
        const r = await adminApi.post<{ message: string }>('/seo/search-data/google-test', {})
        setNote(r.message)
      } else if (what === 'gsc') {
        setGsc(await adminApi.get<GscReport>(`/seo/search-data/gsc?days=${days}`))
      } else if (what === 'ga4') {
        setGa4(await adminApi.get<Ga4Report>(`/seo/search-data/ga4?days=${days}`))
      } else if (what === 'bing-test') {
        const r = await adminApi.post<{ message: string }>('/seo/search-data/bing-test', {})
        setNote(r.message)
      } else if (what === 'bing-submit') {
        const r = await adminApi.post<{ message: string }>('/seo/search-data/bing-submit', {})
        setNote(r.message)
      } else {
        setBing(await adminApi.get<BingReport>('/seo/search-data/bing'))
      }
    } catch (e) {
      setError(errorText(e, '请求失败'))
    } finally {
      setBusy('')
    }
  }

  return (
    <div role="tabpanel" aria-label="搜索数据">
      {error && <p className="a-alert a-alert-error" role="alert">{error}</p>}
      {note && <p className="a-alert" role="status">{note}</p>}
      {toast.node}

      <section className="a-card">
        <h2><Search size={18} aria-hidden="true" /> 接入 Google 搜索数据</h2>
        <p className="a-hint">
          用「服务账号」接入，不用配回调地址。三步：
          <br />① 到 Google Cloud 创建服务账号并下载 JSON 密钥；
          <br />② 在 Search Console → 设置 → 用户和权限，把服务账号的邮箱加为「完全」用户（GA4 则加到资源里当查看者）；
          <br />③ 把 JSON 整段粘贴到下面，保存后点「测试 Google 连接」。
        </p>
        {settings && (
          <div style={{ display: 'grid', gap: 12, marginTop: 12 }}>
            <TextField id="gsc-property" label="GSC 资源" value={settings.gscProperty}
              onChange={(v) => patch({ gscProperty: v })} placeholder="https://yourdomain.com/"
              hint="留空就用「设置」里的站点网址；域名级资源写成 sc-domain:yourdomain.com" />
            <TextField id="ga4-id" label="GA4 数字资源 ID" value={settings.ga4PropertyId}
              onChange={(v) => patch({ ga4PropertyId: v })} placeholder="123456789"
              hint="GA4 → 管理 → 资源设置里的一串数字" />
            <TextField id="sa-json" label="服务账号 JSON" value={settings.googleServiceAccount}
              onChange={(v) => patch({ googleServiceAccount: v })} multiline rows={4}
              placeholder='{"type":"service_account","client_email":"...","private_key":"-----BEGIN PRIVATE KEY-----..."}'
              hint="只存在你自己的数据库，不会外传" />
            <TextField id="bing-key" label="Bing Webmaster API Key" value={settings.bingApiKey}
              onChange={(v) => patch({ bingApiKey: v })} type="password"
              hint="Bing Webmaster Tools → 设置 → API 访问 → 生成 API Key" />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="a-btn a-btn-primary" onClick={() => void save()} disabled={busy !== ''}>保存配置</button>
              <button type="button" className="a-btn" onClick={() => void run('google-test')} disabled={busy !== ''}>
                {busy === 'google-test' ? '测试中…' : '测试 Google 连接'}
              </button>
              <button type="button" className="a-btn" onClick={() => void run('bing-test')} disabled={busy !== ''}>
                {busy === 'bing-test' ? '测试中…' : '测试 Bing 连接'}
              </button>
            </div>
            {status && (
              <p className="a-hint">
                当前状态：Google {status.google.configured ? `已配置（${status.google.email}）` : '未配置'}，资源 {status.google.property}；
                Bing {status.bing.configured ? '已配置' : '未配置'}。
              </p>
            )}
          </div>
        )}
      </section>

      <section className="a-card">
        <h2>Search Console 表现</h2>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <select className="a-select" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="时间范围">
            <option value={7}>近 7 天</option>
            <option value={28}>近 28 天</option>
            <option value={90}>近 90 天</option>
          </select>
          <button type="button" className="a-btn a-btn-primary" onClick={() => void run('gsc')} disabled={busy !== ''}>
            <RefreshCw size={14} aria-hidden="true" /> {busy === 'gsc' ? '读取中…' : '读取搜索数据'}
          </button>
          <button type="button" className="a-btn" onClick={() => void run('ga4')} disabled={busy !== ''}>
            {busy === 'ga4' ? '读取中…' : '读取 GA4 数据'}
          </button>
        </div>

        {gsc && (
          <div style={{ marginTop: 14 }}>
            <div className="a-grid-4">
              {[
                { label: '点击', value: fmtInt(gsc.summary.clicks) },
                { label: '展示', value: fmtInt(gsc.summary.impressions) },
                { label: '点击率', value: fmtPct(gsc.summary.ctr) },
                { label: '平均排名', value: gsc.summary.position ? gsc.summary.position.toFixed(1) : '—' },
              ].map((card) => (
                <div key={card.label} className="a-card" style={{ padding: 12 }}>
                  <div className="a-stat-label">{card.label}</div>
                  <div className="a-stat-value">{card.value}</div>
                </div>
              ))}
            </div>
            <p className="a-hint" style={{ marginTop: 8 }}>
              {gsc.range.startDate} 至 {gsc.range.endDate} · 资源 {gsc.property}
            </p>

            <h3 style={{ marginTop: 14 }}>热门搜索词</h3>
            {!gsc.queries.length ? (
              <p className="a-empty">这段时间没有搜索数据（新站通常要几周才有）。</p>
            ) : (
              <div className="a-table-wrap">
                <table className="a-table">
                  <caption className="sr-only">热门搜索词</caption>
                  <thead>
                    <tr><th scope="col">搜索词</th><th scope="col">点击</th><th scope="col">展示</th><th scope="col">点击率</th><th scope="col">排名</th></tr>
                  </thead>
                  <tbody>
                    {gsc.queries.map((row) => (
                      <tr key={row.query}>
                        <td>{row.query}</td>
                        <td>{fmtInt(row.clicks)}</td>
                        <td>{fmtInt(row.impressions)}</td>
                        <td>{fmtPct(row.ctr)}</td>
                        <td>{row.position.toFixed(1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <h3 style={{ marginTop: 14 }}>表现最好的页面</h3>
            <div className="a-table-wrap">
              <table className="a-table">
                <caption className="sr-only">页面表现</caption>
                <thead>
                  <tr><th scope="col">页面</th><th scope="col">点击</th><th scope="col">展示</th><th scope="col">点击率</th><th scope="col">排名</th></tr>
                </thead>
                <tbody>
                  {gsc.pages.map((row) => (
                    <tr key={row.page}>
                      <td><code>{row.page}</code></td>
                      <td>{fmtInt(row.clicks)}</td>
                      <td>{fmtInt(row.impressions)}</td>
                      <td>{fmtPct(row.ctr)}</td>
                      <td>{row.position.toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {ga4 && (
          <div style={{ marginTop: 16 }}>
            <h3>GA4 概览（近 {ga4.days} 天）</h3>
            <div className="a-grid-4">
              {[
                { label: '会话', value: fmtInt(ga4.total.sessions) },
                { label: '用户', value: fmtInt(ga4.total.users) },
                { label: '浏览量', value: fmtInt(ga4.total.views) },
                { label: '转化', value: fmtInt(ga4.total.conversions) },
              ].map((card) => (
                <div key={card.label} className="a-card" style={{ padding: 12 }}>
                  <div className="a-stat-label">{card.label}</div>
                  <div className="a-stat-value">{card.value}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="a-card">
        <h2>Bing 搜索表现</h2>
        <p className="a-hint">Bing 的数据也比 Google 更容易拿到，而且 Bing 的索引会喂给 ChatGPT 的搜索。</p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
          <button type="button" className="a-btn" onClick={() => void run('bing-submit')} disabled={busy !== ''}>
            {busy === 'bing-submit' ? '提交中…' : '提交 sitemap'}
          </button>
          <button type="button" className="a-btn" onClick={() => void run('bing')} disabled={busy !== ''}>
            <RefreshCw size={14} aria-hidden="true" /> {busy === 'bing' ? '读取中…' : '读取 Bing 数据'}
          </button>
        </div>
        {bing && (
          <div style={{ marginTop: 12 }}>
            {!bing.queries.length && !bing.pages.length ? (
              <p className="a-empty">Bing 暂时没有查询数据。</p>
            ) : (
              <div className="a-table-wrap">
                <table className="a-table">
                  <caption className="sr-only">Bing 搜索词</caption>
                  <thead>
                    <tr><th scope="col">搜索词</th><th scope="col">点击</th><th scope="col">展示</th><th scope="col">排名</th></tr>
                  </thead>
                  <tbody>
                    {bing.queries.map((row) => (
                      <tr key={row.query}>
                        <td>{row.query}</td>
                        <td>{fmtInt(row.clicks)}</td>
                        <td>{fmtInt(row.impressions)}</td>
                        <td>{row.position ? row.position.toFixed(1) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  )
}

// ───────────────────────── 商品 Feed ─────────────────────────

export function SeoFeedPanel() {
  const [data, setData] = useState<MerchantFeedReport | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toast = useToast()

  const load = useCallback(async () => {
    setBusy(true)
    setError('')
    try {
      const [report, cfg] = await Promise.all([
        adminApi.get<MerchantFeedReport>('/seo/feed'),
        adminApi.get<Settings>('/settings'),
      ])
      setData(report)
      setSettings(cfg)
    } catch (e) {
      setError(errorText(e, '加载失败'))
    } finally {
      setBusy(false)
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
        merchantFeedEnabled: settings.merchantFeedEnabled,
        merchantFeedBrand: settings.merchantFeedBrand,
        merchantFeedCondition: settings.merchantFeedCondition,
      })
      toast.show('已保存')
      void load()
    } catch (e) {
      setError(errorText(e, '保存失败'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div role="tabpanel" aria-label="商品 Feed">
      {error && <p className="a-alert a-alert-error" role="alert">{error}</p>}
      {toast.node}

      <section className="a-card">
        <h2><ShoppingBag size={18} aria-hidden="true" /> Google Merchant Center 商品 Feed</h2>
        <p className="a-hint">
          生成 Google 购物广告和「免费商品列表」需要的标准 Feed。
          开启后把下面的地址提交到 Merchant Center → 商品 → Feed，Google 会定期自动抓取。
        </p>
        {settings && (
          <div style={{ display: 'grid', gap: 12, marginTop: 12 }}>
            <label className="a-label" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="checkbox" checked={settings.merchantFeedEnabled}
                onChange={(e) => patch({ merchantFeedEnabled: e.target.checked })} />
              开启商品 Feed
            </label>
            <TextField id="feed-brand" label="品牌名" value={settings.merchantFeedBrand}
              onChange={(v) => patch({ merchantFeedBrand: v })} placeholder={data?.brand || '店铺名'}
              hint="留空用店铺名。Feed 里作为品牌，Google 靠它做商品匹配" />
            <div className="a-field">
              <label className="a-label" htmlFor="feed-condition">商品状况</label>
              <select id="feed-condition" className="a-select" value={settings.merchantFeedCondition}
                onChange={(e) => patch({ merchantFeedCondition: e.target.value })}>
                <option value="new">全新（new）</option>
                <option value="refurbished">翻新（refurbished）</option>
                <option value="used">二手（used）</option>
              </select>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="a-btn a-btn-primary" onClick={() => void save()} disabled={busy}>保存</button>
              <a className="a-btn" href={data?.feedUrl ?? '/feed/google-merchant.xml'} target="_blank" rel="noopener">
                预览 Feed <ExternalLink size={14} aria-hidden="true" /><span className="sr-only">（新标签页）</span>
              </a>
            </div>
          </div>
        )}
      </section>

      {data && (
        <section className="a-card">
          <h2>当前状态</h2>
          <div className="a-grid-4">
            {[
              { label: '可上架商品', value: data.count },
              { label: '被跳过', value: data.skipped, bad: data.skipped > 0 },
              { label: '币种', value: data.currency },
              { label: '文件大小', value: `${(data.bytes / 1024).toFixed(1)} KB` },
            ].map((card) => (
              <div key={card.label} className="a-card" style={{ padding: 12 }}>
                <div className="a-stat-label">{card.label}</div>
                <div className="a-stat-value" style={{ color: card.bad ? 'var(--a-danger, #c0392b)' : undefined }}>{card.value}</div>
              </div>
            ))}
          </div>
          <p className="a-hint" style={{ marginTop: 10 }}>
            Feed 地址：<code>{data.base}{data.feedUrl}</code>
          </p>
          {!data.enabled && (
            <p className="a-alert" role="status" style={{ marginTop: 10 }}>
              Feed 现在没有开启，打开上面的开关后这个地址才会返回内容。
            </p>
          )}
        </section>
      )}

      {data && data.issues.length > 0 && (
        <section className="a-card a-card-flush">
          <h2 style={{ padding: '16px 16px 0' }}>被跳过的商品（{data.issues.length}）</h2>
          <p className="a-hint" style={{ padding: '0 16px' }}>
            这些商品缺 Merchant Center 的必填项，提交上去会被拒收，所以先排除在 Feed 外。
          </p>
          <div className="a-table-wrap">
            <table className="a-table">
              <caption className="sr-only">被跳过的商品</caption>
              <thead>
                <tr><th scope="col">商品</th><th scope="col">原因</th></tr>
              </thead>
              <tbody>
                {data.issues.map((issue) => (
                  <tr key={issue.slug}>
                    <td>{issue.name}</td>
                    <td className="a-hint">{issue.problems.join('；')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="a-card">
        <h2>提交步骤</h2>
        <ol className="a-hint" style={{ lineHeight: 2, paddingLeft: 18 }}>
          <li>打开 Merchant Center，添加并验证你的店铺域名。</li>
          <li>进入「商品 → Feed」，点「添加 Feed」，选择「抓取」方式。</li>
          <li>抓取地址填 <code>{(data?.base ?? 'https://yourdomain.com')}{data?.feedUrl ?? '/feed/google-merchant.xml'}</code>，抓取频率选每天。</li>
          <li>设置时区与货币，货币要和上面的币种一致（{data?.currency ?? 'USD'}）。</li>
          <li>等 Google 抓取后，在「商品 → 需要关注」里处理它给出的警告。</li>
        </ol>
      </section>
    </div>
  )
}
