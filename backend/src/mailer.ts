import * as db from './db'
import { getSettings } from './settings'
import { newId, nowIso } from './lib/util'

// 发信：走 Resend 的 HTTP 接口，不依赖任何包。
// 没配 Resend 时不报错，只在 email_logs 里记一条 skipped。

export interface MailResult {
  status: 'sent' | 'skipped' | 'failed'
  message: string
}

export function mailConfigured() {
  const s = getSettings()
  return !!(s.resendApiKey && s.alertFrom)
}

export async function logEmail(to: string, subject: string, template: string, status: 'sent' | 'failed', error = '') {
  await db.run(
    'INSERT INTO email_logs (id, to_email, subject, template, status, error, sent_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    newId(), to.slice(0, 200), subject.slice(0, 300), template.slice(0, 80),
    status === 'sent' ? 'sent' : 'failed', error.slice(0, 500), nowIso(),
  )
  await db.run('DELETE FROM email_logs WHERE id IN (SELECT id FROM email_logs ORDER BY sent_at DESC LIMIT -1 OFFSET 500)')
}

export async function sendMail(input: { to: string; subject: string; text: string; template?: string }): Promise<MailResult> {
  const s = getSettings()
  const template = input.template ?? 'general'
  const to = (input.to || '').trim()
  if (!to) return { status: 'skipped', message: '没有收件邮箱' }
  if (!mailConfigured()) {
    await logEmail(to, input.subject, template, 'failed', '未配置 Resend')
    return { status: 'skipped', message: '未配置 Resend（需要发件人和 API Key），邮件没有发出' }
  }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${s.resendApiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: s.alertFrom, to: [to], subject: input.subject, text: input.text }),
    })
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 300)
      await logEmail(to, input.subject, template, 'failed', `Resend ${res.status}: ${detail}`)
      return { status: 'failed', message: `Resend 返回 ${res.status}：${detail}` }
    }
    await logEmail(to, input.subject, template, 'sent')
    return { status: 'sent', message: '邮件已发送' }
  } catch (error) {
    const message = (error as Error).message
    await logEmail(to, input.subject, template, 'failed', message)
    return { status: 'failed', message: `发信失败：${message}` }
  }
}
