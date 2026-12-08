'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { ExternalLink, Plus } from 'lucide-react'
import { adminApi } from '@/lib/admin-api'
import { dateTime } from '@/lib/format'
import { errorText, useToast } from './fields'
import type { ContentKind } from './ContentEditor'

interface Row {
  id: string
  title: string
  slug: string
  status: 'draft' | 'active'
  updatedAt: string
  metaDescription: string
  faq: unknown[]
}

const CONFIG = {
  page: { api: '/pages', base: '/admin/content/pages', front: '/pages', title: '页面', noun: '页面',
    hint: '关于我们、配送、退换货、隐私政策等固定页面。发布后显示在前台页脚。' },
  post: { api: '/posts', base: '/admin/content/blog', front: '/blog', title: '博客', noun: '文章',
    hint: '购买指南、使用教程、行业知识。博客是 SEO 和 AI 引用的主要内容来源。' },
}

export function ContentList({ kind }: { kind: ContentKind }) {
  const cfg = CONFIG[kind]
  const [rows, setRows] = useState<Row[] | null>(null)
  const [error, setError] = useState('')
  const toast = useToast()

  const load = useCallback(() => {
    adminApi
      .get<Row[] | { items: Row[] }>(`${cfg.api}${kind === 'post' ? '?limit=100' : ''}`)
      .then((r) => setRows(Array.isArray(r) ? r : r.items))
      .catch((e) => setError(errorText(e)))
  }, [cfg.api, kind])

  useEffect(load, [load])

  const remove = async (r: Row) => {
    if (!confirm(`确定删除「${r.title}」？删除后无法恢复。`)) return
    try {
      await adminApi.del(`${cfg.api}/${r.id}`)
      toast.show('已删除')
      load()
    } catch (e) {
      setError(errorText(e, '删除失败'))
    }
  }

  return (
    <>
      <div className="a-page-head">
        <h1>{cfg.title}</h1>
        <span className="a-sub-title">{cfg.hint}</span>
        <div className="a-actions">
          <Link href={`${cfg.base}/new`} className="a-btn a-btn-primary">
            <Plus size={16} aria-hidden="true" /> 新建{cfg.noun}
          </Link>
        </div>
      </div>
      {error && <p className="a-alert a-alert-error" role="alert" style={{ marginBottom: 12 }}>{error}</p>}
      <div className="a-card a-card-flush">
        <div className="a-table-wrap">
          <table className="a-table">
            <caption className="sr-only">{cfg.title}列表</caption>
            <thead>
              <tr>
                <th scope="col">标题</th>
                <th scope="col">状态</th>
                <th scope="col">SEO / GEO</th>
                <th scope="col">更新时间</th>
                <th scope="col"><span className="sr-only">操作</span></th>
              </tr>
            </thead>
            <tbody>
              {!rows ? (
                <tr><td colSpan={5} className="a-hint" role="status">加载中…</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={5} className="a-empty">还没有{cfg.noun}</td></tr>
              ) : rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link href={`${cfg.base}/${r.id}`} className="a-name-link">{r.title}</Link>
                    <div className="a-hint">{cfg.front}/{r.slug}</div>
                  </td>
                  <td>
                    <span className={`a-badge ${r.status === 'active' ? 'a-badge-success' : ''}`}>
                      {r.status === 'active' ? '已发布' : '草稿'}
                    </span>
                  </td>
                  <td>
                    {!r.metaDescription && <span className="a-badge a-badge-warn" style={{ marginRight: 4 }}>缺描述</span>}
                    {r.faq.length === 0 && <span className="a-badge a-badge-warn">缺 FAQ</span>}
                    {r.metaDescription && r.faq.length > 0 && <span className="a-hint">完整</span>}
                  </td>
                  <td className="a-hint">{dateTime(r.updatedAt)}</td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {r.status === 'active' && (
                      <a href={`${cfg.front}/${r.slug}`} target="_blank" rel="noopener" className="a-icon-btn"
                        aria-label={`在前台查看 ${r.title}（新标签页）`}>
                        <ExternalLink size={15} aria-hidden="true" />
                      </a>
                    )}
                    <button type="button" className="a-btn a-btn-danger" onClick={() => remove(r)}>删除</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {toast.node}
    </>
  )
}
