'use client'

import Link from 'next/link'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Copy, Download, Plus, Upload } from 'lucide-react'
import { adminApi } from '@/lib/admin-api'
import { dateTime, money } from '@/lib/format'
import type { Category, CsvImportResult, Paged, Product } from '@/lib/types'
import { errorText, useToast } from '@/components/admin/fields'

type Status = 'all' | 'active' | 'draft' | 'archived'
const TABS: [Status, string][] = [['all', '全部'], ['active', '已上架'], ['draft', '草稿'], ['archived', '已归档']]
const STATUS_BADGE: Record<string, [string, string]> = {
  active: ['已上架', 'a-badge-success'],
  draft: ['草稿', ''],
  archived: ['已归档', 'a-badge-warn'],
}

interface ListResult extends Paged<Product> {
  counts: Record<Status, number>
}

export default function ProductsPage() {
  const [status, setStatus] = useState<Status>('all')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [sort, setSort] = useState('updated')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<ListResult | null>(null)
  const [categories, setCategories] = useState<Category[]>([])
  const [selected, setSelected] = useState<string[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [importing, setImporting] = useState(false)
  const [importResult, setImportResult] = useState<CsvImportResult | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const toast = useToast()

  const load = useCallback(() => {
    const p = new URLSearchParams({ status, sort, page: String(page), limit: '20' })
    if (query) p.set('search', query)
    if (category) p.set('category', category)
    adminApi.get<ListResult>(`/products?${p}`).then((r) => {
      setData(r)
      setSelected([])
    }).catch((e) => setError(errorText(e)))
  }, [status, query, category, sort, page])

  useEffect(load, [load])
  useEffect(() => {
    adminApi.get<Category[]>('/categories').then(setCategories).catch(() => {})
  }, [])

  const onSearch = (e: FormEvent) => {
    e.preventDefault()
    setPage(1)
    setQuery(search.trim())
  }

  const bulk = async (action: string, label: string) => {
    if (!selected.length) return
    if (action === 'delete' && !confirm(`确定删除选中的 ${selected.length} 个商品？删除后无法恢复。`)) return
    setBusy(true)
    try {
      await adminApi.post('/products/bulk', { ids: selected, action })
      toast.show(`已${label} ${selected.length} 个商品`)
      load()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const items = data?.items ?? []
  const allChecked = items.length > 0 && selected.length === items.length
  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1

  // 导出：直接走下载链接（同源 cookie 会自动带上）
  const exportCsv = () => {
    window.location.href = '/api/admin/products/export.csv'
  }

  const onPickFile = async (file: File | undefined) => {
    if (!file) return
    setImporting(true)
    setImportResult(null)
    setError('')
    try {
      const csv = await file.text()
      const result = await adminApi.post<CsvImportResult>('/products/import', { csv })
      setImportResult(result)
      toast.show(`导入完成：新增 ${result.created}、更新 ${result.updated}`)
      load()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setImporting(false)
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  const duplicate = async (product: Product) => {
    try {
      const copy = await adminApi.post<Product>(`/products/${product.id}/duplicate`)
      toast.show(`已复制为「${copy.name}」（草稿）`)
      load()
    } catch (e) {
      setError(errorText(e))
    }
  }

  return (
    <>
      <div className="a-page-head">
        <h1>商品</h1>
        <div className="a-actions">
          <Link href="/admin/products/categories" className="a-btn">管理分类</Link>
          <button type="button" className="a-btn" onClick={exportCsv}>
            <Download size={16} aria-hidden="true" /> 导出 CSV
          </button>
          <button type="button" className="a-btn" disabled={importing} onClick={() => fileInput.current?.click()}>
            <Upload size={16} aria-hidden="true" /> {importing ? '导入中…' : '导入 CSV'}
          </button>
          <a className="a-btn" href="/api/admin/products/template.csv">下载模板</a>
          <input
            ref={fileInput}
            type="file"
            accept=".csv,text/csv"
            hidden
            onChange={(e) => void onPickFile(e.target.files?.[0])}
          />
          <Link href="/admin/products/new" className="a-btn a-btn-primary">
            <Plus size={16} aria-hidden="true" /> 添加商品
          </Link>
        </div>
      </div>

      {importResult && (
        <div className="a-card" role="status" style={{ marginBottom: 12 }}>
          <div className="a-card-head">
            <h2>导入结果</h2>
            <button type="button" className="a-btn" onClick={() => setImportResult(null)}>关闭</button>
          </div>
          <p style={{ margin: '0 0 8px' }}>
            新增 <strong>{importResult.created}</strong> 个，更新 <strong>{importResult.updated}</strong> 个
            {importResult.failed.length > 0 && <>，失败 <strong className="a-low">{importResult.failed.length}</strong> 行</>}。
            新建的商品都是<strong>草稿</strong>，检查完再上架。
          </p>
          {importResult.warnings.length > 0 && (
            <ul className="a-hint" style={{ margin: '0 0 8px', paddingLeft: 20 }}>
              {importResult.warnings.slice(0, 10).map((w, i) => (
                <li key={i}>第 {w.line} 行：{w.message}</li>
              ))}
            </ul>
          )}
          {importResult.failed.length > 0 && (
            <ul className="a-low" style={{ margin: 0, paddingLeft: 20 }}>
              {importResult.failed.slice(0, 20).map((f, i) => (
                <li key={i}>第 {f.line} 行：{f.message}</li>
              ))}
              {importResult.failed.length > 20 && <li>……还有 {importResult.failed.length - 20} 条错误</li>}
            </ul>
          )}
        </div>
      )}

      {error && <p className="a-alert a-alert-error" role="alert" style={{ marginBottom: 12 }}>{error}</p>}

      <div className="a-card a-card-flush">
        <div className="a-tabs" role="tablist" aria-label="商品状态">
          {TABS.map(([key, label]) => (
            <button key={key} type="button" role="tab" className="a-tab" aria-selected={status === key}
              onClick={() => { setStatus(key); setPage(1) }}>
              {label}{data ? ` (${data.counts[key] ?? 0})` : ''}
            </button>
          ))}
        </div>

        <form className="a-filters" onSubmit={onSearch} role="search">
          <label className="sr-only" htmlFor="p-search">搜索商品</label>
          <input id="p-search" className="a-input" type="search" placeholder="搜索名称、SKU、简短描述"
            value={search} onChange={(e) => setSearch(e.target.value)} />
          <label className="sr-only" htmlFor="p-cat">分类</label>
          <select id="p-cat" className="a-select" value={category} onChange={(e) => { setCategory(e.target.value); setPage(1) }}>
            <option value="">全部分类</option>
            {categories.map((c) => <option key={c.id} value={c.slug}>{c.name}</option>)}
          </select>
          <label className="sr-only" htmlFor="p-sort">排序</label>
          <select id="p-sort" className="a-select" value={sort} onChange={(e) => { setSort(e.target.value); setPage(1) }}>
            <option value="updated">最近更新</option>
            <option value="newest">最新创建</option>
            <option value="name">名称</option>
            <option value="price_asc">价格从低到高</option>
            <option value="price_desc">价格从高到低</option>
          </select>
          <button type="submit" className="a-btn">搜索</button>
        </form>

        {selected.length > 0 && (
          <div className="a-bulkbar" role="region" aria-label="批量操作">
            <strong>已选 {selected.length} 个</strong>
            <button type="button" className="a-btn" disabled={busy} onClick={() => bulk('activate', '上架')}>上架</button>
            <button type="button" className="a-btn" disabled={busy} onClick={() => bulk('draft', '设为草稿')}>设为草稿</button>
            <button type="button" className="a-btn" disabled={busy} onClick={() => bulk('archive', '归档')}>归档</button>
            <button type="button" className="a-btn" disabled={busy} onClick={() => bulk('feature', '设为推荐')}>设为首页推荐</button>
            <button type="button" className="a-btn" disabled={busy} onClick={() => bulk('unfeature', '取消推荐')}>取消推荐</button>
            <button type="button" className="a-btn" disabled={busy} onClick={() => bulk('mode_both', '设为零售+询盘')}>零售+询盘</button>
            <button type="button" className="a-btn" disabled={busy} onClick={() => bulk('mode_retail', '设为只零售')}>只零售</button>
            <button type="button" className="a-btn" disabled={busy} onClick={() => bulk('mode_inquiry', '设为只询盘')}>只询盘</button>
            <button type="button" className="a-btn a-btn-danger" disabled={busy} onClick={() => bulk('delete', '删除')}>删除</button>
          </div>
        )}

        <div className="a-table-wrap">
          <table className="a-table">
            <caption className="sr-only">商品列表</caption>
            <thead>
              <tr>
                <th scope="col" style={{ width: 40 }}>
                  <input type="checkbox" aria-label="全选本页商品" checked={allChecked}
                    onChange={(e) => setSelected(e.target.checked ? items.map((p) => p.id) : [])} />
                </th>
                <th scope="col" style={{ width: 56 }}><span className="sr-only">图片</span></th>
                <th scope="col">商品</th>
                <th scope="col">状态</th>
                <th scope="col">库存</th>
                <th scope="col">价格</th>
                <th scope="col">分类</th>
                <th scope="col">更新时间</th>
                <th scope="col" style={{ width: 76 }}><span className="sr-only">操作</span></th>
              </tr>
            </thead>
            <tbody>
              {!data ? (
                <tr><td colSpan={9} className="a-hint" role="status">加载中…</td></tr>
              ) : items.length === 0 ? (
                <tr><td colSpan={9} className="a-empty">没有符合条件的商品</td></tr>
              ) : items.map((p) => {
                const [label, cls] = STATUS_BADGE[p.status]
                return (
                  <tr key={p.id}>
                    <td>
                      <input type="checkbox" aria-label={`选择 ${p.name}`} checked={selected.includes(p.id)}
                        onChange={(e) => setSelected((s) => (e.target.checked ? [...s, p.id] : s.filter((x) => x !== p.id)))} />
                    </td>
                    <td>
                      {p.images[0]
                        // eslint-disable-next-line @next/next/no-img-element
                        ? <img className="a-thumb" src={p.images[0].url} alt="" />
                        : <span className="a-thumb" style={{ display: 'inline-block' }} />}
                    </td>
                    <td>
                      <Link href={`/admin/products/${p.id}`} className="a-name-link">{p.name}</Link>
                      {p.featured && <span className="a-badge" style={{ marginLeft: 6 }}>推荐</span>}
                      {p.salesMode === 'inquiry' && <span className="a-badge" style={{ marginLeft: 6 }}>只询盘</span>}
                      {p.salesMode === 'retail' && <span className="a-badge" style={{ marginLeft: 6 }}>只零售</span>}
                      {p.sku && <div className="a-hint">SKU：{p.sku}</div>}
                    </td>
                    <td><span className={`a-badge ${cls}`}>{label}</span></td>
                    <td className={p.stock <= 5 ? 'a-low' : undefined}>
                      {p.stock}{p.stock <= 5 && <span className="sr-only">（库存不足）</span>}
                    </td>
                    <td>{money(p.price)}</td>
                    <td>{p.category?.name ?? <span className="a-hint">—</span>}</td>
                    <td className="a-hint">{dateTime(p.updatedAt)}</td>
                    <td>
                      <button
                        type="button"
                        className="a-btn"
                        title="复制这个商品（新商品是草稿）"
                        aria-label={`复制商品 ${p.name}`}
                        onClick={() => void duplicate(p)}
                      >
                        <Copy size={14} aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        {data && data.total > data.limit && (
          <nav className="a-pager" aria-label="分页">
            <span className="a-hint">第 {page} / {pages} 页，共 {data.total} 个</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="a-btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>上一页</button>
              <button type="button" className="a-btn" disabled={page >= pages} onClick={() => setPage(page + 1)}>下一页</button>
            </div>
          </nav>
        )}
      </div>
      {toast.node}
    </>
  )
}
