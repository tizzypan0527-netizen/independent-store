'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { AlertCircle, CheckCircle2, Sparkles, Wand2 } from 'lucide-react'
import { adminApi } from '@/lib/admin-api'
import type { AiApplyResult, AiDiagnose, AiFixResult, AiGenerateFields, AiGenerateResult, AiIssue, Paged, Post, Product } from '@/lib/types'
import { errorText, useToast } from '@/components/admin/fields'

/**
 * AI 全能助手
 *
 * 上半：全站诊断 → 每类问题点「AI 修复」批量改（走变更历史，可以回滚）
 * 下半：写内容 → 选类型/目标 + 说要求 → 生成 → 预览 → 应用
 */

const AREA_ORDER = ['内容', 'SEO', '图片', '转化', '商品', '运营'] as const

const ACTION_LABEL: Record<string, string> = {
  fill_meta: '补标题与描述',
  fill_keypoints: '补要点摘要',
  fill_faq: '补 FAQ',
  fill_body: '扩写正文',
  fill_short: '补简短描述',
  fill_alt: '补图片 Alt',
  translate_en: '翻译成英文',
}

type GenKind = 'product' | 'page' | 'post' | 'home'

const KIND_OPTIONS: { value: GenKind; label: string; hint: string }[] = [
  { value: 'product', label: '商品', hint: '名称、简短描述、正文、要点、FAQ、TKD' },
  { value: 'page', label: '页面', hint: '关于我们、政策这类独立页面' },
  { value: 'post', label: '文章', hint: '博客文章（可顺便当 SEO 内容）' },
  { value: 'home', label: '首页', hint: '大图区、数字条、图文区块、常见问题、底部行动区' },
]

interface Option {
  id: string
  label: string
}

export default function AiAssistantPage() {
  const [diag, setDiag] = useState<AiDiagnose | null>(null)
  const [error, setError] = useState('')
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [fixResult, setFixResult] = useState<AiFixResult | null>(null)
  const toast = useToast()

  // 写内容
  const [kind, setKind] = useState<GenKind>('product')
  const [targetId, setTargetId] = useState('')
  const [brief, setBrief] = useState('')
  const [generating, setGenerating] = useState(false)
  const [generated, setGenerated] = useState<AiGenerateFields | null>(null)
  const [generatedFor, setGeneratedFor] = useState<{ kind: GenKind; id?: string; label?: string } | null>(null)
  const [applying, setApplying] = useState(false)
  const [options, setOptions] = useState<Record<GenKind, Option[]>>({ product: [], page: [], post: [], home: [] })

  const loadDiag = useCallback(() => {
    adminApi.get<AiDiagnose>('/ai/diagnose').then(setDiag).catch((e) => setError(errorText(e)))
  }, [])

  useEffect(loadDiag, [loadDiag])

  // 选项列表：用来挑「改哪一条」
  useEffect(() => {
    adminApi.get<Paged<Product>>('/products?limit=100').then((r) =>
      setOptions((o) => ({ ...o, product: r.items.map((p) => ({ id: p.id, label: p.name })) }))).catch(() => {})
    adminApi.get<Paged<Post>>('/posts?limit=100').then((r) =>
      setOptions((o) => ({ ...o, post: r.items.map((p) => ({ id: p.id, label: p.title })) }))).catch(() => {})
    adminApi.get<{ id: string; title: string }[]>('/pages').then((r) =>
      setOptions((o) => ({ ...o, page: r.map((p) => ({ id: p.id, label: p.title })) }))).catch(() => {})
  }, [])

  const groups = useMemo(() => {
    const map = new Map<string, AiIssue[]>()
    for (const issue of diag?.issues ?? []) {
      map.set(issue.area, [...(map.get(issue.area) ?? []), issue])
    }
    return AREA_ORDER.filter((area) => map.has(area)).map((area) => ({ area, items: map.get(area)! }))
  }, [diag])

  const runFix = async (action: string, limit = 5) => {
    setBusyAction(action)
    setError('')
    setFixResult(null)
    try {
      const result = await adminApi.post<AiFixResult>('/ai/fix', { action, limit })
      setFixResult(result)
      toast.show(`已修复 ${result.fixed} / ${result.attempted} 个`)
      loadDiag()
    } catch (e) {
      setError(errorText(e, 'AI 修复失败'))
    } finally {
      setBusyAction(null)
    }
  }

  const fixEverything = async () => {
    const actions = (diag?.issues ?? []).filter((i) => i.fixable && i.action).map((i) => i.action!)
    if (!actions.length) return
    setError('')
    for (const action of [...new Set(actions)]) {
      await runFix(action, 5)
    }
    loadDiag()
  }

  const generate = async () => {
    if (!diag?.ready) return setError('请先在「设置 → AI 助手」里填好接口地址、模型和 API Key')
    setGenerating(true)
    setError('')
    setGenerated(null)
    try {
      const result = await adminApi.post<AiGenerateResult>('/ai/generate', {
        kind,
        id: kind === 'home' ? undefined : targetId || undefined,
        brief,
      })
      setGenerated(result.fields)
      setGeneratedFor({
        kind,
        id: kind === 'home' ? undefined : targetId || undefined,
        label: options[kind].find((o) => o.id === targetId)?.label ?? (kind === 'home' ? '首页' : '新内容'),
      })
      toast.show('已生成，检查无误后点「写入」')
    } catch (e) {
      setError(errorText(e, '生成失败'))
    } finally {
      setGenerating(false)
    }
  }

  const apply = async () => {
    if (!generated || !generatedFor) return
    if (!window.confirm('把生成的内容写入网站？写入后可以在「SEO → 变更历史」里回滚。')) return
    setApplying(true)
    setError('')
    try {
      const result = await adminApi.post<AiApplyResult>('/ai/apply', {
        kind: generatedFor.kind,
        id: generatedFor.id,
        fields: generated,
        create: !generatedFor.id && generatedFor.kind !== 'home',
        status: 'draft',
      })
      toast.show(result.action === 'created' ? '已新建为草稿，检查后上架' : '已写入')
      setGenerated(null)
      setGeneratedFor(null)
      loadDiag()
    } catch (e) {
      setError(errorText(e, '写入失败'))
    } finally {
      setApplying(false)
    }
  }

  const editField = (key: keyof AiGenerateFields, value: string) =>
    setGenerated((g) => (g ? { ...g, [key]: value } : g))

  const totalIssues = diag?.issues.reduce((n, i) => n + i.count, 0) ?? 0

  return (
    <>
      <div className="a-page-head">
        <h1>AI 助手</h1>
        <span className="a-sub-title">全站问题一键修 + 让 AI 帮你写内容</span>
        <div className="a-actions">
          <Link href="/admin/settings" className="a-btn">AI 接口设置</Link>
          <button type="button" className="a-btn" onClick={loadDiag}>重新诊断</button>
        </div>
      </div>

      {error && <p className="a-alert a-alert-error" role="alert" style={{ marginBottom: 12 }}>{error}</p>}

      {diag && !diag.ready && (
        <div className="a-card" style={{ marginBottom: 16, borderColor: 'var(--accent)' }}>
          <h2 style={{ marginTop: 0, display: 'flex', gap: 8, alignItems: 'center' }}>
            <AlertCircle size={18} aria-hidden="true" /> 还没接上 AI
          </h2>
          <p className="a-hint" style={{ marginTop: 4 }}>
            到 <Link href="/admin/settings" className="a-name-link">设置 → AI 助手</Link> 填「接口地址 + 模型 + API Key」并打开开关。
            默认填的是 DeepSeek（<code>https://api.deepseek.com</code> + <code>deepseek-chat</code>），
            也支持任何兼容 OpenAI 的接口。Key 只存在你自己的数据库里。
          </p>
        </div>
      )}

      <section className="a-card a-card-flush" style={{ marginBottom: 16 }}>
        <div className="a-card-head" style={{ padding: '16px 18px 0' }}>
          <h2 style={{ margin: 0 }}>
            全站诊断 · {totalIssues} 处可改进
            {diag && diag.issues.filter((i) => i.fixable).length > 0 && (
              <span className="a-hint" style={{ fontWeight: 400, marginLeft: 8 }}>
                {diag.issues.filter((i) => i.fixable).length} 类可以交给 AI
              </span>
            )}
          </h2>
          <button
            type="button"
            className="a-btn a-btn-primary"
            disabled={!diag?.ready || !!busyAction || !diag?.issues.some((i) => i.fixable)}
            onClick={() => void fixEverything()}
          >
            <Wand2 size={15} aria-hidden="true" /> {busyAction ? '正在修…' : '能修的全修了'}
          </button>
        </div>

        {!diag ? (
          <p className="a-hint" style={{ padding: 16 }} role="status">正在诊断…</p>
        ) : diag.issues.length === 0 ? (
          <p className="a-empty" style={{ display: 'flex', gap: 8, justifyContent: 'center', alignItems: 'center' }}>
            <CheckCircle2 size={16} aria-hidden="true" /> 没发现问题，很干净。
          </p>
        ) : (
          <div style={{ padding: '12px 18px 18px', display: 'grid', gap: 10 }}>
            {groups.map((group) => (
              <div key={group.area}>
                <div className="a-stat-label" style={{ marginBottom: 6 }}>{group.area}</div>
                <div style={{ display: 'grid', gap: 8 }}>
                  {group.items.map((issue) => (
                    <div key={issue.id} className="a-issue">
                      <div style={{ minWidth: 0 }}>
                        <strong>{issue.title}</strong>
                        <p className="a-hint" style={{ margin: '2px 0 0' }}>{issue.detail}</p>
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                        {issue.fixable && issue.action && (
                          <button
                            type="button"
                            className="a-btn a-btn-primary"
                            disabled={!diag.ready || !!busyAction}
                            onClick={() => void runFix(issue.action!, 5)}
                          >
                            <Sparkles size={14} aria-hidden="true" />
                            {busyAction === issue.action ? '修复中…' : `AI ${ACTION_LABEL[issue.action] ?? '修复'}`}
                          </button>
                        )}
                        {issue.link && <Link href={issue.link} className="a-btn">去看看</Link>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {fixResult && (
          <div style={{ padding: '0 18px 18px' }}>
            <p className="a-hint">
              刚执行「{ACTION_LABEL[fixResult.action] ?? fixResult.action}」：修好 {fixResult.fixed} 个
              {fixResult.failed.length ? `，${fixResult.failed.length} 个失败` : ''}。
              改动都记在变更历史里，可以回滚。
            </p>
            {fixResult.failed.length > 0 && (
              <ul className="a-low" style={{ margin: 0, paddingLeft: 20 }}>
                {fixResult.failed.map((f) => <li key={f.label}>{f.label}：{f.error}</li>)}
              </ul>
            )}
          </div>
        )}
      </section>

      <section className="a-card">
        <h2 style={{ marginTop: 0 }}>让 AI 写内容</h2>
        <p className="a-hint" style={{ marginTop: 0 }}>
          生成后先看一遍再点写入。写到已有内容上时只覆盖你确认的字段，改动会记进变更历史。
        </p>

        <div className="a-row">
          <div className="a-field">
            <label htmlFor="ai-kind">写什么</label>
            <select id="ai-kind" className="a-select" value={kind} onChange={(e) => { setKind(e.target.value as GenKind); setTargetId(''); setGenerated(null) }}>
              {KIND_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label} — {option.hint}</option>
              ))}
            </select>
          </div>
          {kind !== 'home' && (
            <div className="a-field">
              <label htmlFor="ai-target">改哪一条（留空＝写一条新的）</label>
              <select id="ai-target" className="a-select" value={targetId} onChange={(e) => { setTargetId(e.target.value); setGenerated(null) }}>
                <option value="">＋ 新建一条草稿</option>
                {options[kind].map((option) => (
                  <option key={option.id} value={option.id}>{option.label}</option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="a-field">
          <label htmlFor="ai-brief">要求（可选，但写清楚会好很多）</label>
          <textarea
            id="ai-brief"
            className="a-input"
            rows={3}
            maxLength={2000}
            placeholder="例如：卖 E27 螺口的暖光灯泡，主打卧室和餐厅，客单价 $25，买家主要是美国中产家庭；强调 15,000 小时寿命和 3 年质保。"
            value={brief}
            onChange={(e) => setBrief(e.target.value)}
          />
        </div>

        <button type="button" className="a-btn a-btn-primary" disabled={generating || !diag?.ready} onClick={() => void generate()}>
          <Sparkles size={15} aria-hidden="true" /> {generating ? 'AI 正在写…' : '生成'}
        </button>

        {generated && (
          <div style={{ marginTop: 18, display: 'grid', gap: 12 }}>
            <div className="a-alert" style={{ background: 'var(--surface-2)', padding: 12, borderRadius: 10 }}>
              预览：为「{generatedFor?.label}」生成的内容。可以直接在上面改，确认后再写入。
            </div>

            {(generated.title || generated.name) && (
              <div className="a-field">
                <label htmlFor="gen-title">标题</label>
                <input id="gen-title" className="a-input" value={generated.title || generated.name || ''}
                  onChange={(e) => editField('title', e.target.value)} />
              </div>
            )}

            {generated.shortDescription !== undefined && (
              <div className="a-field">
                <label htmlFor="gen-short">简短描述</label>
                <textarea id="gen-short" className="a-input" rows={2} value={generated.shortDescription}
                  onChange={(e) => editField('shortDescription', e.target.value)} />
              </div>
            )}

            {generated.excerpt !== undefined && (
              <div className="a-field">
                <label htmlFor="gen-excerpt">摘要</label>
                <textarea id="gen-excerpt" className="a-input" rows={2} value={generated.excerpt}
                  onChange={(e) => editField('excerpt', e.target.value)} />
              </div>
            )}

            {generated.contentHtml !== undefined && (
              <div className="a-field">
                <label htmlFor="gen-body">正文（HTML，写入后可在编辑器里继续排版）</label>
                <textarea id="gen-body" className="a-input" rows={12} value={generated.contentHtml}
                  onChange={(e) => editField('contentHtml', e.target.value)} style={{ fontFamily: 'ui-monospace, monospace', fontSize: 12 }} />
              </div>
            )}

            {generated.keyPoints && (
              <div className="a-field">
                <span className="a-label">要点摘要</span>
                <ul className="a-hint" style={{ margin: 0, paddingLeft: 20 }}>
                  {generated.keyPoints.map((p) => <li key={p}>{p}</li>)}
                </ul>
              </div>
            )}

            {generated.faq && (
              <div className="a-field">
                <span className="a-label">FAQ（{generated.faq.length}）</span>
                <ul className="a-hint" style={{ margin: 0, paddingLeft: 20 }}>
                  {generated.faq.map((f) => <li key={f.question}><strong>{f.question}</strong> — {f.answer}</li>)}
                </ul>
              </div>
            )}

            {(generated.metaTitle || generated.metaDescription) && (
              <div className="a-row">
                <div className="a-field">
                  <label htmlFor="gen-meta-title">Meta 标题</label>
                  <input id="gen-meta-title" className="a-input" value={generated.metaTitle ?? ''}
                    onChange={(e) => editField('metaTitle', e.target.value)} />
                </div>
                <div className="a-field">
                  <label htmlFor="gen-meta-desc">Meta 描述</label>
                  <textarea id="gen-meta-desc" className="a-input" rows={2} value={generated.metaDescription ?? ''}
                    onChange={(e) => editField('metaDescription', e.target.value)} />
                </div>
              </div>
            )}

            {(generated.heroTitle || generated.homeCtaTitle || generated.homeStats) && (
              <div className="a-field">
                <span className="a-label">首页区块</span>
                <ul className="a-hint" style={{ margin: 0, paddingLeft: 20 }}>
                  {generated.heroEyebrow && <li>小标签：{generated.heroEyebrow}</li>}
                  {generated.heroTitle && <li>大标题：{generated.heroTitle}</li>}
                  {generated.heroSubtitle && <li>副标题：{generated.heroSubtitle}</li>}
                  {generated.heroTrust?.map((t) => <li key={t}>信任点：{t}</li>)}
                  {generated.homeStats?.map((s) => <li key={s.value + s.label}>数字：{s.value} — {s.label}</li>)}
                  {generated.homeBlocks?.map((b) => <li key={b.title}>区块：{b.kicker} / {b.title}</li>)}
                  {generated.homeFaq?.map((f) => <li key={f.question}>FAQ：{f.question}</li>)}
                </ul>
              </div>
            )}

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="a-btn a-btn-primary" disabled={applying} onClick={() => void apply()}>
                {applying ? '写入中…' : generatedFor?.id || generatedFor?.kind === 'home' ? '写入网站' : '存为草稿'}
              </button>
              <button type="button" className="a-btn" onClick={() => void generate()}>不满意，再生成一次</button>
              <button type="button" className="a-btn" onClick={() => { setGenerated(null); setGeneratedFor(null) }}>放弃</button>
            </div>
          </div>
        )}
      </section>

      {toast.node}
    </>
  )
}
