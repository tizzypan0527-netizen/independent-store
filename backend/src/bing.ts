import { getSettings } from './settings'
import { HttpError } from './http'
import { siteBase } from './seo'

// Bing Webmaster Tools 接口。
// 用 API Key 鉴权（Bing 后台 → 设置 → API 访问 → 生成），不需要 OAuth。
// 文档：https://learn.microsoft.com/bingwebmaster/

const API = 'https://ssl.bing.com/webmaster/api.svc/json'

const apiKey = () => (getSettings().bingApiKey || '').trim()
const siteUrl = () => `${siteBase()}/`

async function call<T>(path: string): Promise<T> {
  const key = apiKey()
  if (!key) throw new HttpError(400, '还没有填 Bing API Key（Bing 后台 → 设置 → API 访问）')
  const url = `${API}${path}${path.includes('?') ? '&' : '?'}apikey=${encodeURIComponent(key)}`
  const res = await fetch(url, { headers: { Accept: 'application/json' } })
  const text = await res.text()
  let payload: unknown = null
  try {
    payload = text ? JSON.parse(text) : null
  } catch {
    payload = text
  }
  if (!res.ok) {
    const message = (payload as { Message?: string; message?: string })?.Message
      || (payload as { Message?: string; message?: string })?.message
      || text.slice(0, 200)
    const hint = res.status === 401 || res.status === 403 ? '。API Key 无效，或者这个 Key 没有该站点的权限' : ''
    throw new HttpError(502, `Bing 返回 ${res.status}：${message}${hint}`)
  }
  // Bing 的 JSON 服务会把结果包在 d 里
  return ((payload as { d?: T })?.d ?? payload) as T
}

/** 提交 sitemap，让 Bing 尽快收录 */
export async function submitSitemap() {
  const target = siteUrl()
  const feed = `${siteBase()}/sitemap.xml`
  await call(`/SubmitFeed?siteUrl=${encodeURIComponent(target)}&feedUrl=${encodeURIComponent(feed)}`)
  return { ok: true, siteUrl: target, feedUrl: feed, message: `已提交 sitemap：${feed}` }
}

interface BingQueryStat {
  Query?: string
  Clicks?: number
  Impressions?: number
  AvgClickPosition?: number
  AvgImpressionPosition?: number
}

interface BingPageStat {
  Url?: string
  Clicks?: number
  Impressions?: number
  AvgClickPosition?: number
}

/** 搜索表现：热门查询 + 热门页面 */
export async function bingStats() {
  const target = siteUrl()
  const [queries, pages] = await Promise.all([
    call<BingQueryStat[] | null>(`/GetQueryStats?siteUrl=${encodeURIComponent(target)}`).catch(() => null),
    call<BingPageStat[] | null>(`/GetPageStats?siteUrl=${encodeURIComponent(target)}`).catch(() => null),
  ])
  const base = siteBase()
  return {
    siteUrl: target,
    queries: (queries ?? []).slice(0, 50).map((row) => ({
      query: row.Query ?? '',
      clicks: row.Clicks ?? 0,
      impressions: row.Impressions ?? 0,
      position: row.AvgImpressionPosition ?? row.AvgClickPosition ?? 0,
    })).filter((row) => row.query),
    pages: (pages ?? []).slice(0, 50).map((row) => ({
      page: (row.Url ?? '').replace(base, '') || '/',
      clicks: row.Clicks ?? 0,
      impressions: row.Impressions ?? 0,
      position: row.AvgClickPosition ?? 0,
    })).filter((row) => row.page !== '/'),
  }
}

/** 验证 Key 是否可用：列出账号下能看到的站点 */
export async function testBing() {
  const sites = await call<{ Url?: string }[] | null>('/GetUserSites')
  const list = (sites ?? []).map((site) => site.Url ?? '').filter(Boolean)
  const target = siteUrl()
  const match = list.find((url) => url.replace(/\/+$/, '') === target.replace(/\/+$/, ''))
  if (!match) {
    throw new HttpError(400,
      `这个 API Key 看不到站点「${target}」。可用的站点：${list.join('、') || '（无）'}。` +
      '去 Bing Webmaster Tools 添加并验证你的域名，再重新生成 Key。')
  }
  return { ok: true, siteUrl: match, message: `连接正常：${match}` }
}
