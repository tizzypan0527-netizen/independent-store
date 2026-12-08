import * as db from './db'
import * as repo from './repo'
import { getSettings } from './settings'
import { HttpError } from './http'
import { nowIso } from './lib/util'
import { aiChat, parseAiJson } from './ai'
import { htmlToMarkdown, sitemapEntries, siteBase } from './seo'

// AI 自动优化：只补空的和明显过短的字段，不覆盖店主已经写好的文案

type ItemType = 'product' | 'page' | 'post'

const TABLES: Record<ItemType, string> = { product: 'products', page: 'pages', post: 'posts' }
const TYPE_LABEL: Record<ItemType, string> = { product: '商品', page: '页面', post: '文章' }

interface Row {
  id: string
  name?: string
  title?: string
  slug: string
  meta_title: string | null
  meta_description: string | null
  h1: string | null
  key_points: string
  faq: string
  content_html: string
  short_description?: string
  excerpt?: string
}

async function readRow(type: ItemType, id: string): Promise<Row | null> {
  if (type === 'product') {
    return (await db.get<Row>('SELECT id,name,slug,meta_title,meta_description,h1,key_points,faq,content_html,short_description FROM products WHERE id = ?', id)) ?? null
  }
  if (type === 'post') {
    return (await db.get<Row>('SELECT id,title,slug,meta_title,meta_description,h1,key_points,faq,content_html,excerpt FROM posts WHERE id = ?', id)) ?? null
  }
  return (await db.get<Row>('SELECT id,title,slug,meta_title,meta_description,h1,key_points,faq,content_html FROM pages WHERE id = ?', id)) ?? null
}

const labelOf = (row: Row) => row.name || row.title || row.slug
const isEmptyJson = (value: string) => !value || value === '[]' || value === 'null'

function missingOf(row: Row) {
  const missing: string[] = []
  if (!row.meta_title) missing.push('标题')
  if (!row.meta_description) missing.push('描述')
  else if (row.meta_description.length < 70) missing.push('描述偏短')
  if (!row.h1) missing.push('H1')
  if (isEmptyJson(row.key_points)) missing.push('要点摘要')
  if (isEmptyJson(row.faq)) missing.push('FAQ')
  return missing
}

/** 待优化清单：只列出确实缺东西的已发布内容 */
export async function aiCandidates() {
  const items: { type: ItemType; id: string; label: string; missing: string[] }[] = []
  const sources: { type: ItemType; rows: Row[] }[] = [
    { type: 'product', rows: await db.all<Row>("SELECT id,name,slug,meta_title,meta_description,h1,key_points,faq,content_html FROM products WHERE status = 'active'") },
    { type: 'post', rows: await db.all<Row>("SELECT id,title,slug,meta_title,meta_description,h1,key_points,faq,content_html FROM posts WHERE status = 'active'") },
    { type: 'page', rows: await db.all<Row>("SELECT id,title,slug,meta_title,meta_description,h1,key_points,faq,content_html FROM pages WHERE status = 'active'") },
  ]
  for (const source of sources) {
    for (const row of source.rows) {
      const missing = missingOf(row)
      if (!missing.length) continue
      items.push({ type: source.type, id: row.id, label: `${TYPE_LABEL[source.type]}：${labelOf(row)}`, missing })
    }
  }
  return items
}

interface Generated {
  metaTitle: string
  metaDescription: string
  h1: string
  keyPoints: string[]
  faq: { question: string; answer: string }[]
}

const clean = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '')

function normalise(generated: Partial<Generated>): Generated {
  const faq = Array.isArray(generated.faq)
    ? generated.faq
        .filter((f): f is { question: string; answer: string } => !!f && typeof f.question === 'string' && typeof f.answer === 'string')
        .map((f) => ({ question: f.question.trim().slice(0, 200), answer: f.answer.trim().slice(0, 1200) }))
        .filter((f) => f.question && f.answer)
        .slice(0, 4)
    : []
  const keyPoints = Array.isArray(generated.keyPoints)
    ? generated.keyPoints.filter((p): p is string => typeof p === 'string' && !!p.trim()).map((p) => p.trim().slice(0, 200)).slice(0, 5)
    : []
  return {
    metaTitle: clean(generated.metaTitle, 70),
    metaDescription: clean(generated.metaDescription, 180),
    h1: clean(generated.h1, 80),
    keyPoints,
    faq,
  }
}

/** 对一个页面调用 AI 生成缺失字段，并写回数据库 */
async function optimizeOne(type: ItemType, id: string) {
  const row = await readRow(type, id)
  if (!row) throw new HttpError(404, '内容不存在')
  const s = getSettings()
  const body = htmlToMarkdown(row.content_html).slice(0, 1600)
  const prompt = [
    `Store: ${s.storeName} — ${s.storeTagline}`,
    `${TYPE_LABEL[type]}: ${labelOf(row)}`,
    row.name && row.short_description ? `Short description: ${row.short_description}` : '',
    row.excerpt ? `Excerpt: ${row.excerpt}` : '',
    `Current title: ${row.meta_title || '(empty)'}`,
    `Current description: ${row.meta_description || '(empty)'}`,
    `Content:\n${body || '(no content yet)'}`,
  ].filter(Boolean).join('\n\n')

  const raw = await aiChat(
    [
      {
        role: 'system',
        content:
          'You are an e-commerce SEO and GEO copywriter for an English-language storefront. ' +
          'Answer with JSON only, using keys: metaTitle, metaDescription, h1, keyPoints (array of 3-5 strings), faq (array of 2-4 objects with question and answer). ' +
          'metaTitle: 40-60 characters, include the product benefit, no brand stuffing. ' +
          'metaDescription: 120-155 characters, one concrete promise plus a reason to click. ' +
          'h1: the page heading, can differ from metaTitle. ' +
          'keyPoints: short factual bullets an AI assistant could quote. ' +
          'faq: real buyer questions with specific answers. Write everything in English.',
      },
      { role: 'user', content: prompt },
    ],
    { json: true, maxTokens: 2500 },
  )

  const generated = normalise(parseAiJson<Partial<Generated>>(raw))
  const now = nowIso()
  const sets: string[] = []
  const params: db.Param[] = []
  const patch: Record<string, string> = {}

  if ((!row.meta_title || row.meta_title.length < 10) && generated.metaTitle) {
    patch.meta_title = generated.metaTitle
  }
  if ((!row.meta_description || row.meta_description.length < 70) && generated.metaDescription) {
    patch.meta_description = generated.metaDescription
  }
  if (!row.h1 && generated.h1) patch.h1 = generated.h1
  if (isEmptyJson(row.key_points) && generated.keyPoints.length) patch.key_points = JSON.stringify(generated.keyPoints)
  if (isEmptyJson(row.faq) && generated.faq.length) patch.faq = JSON.stringify(generated.faq)

  for (const [column, value] of Object.entries(patch)) {
    sets.push(`${column} = ?`)
    params.push(value)
  }
  if (sets.length) {
    sets.push('updated_at = ?')
    params.push(now)
    await db.run(`UPDATE ${TABLES[type]} SET ${sets.join(', ')} WHERE id = ?`, ...params, id)
  }

  return {
    label: `${TYPE_LABEL[type]}：${labelOf(row)}`,
    title: patch.meta_title ?? row.meta_title ?? '',
    description: patch.meta_description ?? row.meta_description ?? '',
    changed: Object.keys(patch),
  }
}

export async function aiOptimize(items: { type: ItemType; id: string }[]) {
  const valid = items
    .filter((item) => item && (item.type === 'product' || item.type === 'page' || item.type === 'post') && typeof item.id === 'string')
    .slice(0, 5)
  if (!valid.length) throw new HttpError(400, '先选择要优化的内容')
  const optimized: Awaited<ReturnType<typeof optimizeOne>>[] = []
  const skipped: string[] = []
  for (const item of valid) {
    try {
      const result = await optimizeOne(item.type, item.id)
      if (result.changed.length) optimized.push(result)
      else skipped.push(result.label)
    } catch (error) {
      skipped.push(`${TYPE_LABEL[item.type]}：${error instanceof Error ? error.message : '失败'}`)
    }
  }
  return { optimized, skipped }
}

/** 生成 llms.txt 的开头介绍 */
export async function aiLlmsIntro() {
  const s = getSettings()
  const products = (await repo.listProducts({ status: 'active', limit: 12, offset: 0 })).items.map((p) => `${p.name} — ${p.shortDescription}`).join('; ')
  const categories = (await repo.listCategories(true)).map((c) => c.name).join(', ')
  const raw = await aiChat([
    { role: 'system', content: 'Write a factual 2-3 sentence English introduction for an llms.txt file. No marketing fluff, no bullet points, no headings. Mention what the store sells, who it is for, and where it ships if known.' },
    { role: 'user', content: `Store: ${s.storeName}\nTagline: ${s.storeTagline}\nDescription: ${s.storeDescription}\nCategories: ${categories || '(none)'}\nProducts: ${products || '(none yet)'}` },
  ], { maxTokens: 1200, temperature: 0.3 })
  return raw.trim().replace(/^["']|["']$/g, '').slice(0, 600)
}

/** 生成 robots.txt 的补充规则（只返回合法指令行） */
export async function aiRobotsRules() {
  const s = getSettings()
  const raw = await aiChat([
    {
      role: 'system',
      content:
        'You write extra robots.txt rules for a small e-commerce site. Return only directive lines, one per line, using Allow: or Disallow: with paths that make sense (search results, cart, checkout, filters, tracking parameters). No User-agent lines, no comments, no explanation, at most 8 lines.',
    },
    { role: 'user', content: `Site: ${siteBase()}\nExisting rules: Disallow: /admin, /api/, /cart\nStore: ${s.storeName}, ${s.storeTagline}` },
  ], { maxTokens: 1200, temperature: 0.2 })
  const lines = raw
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^(Allow|Disallow):\s*\/\S*$/.test(line))
    .slice(0, 8)
  if (!lines.length) throw new HttpError(502, 'AI 没有给出可用规则，再试一次')
  return lines.join('\n')
}

/** 根据旧网址推荐最接近的现有页面 */
export async function aiSuggestRedirect(fromPath: string) {
  const path = String(fromPath || '').trim()
  if (!path) throw new HttpError(400, '请先填写旧网址')
  const entries = await sitemapEntries()
  const known = entries.map((e) => e.loc.replace(siteBase(), '') || '/')
  const raw = await aiChat([
    {
      role: 'system',
      content:
        'You match a broken old URL to the closest existing page of the same site. Choose only from the provided list. ' +
        'Answer with JSON only: {"toPath":"<one path from the list>","reason":"<one short English sentence>"}. If nothing fits, use "/" as toPath.',
    },
    { role: 'user', content: `Old URL: ${path}\nExisting pages:\n${known.slice(0, 120).join('\n')}` },
  ], { json: true, maxTokens: 1500, temperature: 0.1 })
  const parsed = parseAiJson<{ toPath?: string; reason?: string }>(raw)
  const toPath = typeof parsed.toPath === 'string' && known.includes(parsed.toPath) ? parsed.toPath : '/'
  return { toPath, reason: (parsed.reason || '').slice(0, 300) }
}

export async function aiTest() {
  const raw = await aiChat([
    { role: 'system', content: 'Reply with exactly: OK' },
    { role: 'user', content: 'ping' },
  ], { maxTokens: 2000, temperature: 0 })
  const s = getSettings()
  return { ok: true, message: `连接正常：${s.aiModel || 'deepseek-chat'} 返回「${raw.trim().slice(0, 40)}」` }
}

// ───────── V3：关键词 / 内容大纲 / 内链锚文本 ─────────

/** 把 AI 结果存一份，方便以后回看（同一个对象同一类只留最近 10 条） */
async function saveAiResult(entity: string, entityId: string, kind: string, payload: unknown): Promise<void> {
  await db.run('INSERT INTO seo_ai_results (entity, entity_id, kind, payload, created_at) VALUES (?, ?, ?, ?, ?)',
    entity, entityId, kind, JSON.stringify(payload), nowIso())
  await db.run(
    `DELETE FROM seo_ai_results WHERE entity = ? AND entity_id = ? AND kind = ? AND id <= (
       SELECT MAX(id) FROM seo_ai_results WHERE entity = ? AND entity_id = ? AND kind = ?) - 10`,
    entity, entityId, kind, entity, entityId, kind,
  )
}

export async function lastAiResult(entity: string, entityId: string, kind: string) {
  const row = await db.get<{ payload: string; created_at: string }>(
    'SELECT payload, created_at FROM seo_ai_results WHERE entity = ? AND entity_id = ? AND kind = ? ORDER BY id DESC LIMIT 1',
    entity, entityId, kind)
  if (!row) return null
  try {
    return { ...(JSON.parse(row.payload) as Record<string, unknown>), createdAt: row.created_at }
  } catch {
    return null
  }
}

export interface KeywordPlan {
  intent: string
  primary: string[]
  longTail: string[]
  suggestedTitle: string
  suggestedDescription: string
}

/** 给一个页面做关键词规划 */
export async function aiKeywords(type: ItemType, id: string): Promise<KeywordPlan> {
  const row = await readRow(type, id)
  if (!row) throw new HttpError(404, '内容不存在')
  const s = getSettings()
  const body = htmlToMarkdown(row.content_html).slice(0, 1200)
  const points = parseJsonSafe<string[]>(row.key_points, [])
  const raw = await aiChat([
    {
      role: 'system',
      content:
        'You are an SEO strategist for a small English-language e-commerce store. ' +
        'Answer with JSON only, keys: intent (one of "informational","commercial","transactional","navigational"), ' +
        'primary (array of 3-5 short head keywords a buyer would actually search), ' +
        'longTail (array of 4-8 longer phrases with modifiers like size, material, use case, comparison, or "wholesale"/"bulk" if the page mentions B2B), ' +
        'suggestedTitle (40-60 chars), suggestedDescription (120-155 chars). ' +
        'Keywords must be lowercase English, no punctuation, no brand names you were not given. ' +
        'Base them on what the page actually sells; do not invent features.',
    },
    {
      role: 'user',
      content: [
        `Store: ${s.storeName} — ${s.storeTagline}`,
        `Page: ${labelOf(row)}`,
        row.name && row.short_description ? `Summary: ${row.short_description}` : '',
        row.excerpt ? `Excerpt: ${row.excerpt}` : '',
        points.length ? `Key points: ${points.join('; ')}` : '',
        `Current title: ${row.meta_title || '(empty)'}`,
        `Content:\n${body || row.name || row.title || ''}`,
      ].filter(Boolean).join('\n\n'),
    },
  ], { json: true, maxTokens: 1500, temperature: 0.3 })

  const parsed = parseAiJson<Partial<KeywordPlan>>(raw)
  const list = (value: unknown, max: number) =>
    Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && !!v.trim()).map((v) => v.trim().toLowerCase().slice(0, 80)).slice(0, max) : []
  const plan: KeywordPlan = {
    intent: clean(parsed.intent, 30) || 'commercial',
    primary: list(parsed.primary, 5),
    longTail: list(parsed.longTail, 8),
    suggestedTitle: clean(parsed.suggestedTitle, 70),
    suggestedDescription: clean(parsed.suggestedDescription, 180),
  }
  if (!plan.primary.length) throw new HttpError(502, 'AI 没有给出关键词，再试一次')
  await saveAiResult(type, id, 'keywords', plan)
  return plan
}

export interface OutlineSection {
  heading: string
  points: string[]
}

export interface OutlinePlan {
  title: string
  outline: OutlineSection[]
}

/** 生成文章大纲：可以针对现有页面改进，也可以只给一个主题从零写 */
export async function aiOutline(input: { type?: ItemType; id?: string; topic?: string }): Promise<OutlinePlan> {
  const s = getSettings()
  let context = ''
  let topic = (input.topic || '').trim()
  if (input.type && input.id) {
    const row = await readRow(input.type, input.id)
    if (!row) throw new HttpError(404, '内容不存在')
    topic = topic || labelOf(row)
    context = [
      `Existing page: ${labelOf(row)}`,
      row.meta_description ? `Description: ${row.meta_description}` : '',
      `Existing content (may be incomplete):\n${htmlToMarkdown(row.content_html).slice(0, 1200)}`,
    ].filter(Boolean).join('\n\n')
  }
  if (!topic) throw new HttpError(400, '先选一个页面，或者填一个主题')

  const raw = await aiChat([
    {
      role: 'system',
      content:
        'You write article outlines for an English e-commerce store blog, optimized for both Google and AI answer engines. ' +
        'Answer with JSON only: {"title":"<article title>","outline":[{"heading":"<H2>","points":["<what to cover>"]}]}. ' +
        'Give 4-7 H2 sections. Each section has 2-4 concrete points (facts to include, not vague advice). ' +
        'Include one section that answers a specific buyer question directly, and one comparison or buying-decision section. ' +
        'Headings must be specific to the product, not generic like "Introduction". Write in English.',
    },
    {
      role: 'user',
      content: [
        `Store: ${s.storeName} — ${s.storeTagline}`,
        `Topic: ${topic}`,
        context,
      ].filter(Boolean).join('\n\n'),
    },
  ], { json: true, maxTokens: 2500, temperature: 0.4 })

  const parsed = parseAiJson<{ title?: string; outline?: { heading?: string; points?: unknown }[] }>(raw)
  const outline: OutlineSection[] = (parsed.outline ?? [])
    .filter((section) => section && typeof section.heading === 'string' && section.heading.trim())
    .map((section) => ({
      heading: String(section.heading).trim().slice(0, 200),
      points: Array.isArray(section.points)
        ? section.points.filter((p): p is string => typeof p === 'string' && !!p.trim()).map((p) => p.trim().slice(0, 300)).slice(0, 5)
        : [],
    }))
    .slice(0, 8)
  if (!outline.length) throw new HttpError(502, 'AI 没有给出大纲，再试一次')
  const plan: OutlinePlan = { title: clean(parsed.title, 120) || topic, outline }
  await saveAiResult(input.type ?? 'topic', input.id ?? topic.slice(0, 60), 'outline', plan)
  return plan
}

/** 给一批内链建议改写更自然的锚文本 */
export async function aiAnchors(items: { toLabel: string; anchor: string; snippet: string }[]) {
  const valid = items.filter((item) => item && item.toLabel).slice(0, 20)
  if (!valid.length) throw new HttpError(400, '没有需要改写的建议')
  const raw = await aiChat([
    {
      role: 'system',
      content:
        'You improve internal link anchor text for an English e-commerce site. ' +
        'For each item, rewrite the anchor so it reads naturally inside the sentence and describes the target page. ' +
        'Keep it 2-6 words, no clickbait. Answer with JSON only: {"items":[{"index":0,"anchor":"..."}]} using the same indexes you were given.',
    },
    {
      role: 'user',
      content: valid.map((item, index) => `${index}. target="${item.toLabel}" current="${item.anchor}" context="${item.snippet}"`).join('\n'),
    },
  ], { json: true, maxTokens: 1500, temperature: 0.4 })

  const parsed = parseAiJson<{ items?: { index?: number; anchor?: string }[] }>(raw)
  const map = new Map<number, string>()
  for (const entry of parsed.items ?? []) {
    if (typeof entry?.index === 'number' && typeof entry.anchor === 'string' && entry.anchor.trim()) {
      map.set(entry.index, entry.anchor.trim().slice(0, 80))
    }
  }
  return valid.map((item, index) => ({ ...item, suggested: map.get(index) ?? item.anchor }))
}

function parseJsonSafe<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}
