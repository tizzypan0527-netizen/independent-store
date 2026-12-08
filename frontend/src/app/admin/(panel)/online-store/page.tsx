'use client'

import Link from 'next/link'
import { useEffect, useState, type FormEvent } from 'react'
import { ExternalLink, Plus, Trash2 } from 'lucide-react'
import { adminApi } from '@/lib/admin-api'
import type { Faq, Settings } from '@/lib/types'
import { FaqEditor, RowTools, TextField, applyRow, errorText, useToast } from '@/components/admin/fields'
import { MediaPicker } from '@/components/admin/MediaPicker'

interface MenuItem {
  label: string
  href: string
}

interface Stat {
  value: string
  label: string
}

interface Block {
  kicker: string
  title: string
  body: string
  points: string[]
  image: string
  imageAlt: string
  link: string
  linkText: string
}

const parseJson = <T,>(raw: string, fallback: T[]): T[] => {
  try {
    const v: unknown = JSON.parse(raw || '[]')
    return Array.isArray(v) ? (v as T[]) : fallback
  } catch {
    return fallback
  }
}

const parseMenu = (raw: string): MenuItem[] =>
  parseJson<MenuItem>(raw, []).filter((m) => typeof m?.label === 'string' && typeof m?.href === 'string')

const validHref = (h: string) => /^\/(?!\/)/.test(h) || /^https?:\/\//i.test(h)

const toStats = (raw: string): Stat[] =>
  parseJson<Partial<Stat>>(raw, []).map((s) => ({ value: String(s.value ?? ''), label: String(s.label ?? '') }))

const toBlocks = (raw: string): Block[] =>
  parseJson<Partial<Block>>(raw, []).map((b) => ({
    kicker: String(b.kicker ?? ''),
    title: String(b.title ?? ''),
    body: String(b.body ?? ''),
    points: Array.isArray(b.points) ? b.points.map(String) : [],
    image: String(b.image ?? ''),
    imageAlt: String(b.imageAlt ?? ''),
    link: String(b.link ?? ''),
    linkText: String(b.linkText ?? ''),
  }))

/**
 * 在线商店：首页装修 + 导航菜单
 *
 * 首页的所有文案都在这里改（数字条、图文区块、常见问题、底部行动区），
 * 换品类不用动代码。
 */
export default function OnlineStorePage() {
  const [s, setS] = useState<Settings | null>(null)
  const [menu, setMenu] = useState<MenuItem[]>([])
  const [trust, setTrust] = useState<string[]>([])
  const [stats, setStats] = useState<Stat[]>([])
  const [blocks, setBlocks] = useState<Block[]>([])
  const [faq, setFaq] = useState<Faq[]>([])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [picker, setPicker] = useState<false | 'hero' | number>(false)
  const toast = useToast()

  useEffect(() => {
    adminApi
      .get<Settings>('/settings')
      .then((r) => {
        setS(r)
        setMenu(parseMenu(r.navMenu))
        setTrust(parseJson<string>(r.heroTrust, []))
        setStats(toStats(r.homeStats))
        setBlocks(toBlocks(r.homeBlocks))
        setFaq(parseJson<Faq>(r.homeFaq, []))
      })
      .catch((e) => setError(errorText(e)))
  }, [])

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS((x) => (x ? { ...x, [k]: v } : x))

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!s) return
    const cleaned = menu.map((m) => ({ label: m.label.trim(), href: m.href.trim() })).filter((m) => m.label || m.href)
    const bad = cleaned.find((m) => !m.label || !validHref(m.href))
    if (bad) return setError(`导航「${bad.label || '(未命名)'}」的链接不正确：站内链接以 / 开头，外部链接以 https:// 开头`)

    const badBlock = blocks.find((b) => b.link.trim() && !validHref(b.link.trim()))
    if (badBlock) return setError(`图文区块「${badBlock.title || '(未命名)'}」的链接不正确`)

    setSaving(true)
    setError('')
    try {
      const saved = await adminApi.put<Settings>('/settings', {
        ...s,
        navMenu: cleaned.length ? JSON.stringify(cleaned) : '',
        heroTrust: JSON.stringify(trust.map((t) => t.trim()).filter(Boolean)),
        homeStats: JSON.stringify(stats.filter((x) => x.value.trim() || x.label.trim())),
        homeBlocks: JSON.stringify(blocks.filter((b) => b.title.trim() || b.body.trim())),
        homeFaq: JSON.stringify(faq.filter((x) => x.question.trim() && x.answer.trim())),
      })
      setS(saved)
      setMenu(parseMenu(saved.navMenu))
      setTrust(parseJson<string>(saved.heroTrust, []))
      setStats(toStats(saved.homeStats))
      setBlocks(toBlocks(saved.homeBlocks))
      setFaq(parseJson<Faq>(saved.homeFaq, []))
      toast.show('已保存，前台刷新即可看到')
    } catch (err) {
      setError(errorText(err, '保存失败'))
    } finally {
      setSaving(false)
    }
  }

  if (!s) return error ? <p className="a-alert a-alert-error" role="alert">{error}</p> : <p className="a-hint" role="status">加载中…</p>

  return (
    <form onSubmit={onSubmit} noValidate>
      <div className="a-page-head">
        <h1>在线商店</h1>
        <span className="a-sub-title">首页装修和导航菜单。前台是英文站，这里的文字请用英文填写。</span>
        <div className="a-actions">
          <a href="/" target="_blank" rel="noopener" className="a-btn">
            查看首页 <ExternalLink size={14} aria-hidden="true" /><span className="sr-only">（新标签页）</span>
          </a>
          <button type="submit" className="a-btn a-btn-primary" disabled={saving}>{saving ? '保存中…' : '保存'}</button>
        </div>
      </div>
      {error && <p className="a-alert a-alert-error" role="alert" style={{ marginBottom: 16 }}>{error}</p>}

      <div className="a-two-col">
        <div>
          <section className="a-card" aria-labelledby="os-hero">
            <h2 id="os-hero">首页大图区（Hero）</h2>
            <TextField id="os-eyebrow" label="小标签（大标题上方）" value={s.heroEyebrow} onChange={(v) => set('heroEyebrow', v)} max={60}
              hint="可以写新品、季节或活动，例如 New for 2026" />
            <TextField id="os-title" label="大标题（首页 H1）" value={s.heroTitle} onChange={(v) => set('heroTitle', v)} max={80}
              hint="首页唯一的 H1，建议包含你的核心品类关键词" />
            <TextField id="os-sub" label="副标题" multiline rows={3} value={s.heroSubtitle} onChange={(v) => set('heroSubtitle', v)} max={200} />
            <div className="a-row" style={{ marginTop: 14 }}>
              <TextField id="os-cta" label="按钮文字" value={s.heroCtaText} onChange={(v) => set('heroCtaText', v)} max={30} />
              <TextField id="os-cta-link" label="按钮链接" value={s.heroCtaLink} onChange={(v) => set('heroCtaLink', v)}
                hint="例如 /products 或 /collections/xxx" />
            </div>
            <div className="a-field" style={{ marginTop: 14 }}>
              <span className="a-label">信任点（大标题下方的三四个短句）</span>
              <div style={{ display: 'grid', gap: 8 }}>
                {trust.map((item, i) => (
                  <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <label className="sr-only" htmlFor={`trust-${i}`}>信任点 {i + 1}</label>
                    <input
                      id={`trust-${i}`}
                      className="a-input"
                      value={item}
                      maxLength={60}
                      placeholder="例如 Free shipping over $99"
                      onChange={(e) => setTrust(trust.map((x, j) => (j === i ? e.target.value : x)))}
                    />
                    <button type="button" className="a-icon-btn" aria-label={`删除信任点 ${i + 1}`}
                      onClick={() => setTrust(trust.filter((_, j) => j !== i))}>
                      <Trash2 size={15} aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
              <button type="button" className="a-btn" style={{ marginTop: 8 }} disabled={trust.length >= 4}
                onClick={() => setTrust([...trust, ''])}>
                <Plus size={14} aria-hidden="true" /> 添加一条
              </button>
            </div>
            <div className="a-field" style={{ marginTop: 14 }}>
              <span className="a-label">大图</span>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                {s.heroImage && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={s.heroImage} alt="" className="a-thumb" style={{ width: 120, height: 90 }} />
                )}
                <button type="button" className="a-btn" onClick={() => setPicker('hero')}>{s.heroImage ? '更换' : '选择图片'}</button>
                {s.heroImage && <button type="button" className="a-btn" onClick={() => set('heroImage', '')}>移除</button>}
                <span className="a-hint">建议 4:3 横图，至少 1200px 宽</span>
              </div>
            </div>
            {s.heroImage && (
              <TextField id="os-hero-alt" label="大图 Alt" value={s.heroImageAlt} onChange={(v) => set('heroImageAlt', v)} max={300}
                hint="留空则使用店铺名" />
            )}
          </section>

          <section className="a-card" aria-labelledby="os-range">
            <h2 id="os-range">商品区</h2>
            <TextField id="os-range-title" label="标题" value={s.homeRangeTitle} onChange={(v) => set('homeRangeTitle', v)} max={60}
              hint="留空则用「推荐商品板块标题」" />
            <TextField id="os-range-text" label="说明文字" multiline rows={2} value={s.homeRangeText} onChange={(v) => set('homeRangeText', v)} max={300} />
            <label className="a-check" style={{ marginTop: 10 }}>
              <input type="checkbox" checked={s.homeShowCategories} onChange={(e) => set('homeShowCategories', e.target.checked)} />
              显示「Shop by category」分类入口
            </label>
            <label className="a-check" style={{ marginTop: 10 }}>
              <input type="checkbox" checked={s.homeShowBlog} onChange={(e) => set('homeShowBlog', e.target.checked)} />
              显示最新 3 篇博客文章
            </label>
            <p className="a-hint" style={{ marginTop: 10 }}>
              首页展示哪些商品：在 <Link href="/admin/products" className="a-name-link">商品列表</Link> 里勾选商品，点「设为首页推荐」。没有推荐商品时显示最新上架的 3 个。
            </p>
          </section>

          <section className="a-card" aria-labelledby="os-stats">
            <h2 id="os-stats">数字条</h2>
            <p className="a-section-hint">用 3～4 个能立刻看懂的数字建立信任（评分、发货速度、质保、复购率）。</p>
            <div style={{ display: 'grid', gap: 10 }}>
              {stats.map((stat, i) => (
                <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <input
                    className="a-input"
                    style={{ maxWidth: 120 }}
                    placeholder="4.9/5"
                    aria-label={`数字 ${i + 1}`}
                    value={stat.value}
                    maxLength={20}
                    onChange={(e) => setStats(stats.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))}
                  />
                  <input
                    className="a-input"
                    placeholder="Average rating from verified buyers"
                    aria-label={`数字 ${i + 1} 的说明`}
                    value={stat.label}
                    maxLength={160}
                    onChange={(e) => setStats(stats.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
                  />
                  <RowTools index={i} total={stats.length} label={`数字 ${i + 1}`} onChange={(a) => setStats(applyRow(stats, i, a))} />
                </div>
              ))}
            </div>
            <button type="button" className="a-btn" style={{ marginTop: 10 }} disabled={stats.length >= 4}
              onClick={() => setStats([...stats, { value: '', label: '' }])}>
              <Plus size={14} aria-hidden="true" /> 添加一个数字
            </button>
          </section>

          <section className="a-card" aria-labelledby="os-blocks">
            <h2 id="os-blocks">图文区块</h2>
            <p className="a-section-hint">
              首页中段的「左图右文 / 右图左文」内容块，用来讲工艺、材质、使用场景。第一个不带图也可以（纯文字块）。
            </p>
            {blocks.map((block, i) => (
              <fieldset key={i} className="a-fieldset" style={{ marginBottom: 14 }}>
                <legend className="a-label">区块 {i + 1}</legend>
                <div style={{ display: 'grid', gap: 8 }}>
                  <input className="a-input" placeholder="小标签，例如 Quality" value={block.kicker} maxLength={40}
                    aria-label={`区块 ${i + 1} 小标签`}
                    onChange={(e) => setBlocks(blocks.map((x, j) => (j === i ? { ...x, kicker: e.target.value } : x)))} />
                  <input className="a-input" placeholder="标题" value={block.title} maxLength={80}
                    aria-label={`区块 ${i + 1} 标题`}
                    onChange={(e) => setBlocks(blocks.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
                  <textarea className="a-input" rows={3} placeholder="正文说明" value={block.body} maxLength={600}
                    aria-label={`区块 ${i + 1} 正文`}
                    onChange={(e) => setBlocks(blocks.map((x, j) => (j === i ? { ...x, body: e.target.value } : x)))} />
                  <input className="a-input" placeholder="要点用 | 分隔，例如 Point one | Point two" value={block.points.join(' | ')} maxLength={600}
                    aria-label={`区块 ${i + 1} 要点`}
                    onChange={(e) => setBlocks(blocks.map((x, j) => (j === i ? { ...x, points: e.target.value.split('|').map((p) => p.trim()).filter(Boolean) } : x)))} />
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                    {block.image && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={block.image} alt="" className="a-thumb" style={{ width: 84, height: 64 }} />
                    )}
                    <button type="button" className="a-btn" onClick={() => setPicker(i)}>
                      {block.image ? '更换图片' : '选择图片'}
                    </button>
                    {block.image && (
                      <button type="button" className="a-btn"
                        onClick={() => setBlocks(blocks.map((x, j) => (j === i ? { ...x, image: '', imageAlt: '' } : x)))}>
                        移除图片
                      </button>
                    )}
                    <input className="a-input" style={{ flex: 1, minWidth: 160 }} placeholder="图片 Alt（描述图片内容）"
                      value={block.imageAlt} maxLength={300} aria-label={`区块 ${i + 1} 图片 Alt`}
                      onChange={(e) => setBlocks(blocks.map((x, j) => (j === i ? { ...x, imageAlt: e.target.value } : x)))} />
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input className="a-input" placeholder="按钮链接，例如 /products" value={block.link} maxLength={500}
                      aria-label={`区块 ${i + 1} 链接`}
                      onChange={(e) => setBlocks(blocks.map((x, j) => (j === i ? { ...x, link: e.target.value } : x)))} />
                    <input className="a-input" placeholder="按钮文字" value={block.linkText} maxLength={40}
                      aria-label={`区块 ${i + 1} 按钮文字`}
                      onChange={(e) => setBlocks(blocks.map((x, j) => (j === i ? { ...x, linkText: e.target.value } : x)))} />
                  </div>
                  <button type="button" className="a-btn a-btn-danger" style={{ justifySelf: 'start' }}
                    onClick={() => setBlocks(blocks.filter((_, j) => j !== i))}>
                    <Trash2 size={14} aria-hidden="true" /> 删除这个区块
                  </button>
                </div>
              </fieldset>
            ))}
            <button type="button" className="a-btn" disabled={blocks.length >= 6}
              onClick={() => setBlocks([...blocks, { kicker: '', title: '', body: '', points: [], image: '', imageAlt: '', link: '', linkText: '' }])}>
              <Plus size={14} aria-hidden="true" /> 添加图文区块
            </button>
          </section>

          <section className="a-card" aria-labelledby="os-faq">
            <h2 id="os-faq">首页常见问题</h2>
            <p className="a-section-hint">会同时输出 FAQPage 结构化数据，是 AI 搜索最常直接引用的内容。</p>
            <FaqEditor value={faq} onChange={setFaq} />
          </section>

          <section className="a-card" aria-labelledby="os-cta-band">
            <h2 id="os-cta-band">底部行动区</h2>
            <TextField id="os-cta-title" label="大标题" value={s.homeCtaTitle} onChange={(v) => set('homeCtaTitle', v)} max={80} />
            <TextField id="os-cta-text" label="说明" multiline rows={2} value={s.homeCtaText} onChange={(v) => set('homeCtaText', v)} max={300} />
            <TextField id="os-cta-label" label="按钮文字" value={s.homeCtaLabel} onChange={(v) => set('homeCtaLabel', v)} max={30} />
          </section>
        </div>

        <aside>
          <section className="a-card" aria-labelledby="os-nav">
            <h2 id="os-nav">顶部导航菜单</h2>
            <p className="a-section-hint">
              留空则自动显示：Shop all + 前 5 个一级分类 + Blog + About。添加菜单后完全按你的设置显示（最多 12 个）。
            </p>
            <div style={{ display: 'grid', gap: 10 }}>
              {menu.map((m, i) => (
                <fieldset key={i} className="a-fieldset">
                  <legend className="a-label">菜单 {i + 1}</legend>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <div style={{ display: 'grid', gap: 6, flex: 1 }}>
                      <label className="sr-only" htmlFor={`nav-l-${i}`}>菜单 {i + 1} 文字</label>
                      <input id={`nav-l-${i}`} className="a-input" placeholder="文字，例如 Wholesale" value={m.label} maxLength={40}
                        onChange={(e) => setMenu(menu.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                      <label className="sr-only" htmlFor={`nav-h-${i}`}>菜单 {i + 1} 链接</label>
                      <input id={`nav-h-${i}`} className="a-input" placeholder="链接，例如 /pages/wholesale" value={m.href} maxLength={500}
                        aria-invalid={!!m.href && !validHref(m.href)}
                        onChange={(e) => setMenu(menu.map((x, j) => (j === i ? { ...x, href: e.target.value } : x)))} />
                    </div>
                    <RowTools index={i} total={menu.length} label={`菜单 ${i + 1}`} onChange={(a) => setMenu(applyRow(menu, i, a))} />
                  </div>
                </fieldset>
              ))}
            </div>
            <button type="button" className="a-btn" style={{ marginTop: 10 }} disabled={menu.length >= 12}
              onClick={() => setMenu([...menu, { label: '', href: '' }])}>
              <Plus size={15} aria-hidden="true" /> 添加菜单
            </button>
            <p className="a-hint" style={{ marginTop: 10 }}>
              常用链接：/products　/collections/分类别名　/blog　/pages/页面别名
            </p>
          </section>
        </aside>
      </div>

      <MediaPicker
        open={picker !== false}
        kind="image"
        onClose={() => setPicker(false)}
        onSelect={(items) => {
          const picked = items[0]
          if (!picked) return
          if (picker === 'hero') {
            set('heroImage', picked.url)
            if (!s.heroImageAlt && picked.alt) set('heroImageAlt', picked.alt)
          } else if (typeof picker === 'number') {
            const index = picker
            setBlocks(blocks.map((x, j) => (j === index ? { ...x, image: picked.url, imageAlt: x.imageAlt || picked.alt || '' } : x)))
          }
        }}
      />
      {toast.node}
    </form>
  )
}
