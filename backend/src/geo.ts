import * as db from './db'
import * as repo from './repo'
import { getSettings } from './settings'
import { crawlerPolicy, sitemapEntries, siteBase, AI_BOTS } from './seo'
import { htmlToMarkdown } from './seo'

// AI 可见性自检（GEO）：不访问外部网站，只检查"AI 助手能不能读懂并引用你"。
// 每一项都给出通过/待完善 + 具体怎么改 + 去哪个页面改。

export interface GeoCheck {
  id: string
  label: string
  ok: boolean
  detail: string
  fix: string
  fixUrl: string
  weight: number
}

export interface GeoReport {
  score: number
  passed: number
  total: number
  checks: GeoCheck[]
  stats: {
    products: number
    posts: number
    pages: number
    withFaq: number
    withKeyPoints: number
    withMarkdownReady: number
    aiBotsBlocked: number
  }
  generatedAt: string
}

const isEmptyJson = (value: string | null) => !value || value === '[]' || value === 'null'

export async function geoReport(): Promise<GeoReport> {
  const s = getSettings()
  const base = siteBase()
  const checks: GeoCheck[] = []

  const products = await db.all<{ id: string; content_html: string; faq: string; key_points: string; updated_at: string }>(
    "SELECT id, content_html, faq, key_points, updated_at FROM products WHERE status = 'active'")
  const posts = await db.all<{ id: string; content_html: string; faq: string; key_points: string; updated_at: string }>(
    "SELECT id, content_html, faq, key_points, updated_at FROM posts WHERE status = 'active'")
  const pages = await db.all<{ id: string; content_html: string; faq: string; key_points: string; updated_at: string }>(
    "SELECT id, content_html, faq, key_points, updated_at FROM pages WHERE status = 'active'")
  const all = [...products, ...posts, ...pages]

  const withFaq = all.filter((r) => !isEmptyJson(r.faq)).length
  const withKeyPoints = all.filter((r) => !isEmptyJson(r.key_points)).length
  const withMarkdownReady = all.filter((r) => (r.content_html || '').length > 200).length

  // 1. llms.txt 是否可用
  const llmsIntro = (s.llmsIntro || s.storeDescription || '').trim()
  checks.push({
    id: 'llms-txt',
    label: 'llms.txt 已生成且有一段真实介绍',
    ok: llmsIntro.length >= 40,
    detail: llmsIntro.length >= 40
      ? `介绍 ${llmsIntro.length} 个字符，AI 能快速了解你卖什么`
      : 'llms.txt 的开头介绍太短，AI 读到后不知道你是做什么的',
    fix: '在「llms.txt」里写 2–3 句介绍：卖什么、给谁用、发到哪里。也可以用 AI 助手一键生成。',
    fixUrl: '/admin/seo/llms',
    weight: 12,
  })

  // 2. AI 爬虫是否被放行
  const policy = crawlerPolicy()
  const blocked = AI_BOTS.filter((bot) => policy[bot.name] === 'block')
  const importantBlocked = blocked.filter((bot) => bot.weight >= 3)
  checks.push({
    id: 'ai-bots',
    label: '关键的 AI 搜索爬虫全部放行',
    ok: importantBlocked.length === 0,
    detail: importantBlocked.length === 0
      ? '搜索类 AI 爬虫都能抓取（GPTBot / PerplexityBot / ClaudeBot 等）'
      : `被禁止的搜索类爬虫：${importantBlocked.map((bot) => bot.name).join('、')}，被这些爬虫抓不到就不会被 AI 推荐`,
    fix: '在「AI 爬虫」里把搜索类爬虫改成「允许抓取」。训练类可以按需禁止，不影响被引用。',
    fixUrl: '/admin/seo/crawlers',
    weight: 15,
  })

  // 3. FAQ 覆盖（AI 最容易直接引用的结构）
  const faqOk = all.length === 0 || withFaq / all.length >= 0.5
  checks.push({
    id: 'faq',
    label: '一半以上的页面有 FAQ',
    ok: faqOk,
    detail: `${withFaq} / ${all.length} 个页面有 FAQ`,
    fix: 'FAQ 是 AI 回答问题时最爱直接引用的内容。用 AI 助手可以一键补全缺失的 FAQ。',
    fixUrl: '/admin/seo/assistant',
    weight: 14,
  })

  // 4. 要点摘要
  const pointsOk = all.length === 0 || withKeyPoints / all.length >= 0.5
  checks.push({
    id: 'key-points',
    label: '一半以上的页面有要点摘要',
    ok: pointsOk,
    detail: `${withKeyPoints} / ${all.length} 个页面有要点`,
    fix: '要点摘要是一句话能被摘走的结论，比长段落更容易被 AI 引用。',
    fixUrl: '/admin/seo/assistant',
    weight: 10,
  })

  // 5. 正文内容量（太短 AI 没有可引用的信息）
  const richEnough = all.length === 0 || withMarkdownReady / all.length >= 0.6
  checks.push({
    id: 'content-depth',
    label: '页面正文足够支撑被引用',
    ok: richEnough,
    detail: `${withMarkdownReady} / ${all.length} 个页面正文超过 200 字符`,
    fix: '每个商品/文章写清楚材质、尺寸、适用场景、和同类产品的区别，AI 才有内容可以引用。',
    fixUrl: '/admin/seo/content',
    weight: 12,
  })

  // 6. sitemap 完整
  const entries = await sitemapEntries()
  checks.push({
    id: 'sitemap',
    label: 'sitemap.xml 覆盖全部内容',
    ok: entries.length > 1,
    detail: `sitemap 收录 ${entries.length} 个地址`,
    fix: 'sitemap 由数据库自动生成，发布内容后自动更新，不需要手动维护。',
    fixUrl: '/admin/seo',
    weight: 6,
  })

  // 7. 站点网址是正式域名（localhost 抓不到）
  const isLocal = /localhost|127\.0\.0\.1/.test(s.siteUrl || '')
  checks.push({
    id: 'site-url',
    label: '站点网址是正式域名',
    ok: !isLocal && !!s.siteUrl,
    detail: isLocal ? `当前是 ${s.siteUrl}，搜索引擎和 AI 都抓不到本机地址` : `当前是 ${s.siteUrl}`,
    fix: '上线后把「设置 → 站点网址」改成真实域名，sitemap、llms.txt、canonical 才会指向正确地址。',
    fixUrl: '/admin/settings',
    weight: 10,
  })

  // 8. Markdown 版本可用（给 AI 最省事的读取方式）
  checks.push({
    id: 'markdown',
    label: '每个页面都有 Markdown 版本',
    ok: true,
    detail: '商品、分类、文章、页面都可以在网址后加 .md 直接读取纯文本',
    fix: '这是自动生成的，无需维护。',
    fixUrl: '/admin/seo/llms',
    weight: 6,
  })

  // 9. IndexNow（让 Bing 等更快发现更新）
  checks.push({
    id: 'indexnow',
    label: '开启了 IndexNow 主动推送',
    ok: s.indexNowEnabled && !!s.indexNowKey,
    detail: s.indexNowEnabled ? '发布内容后会自动通知 Bing 等搜索引擎' : '没有开启，新内容要等爬虫自己来发现',
    fix: '开启后发布商品/文章会自动推送，收录快很多。',
    fixUrl: '/admin/seo/indexnow',
    weight: 5,
  })

  // 10. 结构化数据（本地验证 JSON-LD 是否齐全）
  const missingStructured = (await db.get<{ n: number }>(
    "SELECT COUNT(*) AS n FROM products WHERE status = 'active' AND (meta_description IS NULL OR meta_description = '')"))?.n ?? 0
  checks.push({
    id: 'structured',
    label: '结构化数据字段完整',
    ok: missingStructured === 0,
    detail: missingStructured === 0 ? '已发布商品都有描述，结构化数据不会缺字段' : `${missingStructured} 个商品缺描述，结构化数据会不完整`,
    fix: '补齐商品描述后，Product 结构化数据才会完整，AI 和搜索都更容易理解。',
    fixUrl: '/admin/seo/assistant',
    weight: 10,
  })

  const totalWeight = checks.reduce((sum, c) => sum + c.weight, 0)
  const earned = checks.filter((c) => c.ok).reduce((sum, c) => sum + c.weight, 0)
  const score = totalWeight ? Math.round((earned / totalWeight) * 100) : 0

  return {
    score,
    passed: checks.filter((c) => c.ok).length,
    total: checks.length,
    checks,
    stats: {
      products: products.length,
      posts: posts.length,
      pages: pages.length,
      withFaq,
      withKeyPoints,
      withMarkdownReady,
      aiBotsBlocked: blocked.length,
    },
    generatedAt: new Date().toISOString(),
  }
}

/** 找出内容里有提到、但没有链接过去的站内页面（规则版内链建议） */
export interface LinkSuggestion {
  fromLabel: string
  fromUrl: string
  toLabel: string
  toUrl: string
  anchor: string
  reason: string
  snippet: string
}

interface Node {
  url: string
  label: string
  keywords: string[]
  text: string
  html: string
}

const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9一-龥\s-]/g, ' ').replace(/\s+/g, ' ').trim()

/** 从标题里提取有意义的短语（去掉 the/and 之类） */
const STOP = new Set(['the', 'a', 'an', 'and', 'or', 'for', 'with', 'of', 'to', 'in', 'on', 'by', 'your', 'our', 'is', 'are', 'best', 'new'])
function keywordsOf(...values: string[]) {
  const words = normalize(values.filter(Boolean).join(' ')).split(' ').filter((w) => w.length > 2 && !STOP.has(w))
  const out = new Set<string>()
  // 完整标题作为一个长锚文本候选
  const first = values.find((v) => v && v.trim())
  if (first && first.trim().length <= 60) out.add(first.trim().toLowerCase())
  for (const word of words) out.add(word)
  return [...out]
}

export async function internalLinkSuggestions(limit = 40): Promise<LinkSuggestion[]> {
  const base = siteBase()
  const nodes: Node[] = []

  for (const p of (await repo.listProducts({ status: 'active', limit: 500, offset: 0 })).items) {
    nodes.push({
      url: `${base}/products/${encodeURIComponent(p.slug)}`,
      label: p.name,
      keywords: keywordsOf(p.name, p.category?.name ?? '', ...p.keyPoints.slice(0, 2)),
      text: normalize(htmlToMarkdown(p.contentHtml || '')),
      html: p.contentHtml || '',
    })
  }
  for (const post of (await repo.listPosts({ onlyActive: true, limit: 500, offset: 0 })).items) {
    nodes.push({
      url: `${base}/blog/${encodeURIComponent(post.slug)}`,
      label: post.title,
      keywords: keywordsOf(post.title, ...post.tags.slice(0, 3), post.excerpt),
      text: normalize(htmlToMarkdown(post.contentHtml || '')),
      html: post.contentHtml || '',
    })
  }
  for (const page of await repo.listPages(true)) {
    nodes.push({
      url: `${base}/pages/${encodeURIComponent(page.slug)}`,
      label: page.title,
      keywords: keywordsOf(page.title),
      text: normalize(htmlToMarkdown(page.contentHtml || '')),
      html: page.contentHtml || '',
    })
  }

  const out: LinkSuggestion[] = []
  for (const from of nodes) {
    if (from.text.length < 40) continue
    for (const to of nodes) {
      if (from.url === to.url) continue
      // 已经链过的跳过
      if (from.html.includes(to.url) || from.html.includes(to.url.replace(base, ''))) continue
      // 找出命中的关键词，优先长的（更具体）
      const hit = to.keywords
        .filter((kw) => kw.length >= 4 && from.text.includes(kw))
        .sort((a, b) => b.length - a.length)[0]
      if (!hit) continue
      const index = from.text.indexOf(hit)
      out.push({
        fromLabel: from.label,
        fromUrl: from.url.replace(base, '') || '/',
        toLabel: to.label,
        toUrl: to.url.replace(base, '') || '/',
        anchor: hit,
        reason: `正文里提到了「${hit}」，但没有链接到对应页面`,
        snippet: from.text.slice(Math.max(0, index - 40), index + hit.length + 40),
      })
    }
  }
  // 同一来源最多给 5 条，避免一个页面刷屏
  const perSource = new Map<string, number>()
  return out
    .filter((item) => {
      const used = perSource.get(item.fromUrl) ?? 0
      if (used >= 5) return false
      perSource.set(item.fromUrl, used + 1)
      return true
    })
    .slice(0, limit)
}
