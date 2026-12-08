import * as db from './db'
import * as repo from './repo'
import { getSettings } from './settings'
import { robotsTxt, siteBase } from './seo'
import { listRedirects, normalizePath } from './redirects'
import { listMisses } from './monitor'

// V1 审计引擎：全部用本地数据计算，不依赖外部服务
// 断链、重复 TKD、标题结构、结构化数据、sitemap、图片、链接图谱、内容评分、robots 测试

interface PageRef {
  type: '商品' | '文章' | '页面'
  id: string
  title: string
  slug: string
  path: string
  contentHtml: string
  metaTitle: string
  metaDescription: string
  h1: string
  keyPoints: string[]
  faq: unknown[]
  images: { url: string; alt: string }[]
  updatedAt: string
}

export interface AuditReport {
  generatedAt: string
  base: string
  counts: {
    products: number
    posts: number
    pages: number
    categories: number
    images: number
    redirects: number
    notFound: number
  }
  warnings: string[]
  notFound: { path: string; hits: number; referrer: string; lastSeen: string }[]
  brokenLinks: { page: string; pageUrl: string; target: string; kind: '链接' | '图片'; reason: string }[]
  duplicates: { field: '标题' | '描述'; value: string; pages: string[] }[]
  headings: { page: string; pageUrl: string; issues: string[] }[]
  structured: { page: string; pageUrl: string; missing: string[] }[]
  sitemap: { total: number; problems: { url: string; reason: string }[] }
  images: {
    total: number
    missingAlt: number
    heavy: number
    nonModern: number
    rows: { url: string; page: string; size: number; mime: string; alt: string }[]
  }
  orphans: { page: string; pageUrl: string }[]
  links: { from: string; to: string; anchor: string }[]
  scores: { page: string; pageUrl: string; score: number; deductions: string[] }[]
  canonical: { url: string; problem: string }[]
  robots: { path: string; bot: string; allowed: boolean; rule: string }[]
}

async function allPages(): Promise<PageRef[]> {
  const products = (await repo.listProducts({ status: 'active', limit: 500, offset: 0 })).items
  const posts = (await repo.listPosts({ onlyActive: true, limit: 500, offset: 0 })).items
  const pages = await repo.listPages(true)
  return [
    ...products.map((p) => ({
      type: '商品' as const,
      id: p.id,
      title: p.name,
      slug: p.slug,
      path: `/products/${p.slug}`,
      contentHtml: p.contentHtml,
      metaTitle: p.metaTitle,
      metaDescription: p.metaDescription,
      h1: p.h1,
      keyPoints: p.keyPoints,
      faq: p.faq,
      images: p.images,
      updatedAt: p.updatedAt,
    })),
    ...posts.map((p) => ({
      type: '文章' as const,
      id: p.id,
      title: p.title,
      slug: p.slug,
      path: `/blog/${p.slug}`,
      contentHtml: p.contentHtml,
      metaTitle: p.metaTitle,
      metaDescription: p.metaDescription,
      h1: p.h1,
      keyPoints: p.keyPoints,
      faq: p.faq,
      images: p.coverImage ? [{ url: p.coverImage, alt: p.coverAlt }] : [],
      updatedAt: p.updatedAt,
    })),
    ...pages.map((p) => ({
      type: '页面' as const,
      id: p.id,
      title: p.title,
      slug: p.slug,
      path: `/pages/${p.slug}`,
      contentHtml: p.contentHtml,
      metaTitle: p.metaTitle,
      metaDescription: p.metaDescription,
      h1: p.h1,
      keyPoints: p.keyPoints,
      faq: p.faq,
      images: [],
      updatedAt: p.updatedAt,
    })),
  ]
}

/** 站点所有已发布内容的路径（中间件和断链检查共用） */
export async function knownPaths(): Promise<string[]> {
  const base = new Set<string>(['/', '/products', '/blog', '/cart'])
  for (const c of await repo.listCategories(true)) base.add(`/collections/${c.slug}`)
  for (const p of await allPages()) base.add(p.path)
  return [...base]
}

function internalTargets(html: string) {
  const links: string[] = []
  const images: string[] = []
  const hrefRe = /<a\b[^>]*href=["']([^"']+)["']/gi
  const imgRe = /<img\b[^>]*src=["']([^"']+)["']/gi
  let m: RegExpExecArray | null
  while ((m = hrefRe.exec(html))) links.push(m[1])
  while ((m = imgRe.exec(html))) images.push(m[1])
  return { links, images }
}

function linkTarget(raw: string) {
  if (!raw) return null
  if (/^(#|mailto:|tel:|javascript:)/i.test(raw)) return null
  if (/^https?:\/\//i.test(raw)) {
    const base = siteBase()
    if (!raw.startsWith(base)) return null
    return normalizePath(raw.slice(base.length) || '/')
  }
  return normalizePath(raw)
}

export function brokenLinksReport(pages: PageRef[], known: Set<string>, media: Map<string, { size: number; mime: string; alt: string }>) {
  const broken: AuditReport['brokenLinks'] = []
  for (const page of pages) {
    const { links, images } = internalTargets(page.contentHtml)
    const seen = new Set<string>()
    for (const raw of links) {
      const target = linkTarget(raw)
      if (!target || seen.has(target)) continue
      seen.add(target)
      if (known.has(target)) continue
      broken.push({ page: `${page.type}：${page.title}`, pageUrl: page.path, target, kind: '链接', reason: '页面不存在（站内链接指向了没有的地址）' })
    }
    for (const raw of images) {
      const target = linkTarget(raw)
      if (!target || seen.has(`img:${target}`)) continue
      seen.add(`img:${target}`)
      if (target.startsWith('/uploads/') && !media.has(target.replace(/^\/uploads\//, ''))) {
        broken.push({ page: `${page.type}：${page.title}`, pageUrl: page.path, target, kind: '图片', reason: '图片文件不存在' })
      }
    }
  }
  return broken
}

export function duplicateReport(pages: PageRef[]) {
  const dup: AuditReport['duplicates'] = []
  const group = (field: '标题' | '描述', pick: (p: PageRef) => string) => {
    const map = new Map<string, string[]>()
    for (const page of pages) {
      const value = pick(page).trim().toLowerCase()
      if (!value) continue
      map.set(value, [...(map.get(value) ?? []), `${page.type}：${page.title}`])
    }
    for (const [value, list] of map) {
      if (list.length > 1) dup.push({ field, value, pages: list })
    }
  }
  group('标题', (p) => p.metaTitle)
  group('描述', (p) => p.metaDescription)
  return dup
}

export function headingReport(pages: PageRef[]) {
  const rows: AuditReport['headings'] = []
  for (const page of pages) {
    const issues: string[] = []
    const h1InBody = (page.contentHtml.match(/<h1\b/gi) || []).length
    if (h1InBody > 0) issues.push(`正文里出现了 ${h1InBody} 个 H1（页面的 H1 应该只由标题字段生成）`)
    const levels = [...page.contentHtml.matchAll(/<h([1-6])\b/gi)].map((m) => Number(m[1]))
    for (let i = 1; i < levels.length; i++) {
      if (levels[i] - levels[i - 1] > 1) {
        issues.push(`标题层级跳级：H${levels[i - 1]} 后面直接是 H${levels[i]}`)
        break
      }
    }
    const textLength = page.contentHtml.replace(/<[^>]+>/g, '').length
    if (textLength > 600 && !levels.some((l) => l === 2)) issues.push('正文较长但没有 H2 小标题')
    if (issues.length) rows.push({ page: `${page.type}：${page.title}`, pageUrl: page.path, issues })
  }
  return rows
}

export function structuredReport(pages: PageRef[]) {
  const rows: AuditReport['structured'] = []
  for (const page of pages) {
    const missing: string[] = []
    if (!page.metaTitle) missing.push('页面标题（headline）')
    if (!page.metaDescription) missing.push('描述')
    if (page.type === '商品') {
      if (!page.images.length) missing.push('商品图片（结构化数据必填）')
      if (!page.keyPoints.length) missing.push('要点摘要')
    }
    if (page.type === '文章') {
      if (!page.updatedAt) missing.push('更新时间（文章结构化数据必填）')
    }
    if (!page.h1) missing.push('H1')
    if (missing.length) rows.push({ page: `${page.type}：${page.title}`, pageUrl: page.path, missing })
  }
  return rows
}

export function sitemapReport(pages: PageRef[], redirects: { fromPath: string }[]) {
  const problems: AuditReport['sitemap']['problems'] = []
  const valid = new Set(pages.map((p) => p.path))
  const redirectSources = new Set(redirects.map((r) => r.fromPath))
  for (const path of valid) {
    if (redirectSources.has(path)) problems.push({ url: path, reason: '这个地址同时是重定向的旧地址，sitemap 里不应该出现' })
  }
  const s = getSettings()
  if (/localhost|127\.0\.0\.1/.test(s.siteUrl)) problems.push({ url: s.siteUrl, reason: '站点网址还是本机地址，sitemap 里的域名上线后会全错' })
  return { total: valid.size, problems }
}

export async function imageReport(pages: PageRef[]) {
  const mediaRows = await db.all<{ url: string; mime: string; size: number; alt: string }>('SELECT url, mime, size, alt FROM media')
  const media = new Map(mediaRows.map((m) => [m.url, { mime: m.mime, size: m.size, alt: m.alt }]))
  const rows: AuditReport['images']['rows'] = []
  let total = 0
  let missingAlt = 0
  let heavy = 0
  let nonModern = 0
  for (const page of pages) {
    const embedded = [...page.contentHtml.matchAll(/<img\b[^>]*>/gi)].map((match) => {
      const tag = match[0]
      return {
        url: /src=["']([^"']+)["']/i.exec(tag)?.[1] ?? '',
        alt: /alt=["']([^"']*)["']/i.exec(tag)?.[1] ?? '',
      }
    })
    const all = [...page.images, ...embedded].filter((img) => img.url)
    for (const img of all) {
      total++
      const key = img.url.replace(/^\/uploads\//, '')
      const meta = media.get(key) ?? media.get(img.url)
      const size = meta?.size ?? 0
      const mime = meta?.mime ?? ''
      const alt = img.alt || meta?.alt || ''
      if (!alt) missingAlt++
      if (size > 300 * 1024) heavy++
      if (mime && !/webp|avif/i.test(mime)) nonModern++
      if (!alt || size > 300 * 1024 || (mime && !/webp|avif/i.test(mime))) {
        rows.push({ url: img.url, page: `${page.type}：${page.title}`, size, mime, alt })
      }
    }
  }
  return { total, missingAlt, heavy, nonModern, rows: rows.slice(0, 100), _media: media }
}

export function linkGraphReport(pages: PageRef[]) {
  const known = new Set(pages.map((p) => p.path))
  const links: AuditReport['links'] = []
  const inbound = new Map<string, number>()
  for (const page of pages) {
    const { links: rawLinks } = internalTargets(page.contentHtml)
    const seen = new Set<string>()
    for (const raw of rawLinks) {
      const target = linkTarget(raw)
      if (!target || target === page.path || !known.has(target) || seen.has(target)) continue
      seen.add(target)
      links.push({ from: page.path, to: target, anchor: raw })
      inbound.set(target, (inbound.get(target) ?? 0) + 1)
    }
  }
  const orphans = pages
    .filter((p) => !inbound.get(p.path))
    .map((p) => ({ page: `${p.type}：${p.title}`, pageUrl: p.path }))
  return { links: links.slice(0, 300), orphans }
}

/** 内容评分：满分 100，扣分项写得具体一点才能照着改 */
export function contentScores(pages: PageRef[]) {
  return pages
    .map((page) => {
      const deductions: string[] = []
      let score = 100
      const textLength = page.contentHtml.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().length
      if (!page.metaTitle) { score -= 15; deductions.push('缺 Meta 标题（-15）') }
      else if (page.metaTitle.length < 25 || page.metaTitle.length > 65) { score -= 5; deductions.push(`标题长度 ${page.metaTitle.length} 字符，建议 25–65（-5）`) }
      if (!page.metaDescription) { score -= 15; deductions.push('缺 Meta 描述（-15）') }
      else if (page.metaDescription.length < 100 || page.metaDescription.length > 175) { score -= 5; deductions.push(`描述长度 ${page.metaDescription.length} 字符，建议 100–175（-5）`) }
      if (!page.h1) { score -= 10; deductions.push('缺 H1（-10）') }
      if (textLength < 300) { score -= 15; deductions.push(`正文只有 ${textLength} 字符，建议 300 以上（-15）`) }
      else if (textLength < 800) { score -= 5; deductions.push(`正文 ${textLength} 字符，可以再充实（-5）`) }
      if (!page.keyPoints.length) { score -= 8; deductions.push('缺要点摘要（-8）') }
      if (!page.faq.length) { score -= 10; deductions.push('缺 FAQ（-10）') }
      const withAlt = page.images.filter((i) => i.alt).length
      if (page.images.length && withAlt < page.images.length) { score -= 5; deductions.push(`${page.images.length - withAlt} 张图片缺 Alt（-5）`) }
      const internalLinks = internalTargets(page.contentHtml).links.filter((l) => linkTarget(l)).length
      if (internalLinks < 2) { score -= 7; deductions.push(`正文内只有 ${internalLinks} 个站内链接，建议至少 2 个（-7）`) }
      const days = (Date.now() - new Date(page.updatedAt).getTime()) / 86400000
      if (days > 365) { score -= 5; deductions.push(`超过一年没更新（-5）`) }
      return { page: `${page.type}：${page.title}`, pageUrl: page.path, score: Math.max(0, score), deductions }
    })
    .sort((a, b) => a.score - b.score)
}

// ───────── robots 测试器 ─────────

interface Rule {
  allow: boolean
  pattern: string
}

function parseRobots(text: string) {
  const groups = new Map<string, Rule[]>()
  let current: string[] = []
  for (const rawLine of text.split('\n')) {
    const line = rawLine.replace(/#.*$/, '').trim()
    if (!line) continue
    const [rawKey, ...rest] = line.split(':')
    const key = rawKey.trim().toLowerCase()
    const value = rest.join(':').trim()
    if (key === 'user-agent') {
      current = [value.toLowerCase()]
      if (!groups.has(value.toLowerCase())) groups.set(value.toLowerCase(), [])
    } else if (key === 'allow' || key === 'disallow') {
      for (const agent of current) {
        if (!groups.has(agent)) groups.set(agent, [])
        groups.get(agent)!.push({ allow: key === 'allow', pattern: value })
      }
    }
  }
  return groups
}

/** 按 Google 的规则近似判断：取最匹配的 User-agent 组，最长规则优先，同长时 Allow 优先 */
export function robotsTest(path: string, bot: string) {
  const groups = parseRobots(robotsTxt())
  const agent = bot.trim().toLowerCase()
  const rules = groups.get(agent) ?? groups.get('*') ?? []
  const target = normalizePath(path || '/')
  let best: { rule: Rule; length: number } | null = null
  for (const rule of rules) {
    if (!rule.pattern) continue
    const pattern = rule.pattern
    const regex = new RegExp(
      `^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$')}`,
    )
    if (!regex.test(target)) continue
    const length = pattern.length
    if (!best || length > best.length || (length === best.length && rule.allow && !best.rule.allow)) {
      best = { rule, length }
    }
  }
  if (!best) return { path: target, bot: agent || '*', allowed: true, rule: '没有匹配规则，默认允许' }
  return {
    path: target,
    bot: agent || '*',
    allowed: best.rule.allow,
    rule: `${best.rule.allow ? 'Allow' : 'Disallow'}: ${best.rule.pattern}`,
  }
}

/** canonical 检查：前台 canonical 是自动生成的，这里看地址本身会不会产生重复 */
export function canonicalReport(pages: PageRef[]) {
  const rows: AuditReport['canonical'] = []
  const s = getSettings()
  if (!/^https:\/\//i.test(s.siteUrl)) {
    rows.push({ url: s.siteUrl, problem: '站点网址不是 https，正式上线应该是 https:// 开头' })
  }
  for (const page of pages) {
    if (/[A-Z]/.test(page.slug)) rows.push({ url: page.path, problem: '网址里有大写字母，容易和同名小写地址重复收录' })
    if (/[_\s]/.test(page.slug)) rows.push({ url: page.path, problem: '网址里有下划线或空格，建议改成连字符' })
  }
  const seen = new Map<string, string>()
  for (const page of pages) {
    const other = seen.get(page.path)
    if (other) rows.push({ url: page.path, problem: `这个地址同时被「${other}」和「${page.type}：${page.title}」使用` })
    else seen.set(page.path, `${page.type}：${page.title}`)
  }
  return rows
}

/** 一次跑完所有 V1 检查 */
export async function runAudit(): Promise<AuditReport> {
  const pages = await allPages()
  const known = new Set(await knownPaths())
  const mediaRows = await db.all<{ url: string; mime: string; size: number; alt: string }>('SELECT url, mime, size, alt FROM media')
  const media = new Map(mediaRows.map((m) => [m.url, { mime: m.mime, size: m.size, alt: m.alt }]))
  const redirects = await listRedirects()
  const s = getSettings()
  const warnings: string[] = []
  if (/localhost|127\.0\.0\.1/.test(s.siteUrl)) warnings.push('站点网址还是本机地址，上线前要在「设置」里改成正式域名')
  if (!s.storeDescription.trim()) warnings.push('店铺简介为空，llms.txt 和结构化数据都会显得单薄')

  const imagesResult = await imageReport(pages)
  const links = linkGraphReport(pages)
  const misses = await listMisses(1)
  const missesDetail = await listMisses(100)

  return {
    generatedAt: new Date().toISOString(),
    base: siteBase(),
    counts: {
      products: pages.filter((p) => p.type === '商品').length,
      posts: pages.filter((p) => p.type === '文章').length,
      pages: pages.filter((p) => p.type === '页面').length,
      categories: (await repo.listCategories(true)).length,
      images: imagesResult.total,
      redirects: redirects.length,
      notFound: misses.length,
    },
    warnings,
    notFound: missesDetail.map((m) => ({ path: m.path, hits: m.hits, referrer: m.referrer, lastSeen: m.lastSeen })),
    brokenLinks: brokenLinksReport(pages, known, media),
    duplicates: duplicateReport(pages),
    headings: headingReport(pages),
    structured: structuredReport(pages),
    sitemap: sitemapReport(pages, redirects),
    images: { total: imagesResult.total, missingAlt: imagesResult.missingAlt, heavy: imagesResult.heavy, nonModern: imagesResult.nonModern, rows: imagesResult.rows },
    orphans: links.orphans,
    links: links.links,
    scores: contentScores(pages),
    canonical: canonicalReport(pages),
    robots: [],
  }
}
