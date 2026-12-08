import * as db from './db'
import { getSettings } from './settings'
import { HttpError } from './http'
import { nowIso } from './lib/util'
import { siteBase } from './seo'

// Google Search Console / GA4 数据读取。
// 用「服务账号」而不是 OAuth：你不需要配置回调地址，
// 只要把服务账号的邮箱加进 Search Console 的资源和 GA4 的资源里当用户就行。
// 鉴权流程：用私钥签一个 JWT → 换 access_token（缓存到过期）→ 调 Google 接口。

interface ServiceAccount {
  client_email: string
  private_key: string
  project_id?: string
}

const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const GSC_SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly'
const GA4_SCOPE = 'https://www.googleapis.com/auth/analytics.readonly'

interface CachedToken {
  token: string
  expiresAt: number
}

const tokenCache = new Map<string, CachedToken>()

export function parseServiceAccount(raw?: string): ServiceAccount | null {
  const text = (raw ?? getSettings().googleServiceAccount).trim()
  if (!text) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new HttpError(400, '服务账号 JSON 格式不对：请把下载的 .json 文件内容整段粘贴进来')
  }
  const key = parsed as Partial<ServiceAccount>
  if (!key.client_email || !key.private_key) {
    throw new HttpError(400, '服务账号 JSON 里缺少 client_email 或 private_key')
  }
  if (!key.private_key.includes('BEGIN PRIVATE KEY')) {
    throw new HttpError(400, '私钥格式不对：private_key 必须包含 -----BEGIN PRIVATE KEY-----')
  }
  return { client_email: key.client_email, private_key: key.private_key, project_id: key.project_id }
}

const b64url = (input: Uint8Array | string) => {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** PKCS8 PEM → DER（SubtleCrypto importKey 需要的格式） */
function pemToDer(pem: string): ArrayBuffer {
  const b64 = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')
  const bin = atob(b64)
  const buf = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i)
  return buf.buffer
}

/** 用私钥对 data 做 RSA-SHA256 签名，输出 base64url（Workers 版，替代 node:crypto createSign） */
async function rsaSign(pemKey: string, data: string): Promise<string> {
  const der = pemToDer(pemKey)
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(data))
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** 用服务账号私钥签 JWT 并换 access token（同一 scope 会缓存到过期前 60 秒） */
async function accessToken(scope: string): Promise<string> {
  const cached = tokenCache.get(scope)
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token

  const account = parseServiceAccount()
  if (!account) throw new HttpError(400, '还没有配置 Google 服务账号，先去「搜索数据」页粘贴服务账号 JSON')

  const issuedAt = Math.floor(Date.now() / 1000)
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claims = b64url(JSON.stringify({
    iss: account.client_email,
    scope,
    aud: TOKEN_URL,
    exp: issuedAt + 3600,
    iat: issuedAt,
  }))
  const signature = await rsaSign(account.private_key, `${header}.${claims}`)
  const assertion = `${header}.${claims}.${signature}`

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  })
  const payload = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string; error?: string }
  if (!res.ok || !payload.access_token) {
    throw new HttpError(502, `Google 鉴权失败：${payload.error_description || payload.error || res.status}。检查服务账号是否有效、系统时间是否准确`)
  }
  tokenCache.set(scope, { token: payload.access_token, expiresAt: Date.now() + (payload.expires_in ?? 3600) * 1000 })
  return payload.access_token
}

/** GSC 资源标识：优先用设置里填的，否则用站点网址 */
export function gscProperty() {
  const s = getSettings()
  const custom = (s.gscProperty || '').trim()
  if (custom) return custom
  return `${siteBase()}/`
}

const daysAgo = (days: number) => new Date(Date.now() - days * 86400000).toISOString().slice(0, 10)

export interface GscRow {
  keys: string[]
  clicks: number
  impressions: number
  ctr: number
  position: number
}

async function gscQuery(body: Record<string, unknown>) {
  const token = await accessToken(GSC_SCOPE)
  const property = gscProperty()
  const url = `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(property)}/searchAnalytics/query`
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const payload = (await res.json().catch(() => ({}))) as { rows?: GscRow[]; error?: { message?: string } }
  if (!res.ok) {
    const hint = res.status === 403
      ? `没有这个资源的权限：去 Search Console 把 ${(() => { try { return parseServiceAccount()?.client_email ?? '' } catch { return '' } })()} 添加为「完全」用户`
      : ''
    throw new HttpError(502, `Search Console 返回 ${res.status}：${payload.error?.message || '请求失败'}${hint ? `。${hint}` : ''}`)
  }
  return payload.rows ?? []
}

/** 搜索表现总览：热门查询、热门页面、按天趋势 */
export async function searchConsoleReport(days = 28) {
  const startDate = daysAgo(days)
  const endDate = daysAgo(1)
  const range = { startDate, endDate }
  const [totals, queries, pages, byDate] = await Promise.all([
    gscQuery({ ...range, dimensions: [], rowLimit: 1 }),
    gscQuery({ ...range, dimensions: ['query'], rowLimit: 25 }),
    gscQuery({ ...range, dimensions: ['page'], rowLimit: 25 }),
    gscQuery({ ...range, dimensions: ['date'], rowLimit: 90 }),
  ])
  const summary = totals[0] ?? { clicks: 0, impressions: 0, ctr: 0, position: 0 }
  return {
    property: gscProperty(),
    range: { startDate, endDate, days },
    summary: {
      clicks: summary.clicks ?? 0,
      impressions: summary.impressions ?? 0,
      ctr: summary.ctr ?? 0,
      position: summary.position ?? 0,
    },
    queries: queries.map((r) => ({ query: r.keys[0] ?? '', ...pick(r) })),
    pages: pages.map((r) => ({ page: (r.keys[0] ?? '').replace(siteBase(), '') || '/', ...pick(r) })),
    daily: byDate.map((r) => ({ date: r.keys[0] ?? '', ...pick(r) })).sort((a, b) => a.date.localeCompare(b.date)),
  }
}

const pick = (r: GscRow) => ({
  clicks: r.clicks ?? 0,
  impressions: r.impressions ?? 0,
  ctr: r.ctr ?? 0,
  position: r.position ?? 0,
})

/** 验证服务账号能不能真的读到数据 */
export async function testSearchConsole() {
  const account = parseServiceAccount()
  if (!account) throw new HttpError(400, '还没有配置 Google 服务账号')
  const property = gscProperty()
  // 先确认这个资源在账号可见列表里，能给出比 403 更明确的原因
  const token = await accessToken(GSC_SCOPE)
  const res = await fetch('https://searchconsole.googleapis.com/webmasters/v3/sites', {
    headers: { Authorization: `Bearer ${token}` },
  })
  const payload = (await res.json().catch(() => ({}))) as { siteEntry?: { siteUrl: string; permissionLevel: string }[] }
  const sites = payload.siteEntry ?? []
  if (!res.ok) throw new HttpError(502, `读取资源列表失败（${res.status}）`)
  const match = sites.find((site) => site.siteUrl === property)
  if (!match) {
    const available = sites.map((site) => site.siteUrl).join('、') || '（这个服务账号看不到任何资源）'
    throw new HttpError(400,
      `服务账号 ${account.client_email} 看不到资源「${property}」。` +
      `请到 Search Console → 设置 → 用户和权限，把它添加为该资源的用户（建议「完全」），` +
      `或者把「GSC 资源」改成下面这些之一：${available}`)
  }
  return {
    ok: true,
    email: account.client_email,
    property,
    permission: match.permissionLevel,
    message: `连接正常：${match.siteUrl}（权限 ${match.permissionLevel}）`,
  }
}

// ───────── GA4 ─────────

export async function ga4Report(days = 28) {
  const s = getSettings()
  const propertyId = (s.ga4PropertyId || '').trim()
  if (!propertyId) throw new HttpError(400, '还没有填 GA4 数字资源 ID')
  if (!/^\d{4,20}$/.test(propertyId)) throw new HttpError(400, 'GA4 资源 ID 应该是纯数字，在 GA4 → 管理 → 资源设置里能看到')

  const token = await accessToken(GA4_SCOPE)
  const res = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      dateRanges: [{ startDate: `${days}daysAgo`, endDate: 'yesterday' }],
      dimensions: [{ name: 'date' }],
      metrics: [
        { name: 'sessions' },
        { name: 'totalUsers' },
        { name: 'screenPageViews' },
        { name: 'conversions' },
      ],
      orderBys: [{ dimension: { dimensionName: 'date' } }],
      limit: 100,
    }),
  })
  const payload = (await res.json().catch(() => ({}))) as {
    rows?: { dimensionValues: { value: string }[]; metricValues: { value: string }[] }[]
    error?: { message?: string }
  }
  if (!res.ok) {
    throw new HttpError(502, `GA4 返回 ${res.status}：${payload.error?.message || '请求失败'}。确认资源 ID 正确，且服务账号已被加入 GA4 资源的查看者`)
  }
  const rows = (payload.rows ?? []).map((row) => ({
    date: `${row.dimensionValues[0]?.value.slice(0, 4)}-${row.dimensionValues[0]?.value.slice(4, 6)}-${row.dimensionValues[0]?.value.slice(6, 8)}`,
    sessions: Number(row.metricValues[0]?.value ?? 0),
    users: Number(row.metricValues[1]?.value ?? 0),
    views: Number(row.metricValues[2]?.value ?? 0),
    conversions: Number(row.metricValues[3]?.value ?? 0),
  }))
  const total = rows.reduce(
    (acc, row) => ({
      sessions: acc.sessions + row.sessions,
      users: acc.users + row.users,
      views: acc.views + row.views,
      conversions: acc.conversions + row.conversions,
    }),
    { sessions: 0, users: 0, views: 0, conversions: 0 },
  )
  return { propertyId, days, total, daily: rows }
}

// ───────── 接口缓存 ─────────

export async function cached<T>(key: string, ttlMinutes: number, loader: () => Promise<T>): Promise<T> {
  const row = await db.get<{ payload: string; fetched_at: string }>('SELECT payload, fetched_at FROM api_cache WHERE key = ?', key)
  if (row && Date.now() - new Date(row.fetched_at).getTime() < ttlMinutes * 60_000) {
    return JSON.parse(row.payload) as T
  }
  const value = await loader()
  await db.run(
    'INSERT INTO api_cache (key, payload, fetched_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET payload = excluded.payload, fetched_at = excluded.fetched_at',
    key, JSON.stringify(value), nowIso(),
  )
  return value
}

export async function clearApiCache(): Promise<void> {
  await db.run('DELETE FROM api_cache')
}
