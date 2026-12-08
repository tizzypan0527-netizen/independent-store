'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { ArrowLeft, Copy, ExternalLink, Eye, Plus } from 'lucide-react'
import { adminApi } from '@/lib/admin-api'
import type { Category, Faq, ImageItem, PreviewLink, Product, SalesMode, Settings, VideoItem } from '@/lib/types'
import { videoEmbed } from '@/lib/seo'
import {
  Checklist, FaqEditor, PointsEditor, RowTools, SerpPreview, TextField, applyRow, errorText, useToast, type Check,
} from './fields'
import { MediaPicker } from './MediaPicker'
import { RichEditor } from './RichEditor'
import { VariantsEditor, type VariantForm } from './VariantsEditor'

interface Form {
  name: string
  slug: string
  status: Product['status']
  featured: boolean
  salesMode: SalesMode
  hidePrice: boolean
  moq: string
  price: string
  compareAtPrice: string
  costPrice: string
  sku: string
  stock: string
  categoryId: string
  tags: string
  shortDescription: string
  contentHtml: string
  keyPoints: string[]
  faq: Faq[]
  images: ImageItem[]
  videos: VideoItem[]
  metaTitle: string
  metaDescription: string
  metaKeywords: string
  h1: string
  ogImage: string
  /** 选项组名称与变体行（有规格时库存由变体加总） */
  options: string[]
  variants: VariantForm[]
}

const EMPTY: Form = {
  name: '', slug: '', status: 'draft', featured: false, salesMode: 'both', hidePrice: false, moq: '', price: '', compareAtPrice: '', costPrice: '', sku: '', stock: '0',
  categoryId: '', tags: '', shortDescription: '', contentHtml: '', keyPoints: [], faq: [], images: [], videos: [],
  metaTitle: '', metaDescription: '', metaKeywords: '', h1: '', ogImage: '', options: [], variants: [],
}

const numStr = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n))

function toForm(p: Product): Form {
  return {
    name: p.name, slug: p.slug, status: p.status, featured: p.featured,
    salesMode: p.salesMode ?? 'both', hidePrice: p.hidePrice ?? false, moq: numStr(p.moq), price: numStr(p.price),
    compareAtPrice: numStr(p.compareAtPrice), costPrice: numStr(p.costPrice), sku: p.sku, stock: String(p.stock),
    categoryId: p.categoryId ?? '', tags: p.tags.join(', '), shortDescription: p.shortDescription, contentHtml: p.contentHtml,
    keyPoints: p.keyPoints, faq: p.faq, images: p.images, videos: p.videos, metaTitle: p.metaTitle,
    metaDescription: p.metaDescription, metaKeywords: p.metaKeywords, h1: p.h1, ogImage: p.ogImage,
    options: p.options ?? [],
    variants: (p.variants ?? []).map((v) => ({
      id: v.id,
      option1: v.option1,
      option2: v.option2,
      option3: v.option3,
      sku: v.sku,
      price: numStr(v.price),
      compareAtPrice: numStr(v.compareAtPrice),
      costPrice: numStr(v.costPrice),
      stock: String(v.stock),
      image: v.image,
    })),
  }
}

function toPayload(f: Form) {
  const n = (s: string) => (s.trim() === '' ? null : Number(s))
  return {
    ...f,
    price: n(f.price) ?? 0,
    compareAtPrice: n(f.compareAtPrice),
    costPrice: n(f.costPrice),
    stock: n(f.stock) ?? 0,
    moq: n(f.moq),
    categoryId: f.categoryId || null,
    tags: f.tags.split(/[,，]/).map((t) => t.trim()).filter(Boolean),
    keyPoints: f.keyPoints.map((p) => p.trim()).filter(Boolean),
    faq: f.faq.filter((q) => q.question.trim() && q.answer.trim()),
    // 空字符串表示「沿用商品主价格/留空」，发给后端前转成数字或 null
    variants: f.variants.map((v) => ({
      id: v.id,
      option1: v.option1,
      option2: v.option2,
      option3: v.option3,
      sku: v.sku,
      price: n(v.price),
      compareAtPrice: n(v.compareAtPrice),
      costPrice: n(v.costPrice),
      stock: n(v.stock) ?? 0,
      image: v.image,
    })),
  }
}

const textLength = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().length

export function ProductEditor({ id }: { id?: string }) {
  const router = useRouter()
  const [form, setForm] = useState<Form | null>(id ? null : EMPTY)
  const [saved, setSaved] = useState<Product | null>(null)
  const [categories, setCategories] = useState<Category[]>([])
  const [settings, setSettings] = useState<Settings | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [picker, setPicker] = useState<'image' | 'video' | 'og' | null>(null)
  const toast = useToast()

  useEffect(() => {
    adminApi.get<Category[]>('/categories').then(setCategories).catch(() => {})
    adminApi.get<Settings>('/settings').then(setSettings).catch(() => {})
    if (id) {
      adminApi.get<Product>(`/products/${id}`).then((p) => { setSaved(p); setForm(toForm(p)) }).catch((e) => setError(errorText(e)))
    }
  }, [id])

  // 有未保存修改时离开页面提醒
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
    const title = form.metaTitle || form.name
    return [
      { kind: 'SEO', ok: title.length >= 10 && title.length <= 60, label: 'Title 长度 10～60 字符' },
      { kind: 'SEO', ok: form.metaDescription.length >= 50 && form.metaDescription.length <= 160, label: 'Meta 描述 50～160 字符' },
      { kind: 'SEO', ok: form.images.length > 0, label: '至少一张商品图片' },
      { kind: 'SEO', ok: form.images.length > 0 && form.images.every((i) => i.alt.trim()), label: '所有图片都填写了 Alt' },
      { kind: 'SEO', ok: textLength(form.contentHtml) >= 300, label: '商品详情正文不少于 300 字' },
      { kind: 'GEO', ok: form.keyPoints.filter((p) => p.trim()).length >= 3, label: '至少 3 条要点摘要' },
      { kind: 'GEO', ok: form.faq.filter((q) => q.question.trim() && q.answer.trim()).length >= 2, label: '至少 2 条 FAQ' },
      { kind: 'GEO', ok: form.shortDescription.trim().length >= 20, label: '简短描述清楚说明「是什么、给谁用」' },
    ]
  }, [form])

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!form) return
    if (!form.name.trim()) return setError('请填写商品名称')
    if (form.price.trim() === '' || Number(form.price) < 0) return setError('请填写正确的价格')
    setSaving(true)
    setError('')
    try {
      const body = toPayload(form)
      const result = id
        ? await adminApi.put<Product>(`/products/${id}`, body)
        : await adminApi.post<Product>('/products', body)
      setSaved(result)
      setForm(toForm(result))
      setDirty(false)
      toast.show('已保存')
      if (!id) router.replace(`/admin/products/${result.id}`)
    } catch (err) {
      setError(errorText(err, '保存失败'))
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!id || !saved || !confirm(`确定删除「${saved.name}」？删除后无法恢复。`)) return
    try {
      await adminApi.del(`/products/${id}`)
      setDirty(false)
      router.replace('/admin/products')
    } catch (err) {
      setError(errorText(err, '删除失败'))
    }
  }

  /** 预览：草稿也能打开，靠后台签发的 2 小时短链 */
  const openPreview = async () => {
    if (!id) return
    try {
      const link = await adminApi.get<PreviewLink>(`/products/${id}/preview-link`)
      window.open(link.path, '_blank', 'noopener')
    } catch (err) {
      setError(errorText(err, '生成预览链接失败'))
    }
  }

  /** 以当前商品为模板再建一个（草稿），建好直接跳过去接着改 */
  const duplicate = async () => {
    if (!id) return
    try {
      const copy = await adminApi.post<Product>(`/products/${id}/duplicate`)
      setDirty(false)
      router.push(`/admin/products/${copy.id}`)
    } catch (err) {
      setError(errorText(err, '复制失败'))
    }
  }

  const addVideoUrl = () => {    const url = window.prompt('粘贴 YouTube 或 Vimeo 视频链接')
    if (!url || !form) return
    const type = /youtu\.?be/i.test(url) ? 'youtube' : /vimeo\.com/i.test(url) ? 'vimeo' : null
    if (!type || !videoEmbed({ type, url: url.trim(), title: '' })) return window.alert('没能识别这个链接，请粘贴 YouTube 或 Vimeo 的视频页面地址')
    set('videos', [...form.videos, { type, url: url.trim(), title: '' }])
  }

  if (!form) {
    return error ? <p className="a-alert a-alert-error" role="alert">{error}</p> : <p className="a-hint" role="status">加载中…</p>
  }

  const siteUrl = (settings?.siteUrl || 'https://example.com').replace(/\/$/, '')
  const previewSlug = form.slug || saved?.slug || '自动生成'
  const storeName = settings?.storeName ?? ''

  return (
    <form onSubmit={onSubmit} noValidate>
      <div className="a-sticky-save">
        <Link href="/admin/products" className="a-icon-btn" aria-label="返回商品列表"><ArrowLeft size={18} aria-hidden="true" /></Link>
        <h1>{id ? saved?.name ?? '编辑商品' : '添加商品'}</h1>
        {dirty && <span className="a-badge a-badge-warn">有未保存的修改</span>}
        {saved?.status === 'active' && (
          <a href={`/products/${saved.slug}`} target="_blank" rel="noopener" className="a-btn">
            查看前台 <ExternalLink size={14} aria-hidden="true" /><span className="sr-only">（新标签页）</span>
          </a>
        )}
        {id && (
          <button type="button" className="a-btn" onClick={() => void openPreview()} title="草稿也能预览，链接 2 小时内有效">
            <Eye size={14} aria-hidden="true" /> 预览
          </button>
        )}
        {id && (
          <button type="button" className="a-btn" onClick={() => void duplicate()} title="以这个商品为模板新建一个草稿">
            <Copy size={14} aria-hidden="true" /> 复制
          </button>
        )}
        {id && <button type="button" className="a-btn a-btn-danger" onClick={remove}>删除</button>}
        <button type="submit" className="a-btn a-btn-primary" disabled={saving}>{saving ? '保存中…' : '保存'}</button>
      </div>

      {error && <p className="a-alert a-alert-error" role="alert" style={{ marginBottom: 16 }}>{error}</p>}

      <div className="a-two-col">
        <div>
          <section className="a-card" aria-labelledby="sec-basic">
            <h2 id="sec-basic">基本信息</h2>
            <TextField id="name" label="商品名称" required value={form.name} onChange={(v) => set('name', v)} max={200} />
            <TextField id="short" label="简短描述" multiline rows={3} value={form.shortDescription} onChange={(v) => set('shortDescription', v)}
              max={300} hint="一两句话说明「这是什么、适合谁、核心卖点」。显示在价格下方，也会作为 AI 摘要的来源" />
            <div className="a-field">
              <span className="a-label" id="content-label">商品详情</span>
              <RichEditor label="商品详情" value={form.contentHtml} onChange={(v) => set('contentHtml', v)}
                placeholder="写详细介绍：材质、尺寸、使用方法、适用场景…可以插入图片、表格和视频" />
            </div>
          </section>

          <VariantsEditor
            options={form.options}
            variants={form.variants}
            mainPrice={form.price}
            onChange={({ options, variants }) => {
              setForm((f) => (f ? { ...f, options, variants } : f))
              setDirty(true)
            }}
          />

          <section className="a-card" aria-labelledby="sec-media">
            <h2 id="sec-media">商品图片</h2>
            <p className="a-section-hint">第一张是主图。每张图都要写 Alt：描述图片里是什么，搜索引擎、AI 和读屏用户都靠它理解图片。</p>
            <div className="a-image-rows">
              {form.images.map((img, i) => (
                <div key={img.url + i} className="a-image-row">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={img.url} alt="" />
                  <div style={{ display: 'grid', gap: 6 }}>
                    {i === 0 && <span className="a-badge">主图</span>}
                    <label className="sr-only" htmlFor={`img-alt-${i}`}>第 {i + 1} 张图片的 Alt 文本</label>
                    <input id={`img-alt-${i}`} className="a-input" placeholder="Alt 文本，例如：黑色真皮男士钱包正面" value={img.alt} maxLength={300}
                      onChange={(e) => set('images', form.images.map((x, j) => (j === i ? { ...x, alt: e.target.value } : x)))} />
                    {!img.alt.trim() && <span className="a-badge a-badge-warn">缺少 Alt</span>}
                  </div>
                  <RowTools index={i} total={form.images.length} label={`第 ${i + 1} 张图片`} onChange={(a) => set('images', applyRow(form.images, i, a))} />
                </div>
              ))}
            </div>
            <button type="button" className="a-btn" style={{ marginTop: 10 }} onClick={() => setPicker('image')}>
              <Plus size={15} aria-hidden="true" /> 从媒体库添加图片
            </button>
          </section>

          <section className="a-card" aria-labelledby="sec-video">
            <h2 id="sec-video">商品视频</h2>
            <p className="a-section-hint">显示在商品详情下方。也可以在详情编辑器里直接插入视频。</p>
            <div className="a-image-rows">
              {form.videos.map((v, i) => (
                <div key={v.url + i} className="a-image-row">
                  {v.type === 'local'
                    ? <video src={v.url} preload="metadata" muted />
                    : <span className="a-badge" style={{ justifySelf: 'center' }}>{v.type === 'youtube' ? 'YouTube' : 'Vimeo'}</span>}
                  <div style={{ display: 'grid', gap: 6, minWidth: 0 }}>
                    <span className="a-hint" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{v.url}</span>
                    <label className="sr-only" htmlFor={`video-title-${i}`}>第 {i + 1} 个视频的标题</label>
                    <input id={`video-title-${i}`} className="a-input" placeholder="视频标题（用于无障碍和 SEO）" value={v.title} maxLength={300}
                      onChange={(e) => set('videos', form.videos.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
                  </div>
                  <RowTools index={i} total={form.videos.length} label={`第 ${i + 1} 个视频`} onChange={(a) => set('videos', applyRow(form.videos, i, a))} />
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              <button type="button" className="a-btn" onClick={addVideoUrl}><Plus size={15} aria-hidden="true" /> 添加 YouTube / Vimeo</button>
              <button type="button" className="a-btn" onClick={() => setPicker('video')}><Plus size={15} aria-hidden="true" /> 从媒体库添加本地视频</button>
            </div>
          </section>

          <section className="a-card" aria-labelledby="sec-price">
            <h2 id="sec-price">价格与库存</h2>
            <div className="a-row">
              <TextField id="price" label={`价格（${settings?.currency ?? ''}）`} type="number" required value={form.price} onChange={(v) => set('price', v)} />
              <TextField id="compare" label="原价（划线价）" type="number" value={form.compareAtPrice} onChange={(v) => set('compareAtPrice', v)} hint="高于价格时前台显示「特价」" />
              <TextField id="cost" label="成本价" type="number" value={form.costPrice} onChange={(v) => set('costPrice', v)} hint="只在后台可见" />
            </div>
            <div className="a-row" style={{ marginTop: 14 }}>
              <TextField id="sku" label="SKU" value={form.sku} onChange={(v) => set('sku', v)} />
              {form.variants.length > 0 ? (
                <div className="a-field">
                  <span className="a-label">库存数量</span>
                  <input
                    className="a-input"
                    value={String(form.variants.reduce((n, v) => n + (Number(v.stock) || 0), 0))}
                    readOnly
                    aria-describedby="stock-from-variants"
                  />
                  <p className="a-hint" id="stock-from-variants" style={{ margin: '4px 0 0' }}>
                    有 {form.variants.length} 个规格，总库存由下方「规格与变体」里的库存加总，这里不能直接改。
                  </p>
                </div>
              ) : (
                <TextField id="stock" label="库存数量" type="number" value={form.stock} onChange={(v) => set('stock', v)} />
              )}
            </div>
          </section>

          <section className="a-card" aria-labelledby="sec-geo">
            <h2 id="sec-geo">要点摘要（GEO）</h2>
            <p className="a-section-hint">3～5 条，每条一个具体事实（材质、规格、适用人群、保修）。显示在购买按钮下方，AI 最容易直接引用这类内容。</p>
            <PointsEditor value={form.keyPoints} onChange={(v) => set('keyPoints', v)} />
          </section>

          <section className="a-card" aria-labelledby="sec-faq">
            <h2 id="sec-faq">常见问题 FAQ（GEO）</h2>
            <p className="a-section-hint">写买家真正会问的问题，回答要直接。前台会显示问答区块，并自动生成 FAQPage 结构化数据。</p>
            <FaqEditor value={form.faq} onChange={(v) => set('faq', v)} />
          </section>

          <section className="a-card" aria-labelledby="sec-seo">
            <h2 id="sec-seo">搜索引擎优化（TKD / H1 / URL）</h2>
            <SerpPreview
              title={form.metaTitle || `${form.name || '商品名称'} | ${storeName}`}
              url={`${siteUrl}/products/${previewSlug}`}
              description={form.metaDescription || form.shortDescription}
            />
            <TextField id="metaTitle" label="Meta Title" value={form.metaTitle} onChange={(v) => set('metaTitle', v)} max={60}
              hint={`留空则使用「${form.name || '商品名称'} | ${storeName}」`} />
            <TextField id="metaDesc" label="Meta Description" multiline rows={3} value={form.metaDescription} onChange={(v) => set('metaDescription', v)} max={160}
              hint="建议 120～160 字符；留空则使用简短描述" />
            <TextField id="metaKw" label="Meta Keywords" value={form.metaKeywords} onChange={(v) => set('metaKeywords', v)}
              hint="英文逗号分隔。Google 不再使用它，Bing 等少数引擎可能参考；留空则使用标签" />
            <TextField id="h1" label="H1 标题" value={form.h1} onChange={(v) => set('h1', v)} max={100}
              hint="商品页唯一的 H1；留空则使用商品名称" />
            <TextField id="slug" label="URL 别名" value={form.slug} onChange={(v) => set('slug', v)}
              hint={id ? '修改后旧链接会失效（301 重定向在 SEO 模块里添加）' : '留空则根据商品名称自动生成'} />
            <div className="a-field">
              <span className="a-label">社交分享图（OG Image）</span>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                {form.ogImage && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={form.ogImage} alt="" className="a-thumb" style={{ width: 80, height: 42 }} />
                )}
                <button type="button" className="a-btn" onClick={() => setPicker('og')}>{form.ogImage ? '更换' : '选择图片'}</button>
                {form.ogImage && <button type="button" className="a-btn" onClick={() => set('ogImage', '')}>移除</button>}
                <span className="a-hint">留空则使用主图。建议 1200×630</span>
              </div>
            </div>
          </section>
        </div>

        <aside>
          <section className="a-card" aria-labelledby="side-status">
            <h2 id="side-status">状态</h2>
            <label className="sr-only" htmlFor="status">商品状态</label>
            <select id="status" className="a-select" value={form.status} onChange={(e) => set('status', e.target.value as Form['status'])}>
              <option value="draft">草稿（前台不可见）</option>
              <option value="active">上架</option>
              <option value="archived">归档（前台不可见）</option>
            </select>
            <label className="a-check" style={{ marginTop: 12 }}>
              <input type="checkbox" checked={form.featured} onChange={(e) => set('featured', e.target.checked)} />
              在首页「热门推荐」展示
            </label>
          </section>

          <section className="a-card" aria-labelledby="side-sales">
            <h2 id="side-sales">销售方式</h2>
            <fieldset className="a-fieldset" style={{ border: 0, padding: 0 }}>
              <legend className="sr-only">销售方式</legend>
              {([
                ['both', '零售 + 询盘', '显示「加入购物车」，也显示询盘表单'],
                ['retail', '只零售', '只显示「加入购物车」'],
                ['inquiry', '只询盘（B2B）', '不显示购买按钮，只显示询盘表单'],
              ] as [SalesMode, string, string][]).map(([value, label, hint]) => (
                <label key={value} className="a-check" style={{ alignItems: 'flex-start', marginTop: 8 }}>
                  <input type="radio" name="salesMode" value={value} checked={form.salesMode === value}
                    onChange={() => set('salesMode', value)} style={{ marginTop: 4 }} />
                  <span>
                    <strong>{label}</strong>
                    <span className="a-hint" style={{ display: 'block' }}>{hint}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            {form.salesMode === 'inquiry' && (
              <label className="a-check" style={{ marginTop: 12 }}>
                <input type="checkbox" checked={form.hidePrice} onChange={(e) => set('hidePrice', e.target.checked)} />
                隐藏价格，显示「价格面议」
              </label>
            )}
            {form.salesMode !== 'retail' && (
              <>
                <TextField id="moq" label="最小起订量（MOQ）" type="number" value={form.moq} onChange={(v) => set('moq', v)}
                  hint="批发起订数量，留空则不显示" />
                {settings && !settings.inquiryEnabled && (
                  <p className="a-alert a-alert-error" style={{ marginTop: 10 }}>询盘表单已在「设置」中关闭，前台不会显示</p>
                )}
              </>
            )}
          </section>

          <section className="a-card" aria-labelledby="side-org">
            <h2 id="side-org">分类与标签</h2>
            <div className="a-field">
              <label className="a-label" htmlFor="category">分类</label>
              <select id="category" className="a-select" value={form.categoryId} onChange={(e) => set('categoryId', e.target.value)}>
                <option value="">不分类</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.parentId ? '— ' : ''}{c.name}</option>)}
              </select>
              <Link href="/admin/products/categories" className="a-hint" style={{ textDecoration: 'underline' }}>管理分类</Link>
            </div>
            <TextField id="tags" label="标签" value={form.tags} onChange={(v) => set('tags', v)} hint="用逗号分隔，例如：真皮, 男士, 礼物" />
          </section>

          <section className="a-card" aria-labelledby="side-check">
            <h2 id="side-check">SEO / GEO 检查</h2>
            <Checklist checks={checks} />
          </section>
        </aside>
      </div>

      <MediaPicker
        open={picker !== null}
        kind={picker === 'video' ? 'video' : 'image'}
        multiple={picker !== 'og'}
        onClose={() => setPicker(null)}
        onSelect={(items) => {
          if (picker === 'og') return set('ogImage', items[0]?.url ?? '')
          if (picker === 'video') return set('videos', [...form.videos, ...items.map((m) => ({ type: 'local' as const, url: m.url, title: m.title }))])
          const existing = new Set(form.images.map((i) => i.url))
          set('images', [...form.images, ...items.filter((m) => !existing.has(m.url)).map((m) => ({ url: m.url, alt: m.alt, title: m.title }))])
        }}
      />
      {toast.node}
    </form>
  )
}
