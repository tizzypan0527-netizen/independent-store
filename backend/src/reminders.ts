import * as db from './db'
import { getSettings, publicSettings } from './settings'
import { mailConfigured, sendMail } from './mailer'
import { nowIso } from './lib/util'

/**
 * 未付款订单提醒
 *
 * 独立站最常见的漏钱点：顾客下单拿到银行转账信息就走了。
 * 这里定时找「超过 N 小时还没付款」的订单，给顾客补一封提醒邮件（每单只发一次）。
 *
 * 只在「下单后用邮箱找得到人」的前提下有效，所以必须真的发出邮件；
 * 没配 Resend 时什么都不做，也不写记录（避免恢复配置后误以为已经提醒过）。
 */

const FLAG = 'reminder'

export interface ReminderResult {
  looked: number
  sent: number
  skipped: number
  errors: string[]
}

function alreadySent(raw: string | null): boolean {
  try {
    const list = JSON.parse(raw || '[]')
    return Array.isArray(list) && list.includes(FLAG)
  } catch {
    return false
  }
}

function siteBase() {
  const s = getSettings()
  const fallback = publicSettings().siteUrl || ''
  return (s.siteUrl || fallback || '').replace(/\/$/, '')
}

export async function runUnpaidReminders(now = new Date()): Promise<ReminderResult> {
  const s = getSettings()
  const result: ReminderResult = { looked: 0, sent: 0, skipped: 0, errors: [] }
  if (!s.unpaidReminderEnabled) return result
  // 没配发件能力时直接跳过（发了也是空操作，还会在邮件日志里堆一堆失败）
  if (!mailConfigured()) return result

  const hours = Math.max(1, Number(s.unpaidReminderHours) || 24)
  const cutoff = new Date(now.getTime() - hours * 60 * 60 * 1000).toISOString()

  const rows = await db.all<{
    id: string; order_number: string; user_email: string; user_name: string; total: number;
    currency: string; created_at: string; view_token: string | null; emails_sent: string | null;
    payment_method: string | null;
  }>(
    `SELECT id, order_number, user_email, user_name, total, currency, created_at, view_token, emails_sent, payment_method
     FROM orders
     WHERE status = 'pending' AND payment_status = 'unpaid' AND created_at <= ?
     ORDER BY created_at LIMIT 50`,
    cutoff,
  )
  result.looked = rows.length

  const base = siteBase()
  for (const row of rows) {
    if (alreadySent(row.emails_sent)) {
      result.skipped++
      continue
    }
    const link = row.view_token && base
      ? `${base}/orders/${encodeURIComponent(row.order_number)}?token=${encodeURIComponent(row.view_token)}`
      : base || ''
    const subject = `Still holding your order ${row.order_number}`
    const body = [
      `Hi ${row.user_name || 'there'},`,
      '',
      `Your order ${row.order_number} (${row.currency} ${row.total.toFixed(2)}) is reserved but we have not received the payment yet.`,
      row.payment_method === 'bank_transfer'
        ? 'If you have already transferred the money, just reply to this email with the transfer reference and we will ship right away.'
        : 'You can complete the payment using the link below.',
      '',
      link ? `Order details: ${link}` : '',
      '',
      'If you changed your mind, reply and we will cancel the order — no problem at all.',
      '',
      s.storeName || '',
    ]
      .filter((line) => line !== undefined)
      .join('\n')

    try {
      const sent = await sendMail({ to: row.user_email, subject, text: body, template: 'reminder' })
      if (sent.status !== 'sent') {
        result.errors.push(`${row.order_number}: ${sent.message}`)
        continue
      }
      // 记录里只写标记，不写正文，避免把邮件内容存进数据库
      let list: string[] = []
      try {
        const parsed = JSON.parse(row.emails_sent || '[]')
        list = Array.isArray(parsed) ? parsed : []
      } catch {
        list = []
      }
      await db.run('UPDATE orders SET emails_sent = ?, updated_at = ? WHERE id = ?',
        JSON.stringify([...new Set([...list, FLAG])]), nowIso(), row.id)
      result.sent++
    } catch (error) {
      result.errors.push(`${row.order_number}: ${error instanceof Error ? error.message : '未知错误'}`)
    }
  }
  return result
}

/** Cron Trigger handler 调用的入口 */
export const runReminders = runUnpaidReminders

/** 兼容旧 worker.ts 调用（Cron 里调 runReminders，这里保留导出别名） */
export const startReminderScheduler = runUnpaidReminders
