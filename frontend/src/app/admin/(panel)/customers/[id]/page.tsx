'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { adminApi } from '@/lib/admin-api'
import { dateTime, money } from '@/lib/format'
import type { CustomerDetail } from '@/lib/types'
import { TextField, errorText, useToast } from '@/components/admin/fields'

export default function CustomerDetailPage() {
  const params = useParams<{ id: string }>()
  const id = params?.id ?? ''
  const [customer, setCustomer] = useState<CustomerDetail | null>(null)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const toast = useToast()

  const load = useCallback(async () => {
    if (!id) return
    try {
      const data = await adminApi.get<CustomerDetail>(`/customers/${id}`)
      setCustomer(data)
      setNote(data.note)
    } catch (e) {
      setError(errorText(e, '加载客户失败'))
    }
  }, [id])

  useEffect(() => { void load() }, [load])

  const saveNote = async () => {
    setBusy(true)
    setError('')
    try {
      const saved = await adminApi.put<CustomerDetail>(`/customers/${id}`, { note })
      setCustomer(saved)
      toast.show('备注已保存')
    } catch (e) {
      setError(errorText(e, '保存失败'))
    } finally {
      setBusy(false)
    }
  }

  if (!customer) {
    return (
      <>
        <div className="a-page-head"><h1>客户</h1></div>
        {error ? <p className="a-alert a-alert-error" role="alert">{error}</p> : <p className="a-empty">加载中…</p>}
      </>
    )
  }

  return (
    <>
      <div className="a-page-head">
        <h1>{customer.name || customer.email}</h1>
        <span className="a-sub-title">{customer.email}{customer.phone ? ` · ${customer.phone}` : ''}</span>
        <div className="a-actions">
          <Link className="a-btn" href="/admin/customers"><ArrowLeft size={15} aria-hidden="true" /> 返回列表</Link>
        </div>
      </div>

      {error && <p className="a-alert a-alert-error" role="alert" style={{ marginBottom: 12 }}>{error}</p>}
      {toast.node}

      <div className="a-grid-4" style={{ marginBottom: 16 }}>
        {[
          { label: '订单数', value: String(customer.ordersCount) },
          { label: '累计消费', value: money(customer.totalSpent, 'USD', 'zh-CN') },
          { label: '首次下单', value: customer.firstOrderAt ? dateTime(customer.firstOrderAt) : '—' },
          { label: '最近下单', value: customer.lastOrderAt ? dateTime(customer.lastOrderAt) : '—' },
        ].map((card) => (
          <div key={card.label} className="a-card" style={{ padding: 12 }}>
            <div className="a-stat-label">{card.label}</div>
            <div className="a-stat-value" style={{ fontSize: 18 }}>{card.value}</div>
          </div>
        ))}
      </div>

      <div className="a-two-col">
        <section className="a-card a-card-flush">
          <h2 style={{ padding: '16px 16px 0' }}>订单记录（{customer.orders.length}）</h2>
          {!customer.orders.length ? (
            <p className="a-empty">没有订单。</p>
          ) : (
            <div className="a-table-wrap">
              <table className="a-table">
                <caption className="sr-only">该客户的订单</caption>
                <thead>
                  <tr>
                    <th scope="col">订单号</th>
                    <th scope="col">时间</th>
                    <th scope="col">状态</th>
                    <th scope="col" style={{ textAlign: 'right' }}>合计</th>
                  </tr>
                </thead>
                <tbody>
                  {customer.orders.map((order) => (
                    <tr key={order.id}>
                      <td><Link href={`/admin/orders/${order.id}`}>{order.number}</Link></td>
                      <td className="a-hint">{dateTime(order.createdAt)}</td>
                      <td><span className="a-badge">{order.statusLabel}</span></td>
                      <td style={{ textAlign: 'right' }}>{money(order.total, order.currency, 'zh-CN')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="a-card">
          <h2>客户备注</h2>
          {customer.company && <p className="a-hint">公司：{customer.company}</p>}
          <TextField id="customer-note" label="只有后台能看到" value={note} onChange={setNote} multiline rows={5} max={2000} />
          <button type="button" className="a-btn a-btn-primary" onClick={() => void saveNote()} disabled={busy}>
            保存备注
          </button>
        </section>
      </div>
    </>
  )
}
