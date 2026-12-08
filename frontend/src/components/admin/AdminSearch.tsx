'use client'

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useRouter } from 'next/navigation'
import { Search } from 'lucide-react'
import { adminApi } from '@/lib/admin-api'
import type { GlobalSearchResult, SearchHit } from '@/lib/types'

/**
 * 顶栏全局搜索：订单 / 商品 / 客户 / 询盘 / 页面 / 文章
 *
 * - 输入 2 个字以上才开始查，停手 220ms 才发请求（防抖）
 * - ↑↓ 选择、Enter 打开、Esc 关闭，Cmd/Ctrl + K 直接聚焦
 * - 接口只读，且本来就要登录
 */
export function AdminSearch() {
  const router = useRouter()
  const [value, setValue] = useState('')
  const [result, setResult] = useState<GlobalSearchResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)

  const flat = useMemo(() => result?.groups.flatMap((g) => g.items) ?? [], [result])

  // Cmd/Ctrl + K 聚焦
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        field.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // 点空白处收起
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [])

  // 防抖查询
  useEffect(() => {
    const q = value.trim()
    if (q.length < 2) {
      setResult(null)
      setLoading(false)
      return
    }
    setLoading(true)
    const timer = setTimeout(() => {
      adminApi
        .get<GlobalSearchResult>(`/search?q=${encodeURIComponent(q)}`)
        .then((r) => {
          setResult(r)
          setActive(0)
          setOpen(true)
        })
        .catch(() => setResult(null))
        .finally(() => setLoading(false))
    }, 220)
    return () => clearTimeout(timer)
  }, [value])

  const go = (hit: SearchHit) => {
    setOpen(false)
    setValue('')
    setResult(null)
    field.current?.blur()
    router.push(hit.href)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setOpen(false)
      field.current?.blur()
      return
    }
    if (!open || flat.length === 0) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((i) => (i + 1) % flat.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((i) => (i - 1 + flat.length) % flat.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const hit = flat[active]
      if (hit) go(hit)
    }
  }

  const query = value.trim()
  let cursor = -1

  return (
    <div className="a-search" ref={box}>
      <div className="a-search-field">
        <Search size={15} aria-hidden="true" className="a-search-icon" />
        <label className="sr-only" htmlFor="admin-search">
          全局搜索
        </label>
        <input
          id="admin-search"
          ref={field}
          className="a-input a-search-input"
          type="search"
          autoComplete="off"
          placeholder="搜索订单、商品、客户…（Ctrl/⌘ + K）"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onFocus={() => result && setOpen(true)}
          onKeyDown={onKeyDown}
          aria-expanded={open}
          aria-controls="admin-search-results"
          role="combobox"
          aria-autocomplete="list"
        />
        {loading && <span className="a-search-spinner" aria-hidden="true" />}
      </div>

      {open && query.length >= 2 && (
        <div className="a-search-pop" id="admin-search-results" role="listbox" aria-label="搜索结果">
          {flat.length === 0 ? (
            <p className="a-search-empty" role="status">
              {loading ? '搜索中…' : `没有找到「${query}」相关的内容`}
            </p>
          ) : (
            result!.groups.map((group) => (
              <div key={group.key} className="a-search-group">
                <div className="a-search-group-title">{group.label}</div>
                <ul>
                  {group.items.map((hit) => {
                    cursor++
                    const index = cursor
                    return (
                      <li key={`${group.key}-${hit.id}`}>
                        <button
                          type="button"
                          role="option"
                          aria-selected={index === active}
                          className={`a-search-hit${index === active ? ' is-active' : ''}`}
                          onMouseEnter={() => setActive(index)}
                          onClick={() => go(hit)}
                        >
                          <span className="a-search-hit-main">
                            <span className="a-search-hit-title">{hit.title}</span>
                            {hit.subtitle && <span className="a-search-hit-sub">{hit.subtitle}</span>}
                          </span>
                          <span className="a-search-hit-meta">{hit.meta}</span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  )
}
