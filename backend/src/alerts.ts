import * as db from './db'
import { nowIso } from './lib/util'
import { getSettings } from './settings'
import { sendMail } from './mailer'
import { botSummary, listMisses, vitalsReport } from './monitor'
import { healthReport } from './seo'

// 站点告警与周报。
// 发信走 Resend 的 HTTP 接口（不需要装任何依赖）：https://resend.com
// 没填 Key 时不发信，只在后台「告警与周报」里留一条记录，方便你看到都发生了什么。

export interface AlertEntry {
  id: number
  kind: string
  subject: string
  body: string
  status: string
  createdAt: string
}

/** 24 小时内同一路径不重复提醒 */
const DEDUPE_MS = 24 * 60 * 60 * 1000
/** 周报最短间隔：6 天（避免重启后反复发） */
const REPORT_INTERVAL_MS = 6 * 24 * 60 * 60 * 1000

async function logAlert(kind: string, subject: string, body: string, status: string): Promise<void> {
  await db.run('INSERT INTO alert_log (kind, subject, body, status, created_at) VALUES (?, ?, ?, ?, ?)',
    kind, subject.slice(0, 300), body.slice(0, 20000), status, nowIso())
  // 只留最近 200 条
  await db.run('DELETE FROM alert_log WHERE id <= (SELECT MAX(id) FROM alert_log) - 200')
}

export async function listAlerts(limit = 50): Promise<AlertEntry[]> {
  const rows = await db.all<{ id: number; kind: string; subject: string; body: string; status: string; created_at: string }>(
    'SELECT * FROM alert_log ORDER BY id DESC LIMIT ?', Math.min(limit, 200),
  )
  return rows.map((r) => ({ id: r.id, kind: r.kind, subject: r.subject, body: r.body, status: r.status, createdAt: r.created_at }))
}

export async function clearAlerts(): Promise<void> {
  await db.run('DELETE FROM alert_log')
}

async function lastAlertAgo(kind: string, subject?: string): Promise<number> {
  const row = subject
    ? await db.get<{ created_at: string }>(
      'SELECT created_at FROM alert_log WHERE kind = ? AND subject = ? ORDER BY id DESC LIMIT 1', kind, subject)
    : await db.get<{ created_at: string }>(
      'SELECT created_at FROM alert_log WHERE kind = ? ORDER BY id DESC LIMIT 1', kind)
  if (!row) return Infinity
  return Date.now() - new Date(row.created_at).getTime()
}

/** 用统一的发信模块发给告警邮箱 */
async function deliver(subject: string, body: string): Promise<{ status: string; message: string }> {
  const s = getSettings()
  if (!s.alertTo) {
    return { status: 'skipped', message: '没有设置告警收件邮箱，已只记录在后台' }
  }
  const result = await sendMail({ to: s.alertTo, subject, text: body, template: 'alert' })
  return { status: result.status, message: result.message }
}

/**
 * 检查失效网址告警。
 * 规则：同一个路径累计命中达到阈值，且最近一次访问在 24 小时内。
 * 同一路径 24 小时内只提醒一次，避免刷屏。
 */
export async function checkNotFoundAlert() {
  const s = getSettings()
  if (!s.alertEnabled) return { checked: 0, alerted: [] as string[] }

  const threshold = Math.max(1, Number(s.alertNotFoundHits) || 20)
  const hits = (await listMisses(200)).filter((m) => m.hits >= threshold)
  const fresh = hits.filter((m) => Date.now() - new Date(m.lastSeen).getTime() <= DEDUPE_MS)

  const alerted: string[] = []
  for (const miss of fresh) {
    const subject = `失效网址告警：${miss.path}`
    if (await lastAlertAgo('404', subject) < DEDUPE_MS) continue
    const body = [
      `这个地址已经 404 了 ${miss.hits} 次（阈值 ${threshold}）。`,
      '',
      `地址：${miss.path}`,
      `首次出现：${miss.firstSeen}`,
      `最近一次：${miss.lastSeen}`,
      `来源页：${miss.referrer || '（直接访问或未知）'}`,
      '',
      '处理方式：后台 → SEO 与 GEO → 问题扫描，点「建重定向」把它 301 到相关页面。',
    ].join('\n')
    const result = await deliver(subject, body)
    await logAlert('404', subject, body, result.status)
    alerted.push(`${miss.path}（${result.status}）`)
  }
  return { checked: hits.length, alerted }
}

/** 周报正文：把这段时间的诊断数据汇总成一段人话 */
export async function weeklyReportText(): Promise<string> {
  const health = await healthReport()
  const bots = await botSummary(7)
  const vitals = await vitalsReport(7)
  const misses = await listMisses(10)
  const n = async (sql: string) => (await db.get<{ n: number }>(sql))?.n ?? 0

  const byKind = (kind: string) => bots.byBot.filter((b) => b.kind === kind)
  const crawlers = byKind('crawler')
  const referrals = byKind('referral')

  const lines: string[] = []
  lines.push(`站点健康分：${health.score} / 100`)
  lines.push(`问题统计：错误 ${health.counts.errors}，警告 ${health.counts.warns}，建议 ${health.counts.tips}`)
  lines.push('')
  lines.push('【AI 爬虫（近 7 天）】')
  if (!crawlers.length) lines.push('暂无 AI 爬虫访问记录')
  for (const bot of crawlers.slice(0, 8)) lines.push(`· ${bot.bot}：${bot.n} 次，最近 ${bot.last.slice(0, 16).replace('T', ' ')}`)
  lines.push('')
  lines.push('【AI 引荐流量（近 7 天）】')
  if (!referrals.length) lines.push('暂无来自 AI 搜索的访问')
  for (const ref of referrals.slice(0, 8)) lines.push(`· ${ref.bot}：${ref.n} 次`)
  lines.push('')
  lines.push('【页面性能（近 7 天 p75）】')
  for (const metric of vitals.overall) {
    if (!metric.samples) continue
    const unit = metric.metric === 'CLS' ? '' : ' ms'
    const shown = metric.metric === 'CLS' ? metric.p75.toFixed(3) : Math.round(metric.p75)
    lines.push(`· ${metric.metric}：${shown}${unit}（${metric.rating}，样本 ${metric.samples}）`)
  }
  if (!vitals.total) lines.push('暂无性能数据（需要有人访问前台页面）')
  lines.push('')
  lines.push('【失效网址 Top 10】')
  if (!misses.length) lines.push('没有 404 记录')
  for (const miss of misses) lines.push(`· ${miss.path}：${miss.hits} 次`)
  lines.push('')
  lines.push('【待补充 SEO 的页面】')
  lines.push(`· 商品缺描述：${await n("SELECT COUNT(*) AS n FROM products WHERE status = 'active' AND (meta_description IS NULL OR meta_description = '')")}`)
  lines.push(`· 商品缺图片：${await n("SELECT COUNT(*) AS n FROM products WHERE status = 'active' AND images = '[]'")}`)
  lines.push(`· 商品缺 FAQ：${await n("SELECT COUNT(*) AS n FROM products WHERE status = 'active' AND faq = '[]'")}`)
  return lines.join('\n')
}

export async function sendWeeklyReport(force = false) {
  if (!force) {
    const s = getSettings()
    if (!s.weeklyReportEnabled) return { ok: false, message: '周报未开启', status: 'skipped' }
    if (await lastAlertAgo('weekly') < REPORT_INTERVAL_MS) return { ok: false, message: '距上次周报不足 6 天', status: 'skipped' }
  }
  const body = await weeklyReportText()
  const subject = `站点周报 ${new Date().toISOString().slice(0, 10)}`
  const result = await deliver(subject, body)
  await logAlert('weekly', subject, body, result.status)
  return { ok: result.status === 'sent', message: result.message, status: result.status, body }
}

/** 手动测试发信，确认配置是通的 */
export async function sendTestAlert() {
  const result = await deliver('测试邮件：站点告警已接通', '这是一封测试邮件。收到说明 Resend 配置正确，之后的失效网址告警和周报都会发到这个邮箱。')
  await logAlert('test', '测试邮件', result.message, result.status)
  return result
}

/**
 * Cron Trigger 每小时调用一次：检查失效网址告警，必要时发周报。
 * （原 startAlertScheduler 中的 setInterval 逻辑已迁移至 Cron Trigger）
 */
export async function runAlerts(): Promise<void> {
  await checkNotFoundAlert().catch((error) => console.error('失效网址告警失败：', error))
  await sendWeeklyReport(false).catch((error) => console.error('周报发送失败：', error))
}
