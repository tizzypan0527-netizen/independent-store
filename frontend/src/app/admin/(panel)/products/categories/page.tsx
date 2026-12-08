'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { ArrowLeft, ExternalLink, Plus } from 'lucide-react'
import { adminApi } from '@/lib/admin-api'
import type { Category, Settings } from '@/lib/types'
import { SerpPreview, TextField, errorText, useToast } from '@/components/admin/fields'
import { MediaPicker } from '@/components/admin/MediaPicker'

interface Form {
  name: string
  slug: string
  description: string
  image: string
  parentId: string
  sortOrder: string
  metaTitle: string
  metaDescription: string
  metaKeywords: string
  h1: string
}

const EMPTY: Form = {
  name: '', slug: '', description: '', image: '', parentId: '', sortOrder: '0',
  metaTitle: '', metaDescription: '', metaKeywords: '', h1: '',
}

const toForm = (c: Category): Form => ({
  name: c.name, slug: c.slug, description: c.description, image: c.image, parentId: c.parentId ?? '',
  sortOrder: String(c.sortOrder), metaTitle: c.metaTitle, metaDescription: c.metaDescription,
  metaKeywords: c.metaKeywords, h1: c.h1,
})

/** 按上下级关系排序，子分类紧跟在父分类后面 */
function tree(list: Category[]): { c: Category; depth: number }[] {
  const out: { c: Category; depth: number }[] = []
  const walk = (parent: string | null, depth: number) => {
    for (const c of list.filter((x) => (x.parentId ?? null) === parent)) {
      out.push({ c, depth })
      if (depth < 10) walk(c.id, depth + 1)
    }
  }
  walk(null, 0)
  // 上级已被删除的孤儿分类也要显示
  for (const c of list) if (!out.some((x) => x.c.id === c.id)) out.push({ c, depth: 0 })
  return out
}

export default function CategoriesPage() {
  const [list, setList] = useState<Category[] | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [editing, setEditing] = useState<string | 'new' | null>(null)
  const [form, setForm] = useState<Form>(EMPTY)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [picker, setPicker] = useState(false)
  const toast = useToast()

  const load = useCallback(() => {
    adminApi.get<Category[]>('/categories').then(setList).catch((e) => setError(errorText(e)))
  }, [])

  useEffect(() => {
    load()
    adminApi.get<Settings>('/settings').then(setSettings).catch(() => {})
  }, [load])

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }))

  const startNew = () => {
    setEditing('new')
    setForm(EMPTY)
    setError('')
  }
  const startEdit = (c: Category) => {
    setEditing(c.id)
    setForm(toForm(c))
    setError('')
  }

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!form.name.trim()) return setError('请填写分类名称')
    setSaving(true)
    setError('')
    try {
      const body = { ...form, parentId: form.parentId || null, sortOrder: Number(form.sortOrder) || 0 }
      const saved = editing === 'new'
        ? await adminApi.post<Category>('/categories', body)
        : await adminApi.put<Category>(`/categories/${editing}`, body)
      toast.show('分类已保存')
      setEditing(saved.id)
      setForm(toForm(saved))
      load()
    } catch (err) {
      setError(errorText(err, '保存失败'))
    } finally {
      setSaving(false)
    }
  }

  const remove = async (c: Category) => {
    const n = c.productCount ?? 0
    const msg = n ? `「${c.name}」下有 ${n} 个商品，删除分类后这些商品会变成「不分类」。确定删除？` : `确定删除「${c.name}」？`
    if (!confirm(msg)) return
    try {
      await adminApi.del(`/categories/${c.id}`)
      toast.show('已删除')
      if (editing === c.id) setEditing(null)
      load()
    } catch (err) {
      setError(errorText(err, '删除失败'))
    }
  }

  const siteUrl = (settings?.siteUrl || 'https://example.com').replace(/\/$/, '')
  const rows = list ? tree(list) : []
  // 编辑时上级分类不能选自己
  const parentOptions = rows.filter((r) => r.c.id !== editing)

  return (
    <>
      <div className="a-page-head">
        <Link href="/admin/products" className="a-icon-btn" aria-label="返回商品列表"><ArrowLeft size={18} aria-hidden="true" /></Link>
        <h1>分类</h1>
        <div className="a-actions">
          <button type="button" className="a-btn a-btn-primary" onClick={startNew}>
            <Plus size={16} aria-hidden="true" /> 添加分类
          </button>
        </div>
      </div>

      {error && !editing && <p className="a-alert a-alert-error" role="alert" style={{ marginBottom: 12 }}>{error}</p>}

      <div className="a-two-col">
        <div className="a-card a-card-flush">
          <div className="a-table-wrap">
            <table className="a-table">
              <caption className="sr-only">分类列表</caption>
              <thead>
                <tr>
                  <th scope="col">分类</th>
                  <th scope="col">商品数</th>
                  <th scope="col">排序</th>
                  <th scope="col"><span className="sr-only">操作</span></th>
                </tr>
              </thead>
              <tbody>
                {!list ? (
                  <tr><td colSpan={4} className="a-hint" role="status">加载中…</td></tr>
                ) : rows.length === 0 ? (
                  <tr><td colSpan={4} className="a-empty">还没有分类</td></tr>
                ) : rows.map(({ c, depth }) => (
                  <tr key={c.id} aria-current={editing === c.id ? 'true' : undefined}>
                    <td style={{ paddingLeft: 14 + depth * 22 }}>
                      {depth > 0 && <span aria-hidden="true" className="a-hint">└ </span>}
                      <button type="button" className="a-link-btn a-name-link" onClick={() => startEdit(c)}>{c.name}</button>
                      {depth > 0 && <span className="sr-only">（子分类）</span>}
                      <div className="a-hint">/collections/{c.slug}</div>
                    </td>
                    <td>{c.productCount ?? 0}</td>
                    <td>{c.sortOrder}</td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <a href={`/collections/${c.slug}`} target="_blank" rel="noopener" className="a-icon-btn" aria-label={`在前台查看 ${c.name}（新标签页）`}>
                        <ExternalLink size={15} aria-hidden="true" />
                      </a>
                      <button type="button" className="a-btn a-btn-danger" onClick={() => remove(c)}>删除</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <aside>
          {editing ? (
            <form className="a-card" onSubmit={onSubmit} noValidate aria-labelledby="cat-form-title">
              <h2 id="cat-form-title">{editing === 'new' ? '添加分类' : `编辑：${form.name || '分类'}`}</h2>
              {error && <p className="a-alert a-alert-error" role="alert" style={{ marginBottom: 12 }}>{error}</p>}
              <TextField id="c-name" label="分类名称" required value={form.name} onChange={(v) => set('name', v)} max={100} />
              <div className="a-field">
                <label className="a-label" htmlFor="c-parent">上级分类</label>
                <select id="c-parent" className="a-select" value={form.parentId} onChange={(e) => set('parentId', e.target.value)}>
                  <option value="">无（一级分类）</option>
                  {parentOptions.map(({ c, depth }) => (
                    <option key={c.id} value={c.id}>{'— '.repeat(depth)}{c.name}</option>
                  ))}
                </select>
              </div>
              <TextField id="c-desc" label="分类描述" multiline rows={4} value={form.description} onChange={(v) => set('description', v)}
                max={2000} hint="显示在分类页标题下方。写清楚这个分类卖什么，对 SEO 和 AI 都有帮助" />
              <TextField id="c-sort" label="排序" type="number" value={form.sortOrder} onChange={(v) => set('sortOrder', v)} hint="数字越小越靠前" />
              <div className="a-field">
                <span className="a-label">分类图片</span>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  {form.image && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={form.image} alt="" className="a-thumb" />
                  )}
                  <button type="button" className="a-btn" onClick={() => setPicker(true)}>{form.image ? '更换' : '选择图片'}</button>
                  {form.image && <button type="button" className="a-btn" onClick={() => set('image', '')}>移除</button>}
                </div>
              </div>

              <h3 style={{ margin: '20px 0 10px', fontSize: 14 }}>SEO</h3>
              <SerpPreview
                title={form.metaTitle || `${form.name || '分类名称'} | ${settings?.storeName ?? ''}`}
                url={`${siteUrl}/collections/${form.slug || '自动生成'}`}
                description={form.metaDescription || form.description}
              />
              <TextField id="c-mt" label="Meta Title" value={form.metaTitle} onChange={(v) => set('metaTitle', v)} max={60} />
              <TextField id="c-md" label="Meta Description" multiline rows={3} value={form.metaDescription} onChange={(v) => set('metaDescription', v)}
                max={160} hint="留空则使用分类描述" />
              <TextField id="c-mk" label="Meta Keywords" value={form.metaKeywords} onChange={(v) => set('metaKeywords', v)} />
              <TextField id="c-h1" label="H1 标题" value={form.h1} onChange={(v) => set('h1', v)} max={100} hint="留空则使用分类名称" />
              <TextField id="c-slug" label="URL 别名" value={form.slug} onChange={(v) => set('slug', v)}
                hint={editing === 'new' ? '留空则根据名称自动生成' : '修改后旧链接会失效'} />

              <div style={{ display: 'flex', gap: 8, marginTop: 18 }}>
                <button type="submit" className="a-btn a-btn-primary" disabled={saving}>{saving ? '保存中…' : '保存'}</button>
                <button type="button" className="a-btn" onClick={() => setEditing(null)}>关闭</button>
              </div>
            </form>
          ) : (
            <div className="a-card">
              <h2>分类说明</h2>
              <p className="a-hint">点左侧分类名称编辑，或点「添加分类」。分类会显示在前台顶部导航（前 5 个一级分类）、商品列表的筛选标签和页脚。</p>
            </div>
          )}
        </aside>
      </div>

      <MediaPicker open={picker} kind="image" onClose={() => setPicker(false)} onSelect={(items) => set('image', items[0]?.url ?? '')} />
      {toast.node}
    </>
  )
}
