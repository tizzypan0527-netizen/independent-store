import * as db from './db'
import { nowIso } from './lib/util'

const MAX_BOT_ROWS = 20000

export interface Miss {
  path: string
  hits: number
  referrer: string
  firstSeen: string
  lastSeen: string
}

export async function recordMiss(path: string, referrer: string): Promise<void> {
  const clean = path.slice(0, 500)
  if (!clean || clean === '/') return
  const now = nowIso()
  await db.run(
    `INSERT INTO not_found_log (path, hits, referrer, first_seen, last_seen) VALUES (?, 1, ?, ?, ?)
     ON CONFLICT(path) DO UPDATE SET hits = hits + 1, last_seen = ?, referrer = excluded.referrer`,
    clean, referrer.slice(0, 500), now, now, now,
  )
}

export async function listMisses(limit = 100): Promise<Miss[]> {
  const rows = await db.all<{ path: string; hits: number; referrer: string; first_seen: string; last_seen: string }>(
    'SELECT * FROM not_found_log ORDER BY hits DESC, last_seen DESC LIMIT ?', limit)
  return rows.map((r) => ({ path: r.path, hits: r.hits, referrer: r.referrer, firstSeen: r.first_seen, lastSeen: r.last_seen }))
}

export async function clearMisses(path?: string): Promise<void> {
  if (path) await db.run('DELETE FROM not_found_log WHERE path = ?', path)
  else await db.run('DELETE FROM not_found_log')
}

export async function recordBotHit(kind: 'crawler' | 'referral', bot: string, path: string, referrer: string): Promise<void> {
  await db.run('INSERT INTO bot_hits (bot, path, referrer, kind, created_at) VALUES (?, ?, ?, ?, ?)',
    bot.slice(0, 80), path.slice(0, 500), referrer.slice(0, 500), kind, nowIso())
  await db.run('DELETE FROM bot_hits WHERE id <= (SELECT MAX(id) FROM bot_hits) - ?', MAX_BOT_ROWS)
}

export async function botSummary(days = 7) {
  const since = new Date(Date.now() - days * 86400000).toISOString()
  const byBot = await db.all<{ bot: string; kind: string; n: number; last: string }>(
    `SELECT bot, kind, COUNT(*) AS n, MAX(created_at) AS last FROM bot_hits
     WHERE created_at >= ? GROUP BY bot, kind ORDER BY n DESC`, since)
  const byPath = await db.all<{ path: string; n: number }>(
    `SELECT path, COUNT(*) AS n FROM bot_hits WHERE created_at >= ? GROUP BY path ORDER BY n DESC LIMIT 20`, since)
  const referrers = await db.all<{ referrer: string; n: number }>(
    `SELECT referrer, COUNT(*) AS n FROM bot_hits WHERE kind = 'referral' AND referrer != ''
     AND created_at >= ? GROUP BY referrer ORDER BY n DESC LIMIT 20`, since)
  const total = (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM bot_hits WHERE created_at >= ?', since))?.n ?? 0
  const recent = await db.all<{ id: number; bot: string; path: string; kind: string; created_at: string }>(
    'SELECT id, bot, path, kind, created_at FROM bot_hits ORDER BY id DESC LIMIT 40')
  return { days, total, byBot, byPath, referrers, recent }
}

export interface BotHit {
  id: number
  bot: string
  path: string
  referrer: string
  kind: string
  createdAt: string
}

export async function listBotHits(opts: { kind?: string; bot?: string; days?: number; limit?: number; offset?: number }) {
  const where: string[] = []
  const params: db.Param[] = []
  if (opts.kind === 'crawler' || opts.kind === 'referral') { where.push('kind = ?'); params.push(opts.kind) }
  if (opts.bot) { where.push('bot = ?'); params.push(opts.bot) }
  if (opts.days) {
    where.push('created_at >= ?')
    params.push(new Date(Date.now() - opts.days * 86400000).toISOString())
  }
  const sql = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const total = (await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM bot_hits ${sql}`, ...params))?.n ?? 0
  const rows = await db.all<{ id: number; bot: string; path: string; referrer: string; kind: string; created_at: string }>(
    `SELECT id, bot, path, referrer, kind, created_at FROM bot_hits ${sql} ORDER BY id DESC LIMIT ? OFFSET ?`,
    ...params, Math.min(opts.limit ?? 100, 500), opts.offset ?? 0)
  return {
    total,
    items: rows.map<BotHit>((r) => ({
      id: r.id, bot: r.bot, path: r.path, referrer: r.referrer, kind: r.kind, createdAt: r.created_at,
    })),
  }
}

export async function botDaily(days = 14) {
  const since = new Date(Date.now() - (days - 1) * 86400000)
  since.setHours(0, 0, 0, 0)
  const rows = await db.all<{ day: string; kind: string; n: number }>(
    `SELECT substr(created_at, 1, 10) AS day, kind, COUNT(*) AS n FROM bot_hits
     WHERE created_at >= ? GROUP BY day, kind`, since.toISOString())
  const map = new Map(rows.map((r) => [`${r.day}:${r.kind}`, r.n]))
  const out: { day: string; crawler: number; referral: number }[] = []
  for (let i = 0; i < days; i++) {
    const d = new Date(since.getTime() + i * 86400000).toISOString().slice(0, 10)
    out.push({ day: d, crawler: map.get(`${d}:crawler`) ?? 0, referral: map.get(`${d}:referral`) ?? 0 })
  }
  return out
}

export async function clearBotHits(): Promise<void> {
  await db.run('DELETE FROM bot_hits')
}

const VITALS_MAX_ROWS = 50000
const METRIC_KEYS = ['LCP', 'CLS', 'INP', 'FCP', 'TTFB'] as const
export type VitalMetric = (typeof METRIC_KEYS)[number]

export function vitalRating(metric: string, value: number): 'good' | 'needs-improvement' | 'poor' {
  if (metric === 'CLS') return value <= 0.1 ? 'good' : value <= 0.25 ? 'needs-improvement' : 'poor'
  if (metric === 'INP') return value <= 200 ? 'good' : value <= 500 ? 'needs-improvement' : 'poor'
  if (metric === 'LCP') return value <= 2500 ? 'good' : value <= 4000 ? 'needs-improvement' : 'poor'
  if (metric === 'FCP') return value <= 1800 ? 'good' : value <= 3000 ? 'needs-improvement' : 'poor'
  return value <= 800 ? 'good' : value <= 1800 ? 'needs-improvement' : 'poor'
}

export async function recordVital(path: string, metric: string, value: number, device: string): Promise<void> {
  await db.run('INSERT INTO web_vitals (path, metric, value, rating, device, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    path.slice(0, 300), metric, value, vitalRating(metric, value),
    device === 'mobile' ? 'mobile' : 'desktop', nowIso())
  await db.run('DELETE FROM web_vitals WHERE id <= (SELECT MAX(id) FROM web_vitals) - ?', VITALS_MAX_ROWS)
}

const percentile = (sorted: number[], p: number) => {
  if (!sorted.length) return 0
  if (sorted.length === 1) return sorted[0]
  const index = (p / 100) * (sorted.length - 1)
  const lower = Math.floor(index)
  const upper = Math.ceil(index)
  if (lower === upper) return sorted[lower]
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (index - lower)
}

export async function vitalsReport(days = 28) {
  const since = new Date(Date.now() - days * 86400000).toISOString()
  const rows = await db.all<{ path: string; metric: string; value: number; device: string }>(
    'SELECT path, metric, value, device FROM web_vitals WHERE created_at >= ?', since)

  const sortedOf = (metric: string, device?: string) =>
    rows.filter((r) => r.metric === metric && (!device || r.device === device)).map((r) => r.value).sort((a, b) => a - b)

  const overall = METRIC_KEYS.map((metric) => {
    const values = sortedOf(metric)
    const p75 = percentile(values, 75)
    return {
      metric, samples: values.length, p75, median: percentile(values, 50),
      goodRate: values.length ? Math.round((values.filter((v) => vitalRating(metric, v) === 'good').length / values.length) * 100) : 0,
      rating: values.length ? vitalRating(metric, p75) : 'unknown',
    }
  })

  const byDevice = ['mobile', 'desktop'].map((device) => ({
    device, samples: rows.filter((r) => r.device === device).length,
    lcp: percentile(sortedOf('LCP', device), 75),
    inp: percentile(sortedOf('INP', device), 75),
    cls: percentile(sortedOf('CLS', device), 75),
  }))

  const paths = new Map<string, number[]>()
  for (const r of rows) {
    if (r.metric !== 'LCP') continue
    const list = paths.get(r.path) ?? []
    list.push(r.value)
    paths.set(r.path, list)
  }
  const pages = [...paths.entries()]
    .map(([path, values]) => {
      const sorted = values.sort((a, b) => a - b)
      const p75 = percentile(sorted, 75)
      return { path, samples: sorted.length, p75, rating: vitalRating('LCP', p75) }
    })
    .sort((a, b) => b.p75 - a.p75).slice(0, 30)

  return { days, total: rows.length, overall, byDevice, pages }
}

export async function clearVitals(): Promise<void> {
  await db.run('DELETE FROM web_vitals')
}
