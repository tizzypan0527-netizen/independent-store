import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { t } from '@/lib/i18n'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: t.checkout.lookupTitle, robots: { index: false, follow: false } }

/** 用订单号 + 邮箱查单：校验交给 /orders/[number] 页面，这里只做跳转 */
export default async function FindOrderPage({ searchParams }: { searchParams: Promise<{ number?: string; email?: string }> }) {
  const { number, email } = await searchParams
  const cleanNumber = (number ?? '').trim()
  const cleanEmail = (email ?? '').trim()
  if (!cleanNumber) redirect('/orders')
  const query = new URLSearchParams()
  if (cleanEmail) query.set('email', cleanEmail)
  redirect(`/orders/${encodeURIComponent(cleanNumber)}${query.size ? `?${query.toString()}` : ''}`)
}
