import * as db from './db'
import { HttpError } from './http'
import { newId, nowIso } from './lib/util'
import { oneOf, str } from './lib/validate'
import { sendMail } from './mailer'
import { getSettings } from './settings'

export const INQUIRY_STATUS = ['new', 'contacted', 'quoted', 'won', 'lost', 'spam'] as const
export type InquiryStatus = (typeof INQUIRY_STATUS)[number]

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/

export function inquiryOut(r: db.Row) {
  return {
    id: r.id as string,
    productId: (r.product_id as string | null) ?? null,
    productName: r.product_name ?? '',
    productSlug: r.product_slug ?? '',
    name: r.name as string,
    email: r.email as string,
    company: r.company ?? '',
    phone: r.phone ?? '',
    country: r.country ?? '',
    quantity: r.quantity ?? '',
    message: r.message as string,
    sourceUrl: r.source_url ?? '',
    referrer: r.referrer ?? '',
    status: r.status as InquiryStatus,
    note: r.note ?? '',
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
  }
}

interface Meta {
  ip: string
  userAgent: string
}

/**
 * 前台提交询盘。
 * 防垃圾：隐藏字段 website（真人看不到，机器人会填）+ 表单渲染到提交的最短时间 + 路由层 IP 限流。
 * 机器人提交时假装成功，不告诉它被拦截了。
 */
export async function createInquiry(body: Record<string, unknown>, meta: Meta): Promise<{ id: string | null }> {
  const honeypot = str(body.website, 200)
  const elapsed = Number(body.elapsedMs)
  if (honeypot || (Number.isFinite(elapsed) && elapsed < 2500)) return { id: null }

  // 这些提示会显示给前台（英文站）访客，所以用英文
  const name = str(body.name, 100)
  if (!name) throw new HttpError(400, 'Please enter your name.')
  const email = str(body.email, 254)
  if (!email || !EMAIL_RE.test(email)) throw new HttpError(400, 'Please enter a valid email address.')
  const message = str(body.message, 5000)
  if (!message || message.length < 10) throw new HttpError(400, 'Please describe your requirements (at least 10 characters).')

  // 商品快照：商品以后改名或删除，询盘里仍能看到当时询的是什么
  const productId = str(body.productId, 64)
  const product = productId
    ? await db.get<{ id: string; name: string; slug: string; status: string }>(
        'SELECT id, name, slug, status FROM products WHERE id = ?', productId)
    : undefined
  if (productId && (!product || product.status !== 'active')) throw new HttpError(400, 'This product is no longer available.')

  const id = newId()
  const now = nowIso()
  await db.run(
    `INSERT INTO inquiries (id, product_id, product_name, product_slug, name, email, company, phone, country, quantity,
      message, source_url, referrer, ip, user_agent, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?)`,
    id, product?.id ?? null, product?.name ?? null, product?.slug ?? null, name, email,
    str(body.company, 200), str(body.phone, 50), str(body.country, 100), str(body.quantity, 100), message,
    str(body.sourceUrl, 1000), str(body.referrer, 1000), meta.ip.slice(0, 64), meta.userAgent.slice(0, 500), now, now,
  )
  // 通知老板（尽力而为：发信失败不影响询盘本身，邮件结果会记进 email_logs）
  void notifyNewInquiry({
    id, productName: product?.name ?? '', productSlug: product?.slug ?? '',
    name, email, company: str(body.company, 200) ?? '', phone: str(body.phone, 50) ?? '',
    country: str(body.country, 100) ?? '', quantity: str(body.quantity, 100) ?? '',
    message, sourceUrl: str(body.sourceUrl, 1000) ?? '',
  }).catch((error) => console.error('询盘通知邮件失败：', error))
  return { id }
}

/** 新询盘提醒：收件人优先级 inquiryNotifyEmail → orderNotifyEmail → alertTo → contactEmail */
async function notifyNewInquiry(data: {
  id: string
  productName: string
  productSlug: string
  name: string
  email: string
  company: string
  phone: string
  country: string
  quantity: string
  message: string
  sourceUrl: string
}) {
  const s = getSettings()
  const to = s.inquiryNotifyEmail || s.orderNotifyEmail || s.alertTo || s.contactEmail
  if (!to) return
  const lines = [
    `新询盘：${data.productName || '（未关联商品）'}`,
    '',
    `姓名：${data.name}`,
    `邮箱：${data.email}`,
    data.company ? `公司：${data.company}` : '',
    data.phone ? `电话/WhatsApp：${data.phone}` : '',
    data.country ? `国家：${data.country}` : '',
    data.quantity ? `数量：${data.quantity}` : '',
    '',
    '需求：',
    data.message,
    '',
    data.sourceUrl ? `来源页面：${data.sourceUrl}` : '',
    '',
    '在后台处理：/admin/inquiries',
  ].filter((line) => line !== '')
  await sendMail({
    to,
    subject: `[新询盘] ${data.name}${data.company ? ` / ${data.company}` : ''}${data.productName ? ` — ${data.productName}` : ''}`,
    text: lines.join('\n'),
    template: 'inquiry',
  })
}

export interface InquiryQuery {
  status?: string
  search?: string
  limit: number
  offset: number
}

function whereFor(q: Pick<InquiryQuery, 'status' | 'search'>) {
  const where: string[] = []
  const params: db.Param[] = []
  if (q.status && q.status !== 'all') {
    where.push('status = ?')
    params.push(q.status)
  } else {
    // 「全部」默认不含垃圾询盘
    where.push("status != 'spam'")
  }
  if (q.search) {
    const like = `%${q.search.replace(/[%_]/g, '')}%`
    where.push('(name LIKE ? OR email LIKE ? OR company LIKE ? OR product_name LIKE ? OR message LIKE ?)')
    params.push(like, like, like, like, like)
  }
  return { sql: `WHERE ${where.join(' AND ')}`, params }
}

export async function listInquiries(q: InquiryQuery) {
  const w = whereFor(q)
  const total = (await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM inquiries ${w.sql}`, ...w.params))?.n ?? 0
  const items = (await db
    .all(`SELECT * FROM inquiries ${w.sql} ORDER BY created_at DESC LIMIT ? OFFSET ?`, ...w.params, q.limit, q.offset))
    .map(inquiryOut)
  return { items, total, counts: await inquiryCounts() }
}

export async function inquiryCounts() {
  const rows = await db.all<{ status: string; n: number }>('SELECT status, COUNT(*) AS n FROM inquiries GROUP BY status')
  const counts: Record<string, number> = { all: 0 }
  for (const s of INQUIRY_STATUS) counts[s] = 0
  for (const r of rows) {
    counts[r.status] = r.n
    if (r.status !== 'spam') counts.all += r.n
  }
  return counts
}

export async function getInquiry(id: string) {
  const r = await db.get('SELECT * FROM inquiries WHERE id = ?', id)
  return r ? inquiryOut(r) : null
}

export async function updateInquiry(id: string, body: Record<string, unknown>) {
  const current = await getInquiry(id)
  if (!current) throw new HttpError(404, '询盘不存在')
  const status = oneOf(body.status, INQUIRY_STATUS, current.status)
  const note = body.note === undefined ? current.note : (str(body.note, 5000) ?? '')
  await db.run('UPDATE inquiries SET status = ?, note = ?, updated_at = ? WHERE id = ?', status, note, nowIso(), id)
  return (await getInquiry(id))!
}

export async function bulkInquiries(ids: string[], action: string): Promise<void> {
  if (action === 'delete') {
    await db.tx(async (q) => {
      for (const id of ids) q.run('DELETE FROM inquiries WHERE id = ?', id)
    })
    return
  }
  const status = INQUIRY_STATUS.find((s) => action === `status_${s}`)
  if (!status) throw new HttpError(400, '未知的批量操作')
  const now = nowIso()
  await db.tx(async (q) => {
    for (const id of ids) q.run('UPDATE inquiries SET status = ?, updated_at = ? WHERE id = ?', status, now, id)
  })
}

/** 导出 CSV（带 BOM，Excel 直接打开不乱码）；防止 CSV 公式注入 */
export async function inquiriesCsv(q: Pick<InquiryQuery, 'status' | 'search'>) {
  const w = whereFor(q)
  const rows = (await db.all(`SELECT * FROM inquiries ${w.sql} ORDER BY created_at DESC LIMIT 10000`, ...w.params)).map(inquiryOut)
  const cell = (v: unknown) => {
    let s = String(v ?? '')
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
    return `"${s.replace(/"/g, '""')}"`
  }
  const header = ['时间', '状态', '商品', '姓名', '邮箱', '公司', '电话/WhatsApp', '国家', '数量', '需求', '备注', '来源页面']
  const lines = rows.map((r) =>
    [r.createdAt, STATUS_LABEL[r.status], r.productName, r.name, r.email, r.company, r.phone, r.country, r.quantity,
      r.message, r.note, r.sourceUrl].map(cell).join(','),
  )
  return '﻿' + [header.map(cell).join(','), ...lines].join('\r\n')
}

export const STATUS_LABEL: Record<InquiryStatus, string> = {
  new: '新询盘', contacted: '已联系', quoted: '已报价', won: '已成交', lost: '未成交', spam: '垃圾',
}
