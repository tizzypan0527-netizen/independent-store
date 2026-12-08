'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Search } from 'lucide-react'
import { adminApi } from '@/lib/admin-api'
import { dateTime, money } from '@/lib/format'
import type { Customer, Paged } from '@/lib/types'
import { errorText } from '@/components/admin/fields'

export default function CustomersPage() {
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<Paged<Customer> | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(() => {
    const params = new URLSearchParams({ page: String(page), limit: '20' })
    if (query) params.set('search', query)
    setBusy(true)
    adminApi.get<Paged<Customer>>(`/customers?${params}`)
      .then(setData)
      .catch((e) => setError(errorText(e, '加载客户失败')))
      .finally(() => setBusy(false))
  }, [query, page])

  useEffect(load, [load])

  const onSearch = (event: FormEvent) => {
    event.preventDefault()
    setPage(1)
    setQuery(search.trim())
  }

  const items = data?.items ?? []
  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1

  return (
    <>
      <div className="a-page-head">
        <h1>客户</h1>
        <span className="a-sub-title">游客下单也会自动建档，复购和消费金额都在这里看</span>
      </div>

      {error && <p className="a-alert a-alert-error" role="alert" style={{ marginBottom: 12 }}>{error}</p>}

      <section className="a-card a-card-flush">
        <form onSubmit={onSearch} style={{ display: 'flex', gap: 6, alignItems: 'flex-end', padding: '12px 16px' }}>
          <div>
            <label className="a-label" htmlFor="customer-search">搜索邮箱 / 姓名 / 公司</label>
            <input id="customer-search" className="a-input" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <button type="submit" className="a-btn"><Search size={15} aria-hidden="true" /> 搜索</button>
        </form>

        {!items.length ? (
          <p className="a-empty">{busy ? '加载中…' : '还没有客户。有人下单后会自动出现在这里。'}</p>
        ) : (
          <div className="a-table-wrap">
            <table className="a-table">
              <caption className="sr-only">客户列表</caption>
              <thead>
                <tr>
                  <th scope="col">客户</th>
                  <th scope="col">公司</th>
                  <th scope="col">订单数</th>
                  <th scope="col" style={{ textAlign: 'right' }}>累计消费</th>
                  <th scope="col">最近下单</th>
                </tr>
              </thead>
              <tbody>
                {items.map((customer) => (
                  <tr key={customer.id}>
                    <td>
                      <Link href={`/admin/customers/${customer.id}`}>{customer.name || customer.email}</Link>
                      <div className="a-hint" style={{ fontSize: 12 }}>{customer.email}</div>
                    </td>
                    <td className="a-hint">{customer.company || '—'}</td>
                    <td>{customer.ordersCount}</td>
                    <td style={{ textAlign: 'right' }}>{money(customer.totalSpent, 'USD', 'zh-CN')}</td>
                    <td className="a-hint">{customer.lastOrderAt ? dateTime(customer.lastOrderAt) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {pages > 1 && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: 12 }}>
            <button type="button" className="a-btn" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>上一页</button>
            <span className="a-hint">第 {page} / {pages} 页，共 {data?.total ?? 0} 位</span>
            <button type="button" className="a-btn" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>下一页</button>
          </div>
        )}
      </section>
    </>
  )
}
