'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { ArrowLeft, ExternalLink, Eye } from 'lucide-react'
import { adminApi } from '@/lib/admin-api'
import type { Faq, PreviewLink, Settings } from '@/lib/types'
import { Checklist, FaqEditor, PointsEditor, SerpPreview, TextField, errorText, useToast, type Check } from './fields'
import { MediaPicker } from './MediaPicker'
import { RichEditor } from './RichEditor'

// 页面（关于我们、政策等）和博客文章共用的编辑器
export type ContentKind = 'page' | 'post'

interface Form {
  title: string
  slug: string
  status: 'draft' | 'active'
  contentHtml: string
  keyPoints: string[]
  faq: Faq[]
  metaTitle: string
  metaDescription: string
  metaKeywords: string
  h1: string
  // 仅博客
  excerpt: string
  coverImage: string
  coverAlt: string
  author: string
  tags: string
}

const EMPTY: Form = {
  title: '', slug: '', status: 'draft', contentHtml: '', keyPoints: [], faq: [],
  metaTitle: '', metaDescription: '', metaKeywords: '', h1: '',
  excerpt: '', coverImage: '', coverAlt: '', author: '', tags: '',
}

interface Saved {
  id: string
  title: string
  slug: string
  status: 'draft' | 'active'
  contentHtml: string
  keyPoints: string[]
  faq: Faq[]
  metaTitle: string
  metaDescription: string
  metaKeywords: string
  h1: string
  excerpt?: string
  coverImage?: string
  coverAlt?: string
  author?: string
  tags?: string[]
}

const toForm = (s: Saved): Form => ({
  title: s.title, slug: s.slug, status: s.status, contentHtml: s.contentHtml, keyPoints: s.keyPoints, faq: s.faq,
  metaTitle: s.metaTitle, metaDescription: s.metaDescription, metaKeywords: s.metaKeywords, h1: s.h1,
  excerpt: s.excerpt ?? '', coverImage: s.coverImage ?? '', coverAlt: s.coverAlt ?? '', author: s.author ?? '',
  tags: (s.tags ?? []).join(', '),
})

const CONFIG = {
  page: { api: '/pages', list: '/admin/content/pages', front: '/pages', noun: '页面' },
  post: { api: '/posts', list: '/admin/content/blog', front: '/blog', noun: '文章' },
}

const textLength = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().length

export function ContentEditor({ kind, id }: { kind: ContentKind; id?: string }) {
  const cfg = CONFIG[kind]
  const router = useRouter()
  const [form, setForm] = useState<Form | null>(id ? null : EMPTY)
  const [saved, setSaved] = useState<Saved | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [picker, setPicker] = useState(false)
  const toast = useToast()

  useEffect(() => {
    adminApi.get<Settings>('/settings').then(setSettings).catch(() => {})
    if (id) {
      adminApi.get<Saved>(`${cfg.api}/${id}`).then((s) => { setSaved(s); setForm(toForm(s)) }).catch((e) => setError(errorText(e)))
    }
  }, [id, cfg.api])

  useEffect(() => {
    if (!dirty) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])

  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((f) => (f ? { ...f, [key]: value } : f))
    setDirty(true)
  }

  const checks: Check[] = useMemo(() => {
    if (!form) return []
    const title = form.metaTitle || form.title
    const list: Check[] = [
      { kind: 'SEO', ok: title.length >= 10 && title.length <= 60, label: 'Title 长度 10～60 字符' },
      { kind: 'SEO', ok: form.metaDescription.length >= 50 && form.metaDescription.length <= 160, label: 'Meta 描述 50～160 字符' },
      { kind: 'SEO', ok: textLength(form.contentHtml) >= (kind === 'post' ? 600 : 200), label: kind === 'post' ? '正文不少于 600 字符' : '正文不少于 200 字符' },
      { kind: 'GEO', ok: form.keyPoints.filter((p) => p.trim()).length >= 3, label: '至少 3 条要点摘要' },
      { kind: 'GEO', ok: form.faq.filter((q) => q.question.trim() && q.answer.trim()).length >= 2, label: '至少 2 条 FAQ' },
    ]
    if (kind === 'post') {
      list.push({ kind: 'SEO', ok: !!form.coverImage && !!form.coverAlt.trim(), label: '封面图并填写了 Alt' })
      list.push({ kind: 'GEO', ok: !!form.author.trim(), label: '署名作者（提升可信度）' })
    }
    return list
  }, [form, kind])

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!form) return
    if (!form.title.trim()) return setError(`请填写${cfg.noun}标题`)
    setSaving(true)
    setError('')
    try {
      const body = {
        ...form,
        tags: form.tags.split(/[,，]/).map((s) => s.trim()).filter(Boolean),
        keyPoints: form.keyPoints.map((p) => p.trim()).filter(Boolean),
        faq: form.faq.filter((q) => q.question.trim() && q.answer.trim()),
      }
      const result = id ? await adminApi.put<Saved>(`${cfg.api}/${id}`, body) : await adminApi.post<Saved>(cfg.api, body)
      setSaved(result)
      setForm(toForm(result))
      setDirty(false)
      toast.show('已保存')
      if (!id) router.replace(`${cfg.list}/${result.id}`)
    } catch (err) {
      setError(errorText(err, '保存失败'))
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!id || !saved || !confirm(`确定删除「${saved.title}」？删除后无法恢复。`)) return
    try {
      await adminApi.del(`${cfg.api}/${id}`)
      setDirty(false)
      router.replace(cfg.list)
    } catch (err) {
      setError(errorText(err, '删除失败'))
    }
  }

  if (!form) return error ? <p className="a-alert a-alert-error" role="alert">{error}</p> : <p className="a-hint" role="status">加载中…</p>

  /** 预览：草稿也能打开（后台签发的 2 小时短链） */
  const openPreview = async () => {
    if (!id) return
    try {
      const link = await adminApi.get<PreviewLink>(`${cfg.api}/${id}/preview-link`)
      window.open(link.path, '_blank', 'noopener')
    } catch (err) {
      setError(errorText(err, '生成预览链接失败'))
    }
  }

  const siteUrl = (settings?.siteUrl || 'https://example.com').replace(/\/$/, '')
  const previewSlug = form.slug || saved?.slug || '自动生成'

  return (
    <form onSubmit={onSubmit} noValidate>
      <div className="a-sticky-save">
        <Link href={cfg.list} className="a-icon-btn" aria-label={`返回${cfg.noun}列表`}><ArrowLeft size={18} aria-hidden="true" /></Link>
        <h1>{id ? saved?.title ?? `编辑${cfg.noun}` : `新建${cfg.noun}`}</h1>
        {dirty && <span className="a-badge a-badge-warn">有未保存的修改</span>}
        {saved?.status === 'active' && (
          <a href={`${cfg.front}/${saved.slug}`} target="_blank" rel="noopener" className="a-btn">
            查看前台 <ExternalLink size={14} aria-hidden="true" /><span className="sr-only">（新标签页）</span>
          </a>
        )}
        {id && (
          <button type="button" className="a-btn" onClick={() => void openPreview()} title="草稿也能预览，链接 2 小时内有效">
            <Eye size={14} aria-hidden="true" /> 预览
          </button>
        )}
        {id && <button type="button" className="a-btn a-btn-danger" onClick={remove}>删除</button>}
        <button type="submit" className="a-btn a-btn-primary" disabled={saving}>{saving ? '保存中…' : '保存'}</button>
      </div>

      {error && <p className="a-alert a-alert-error" role="alert" style={{ marginBottom: 16 }}>{error}</p>}
      <p className="a-alert" style={{ marginBottom: 16 }}>前台是英文站，{cfg.noun}标题和正文请用英文填写。</p>

      <div className="a-two-col">
        <div>
          <section className="a-card" aria-labelledby="c-basic">
            <h2 id="c-basic">内容</h2>
            <TextField id="c-title" label={`${cfg.noun}标题`} required value={form.title} onChange={(v) => set('title', v)} max={200} />
            {kind === 'post' && (
              <TextField id="c-excerpt" label="摘要" multiline rows={3} value={form.excerpt} onChange={(v) => set('excerpt', v)} max={300}
                hint="显示在博客列表和首页；留空 Meta 描述时也会用它" />
            )}
            <div className="a-field">
              <span className="a-label">正文</span>
              <RichEditor label="正文" value={form.contentHtml} onChange={(v) => set('contentHtml', v)}
                placeholder="正文从 H2 开始分段。可以插入图片、表格、YouTube/Vimeo 或本地视频" />
            </div>
          </section>

          {kind === 'post' && (
            <section className="a-card" aria-labelledby="c-cover">
              <h2 id="c-cover">封面图</h2>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                {form.coverImage && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={form.coverImage} alt="" className="a-thumb" style={{ width: 120, height: 68 }} />
                )}
                <button type="button" className="a-btn" onClick={() => setPicker(true)}>{form.coverImage ? '更换' : '选择图片'}</button>
                {form.coverImage && <button type="button" className="a-btn" onClick={() => set('coverImage', '')}>移除</button>}
              </div>
              {form.coverImage && (
                <TextField id="c-cover-alt" label="封面图 Alt" value={form.coverAlt} onChange={(v) => set('coverAlt', v)} max={300}
                  hint="描述图片内容，例如：Close-up of hand-stitched leather wallet" />
              )}
            </section>
          )}

          <section className="a-card" aria-labelledby="c-geo">
            <h2 id="c-geo">要点摘要（GEO）</h2>
            <p className="a-section-hint">3～5 条具体事实，显示在正文上方，方便 AI 直接引用。</p>
            <PointsEditor value={form.keyPoints} onChange={(v) => set('keyPoints', v)} />
          </section>

          <section className="a-card" aria-labelledby="c-faq">
            <h2 id="c-faq">常见问题 FAQ（GEO）</h2>
            <FaqEditor value={form.faq} onChange={(v) => set('faq', v)} />
          </section>

          <section className="a-card" aria-labelledby="c-seo">
            <h2 id="c-seo">搜索引擎优化（TKD / H1 / URL）</h2>
            <SerpPreview
              title={form.metaTitle || `${form.title || `${cfg.noun}标题`} | ${settings?.storeName ?? ''}`}
              url={`${siteUrl}${cfg.front}/${previewSlug}`}
              description={form.metaDescription || form.excerpt}
            />
            <TextField id="c-mt" label="Meta Title" value={form.metaTitle} onChange={(v) => set('metaTitle', v)} max={60} />
            <TextField id="c-md" label="Meta Description" multiline rows={3} value={form.metaDescription} onChange={(v) => set('metaDescription', v)} max={160} />
            <TextField id="c-mk" label="Meta Keywords" value={form.metaKeywords} onChange={(v) => set('metaKeywords', v)} />
            <TextField id="c-h1" label="H1 标题" value={form.h1} onChange={(v) => set('h1', v)} max={100} hint="留空则使用标题" />
            <TextField id="c-slug" label="URL 别名" value={form.slug} onChange={(v) => set('slug', v)}
              hint={id ? '修改后旧链接会失效' : '留空则根据标题自动生成（英文标题会生成英文网址）'} />
          </section>
        </div>

        <aside>
          <section className="a-card" aria-labelledby="c-status">
            <h2 id="c-status">状态</h2>
            <label className="sr-only" htmlFor="c-status-sel">状态</label>
            <select id="c-status-sel" className="a-select" value={form.status} onChange={(e) => set('status', e.target.value as Form['status'])}>
              <option value="draft">草稿（前台不可见）</option>
              <option value="active">发布</option>
            </select>
          </section>
          {kind === 'post' && (
            <section className="a-card" aria-labelledby="c-meta">
              <h2 id="c-meta">作者与标签</h2>
              <TextField id="c-author" label="作者" value={form.author} onChange={(v) => set('author', v)} hint="显示在文章顶部，并写入结构化数据" />
              <TextField id="c-tags" label="标签" value={form.tags} onChange={(v) => set('tags', v)} hint="用逗号分隔" />
            </section>
          )}
          <section className="a-card" aria-labelledby="c-check">
            <h2 id="c-check">SEO / GEO 检查</h2>
            <Checklist checks={checks} />
          </section>
        </aside>
      </div>

      <MediaPicker open={picker} kind="image" onClose={() => setPicker(false)}
        onSelect={(items) => {
          if (!items[0]) return
          set('coverImage', items[0].url)
          if (!form.coverAlt && items[0].alt) set('coverAlt', items[0].alt)
        }} />
      {toast.node}
    </form>
  )
}
