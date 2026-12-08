'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react'
import type { Faq } from '@/lib/types'

// 后台表单通用组件

export function useToast() {
  const [msg, setMsg] = useState('')
  useEffect(() => {
    if (!msg) return
    const t = setTimeout(() => setMsg(''), 2500)
    return () => clearTimeout(t)
  }, [msg])
  // 提示区域常驻，读屏软件能播报内容变化
  const node = (
    <div role="status" aria-live="polite">
      {msg && <div className="a-toast">{msg}</div>}
    </div>
  )
  return { show: setMsg, node }
}

export function errorText(e: unknown, fallback = '操作失败') {
  return e instanceof Error ? e.message : fallback
}

interface TextFieldProps {
  id: string
  label: string
  value: string
  onChange: (v: string) => void
  hint?: ReactNode
  max?: number
  multiline?: boolean
  placeholder?: string
  type?: string
  required?: boolean
  rows?: number
}

/** 带字数统计的输入框（TKD 用） */
export function TextField({ id, label, value, onChange, hint, max, multiline, placeholder, type = 'text', required, rows }: TextFieldProps) {
  const describedBy = [hint ? `${id}-hint` : '', max ? `${id}-count` : ''].filter(Boolean).join(' ') || undefined
  return (
    <div className="a-field">
      <label className="a-label" htmlFor={id}>
        {label}
        {required && <span aria-hidden="true"> *</span>}
      </label>
      {multiline ? (
        <textarea id={id} className="a-textarea" value={value} placeholder={placeholder} rows={rows}
          aria-describedby={describedBy} required={required} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input id={id} className="a-input" type={type} value={value} placeholder={placeholder}
          aria-describedby={describedBy} required={required} onChange={(e) => onChange(e.target.value)}
          {...(type === 'number' ? { min: 0, step: 'any', inputMode: 'decimal' as const } : {})} />
      )}
      {(hint || max) && (
        <div style={{ display: 'flex', gap: 12, justifyContent: 'space-between' }}>
          {hint ? <span id={`${id}-hint`} className="a-hint">{hint}</span> : <span />}
          {max && (
            <span id={`${id}-count`} className={`a-counter${value.length > max ? ' over' : ''}`}>
              {value.length} / {max}
              {value.length > max && <span className="sr-only">，超出建议长度</span>}
            </span>
          )}
        </div>
      )}
    </div>
  )
}

function move<T>(list: T[], index: number, delta: number): T[] {
  const next = [...list]
  const target = index + delta
  if (target < 0 || target >= next.length) return list
  ;[next[index], next[target]] = [next[target], next[index]]
  return next
}

export function RowTools({ index, total, label, onChange }: { index: number; total: number; label: string; onChange: (delta: number | 'remove') => void }) {
  return (
    <div style={{ display: 'flex', gap: 2 }}>
      <button type="button" className="a-icon-btn" disabled={index === 0} onClick={() => onChange(-1)} aria-label={`上移${label}`}>
        <ArrowUp size={15} aria-hidden="true" />
      </button>
      <button type="button" className="a-icon-btn" disabled={index === total - 1} onClick={() => onChange(1)} aria-label={`下移${label}`}>
        <ArrowDown size={15} aria-hidden="true" />
      </button>
      <button type="button" className="a-icon-btn" onClick={() => onChange('remove')} aria-label={`删除${label}`}>
        <X size={15} aria-hidden="true" />
      </button>
    </div>
  )
}

export function applyRow<T>(list: T[], index: number, action: number | 'remove'): T[] {
  return action === 'remove' ? list.filter((_, i) => i !== index) : move(list, index, action)
}

/** 要点摘要：每条一行 */
export function PointsEditor({ value, onChange, max = 10 }: { value: string[]; onChange: (v: string[]) => void; max?: number }) {
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      {value.map((point, i) => (
        <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <label className="sr-only" htmlFor={`point-${i}`}>要点 {i + 1}</label>
          <input id={`point-${i}`} className="a-input" value={point} maxLength={300} placeholder="例如：采用 316L 不锈钢，耐腐蚀"
            onChange={(e) => onChange(value.map((p, j) => (j === i ? e.target.value : p)))} />
          <RowTools index={i} total={value.length} label={`要点 ${i + 1}`} onChange={(a) => onChange(applyRow(value, i, a))} />
        </div>
      ))}
      <div>
        <button type="button" className="a-btn" disabled={value.length >= max} onClick={() => onChange([...value, ''])}>
          <Plus size={15} aria-hidden="true" /> 添加要点
        </button>
      </div>
    </div>
  )
}

export function FaqEditor({ value, onChange }: { value: Faq[]; onChange: (v: Faq[]) => void }) {
  const update = (i: number, patch: Partial<Faq>) => onChange(value.map((f, j) => (j === i ? { ...f, ...patch } : f)))
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      {value.map((f, i) => (
        <fieldset key={i} className="a-fieldset">
          <legend className="a-label">问题 {i + 1}</legend>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <label className="sr-only" htmlFor={`faq-q-${i}`}>问题</label>
            <input id={`faq-q-${i}`} className="a-input" value={f.question} maxLength={300} placeholder="买家常问的问题"
              onChange={(e) => update(i, { question: e.target.value })} />
            <RowTools index={i} total={value.length} label={`问题 ${i + 1}`} onChange={(a) => onChange(applyRow(value, i, a))} />
          </div>
          <label className="sr-only" htmlFor={`faq-a-${i}`}>回答</label>
          <textarea id={`faq-a-${i}`} className="a-textarea" value={f.answer} maxLength={3000} rows={3}
            placeholder="直接、具体的回答（AI 回答问题时容易直接引用）" style={{ marginTop: 6 }}
            onChange={(e) => update(i, { answer: e.target.value })} />
        </fieldset>
      ))}
      <div>
        <button type="button" className="a-btn" disabled={value.length >= 30} onClick={() => onChange([...value, { question: '', answer: '' }])}>
          <Plus size={15} aria-hidden="true" /> 添加问题
        </button>
      </div>
    </div>
  )
}

/** 搜索结果预览：大致展示在 Google 里的样子 */
export function SerpPreview({ title, url, description }: { title: string; url: string; description: string }) {
  return (
    <div className="a-serp" aria-label="搜索结果预览">
      <div className="a-serp-url">{url}</div>
      <div className="a-serp-title">{title || '（未填写标题）'}</div>
      <div className="a-serp-desc">{description || '（未填写描述，搜索引擎会自动截取页面文字）'}</div>
    </div>
  )
}

export interface Check {
  ok: boolean
  label: string
  kind: 'SEO' | 'GEO'
}

/** SEO / GEO 检查清单：用文字「通过/待完善」表示，不只靠颜色 */
export function Checklist({ checks }: { checks: Check[] }) {
  const passed = checks.filter((c) => c.ok).length
  return (
    <div>
      <p style={{ marginBottom: 10 }}>
        <strong>{passed} / {checks.length}</strong> 项通过
      </p>
      <ul className="a-checklist">
        {checks.map((c) => (
          <li key={c.label} className={c.ok ? 'ok' : 'todo'}>
            <span className="a-check-mark" aria-hidden="true">{c.ok ? '✓' : '!'}</span>
            <span className="sr-only">{c.ok ? '通过：' : '待完善：'}</span>
            <span className="a-badge" style={{ marginRight: 6 }}>{c.kind}</span>
            {c.label}
          </li>
        ))}
      </ul>
    </div>
  )
}
