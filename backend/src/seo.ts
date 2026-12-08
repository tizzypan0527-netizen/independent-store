import * as repo from './repo'
import { getSettings } from './settings'
import { listRedirects } from './redirects'
import { HttpError } from './http'

// SEO / GEO 内容生成：sitemap、robots.txt、llms.txt、Markdown 版本、健康检查、IndexNow
// 这些输出都由数据库里的真实内容生成，后台发布或修改后立即生效

/** 常见 AI 爬虫：分「搜索类」（被引用机会大）和「训练类」 */
export const AI_BOTS = [
  { name: 'GPTBot', label: 'OpenAI 训练爬虫', weight: 1 },
  { name: 'OAI-SearchBot', label: 'OpenAI 搜索爬虫', weight: 3 },
  { name: 'ChatGPT-User', label: 'ChatGPT 用户访问', weight: 3 },
  { name: 'ClaudeBot', label: 'Anthropic 爬虫', weight: 2 },
  { name: 'Claude-SearchBot', label: 'Anthropic 搜索爬虫', weight: 3 },
  { name: 'PerplexityBot', label: 'Perplexity 搜索爬虫', weight: 3 },
  { name: 'Google-Extended', label: 'Gemini 训练（Google）', weight: 2 },
  { name: 'Applebot-Extended', label: 'Apple 智能训练', weight: 1 },
  { name: 'CCBot', label: 'Common Crawl 数据集', weight: 1 },
  { name: 'Bytespider', label: '字节跳动爬虫', weight: 1 },
  { name: 'Amazonbot', label: 'Amazon 爬虫', weight: 1 },
  { name: 'meta-externalagent', label: 'Meta 爬虫', weight: 1 },
] as const

export type CrawlerPolicy = Record<string, 'allow' | 'block'>

export function siteBase() {
  const s = getSettings()
  return (s.siteUrl || 'http://localhost:3000').replace(/\/+$/, '')
}

/** 读 AI 爬虫策略；没配置时默认全部允许（做 GEO 的店铺通常希望被抓取） */
export function crawlerPolicy(): CrawlerPolicy {
  const raw = getSettings().aiCrawlerPolicy
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const out: CrawlerPolicy = {}
    for (const [bot, value] of Object.entries(parsed)) {
      if (value === 'allow' || value === 'block') out[bot] = value
    }
    return out
  } catch {
    return {}
  }
}

interface Entry {
  loc: string
  lastmod: string
  changefreq: 'daily' | 'weekly' | 'monthly'
  priority: number
}

function xmlEscape(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** sitemap 里包含的网址：首页、商品列表、分类、商品、页面、博客 */
export async function sitemapEntries(): Promise<Entry[]> {
  const base = siteBase()
  const entries: Entry[] = [{ loc: `${base}/`, lastmod: '', changefreq: 'daily', priority: 1 }]
  entries.push({ loc: `${base}/products`, lastmod: '', changefreq: 'daily', priority: 0.8 })

  for (const c of await repo.listCategories(true)) {
    entries.push({ loc: `${base}/collections/${encodeURIComponent(c.slug)}`, lastmod: c.updatedAt ?? '', changefreq: 'weekly', priority: 0.7 })
  }
  const products = (await repo.listProducts({ status: 'active', limit: 1000, offset: 0 })).items
  for (const p of products) {
    entries.push({ loc: `${base}/products/${encodeURIComponent(p.slug)}`, lastmod: p.updatedAt, changefreq: 'weekly', priority: 0.9 })
  }
  const posts = (await repo.listPosts({ onlyActive: true, limit: 1000, offset: 0 })).items
  if (posts.length) entries.push({ loc: `${base}/blog`, lastmod: posts[0].updatedAt ?? '', changefreq: 'weekly', priority: 0.6 })
  for (const p of posts) {
    entries.push({ loc: `${base}/blog/${encodeURIComponent(p.slug)}`, lastmod: p.updatedAt, changefreq: 'monthly', priority: 0.6 })
  }
  for (const pg of await repo.listPages(true)) {
    entries.push({ loc: `${base}/pages/${encodeURIComponent(pg.slug)}`, lastmod: pg.updatedAt ?? '', changefreq: 'monthly', priority: 0.5 })
  }
  return entries
}

export async function sitemapXml(): Promise<string> {
  const items = (await sitemapEntries()).map((e) =>
    [
      '  <url>',
      `    <loc>${xmlEscape(e.loc)}</loc>`,
      e.lastmod ? `    <lastmod>${new Date(e.lastmod).toISOString()}</lastmod>` : '',
      `    <changefreq>${e.changefreq}</changefreq>`,
      `    <priority>${e.priority.toFixed(1)}</priority>`,
      '  </url>',
    ].filter(Boolean).join('\n'),
  )
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${items.join('\n')}\n</urlset>\n`
}

export function robotsTxt() {
  const s = getSettings()
  const base = siteBase()
  const policy = crawlerPolicy()
  // 后台、接口、购物车这些目录对每个爬虫分组都要重复一遍：
  // robots 的规则是按分组生效的，只有 "*" 里写 Disallow 不会约束具体爬虫
  const commonRules = ['Allow: /', 'Disallow: /admin', 'Disallow: /api/', 'Disallow: /cart']
  const lines: string[] = ['# 由后台自动生成：SEO → robots.txt', 'User-agent: *', ...commonRules]
  if (s.robotsCustom.trim()) {
    lines.push('# 自定义规则（后台 → SEO → robots.txt）')
    lines.push(...s.robotsCustom.trim().split('\n').map((line) => line.trim()).filter(Boolean))
  }
  lines.push('', '# AI 爬虫')
  for (const bot of AI_BOTS) {
    const decision = policy[bot.name] ?? 'allow'
    lines.push(`User-agent: ${bot.name}`)
    lines.push(decision === 'block' ? 'Disallow: /' : commonRules[0])
    if (decision !== 'block') lines.push(...commonRules.slice(1))
    lines.push('')
  }
  lines.push(`Sitemap: ${base}/sitemap.xml`)
  return lines.join('\n') + '\n'
}

// ───────── HTML → Markdown（给 AI 读取的纯文本版本） ─────────

function decodeEntities(text: string) {
  return text
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
}

function absolute(url: string, base: string) {
  if (!url) return url
  if (/^(https?:)?\/\//.test(url) || url.startsWith('mailto:')) return url
  return `${base}${url.startsWith('/') ? '' : '/'}${url}`
}

export function htmlToMarkdown(html: string, base = siteBase()): string {
  if (!html) return ''
  let text = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<figure[\s\S]*?<\/figure>/gi, (m) => m)
    .replace(/<img[^>]*>/gi, (tag) => {
      const src = /src="([^"]*)"/i.exec(tag)?.[1] ?? ''
      const alt = /alt="([^"]*)"/i.exec(tag)?.[1] ?? ''
      return src ? `![${alt}](${absolute(src, base)})` : ''
    })
    .replace(/<a [^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, label: string) => `[${label}](${absolute(href, base)})`)
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, level: string, inner: string) => `\n\n${'#'.repeat(Number(level))} ${inner}\n\n`)
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_m, inner: string) => `\n- ${inner}`)
    .replace(/<\/(ul|ol)>/gi, '\n')
    .replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, '**$2**')
    .replace(/<(em|i)[^>]*>([\s\S]*?)<\/\1>/gi, '*$2*')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|blockquote|h[1-6]|tr)>/gi, '\n\n')
    .replace(/<td[^>]*>/gi, ' | ')
    .replace(/<[^>]+>/g, '')
  text = decodeEntities(text)
  return text
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function frontMatter(items: [string, string][]) {
  return items.map(([k, v]) => `- ${k}: ${v}`).join('\n')
}

function faqMarkdown(faq: { question: string; answer: string }[]) {
  if (!faq.length) return ''
  return `\n## FAQ\n\n${faq.map((f) => `### ${f.question}\n\n${f.answer}`).join('\n\n')}\n`
}

function pointsMarkdown(points: string[]) {
  if (!points.length) return ''
  return `\n## Key points\n\n${points.map((p) => `- ${p}`).join('\n')}\n`
}

/** 单页 Markdown 版本（商品 / 页面 / 文章 / 分类） */
export async function markdownFor(type: string, slug: string): Promise<{ title: string; body: string } | null> {
  const base = siteBase()
  if (type === 'products') {
    const p = await repo.getProduct('slug', slug)
    if (!p || p.status !== 'active') return null
    const price = p.hidePrice ? 'Price on request' : `${p.price} ${getSettings().currency}`
    const variantLines = p.variants.length
      ? `\n## Options\n\n${p.variants
          .map((v) => {
            const vPrice = p.hidePrice ? 'Price on request' : `${v.price ?? p.price} ${getSettings().currency}`
            return `- ${v.title}: ${vPrice} (${v.stock > 0 ? `${v.stock} in stock` : 'out of stock'})`
          })
          .join('\n')}\n`
      : ''
    const body = [
      `# ${p.h1 || p.name}`,
      '',
      p.shortDescription || '',
      '',
      frontMatter([
        ['URL', `${base}/products/${p.slug}`],
        ['Price', price],
        ['SKU', p.sku || '-'],
        ['Updated', p.updatedAt],
        ...(p.category ? ([['Category', p.category.name]] as [string, string][]) : []),
      ]),
      variantLines,
      pointsMarkdown(p.keyPoints),
      `\n## Description\n\n${htmlToMarkdown(p.contentHtml, base)}`,
      faqMarkdown(p.faq),
    ].join('\n')
    return { title: p.metaTitle || p.name, body }
  }
  if (type === 'pages') {
    const pg = await repo.getPage('slug', slug)
    if (!pg || pg.status !== 'active') return null
    return {
      title: pg.metaTitle || pg.title,
      body: [
        `# ${pg.h1 || pg.title}`,
        '',
        frontMatter([['URL', `${base}/pages/${pg.slug}`], ['Updated', pg.updatedAt]]),
        pointsMarkdown(pg.keyPoints),
        `\n${htmlToMarkdown(pg.contentHtml, base)}`,
        faqMarkdown(pg.faq),
      ].join('\n'),
    }
  }
  if (type === 'blog') {
    const post = await repo.getPost('slug', slug)
    if (!post || post.status !== 'active') return null
    return {
      title: post.metaTitle || post.title,
      body: [
        `# ${post.h1 || post.title}`,
        '',
        post.excerpt || '',
        '',
        frontMatter([
          ['URL', `${base}/blog/${post.slug}`],
          ['Author', post.author || '-'],
          ['Published', post.publishedAt || post.createdAt],
          ['Updated', post.updatedAt],
        ]),
        pointsMarkdown(post.keyPoints),
        `\n## Article\n\n${htmlToMarkdown(post.contentHtml, base)}`,
        faqMarkdown(post.faq),
      ].join('\n'),
    }
  }
  if (type === 'collections') {
    const cat = await repo.getCategory('slug', slug)
    if (!cat) return null
    const products = (await repo.listProducts({ status: 'active', categorySlug: slug, limit: 200, offset: 0 })).items
    return {
      title: cat.metaTitle || cat.name,
      body: [
        `# ${cat.h1 || cat.name}`,
        '',
        cat.description || '',
        '',
        frontMatter([['URL', `${base}/collections/${cat.slug}`], ['Products', String(products.length)]]),
        '\n## Products\n',
        products.map((p) => `- [${p.name}](${base}/products/${p.slug})${p.shortDescription ? ` — ${p.shortDescription}` : ''}`).join('\n'),
      ].join('\n'),
    }
  }
  return null
}

/** llms.txt：给 AI 的站点索引 */
export async function llmsTxt(): Promise<string> {
  const s = getSettings()
  const base = siteBase()
  const products = (await repo.listProducts({ status: 'active', limit: 1000, offset: 0 })).items
  const categories = await repo.listCategories(true)
  const posts = (await repo.listPosts({ onlyActive: true, limit: 1000, offset: 0 })).items
  const pages = await repo.listPages(true)
  const intro = s.llmsIntro.trim() || s.storeDescription || s.storeTagline

  const section = (title: string, items: string[]) => (items.length ? `\n## ${title}\n\n${items.join('\n')}\n` : '')
  return [
    `# ${s.storeName}`,
    '',
    `> ${intro}`,
    '',
    `- Website: ${base}/`,
    ...(s.contactEmail ? [`- Contact: ${s.contactEmail}`] : []),
    '',
    section('Products', products.map((p) => {
      const price = p.hidePrice ? 'price on request' : `${p.price} ${s.currency}`
      const desc = p.shortDescription ? `: ${p.shortDescription}` : ''
      return `- [${p.name}](${base}/products/${p.slug}) — ${price}${desc}`
    })),
    section('Collections', categories.map((c) => `- [${c.name}](${base}/collections/${c.slug})${c.description ? `: ${c.description}` : ''}`)),
    section('Pages', pages.map((pg) => `- [${pg.title}](${base}/pages/${pg.slug})`)),
    section('Blog', posts.map((p) => `- [${p.title}](${base}/blog/${p.slug})${p.excerpt ? `: ${p.excerpt}` : ''}`)),
    '',
    '## Optional',
    '',
    `- [Full content](${base}/llms-full.txt): every page below in Markdown`,
    `- [Sitemap](${base}/sitemap.xml)`,
  ].join('\n')
}

/** llms-full.txt：全站正文的 Markdown 合集 */
export async function llmsFullTxt(): Promise<string> {
  const s = getSettings()
  const base = siteBase()
  const chunks: string[] = [`# ${s.storeName} — full content`, '', `> ${s.llmsIntro || s.storeDescription}`, '']
  const products = (await repo.listProducts({ status: 'active', limit: 1000, offset: 0 })).items
  for (const p of products) {
    const md = await markdownFor('products', p.slug)
    if (md) chunks.push('---', '', md.body, '')
  }
  for (const post of (await repo.listPosts({ onlyActive: true, limit: 1000, offset: 0 })).items) {
    const md = await markdownFor('blog', post.slug)
    if (md) chunks.push('---', '', md.body, '')
  }
  for (const pg of await repo.listPages(true)) {
    const md = await markdownFor('pages', pg.slug)
    if (md) chunks.push('---', '', md.body, '')
  }
  return chunks.join('\n').replace(/\n{4,}/g, '\n\n\n')
}

// ───────── SEO / GEO 健康检查 ─────────

export type IssueLevel = 'error' | 'warn' | 'tip'
export interface SeoIssue {
  level: IssueLevel
  area: 'SEO' | 'GEO' | '链接'
  title: string
  problem: string
  fix: string
  url: string
}

function plainLength(html: string) {
  return htmlToMarkdown(html).replace(/\s+/g, ' ').trim().length
}

export async function healthReport() {
  const base = siteBase()
  const s = getSettings()
  const issues: SeoIssue[] = []
  const products = (await repo.listProducts({ status: 'active', limit: 1000, offset: 0 })).items
  const posts = (await repo.listPosts({ onlyActive: true, limit: 1000, offset: 0 })).items
  const pages = await repo.listPages(true)
  const categories = await repo.listCategories(true)

  const push = (issue: SeoIssue) => issues.push(issue)

  const checkItem = (
    kind: '商品' | '文章' | '页面',
    item: { name?: string; title?: string; slug: string; metaTitle?: string; metaDescription?: string; contentHtml: string; keyPoints?: string[]; faq?: unknown[]; updatedAt?: string },
    url: string,
  ) => {
    const name = item.name || item.title || item.slug
    if (!item.metaTitle) push({ level: 'warn', area: 'SEO', title: `${kind}「${name}」缺 Meta 标题`, problem: '搜索引擎会用商品名代替，但不一定符合搜索意图。', fix: '在编辑页填写 Title，40～60 字符最佳。', url })
    if (!item.metaDescription) push({ level: 'warn', area: 'SEO', title: `${kind}「${name}」缺 Meta 描述`, problem: '搜索结果里会随机截取正文，点击率通常更低。', fix: '填写 120～160 字符的描述，写清卖点和人群。', url })
    else if (item.metaDescription.length < 50 || item.metaDescription.length > 175) push({ level: 'tip', area: 'SEO', title: `${kind}「${name}」Meta 描述长度不理想`, problem: `当前 ${item.metaDescription.length} 字符，建议 120～160。`, fix: '补充或精简描述。', url })
    const len = plainLength(item.contentHtml)
    if (len < 300) push({ level: 'warn', area: 'GEO', title: `${kind}「${name}」正文过短`, problem: `正文约 ${len} 字，AI 和搜索引擎都难以判断页面主题。`, fix: '补充规格、使用场景、材质、售后等段落，300 字以上更稳。', url })
    if (!(item.keyPoints ?? []).length) push({ level: 'tip', area: 'GEO', title: `${kind}「${name}」缺要点摘要`, problem: '要点摘要让 AI 更容易直接引用关键事实。', fix: '在编辑页填 3～5 条要点。', url })
    if (!(item.faq ?? []).length) push({ level: 'tip', area: 'GEO', title: `${kind}「${name}」缺 FAQ`, problem: '问答形式的内容被 AI 引用的概率更高。', fix: '补 2～5 个买家常问的问题。', url })
    if (item.updatedAt) {
      const days = (Date.now() - new Date(item.updatedAt).getTime()) / 86400000
      if (days > 180) push({ level: 'tip', area: 'SEO', title: `${kind}「${name}」超过半年没更新`, problem: `最后更新在 ${Math.round(days)} 天前。`, fix: '更新价格、库存或内容细节，然后重新推送 IndexNow。', url })
    }
  }

  for (const p of products) checkItem('商品', p, `${base}/products/${p.slug}`)
  for (const p of posts) checkItem('文章', p, `${base}/blog/${p.slug}`)
  for (const p of pages) checkItem('页面', p, `${base}/pages/${p.slug}`)

  // 分类只有短描述，单独检查
  for (const c of categories) {
    if (!c.metaTitle) push({ level: 'tip', area: 'SEO', title: `分类「${c.name}」缺 Meta 标题`, problem: '分类页是重要的落地页。', fix: '在分类编辑里填 Title 和描述。', url: `${base}/collections/${c.slug}` })
  }

  // 图片 Alt
  const noAlt = products.filter((p) => p.images.some((img: { alt: string }) => !img.alt)).length
  if (noAlt) push({ level: 'warn', area: 'SEO', title: `${noAlt} 个商品的图片缺 Alt 文字`, problem: 'Alt 影响图片搜索流量和无障碍体验。', fix: '后台 → 商品 → 图片里补 Alt。', url: `${base}/admin/products` })

  // 重定向：循环与断链
  const redirects = await listRedirects()
  const fromSet = new Set(redirects.map((r) => r.fromPath))
  const known = new Set([
    '/', '/products', '/blog', '/cart',
    ...products.map((p) => `/products/${p.slug}`),
    ...posts.map((p) => `/blog/${p.slug}`),
    ...pages.map((p) => `/pages/${p.slug}`),
    ...categories.map((c) => `/collections/${c.slug}`),
  ])
  for (const r of redirects) {
    if (fromSet.has(r.toPath)) push({ level: 'warn', area: '链接', title: `重定向「${r.fromPath}」指向另一个重定向`, problem: '多级跳转会损失权重，也拖慢访问。', fix: `直接指向最终地址 ${r.toPath} 的终点。`, url: `${base}/admin/seo#redirects` })
    const targetPath = r.toPath.replace(base, '')
    if (r.toPath.startsWith('/') && !known.has(targetPath)) push({ level: 'warn', area: '链接', title: `重定向「${r.fromPath}」的目标可能不存在`, problem: `目标 ${r.toPath} 不在当前已发布内容里。`, fix: '确认目标网址正确，或先发布目标页面。', url: `${base}/admin/seo#redirects` })
  }

  // 汇总
  const checks = [
    { ok: products.length > 0, label: '至少有一个已上架商品', kind: 'SEO' as const },
    { ok: products.every((p) => !!p.metaTitle && !!p.metaDescription), label: '商品都有 Meta 标题和描述', kind: 'SEO' as const },
    { ok: products.every((p) => !p.images.some((i: { alt: string }) => !i.alt)), label: '商品图片都有 Alt', kind: 'SEO' as const },
    { ok: products.every((p) => plainLength(p.contentHtml) >= 300), label: '商品正文都够长（300 字以上）', kind: 'GEO' as const },
    { ok: products.every((p) => p.faq.length > 0), label: '商品都有 FAQ', kind: 'GEO' as const },
    { ok: products.every((p) => p.keyPoints.length > 0), label: '商品都有要点摘要', kind: 'GEO' as const },
    { ok: !!s.storeDescription && s.storeDescription.length > 20, label: '店铺简介足够完整（llms.txt 用）', kind: 'GEO' as const },
    { ok: !redirects.some((r) => fromSet.has(r.toPath)), label: '重定向没有多级跳转', kind: 'SEO' as const },
  ]

  const counts = {
    errors: issues.filter((i) => i.level === 'error').length,
    warns: issues.filter((i) => i.level === 'warn').length,
    tips: issues.filter((i) => i.level === 'tip').length,
    products: products.length,
    posts: posts.length,
    pages: pages.length,
    redirects: redirects.length,
  }
  const passed = checks.filter((c) => c.ok).length
  return {
    score: Math.round((passed / checks.length) * 100),
    checks,
    issues: issues.slice(0, 200),
    counts,
    generatedAt: new Date().toISOString(),
  }
}

// ───────── IndexNow ─────────

export function indexNowKey() {
  const s = getSettings()
  if (s.indexNowKey) return s.indexNowKey
  return ''
}

export async function indexNowPush(urls: string[]) {
  const s = getSettings()
  if (!s.indexNowEnabled) throw new HttpError(400, '请先在后台打开 IndexNow 推送')
  if (!s.indexNowKey) throw new HttpError(400, '请先点击「生成 Key」')
  const base = siteBase()
  const host = new URL(base).host
  const list = urls.length ? urls : (await sitemapEntries()).map((e) => e.loc)
  if (!list.length) throw new HttpError(400, '没有可推送的网址')
  const body = {
    host,
    key: s.indexNowKey,
    keyLocation: `${base}/api/public/indexnow-key.txt`,
    urlList: list.slice(0, 10000),
  }
  try {
    const res = await fetch('https://api.indexnow.org/indexnow', {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    })
    return { ok: res.ok, status: res.status, submitted: body.urlList.length, host, message: res.ok ? '已提交给 IndexNow（Bing、Yandex 等会读取）' : `IndexNow 返回 ${res.status}` }
  } catch (error) {
    return { ok: false, status: 0, submitted: body.urlList.length, host, message: `推送失败：${error instanceof Error ? error.message : '网络错误'}` }
  }
}
