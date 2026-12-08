import * as db from './db'
import * as repo from './repo'
import { getSettings, updateSettings } from './settings'
import { HttpError } from './http'
import { aiChat, parseAiJson } from './ai'
import { htmlToMarkdown } from './seo'
import { geoReport } from './geo'
import { runAudit } from './seo-audit'
import { imageOptimizationStats } from './images'
import { reviewCounts } from './reviews'

/**
 * AI 全能助手（Copilot）
 *
 * 两个能力：
 * 1. **诊断 + 一键修复**：把全站能被 AI 改的问题扫出来（缺 TKD、缺要点、缺 FAQ、
 *    正文太短、图片没 Alt、中文没翻译…），点一下就批量修。
 * 2. **写内容**：给商品/页面/文章/首页生成整套文案（标题、正文、要点、FAQ、TKD），
 *    先预览再落库；也可以单独改写编辑器里的一段文字。
 *
 * 安全：
 * - 生成与写入分开两步，写入前一定有人看过预览（除非显式调用 fix）
 * - 写入统一走 repo.saveProduct / savePage / savePost，所以富文本清洗、slug 规则、
 *   变更历史（可一键回滚）都和手动编辑一样
 * - 批量修复有数量上限，避免一次调用把接口额度烧光
 */

type Kind = 'product' | 'page' | 'post'
export type GenKind = Kind | 'home'

const KIND_LABEL: Record<Kind, string> = { product: '商品', page: '页面', post: '文章' }
const MAX_BATCH = 10

// ───────── 诊断 ─────────

export interface SiteIssue {
  id: string
  area: '内容' | 'SEO' | '图片' | '转化' | '运营' | '商品'
  title: string
  detail: string
  count: number
  /** 能不能交给 AI 一键修 */
  fixable: boolean
  /** 修复动作 id（对应 /ai/fix 的 action） */
  action?: string
  /** 前端跳转入口 */
  link?: string
}

const CJK = /[一-龥]/

interface Row {
  id: string
  label: string
  slug: string
  content_html: string
  key_points: string
  faq: string
  meta_title: string | null
  meta_description: string | null
  h1: string | null
  short_description?: string | null
  excerpt?: string | null
}

async function readRows(kind: Kind, onlyActive = true): Promise<Row[]> {
  const where = onlyActive ? "WHERE status = 'active'" : ''
  if (kind === 'product') {
    return db.all<Row>(
      `SELECT id, name AS label, slug, content_html, key_points, faq, meta_title, meta_description, h1, short_description
       FROM products ${where}`,
    )
  }
  if (kind === 'post') {
    return db.all<Row>(
      `SELECT id, title AS label, slug, content_html, key_points, faq, meta_title, meta_description, h1, excerpt
       FROM posts ${where}`,
    )
  }
  return db.all<Row>(
    `SELECT id, title AS label, slug, content_html, key_points, faq, meta_title, meta_description, h1 FROM pages ${where}`,
  )
}

const emptyJson = (value: string | null) => !value || value === '[]' || value === 'null'

/** 全站诊断：把能修的直接给出修复动作 */
export async function diagnoseSite(): Promise<{ issues: SiteIssue[]; ready: boolean; config: { enabled: boolean; hasKey: boolean; model: string } }> {
  const s = getSettings()
  const issues: SiteIssue[] = []

  const products = await readRows('product')
  const pages = await readRows('page')
  const posts = await readRows('post')

  const noMeta = [...products, ...pages, ...posts].filter((r) => !r.meta_title || !r.meta_description)
  if (noMeta.length) {
    issues.push({
      id: 'meta',
      area: 'SEO',
      title: `${noMeta.length} 个页面缺标题或描述`,
      detail: 'Google 搜索结果的标题和摘要。没有它们，Google 会自己截一段正文，点击率通常更差。',
      count: noMeta.length,
      fixable: true,
      action: 'fill_meta',
      link: '/admin/seo/assistant',
    })
  }

  const noPoints = [...products, ...pages, ...posts].filter((r) => emptyJson(r.key_points))
  if (noPoints.length) {
    issues.push({
      id: 'keypoints',
      area: 'SEO',
      title: `${noPoints.length} 个页面没有要点摘要`,
      detail: 'AI 搜索（ChatGPT、Perplexity）最喜欢直接引用这种「一条一个事实」的短句。',
      count: noPoints.length,
      fixable: true,
      action: 'fill_keypoints',
    })
  }

  const noFaq = [...products, ...pages, ...posts].filter((r) => emptyJson(r.faq))
  if (noFaq.length) {
    issues.push({
      id: 'faq',
      area: '内容',
      title: `${noFaq.length} 个页面没有 FAQ`,
      detail: 'FAQ 会输出 FAQPage 结构化数据，是拿到搜索富摘要最省力的方式。',
      count: noFaq.length,
      fixable: true,
      action: 'fill_faq',
    })
  }

  const thin = [...products, ...pages, ...posts].filter((r) => htmlToMarkdown(r.content_html || '').trim().length < 300)
  if (thin.length) {
    issues.push({
      id: 'thin',
      area: '内容',
      title: `${thin.length} 个页面正文不到 300 字`,
      detail: '正文太短既排不上名，也让买家没东西可看。可以让 AI 按现有信息扩写。',
      count: thin.length,
      fixable: true,
      action: 'fill_body',
    })
  }

  const untranslated = [...products, ...pages, ...posts].filter((r) => CJK.test(r.label || '') || CJK.test(r.content_html || ''))
  if (untranslated.length) {
    issues.push({
      id: 'zh',
      area: '内容',
      title: `${untranslated.length} 个页面还是中文`,
      detail: '前台是英文站，中文内容海外买家看不懂，也会拉低 Google 对该页的语言判断。',
      count: untranslated.length,
      fixable: true,
      action: 'translate_en',
    })
  }

  const missingShort = products.filter((r) => !r.short_description || r.short_description.trim().length < 20)
  if (missingShort.length) {
    issues.push({
      id: 'short',
      area: '转化',
      title: `${missingShort.length} 个商品缺简短描述`,
      detail: '价格下面那一两句话，决定买家要不要继续往下看。',
      count: missingShort.length,
      fixable: true,
      action: 'fill_short',
    })
  }

  // 图片 Alt
  const altMissing = (await db.all<{ id: string; name: string; images: string }>(
    `SELECT id, name, images FROM products WHERE status = 'active'`,
  )).filter((row) => {
    try {
      const list = JSON.parse(row.images || '[]') as { alt?: string }[]
      return list.some((img) => !img.alt || !String(img.alt).trim())
    } catch {
      return false
    }
  })
  if (altMissing.length) {
    issues.push({
      id: 'alt',
      area: '图片',
      title: `${altMissing.length} 个商品有图片没写 Alt`,
      detail: 'Alt 是图片的替代文字，搜索引擎、AI 和读屏用户都靠它理解图片内容。',
      count: altMissing.length,
      fixable: true,
      action: 'fill_alt',
    })
  }

  const media = await imageOptimizationStats()
  if (media.pending > 0) {
    issues.push({
      id: 'webp',
      area: '图片',
      title: `${media.pending} 张图片还没转成 WebP`,
      detail: '转成 WebP 通常能省 60–80% 流量，商品页会明显变快（这个不用 AI，直接转就行）。',
      count: media.pending,
      fixable: false,
      link: '/admin/content/media',
    })
  }

  // 商品没主图 / 没价格
  const noImage = await db.all<{ id: string; name: string }>(
    `SELECT id, name FROM products WHERE status = 'active' AND (images IS NULL OR images = '[]' OR images = '')`,
  )
  if (noImage.length) {
    issues.push({
      id: 'noimage',
      area: '商品',
      title: `${noImage.length} 个已上架商品没有图片`,
      detail: '没有主图的商品进不了 Google 购物，也很少有人敢下单。',
      count: noImage.length,
      fixable: false,
      link: '/admin/products',
    })
  }

  // Geo / audit 的两个汇总指标
  try {
    const geo = await geoReport()
    if (geo.score < 80) {
      issues.push({
        id: 'geo',
        area: 'SEO',
        title: `AI 可见性得分 ${geo.score} 分`,
        detail: geo.checks.filter((c: { ok: boolean; label: string }) => !c.ok).map((c: { ok: boolean; label: string }) => c.label).slice(0, 4).join('、') || '有若干项待改善',
        count: geo.checks.filter((c: { ok: boolean }) => !c.ok).length,
        fixable: false,
        link: '/admin/seo/visibility',
      })
    }
  } catch {
    // 计算失败不影响其它诊断
  }

  try {
    const audit = await runAudit()
    if (audit.notFound.length || audit.brokenLinks.length) {
      issues.push({
        id: 'links',
        area: 'SEO',
        title: `${audit.notFound.length} 个失效网址、${audit.brokenLinks.length} 条断链`,
        detail: '失效网址会浪费已积累的权重，断链会直接赶走顾客。',
        count: audit.notFound.length + audit.brokenLinks.length,
        fixable: false,
        link: '/admin/seo/audit',
      })
    }
  } catch {
    // 同上
  }

  const reviews = await reviewCounts()
  if (reviews.pending > 0) {
    issues.push({
      id: 'reviews',
      area: '运营',
      title: `${reviews.pending} 条评价待审核`,
      detail: '通过后才会显示在前台并计入 Google 星级。',
      count: reviews.pending,
      fixable: false,
      link: '/admin/reviews',
    })
  }

  const unpaid = (await db.get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM orders WHERE status = 'pending' AND payment_status = 'unpaid'`,
  ))?.n ?? 0
  if (unpaid > 0) {
    issues.push({
      id: 'unpaid',
      area: '转化',
      title: `${unpaid} 笔订单还没付款`,
      detail: '可以开启「未付款提醒」，系统会自动给顾客补一封邮件。',
      count: unpaid,
      fixable: false,
      link: '/admin/settings',
    })
  }

  const outOfStock = (await db.get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM products WHERE status = 'active' AND stock <= 0`,
  ))?.n ?? 0
  if (outOfStock > 0) {
    issues.push({
      id: 'stock',
      area: '运营',
      title: `${outOfStock} 个已上架商品售罄`,
      detail: '售罄商品会让顾客扫兴，也让 Google 看到 out of stock。',
      count: outOfStock,
      fixable: false,
      link: '/admin/inventory',
    })
  }

  return {
    issues,
    ready: !!s.aiEnabled && !!s.aiApiKey,
    config: { enabled: !!s.aiEnabled, hasKey: !!s.aiApiKey, model: s.aiModel || 'deepseek-chat' },
  }
}

// ───────── 提示词与解析 ─────────

const BRAND = (s: ReturnType<typeof getSettings>) =>
  [
    `Store: ${s.storeName}${s.storeTagline ? ` — ${s.storeTagline}` : ''}`,
    s.storeDescription ? `About: ${s.storeDescription}` : '',
    s.aiTone ? `Brand voice: ${s.aiTone}` : 'Brand voice: friendly, specific, no marketing hype, no emoji.',
    'Write in English. Never invent certifications, awards, or numbers you were not given.',
  ]
    .filter(Boolean)
    .join('\n')

const clean = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '')

interface GeneratedContent {
  title?: string
  name?: string
  shortDescription?: string
  excerpt?: string
  contentHtml?: string
  keyPoints?: string[]
  faq?: { question: string; answer: string }[]
  metaTitle?: string
  metaDescription?: string
  metaKeywords?: string
  h1?: string
  imageAlts?: string[]
  tags?: string[]
}

function normaliseContent(raw: Partial<GeneratedContent>): GeneratedContent {
  const out: GeneratedContent = {}
  const title = clean(raw.title ?? raw.name, 160)
  if (title) out.title = title.trim()
  if (typeof raw.name === 'string') out.name = clean(raw.name, 160).trim()
  if (typeof raw.shortDescription === 'string') out.shortDescription = clean(raw.shortDescription, 400).trim()
  if (typeof raw.excerpt === 'string') out.excerpt = clean(raw.excerpt, 400).trim()
  if (typeof raw.contentHtml === 'string' && raw.contentHtml.trim()) {
    out.contentHtml = raw.contentHtml.trim().slice(0, 60_000)
  }
  if (Array.isArray(raw.keyPoints)) {
    out.keyPoints = raw.keyPoints
      .filter((p): p is string => typeof p === 'string' && !!p.trim())
      .map((p) => p.trim().slice(0, 220))
      .slice(0, 6)
  }
  if (Array.isArray(raw.faq)) {
    out.faq = raw.faq
      .filter((f): f is { question: string; answer: string } => !!f && typeof f.question === 'string' && typeof f.answer === 'string')
      .map((f) => ({ question: f.question.trim().slice(0, 220), answer: f.answer.trim().slice(0, 1500) }))
      .filter((f) => f.question && f.answer)
      .slice(0, 6)
  }
  if (typeof raw.metaTitle === 'string') out.metaTitle = clean(raw.metaTitle, 70).trim()
  if (typeof raw.metaDescription === 'string') out.metaDescription = clean(raw.metaDescription, 180).trim()
  if (typeof raw.metaKeywords === 'string') out.metaKeywords = clean(raw.metaKeywords, 200).trim()
  if (typeof raw.h1 === 'string') out.h1 = clean(raw.h1, 90).trim()
  if (Array.isArray(raw.imageAlts)) {
    out.imageAlts = raw.imageAlts.filter((a): a is string => typeof a === 'string').map((a) => a.trim().slice(0, 200))
  }
  if (Array.isArray(raw.tags)) {
    out.tags = raw.tags.filter((t): t is string => typeof t === 'string' && !!t.trim()).map((t) => t.trim().slice(0, 40)).slice(0, 8)
  }
  return out
}

const CONTENT_SCHEMA = `Return ONLY JSON with these keys (omit a key if it is not relevant):
{
  "title": "product or page name, max 60 chars",
  "shortDescription": "1-2 sentences shown under the price",
  "contentHtml": "full body HTML using only <p><h2><h3><ul><li><strong><em><table><tr><th><td>. 350-700 words. No <html>, <body>, <script>, or inline styles.",
  "keyPoints": ["4 factual one-liners, max 90 chars each"],
  "faq": [{"question": "...", "answer": "2-3 sentences"}],
  "metaTitle": "max 60 chars, include the main keyword",
  "metaDescription": "120-155 chars, ends with a reason to click",
  "metaKeywords": "3-6 comma separated keywords",
  "h1": "page heading, different wording from metaTitle"
}`

// ───────── 生成（不写库） ─────────

export interface GenerateInput {
  kind: GenKind
  /** 已有条目时传 id，用于参考现有内容 */
  id?: string
  /** 新内容：给方向 */
  brief?: string
  /** 只生成这些字段（不传就是整套） */
  fields?: string[]
}

export async function generateContent(input: GenerateInput): Promise<{ fields: GeneratedContent; existing?: Record<string, unknown> }> {
  const s = getSettings()
  const brief = (input.brief ?? '').trim()

  if (input.kind === 'home') {
    const raw = await aiChat(
      [
        {
          role: 'system',
          content: `${BRAND(s)}\n\nYou write homepage copy for a small ecommerce store. Return ONLY JSON:
{
  "heroEyebrow": "max 40 chars, optional label above the headline",
  "heroTitle": "max 60 chars, the single H1 of the homepage",
  "heroSubtitle": "max 180 chars, one paragraph that explains what the store sells and for whom",
  "heroTrust": ["3 short trust facts, max 28 chars each"],
  "homeRangeTitle": "max 40 chars",
  "homeRangeText": "max 140 chars",
  "homeStats": [{"value": "e.g. 4.9/5", "label": "max 80 chars"}],
  "homeBlocks": [{"kicker": "one word", "title": "max 60 chars", "body": "60-120 chars", "points": ["max 70 chars"], "linkText": "max 30 chars"}],
  "homeFaq": [{"question": "...", "answer": "2-3 sentences"}],
  "homeCtaTitle": "max 60 chars",
  "homeCtaText": "max 160 chars",
  "homeCtaLabel": "max 24 chars",
  "metaTitle": "max 60 chars",
  "metaDescription": "120-155 chars"
}
Do not invent statistics. If you do not know a real number, use a qualitative fact instead (shipping window, return policy).`,
        },
        {
          role: 'user',
          content: [
            `What the store sells: ${brief || s.storeDescription || s.storeTagline || '(not specified)'}`,
            s.heroTitle ? `Current headline: ${s.heroTitle}` : '',
            'Write a homepage that works for this catalogue.',
          ].filter(Boolean).join('\n'),
        },
      ],
      { maxTokens: 3000, temperature: 0.7 },
    )
    // 首页字段是另一套结构（heroTitle / homeStats / homeBlocks…），
    // 不走 normaliseContent，交给 applyHome 逐项清洗
    const parsed = parseAiJson<Record<string, unknown>>(raw)
    return { fields: parsed as GeneratedContent }
  }

  const kind = input.kind
  const existing = input.id ? await loadExisting(kind, input.id) : null
  if (input.id && !existing) throw new HttpError(404, '要写的内容不存在')

  const wants = input.fields?.length ? `Only fill these fields: ${input.fields.join(', ')}.` : 'Fill every field.'

  const context = existing
    ? [
        `Type: ${KIND_LABEL[kind]}`,
        `Current name/title: ${existing.label}`,
        existing.shortDescription ? `Current short description: ${existing.shortDescription}` : '',
        existing.excerpt ? `Current excerpt: ${existing.excerpt}` : '',
        `Current body (plain text):\n${htmlToMarkdown(String(existing.contentHtml ?? '')).slice(0, 2500) || '(empty)'}`,
        existing.keyPoints ? `Current key points: ${String(existing.keyPoints)}` : '',
      ].filter(Boolean).join('\n')
    : `Type: ${KIND_LABEL[kind]}\nThis is a brand new ${KIND_LABEL[kind]}, nothing written yet.`

  const raw = await aiChat(
    [
      { role: 'system', content: `${BRAND(s)}\n\n${CONTENT_SCHEMA}\n\n${wants}` },
      {
        role: 'user',
        content: [context, brief ? `Extra instructions: ${brief}` : ''].filter(Boolean).join('\n\n'),
      },
    ],
    { maxTokens: 3500, temperature: 0.6 },
  )
  const fields = normaliseContent(parseAiJson<GeneratedContent>(raw))
  return {
    fields,
    existing: existing
      ? { id: existing.id, label: existing.label, contentHtml: existing.contentHtml, keyPoints: existing.keyPoints, faq: existing.faq }
      : undefined,
  }
}

async function loadExisting(kind: Kind, id: string): Promise<(Row & { contentHtml?: string; keyPoints?: string; shortDescription?: string | null; excerpt?: string | null }) | null> {
  if (kind === 'product') {
    const row = await db.get<Row>('SELECT id, name AS label, slug, content_html, key_points, faq, meta_title, meta_description, h1, short_description FROM products WHERE id = ?', id)
    return row ? { ...row, contentHtml: row.content_html, keyPoints: row.key_points, shortDescription: row.short_description } : null
  }
  if (kind === 'post') {
    const row = await db.get<Row>('SELECT id, title AS label, slug, content_html, key_points, faq, meta_title, meta_description, h1, excerpt FROM posts WHERE id = ?', id)
    return row ? { ...row, contentHtml: row.content_html, keyPoints: row.key_points, excerpt: row.excerpt } : null
  }
  const row = await db.get<Row>('SELECT id, title AS label, slug, content_html, key_points, faq, meta_title, meta_description, h1 FROM pages WHERE id = ?', id)
  return row ? { ...row, contentHtml: row.content_html, keyPoints: row.key_points } : null
}

// ───────── 应用（写库） ─────────

export interface ApplyInput {
  kind: GenKind
  id?: string
  fields: GeneratedContent
  /** 为 true 时创建新条目（需要 fields.title） */
  create?: boolean
  /** 新建时的状态，默认草稿 */
  status?: 'draft' | 'active'
}

export async function applyContent(input: ApplyInput): Promise<{ kind: string; id?: string; action: string; applied?: string[]; settings?: unknown }> {
  const fields = input.fields
  if (!fields || typeof fields !== 'object') throw new HttpError(400, '没有可写入的内容')

  if (input.kind === 'home') return applyHome(fields as GeneratedContent & Record<string, unknown>)

  const kind = input.kind
  if (input.create && !input.id) {
    const title = fields.title || fields.name
    if (!title) throw new HttpError(400, '新建内容需要标题')
    const status = input.status === 'active' ? 'active' : 'draft'
    if (kind === 'product') {
      const created = await repo.saveProduct({
        name: title,
        status,
        price: 0,
        stock: 0,
        shortDescription: fields.shortDescription ?? '',
        contentHtml: fields.contentHtml ?? '',
        keyPoints: fields.keyPoints ?? [],
        faq: fields.faq ?? [],
        metaTitle: fields.metaTitle ?? '',
        metaDescription: fields.metaDescription ?? '',
        metaKeywords: fields.metaKeywords ?? '',
        h1: fields.h1 ?? '',
        tags: fields.tags ?? [],
      })
      return { kind, id: created.id, action: 'created' }
    }
    if (kind === 'post') {
      const created = await repo.savePost({
        title,
        status,
        excerpt: fields.excerpt ?? fields.shortDescription ?? '',
        contentHtml: fields.contentHtml ?? '',
        keyPoints: fields.keyPoints ?? [],
        faq: fields.faq ?? [],
        metaTitle: fields.metaTitle ?? '',
        metaDescription: fields.metaDescription ?? '',
        metaKeywords: fields.metaKeywords ?? '',
        h1: fields.h1 ?? '',
        tags: fields.tags ?? [],
      })
      return { kind, id: created.id, action: 'created' }
    }
    const created = await repo.savePage({
      title,
      status,
      contentHtml: fields.contentHtml ?? '',
      keyPoints: fields.keyPoints ?? [],
      faq: fields.faq ?? [],
      metaTitle: fields.metaTitle ?? '',
      metaDescription: fields.metaDescription ?? '',
      metaKeywords: fields.metaKeywords ?? '',
      h1: fields.h1 ?? '',
    })
    return { kind, id: created.id, action: 'created' }
  }

  const id = input.id
  if (!id) throw new HttpError(400, '缺少要修改的 id')

  if (kind === 'product') {
    const current = await repo.getProduct('id', id)
    if (!current) throw new HttpError(404, '商品不存在')
    const saved = await repo.saveProduct(
      {
        ...current,
        name: fields.title ?? current.name,
        shortDescription: fields.shortDescription ?? current.shortDescription,
        contentHtml: fields.contentHtml ?? current.contentHtml,
        keyPoints: fields.keyPoints ?? current.keyPoints,
        faq: fields.faq ?? current.faq,
        metaTitle: fields.metaTitle ?? current.metaTitle,
        metaDescription: fields.metaDescription ?? current.metaDescription,
        metaKeywords: fields.metaKeywords ?? current.metaKeywords,
        h1: fields.h1 ?? current.h1,
        tags: fields.tags ?? current.tags,
      },
      id,
    )
    return { kind, id: saved.id, action: 'updated' }
  }

  if (kind === 'post') {
    const current = await repo.getPost('id', id)
    if (!current) throw new HttpError(404, '文章不存在')
    const saved = await repo.savePost(
      {
        ...current,
        title: fields.title ?? current.title,
        excerpt: fields.excerpt ?? current.excerpt,
        contentHtml: fields.contentHtml ?? current.contentHtml,
        keyPoints: fields.keyPoints ?? current.keyPoints,
        faq: fields.faq ?? current.faq,
        metaTitle: fields.metaTitle ?? current.metaTitle,
        metaDescription: fields.metaDescription ?? current.metaDescription,
        metaKeywords: fields.metaKeywords ?? current.metaKeywords,
        h1: fields.h1 ?? current.h1,
        tags: fields.tags ?? current.tags,
      },
      id,
    )
    return { kind, id: saved.id, action: 'updated' }
  }

  const current = await repo.getPage('id', id)
  if (!current) throw new HttpError(404, '页面不存在')
  const saved = await repo.savePage(
    {
      ...current,
      title: fields.title ?? current.title,
      contentHtml: fields.contentHtml ?? current.contentHtml,
      keyPoints: fields.keyPoints ?? current.keyPoints,
      faq: fields.faq ?? current.faq,
      metaTitle: fields.metaTitle ?? current.metaTitle,
      metaDescription: fields.metaDescription ?? current.metaDescription,
      metaKeywords: fields.metaKeywords ?? current.metaKeywords,
      h1: fields.h1 ?? current.h1,
    },
    id,
  )
  return { kind, id: saved.id, action: 'updated' }
}

/** 首页文案：直接写进设置（首页区块都是设置项） */
async function applyHome(fields: GeneratedContent & Record<string, unknown>): Promise<{ kind: string; action: string; applied: string[]; settings: unknown }> {
  const patch: Record<string, unknown> = {}
  const str = (key: string, max: number) => {
    const value = fields[key]
    if (typeof value === 'string' && value.trim()) patch[key] = value.trim().slice(0, max)
  }
  str('heroEyebrow', 60)
  str('heroTitle', 90)
  str('heroSubtitle', 220)
  str('homeRangeTitle', 60)
  str('homeRangeText', 200)
  str('homeCtaTitle', 90)
  str('homeCtaText', 240)
  str('homeCtaLabel', 30)
  str('defaultMetaTitle', 70)
  str('defaultMetaDescription', 200)

  if (Array.isArray(fields.heroTrust)) {
    patch.heroTrust = JSON.stringify(
      (fields.heroTrust as unknown[]).filter((v): v is string => typeof v === 'string' && !!v.trim()).map((v) => v.trim().slice(0, 40)).slice(0, 4),
    )
  }
  if (Array.isArray(fields.homeStats)) {
    patch.homeStats = JSON.stringify(
      (fields.homeStats as { value?: unknown; label?: unknown }[])
        .filter((s) => s && typeof s.value === 'string' && typeof s.label === 'string')
        .map((s) => ({ value: String(s.value).slice(0, 24), label: String(s.label).slice(0, 120) }))
        .slice(0, 4),
    )
  }
  if (Array.isArray(fields.homeBlocks)) {
    patch.homeBlocks = JSON.stringify(
      (fields.homeBlocks as Record<string, unknown>[])
        .filter((b) => b && typeof b.title === 'string')
        .map((b) => ({
          kicker: typeof b.kicker === 'string' ? b.kicker.slice(0, 40) : '',
          title: String(b.title).slice(0, 90),
          body: typeof b.body === 'string' ? b.body.slice(0, 700) : '',
          points: Array.isArray(b.points) ? (b.points as unknown[]).filter((p): p is string => typeof p === 'string').map((p) => p.slice(0, 120)).slice(0, 5) : [],
          image: typeof b.image === 'string' ? b.image : '',
          imageAlt: typeof b.imageAlt === 'string' ? b.imageAlt : '',
          link: typeof b.link === 'string' ? b.link : '/products',
          linkText: typeof b.linkText === 'string' ? b.linkText.slice(0, 40) : 'Shop now',
        }))
        .slice(0, 6),
    )
  }
  if (Array.isArray(fields.homeFaq)) {
    patch.homeFaq = JSON.stringify(
      (fields.homeFaq as { question?: unknown; answer?: unknown }[])
        .filter((f) => f && typeof f.question === 'string' && typeof f.answer === 'string')
        .map((f) => ({ question: String(f.question).slice(0, 200), answer: String(f.answer).slice(0, 1200) }))
        .slice(0, 6),
    )
  }

  if (!Object.keys(patch).length) throw new HttpError(400, '没有可写入的首页字段')
  const saved = await updateSettings(patch)
  return { kind: 'home', action: 'updated', applied: Object.keys(patch), settings: saved }
}

// ───────── 一键修复（批量） ─────────

export type FixAction = 'fill_meta' | 'fill_keypoints' | 'fill_faq' | 'fill_body' | 'fill_short' | 'fill_alt' | 'translate_en'

export interface FixResult {
  action: FixAction
  attempted: number
  fixed: number
  failed: { label: string; error: string }[]
}

export async function runFix(action: FixAction, limit = 5): Promise<FixResult> {
  const take = Math.max(1, Math.min(MAX_BATCH, limit))
  const result: FixResult = { action, attempted: 0, fixed: 0, failed: [] }

  const targets = (await pickTargets(action)).slice(0, take)
  result.attempted = targets.length

  for (const target of targets) {
    try {
      const fields = await generateForFix(action, target)
      // 'applied' 表示这个动作自己已经写库了（例如补图片 Alt）
      if (fields === 'applied') {
        result.fixed++
        continue
      }
      if (!fields || !Object.keys(fields).length) {
        result.failed.push({ label: target.label, error: 'AI 没有返回可用的内容' })
        continue
      }
      await applyContent({ kind: target.kind, id: target.id, fields })
      result.fixed++
    } catch (error) {
      result.failed.push({ label: target.label, error: error instanceof Error ? error.message : '未知错误' })
    }
  }
  return result
}

interface FixTarget {
  kind: Kind
  id: string
  label: string
  row: Row
  missingAlts?: { index: number; url: string }[]
}

async function pickTargets(action: FixAction): Promise<FixTarget[]> {
  const all: FixTarget[] = []
  for (const kind of ['product', 'page', 'post'] as Kind[]) {
    for (const row of await readRows(kind)) {
      const base: FixTarget = { kind, id: row.id, label: `${KIND_LABEL[kind]}：${row.label}`, row }
      if (action === 'fill_meta' && (!row.meta_title || !row.meta_description)) all.push(base)
      else if (action === 'fill_keypoints' && emptyJson(row.key_points)) all.push(base)
      else if (action === 'fill_faq' && emptyJson(row.faq)) all.push(base)
      else if (action === 'fill_body' && htmlToMarkdown(row.content_html || '').trim().length < 300) all.push(base)
      else if (action === 'translate_en' && (CJK.test(row.label || '') || CJK.test(row.content_html || ''))) all.push(base)
      else if (action === 'fill_short' && kind === 'product' && (!row.short_description || row.short_description.trim().length < 20)) all.push(base)
      else if (action === 'fill_alt' && kind === 'product') {
        const missing = await missingAlts(row.id)
        if (missing.length) all.push({ ...base, missingAlts: missing })
      }
    }
  }
  return all
}

async function missingAlts(productId: string): Promise<{ index: number; url: string }[]> {
  const row = await db.get<{ images: string }>('SELECT images FROM products WHERE id = ?', productId)
  if (!row) return []
  try {
    const list = JSON.parse(row.images || '[]') as { url?: string; alt?: string }[]
    const out: { index: number; url: string }[] = []
    list.forEach((img, index) => {
      if (img?.url && (!img.alt || !String(img.alt).trim())) out.push({ index, url: img.url })
    })
    return out
  } catch {
    return []
  }
}

async function generateForFix(action: FixAction, target: FixTarget): Promise<GeneratedContent | 'applied' | null> {
  const s = getSettings()
  const row = target.row
  const body = htmlToMarkdown(row.content_html || '').slice(0, 2000)

  if (action === 'fill_alt' && target.missingAlts) {
    const raw = await aiChat(
      [
        { role: 'system', content: `${BRAND(s)}\n\nWrite descriptive alt text for product photos. ${target.missingAlts.length} images. Return ONLY a JSON array of strings, one per image, 60-120 chars, describing what is actually visible (product, angle, background) without starting with "image of".` },
        { role: 'user', content: `Product: ${row.label}\nPhotos to describe: ${target.missingAlts.map((a, i) => `${i + 1}. ${a.url}`).join('\n')}` },
      ],
      { maxTokens: 1200, temperature: 0.5 },
    )
    const list = parseAltList(raw)
    if (!list.length) return null
    // 写回 images 里的 alt
    const current = await db.get<{ images: string }>('SELECT images FROM products WHERE id = ?', target.id)
    const images = JSON.parse(current?.images || '[]') as { url: string; alt: string; title: string }[]
    let cursor = 0
    for (const img of images) {
      if (!img.alt || !img.alt.trim()) {
        const next = list[cursor++]
        if (next) img.alt = next.slice(0, 200)
      }
    }
    await db.run('UPDATE products SET images = ?, updated_at = ? WHERE id = ?', JSON.stringify(images), new Date().toISOString(), target.id)
    return 'applied' // 已经直接写库了
  }

  if (action === 'translate_en') {
    const raw = await aiChat(
      [
        { role: 'system', content: `${BRAND(s)}\n\nTranslate the given Chinese ecommerce content into natural, idiomatic English. Keep the HTML tags exactly as they are (only translate text nodes and alt/title attribute values). Return ONLY JSON: {"title":"...","contentHtml":"...","shortDescription":"...","keyPoints":["..."],"faq":[{"question":"","answer":""}]} — omit keys you were not given.` },
        { role: 'user', content: `Title: ${row.label}\n${row.short_description ? `Short description: ${row.short_description}\n` : ''}${row.excerpt ? `Excerpt: ${row.excerpt}\n` : ''}Key points: ${row.key_points}\nFAQ: ${row.faq}\nHTML:\n${row.content_html}` },
      ],
      { maxTokens: 4000, temperature: 0.3 },
    )
    return normaliseContent(parseAiJson<GeneratedContent>(raw))
  }

  const wants: Record<string, string> = {
    fill_meta: 'Fill only: metaTitle (max 60), metaDescription (120-155), h1, metaKeywords. Use the existing content; do not rewrite it.',
    fill_keypoints: 'Fill only: keyPoints (4 factual one-liners). Base them strictly on the content below.',
    fill_faq: 'Fill only: faq (4 question/answer pairs a real buyer would ask). Answers 2-3 sentences.',
    fill_body: 'Fill only: contentHtml — expand the existing information into 350-700 words of clear HTML (p/h2/h3/ul/li/strong/table). Never invent specs, dimensions, certifications or prices that are not in the source.',
    fill_short: 'Fill only: shortDescription (1-2 sentences, max 240 chars) for this product.',
  }

  const raw = await aiChat(
    [
      { role: 'system', content: `${BRAND(s)}\n\n${CONTENT_SCHEMA}\n\n${wants[action] ?? 'Fill only what is missing.'}` },
      {
        role: 'user',
        content: [
          `Type: ${KIND_LABEL[target.kind]}`,
          `Name: ${row.label}`,
          row.short_description ? `Short description: ${row.short_description}` : '',
          row.excerpt ? `Excerpt: ${row.excerpt}` : '',
          `Existing meta title: ${row.meta_title || '(empty)'}`,
          `Existing meta description: ${row.meta_description || '(empty)'}`,
          `Existing body (plain text):\n${body || '(empty)'}`,
          body ? '' : 'The body is empty — if you must write it, keep it generic about the store policy, never invent product specs.',
        ].filter(Boolean).join('\n'),
      },
    ],
    { maxTokens: 3000, temperature: 0.6 },
  )
  return normaliseContent(parseAiJson<GeneratedContent>(raw))
}

function parseAltList(raw: string): string[] {
  const trimmed = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim()
  try {
    const parsed = JSON.parse(trimmed) as unknown
    if (Array.isArray(parsed)) return parsed.filter((v): v is string => typeof v === 'string').map((v) => v.trim()).filter(Boolean)
  } catch {
    // 退化：按行拆
  }
  return trimmed.split('\n').map((l) => l.replace(/^[\d.\-*"\s]+/, '').replace(/",?$/, '').trim()).filter(Boolean)
}

// ───────── 编辑器里改写一段文字 ─────────

export type RewriteMode = 'polish' | 'expand' | 'shorten' | 'translate_en' | 'custom'

export async function rewriteHtml(input: { html: string; mode: RewriteMode; instruction?: string }): Promise<{ html: string }> {
  const s = getSettings()
  const html = (input.html ?? '').slice(0, 40_000)
  if (!html.trim()) throw new HttpError(400, '请先选中或写一段内容')

  const modePrompt: Record<RewriteMode, string> = {
    polish: 'Rewrite it so it reads naturally and confidently. Keep all facts, keep the same length. Remove filler and marketing hype.',
    expand: 'Expand it with more concrete detail (materials, usage, care) to roughly 1.6x the length. Never invent specifications.',
    shorten: 'Cut it to roughly 60% of the length, keeping every concrete fact.',
    translate_en: 'Translate it into natural, idiomatic English. Keep the HTML tags exactly.',
    custom: input.instruction?.slice(0, 600) || 'Improve it.',
  }

  const raw = await aiChat(
    [
      {
        role: 'system',
        content: `${BRAND(s)}\n\nYou edit HTML fragments for an ecommerce site. Allowed tags: p, br, h2, h3, ul, ol, li, strong, em, a, table, tr, th, td, blockquote. Return ONLY the rewritten HTML fragment — no JSON, no markdown fences, no explanation.`,
      },
      { role: 'user', content: `${modePrompt[input.mode]}\n\nHTML:\n${html}` },
    ],
    { maxTokens: 3500, temperature: 0.6 },
  )

  const cleaned = raw
    .trim()
    .replace(/^```(?:html)?\s*/i, '')
    .replace(/```$/, '')
    .trim()
  return { html: cleaned || html }
}
