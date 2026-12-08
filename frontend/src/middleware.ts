import { NextResponse, type NextFetchEvent, type NextRequest } from 'next/server'

// 三件事：
// 1. 301 跳转（后台配置的旧网址 → 新网址）
// 2. /products/x.md 改写到 Markdown 路由
// 3. 上报：404、AI 爬虫、AI 引荐（后台「问题扫描」和「AI 爬虫」用）

const BACKEND = process.env.BACKEND_URL || 'http://127.0.0.1:4000'
const TTL = 5_000
const AI_REFERRERS = ['chatgpt.com', 'chat.openai.com', 'perplexity.ai', 'gemini.google.com', 'copilot.microsoft.com', 'claude.ai', 'you.com', 'poe.com']

interface Routing {
  redirects: Record<string, string>
  known: string[]
  bots: string[]
}

const STATIC_KNOWN = ['/robots.txt', '/sitemap.xml', '/llms.txt', '/llms-full.txt', '/blog/rss.xml', '/favicon.ico', '/site.webmanifest']

let cache: { at: number; data: Routing } = {
  at: 0,
  data: { redirects: {}, known: [], bots: ['GPTBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended', 'Applebot-Extended', 'CCBot', 'Bytespider', 'Amazonbot', 'meta-externalagent', 'OAI-SearchBot', 'ChatGPT-User', 'Claude-SearchBot'] },
}

async function routing(): Promise<Routing> {
  if (Date.now() - cache.at < TTL) return cache.data
  try {
    const res = await fetch(`${BACKEND}/api/public/routing`, { cache: 'no-store' })
    if (res.ok) {
      const data = (await res.json()) as Routing
      cache = { at: Date.now(), data }
      return data
    }
  } catch {
    // 后端暂时不可用：沿用上次的数据，不阻塞访问
  }
  cache = { ...cache, at: Date.now() }
  return cache.data
}

const normalize = (path: string) => (path.length > 1 ? path.replace(/\/+$/, '') : path)

/** 同一个失效地址 60 秒内只上报一次，避免刷接口 */
const reported = new Map<string, number>()
function shouldReport(key: string) {
  const now = Date.now()
  const last = reported.get(key) ?? 0
  if (now - last < 60_000) return false
  reported.set(key, now)
  if (reported.size > 500) reported.clear()
  return true
}

function report(event: NextFetchEvent, body: Record<string, string>) {
  event.waitUntil(
    fetch(`${BACKEND}/api/public/track`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => {}),
  )
}

export async function middleware(req: NextRequest, event: NextFetchEvent) {
  const { pathname } = req.nextUrl
  const data = await routing()

  // Markdown 版本：/products/sample-product.md → /md/products/sample-product
  if (pathname.endsWith('.md')) {
    const url = req.nextUrl.clone()
    url.pathname = `/md${pathname.slice(0, -3)}`
    return NextResponse.rewrite(url)
  }

  const clean = normalize(pathname)

  // 301 跳转
  const target = data.redirects[clean]
  if (target) {
    const destination = new URL(target, req.url)
    if (normalize(destination.pathname) !== clean) return NextResponse.redirect(destination, 301)
  }

  // 草稿预览（?preview=令牌）：不记 404、不记爬虫。
  // 草稿的 slug 本来就不在「已知路径」里，否则每次预览都会污染失效网址报表。
  if (req.nextUrl.searchParams.has('preview')) return NextResponse.next()

  if (req.method === 'GET') {
    const ua = req.headers.get('user-agent') ?? ''
    const referrer = req.headers.get('referer') ?? ''

    // AI 爬虫访问
    const bot = data.bots.find((name) => ua.toLowerCase().includes(name.toLowerCase()))
    if (bot) {
      report(event, { type: 'bot', path: clean, ua, referrer })
    } else {
      // 人类访客：是不是从 AI 聊天工具点进来的
      const host = referrer ? new URL(referrer).hostname : ''
      if (host && AI_REFERRERS.some((domain) => host === domain || host.endsWith(`.${domain}`))) {
        report(event, { type: 'referral', path: clean, ua, referrer })
      }
    }

    // 404：不在已知路径里、也不像静态文件
    const looksLikeFile = /\.[a-z0-9]{2,5}$/i.test(clean)
    const known = clean === '/' || data.known.includes(clean) || STATIC_KNOWN.includes(clean)
    if (!known && !looksLikeFile && shouldReport(`miss:${clean}`)) {
      report(event, { type: 'miss', path: clean, ua, referrer })
    }
  }

  return NextResponse.next()
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|uploads|admin|md|favicon.ico).*)'],
}
