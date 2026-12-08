'use client'

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { Save, Search } from 'lucide-react'
import { adminApi } from '@/lib/admin-api'
import type { InventoryResult } from '@/lib/types'
import { errorText, useToast } from '@/components/admin/fields'

/**
 * 库存
 *
 * 一屏看清「哪些卖完了、哪些快卖完」，并且可以就地改数字批量保存。
 * 有规格的商品总库存由变体加总，这里只读（避免和变体里的库存打架）。
 */
export default function InventoryPage() {
  const [filter, setFilter] = useState<'all' | 'low' | 'out'>('all')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [data, setData] = useState<InventoryResult | null>(null)
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const toast = useToast()

  const load = useCallback(() => {
    const p = new URLSearchParams({ filter })
    if (query) p.set('search', query)
    adminApi
      .get<InventoryResult>(`/inventory?${p}`)
      .then((result) => {
        setData(result)
        setDraft({})
      })
      .catch((e) => setError(errorText(e)))
  }, [filter, query])

  useEffect(load, [load])

  const onSearch = (e: FormEvent) => {
    e.preventDefault()
    setQuery(search.trim())
  }

  const changed = useMemo(
    () => Object.entries(draft).filter(([id, value]) => {
      const row = data?.items.find((item) => item.id === id)
      return row && value.trim() !== '' && Number(value) !== row.stock
    }),
    [draft, data],
  )

  const save = async () => {
    if (!changed.length) return
    setBusy(true)
    setError('')
    try {
      const result = await adminApi.post<{ updated: number; skipped: string[] }>('/inventory', {
        updates: changed.map(([id, value]) => ({ id, stock: Number(value) })),
      })
      toast.show(
        `已更新 ${result.updated} 个商品${result.skipped.length ? `，${result.skipped.length} 个有规格的商品已跳过` : ''}`,
      )
      load()
    } catch (e) {
      setError(errorText(e, '保存失败'))
    } finally {
      setBusy(false)
    }
  }

  const items = data?.items ?? []

  return (
    <>
      <div className="a-page-head">
        <h1>库存</h1>
        <div className="a-actions">
          <button type="button" className="a-btn a-btn-primary" disabled={busy || !changed.length} onClick={() => void save()}>
            <Save size={15} aria-hidden="true" /> 保存改动{changed.length ? `（${changed.length}）` : ''}
          </button>
        </div>
      </div>

      {error && <p className="a-alert a-alert-error" role="alert" style={{ marginBottom: 12 }}>{error}</p>}

      <div className="a-card a-card-flush">
        <div className="a-tabs" role="tablist" aria-label="库存筛选">
          {([
            ['all', '全部'],
            ['low', '低库存（≤5）'],
            ['out', '已售罄'],
          ] as const).map(([key, label]) => (
            <button key={key} type="button" role="tab" className="a-tab" aria-selected={filter === key} onClick={() => setFilter(key)}>
              {label}{data ? ` (${data.counts[key]})` : ''}
            </button>
          ))}
        </div>

        <form className="a-filters" onSubmit={onSearch} role="search">
          <label className="sr-only" htmlFor="inv-search">搜索商品</label>
          <input id="inv-search" className="a-input" type="search" placeholder="搜索商品名或 SKU"
            value={search} onChange={(e) => setSearch(e.target.value)} />
          <button type="submit" className="a-btn"><Search size={15} aria-hidden="true" /> 搜索</button>
          {query && <button type="button" className="a-btn" onClick={() => { setSearch(''); setQuery('') }}>清除</button>}
        </form>

        <div className="a-table-wrap">
          <table className="a-table">
            <caption className="sr-only">库存列表</caption>
            <thead>
              <tr>
                <th scope="col">商品</th>
                <th scope="col">SKU</th>
                <th scope="col">状态</th>
                <th scope="col" style={{ width: 120 }}>当前库存</th>
                <th scope="col" style={{ width: 140 }}>改成</th>
              </tr>
            </thead>
            <tbody>
              {!data ? (
                <tr><td colSpan={5} className="a-hint" role="status">加载中…</td></tr>
              ) : items.length === 0 ? (
                <tr><td colSpan={5} className="a-empty">{filter === 'low' ? '没有低库存商品' : filter === 'out' ? '没有售罄商品' : '没有商品'}</td></tr>
              ) : (
                items.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <Link href={`/admin/products/${row.id}`} className="a-name-link">{row.name}</Link>
                      {row.has_variants ? <div className="a-hint">{row.variant_count} 个规格（库存按规格算）</div> : null}
                    </td>
                    <td className="a-hint">{row.sku || '—'}</td>
                    <td>
                      <span className={`a-badge ${row.status === 'active' ? 'a-badge-success' : row.status === 'draft' ? '' : 'a-badge-warn'}`}>
                        {row.status === 'active' ? '已上架' : row.status === 'draft' ? '草稿' : '已归档'}
                      </span>
                    </td>
                    <td className={row.stock <= 5 ? 'a-low' : undefined}>{row.stock}</td>
                    <td>
                      {row.has_variants ? (
                        <span className="a-hint">在商品页改</span>
                      ) : (
                        <>
                          <label className="sr-only" htmlFor={`stock-${row.id}`}>{row.name} 的新库存</label>
                          <input
                            id={`stock-${row.id}`}
                            className="a-input"
                            type="number"
                            min={0}
                            step="1"
                            placeholder={String(row.stock)}
                            value={draft[row.id] ?? ''}
                            onChange={(e) => setDraft((d) => ({ ...d, [row.id]: e.target.value }))}
                          />
                        </>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
      {toast.node}
    </>
  )
}
