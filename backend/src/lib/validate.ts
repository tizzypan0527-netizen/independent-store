import { HttpError } from '../http'

// 轻量输入校验：只接受预期类型，超长截断，避免把任意数据写进库

export function str(value: unknown, max = 500): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string' && typeof value !== 'number') throw new HttpError(400, '字段格式不正确')
  const s = String(value).trim()
  return s === '' ? null : s.slice(0, max)
}

export function requiredStr(value: unknown, label: string, max = 500): string {
  const s = str(value, max)
  if (!s) throw new HttpError(400, `${label}不能为空`)
  return s
}

export function num(value: unknown, label: string, { min = 0, allowNull = true } = {}): number | null {
  if (value === undefined || value === null || value === '') {
    if (allowNull) return null
    throw new HttpError(400, `${label}不能为空`)
  }
  const n = Number(value)
  if (!Number.isFinite(n) || n < min) throw new HttpError(400, `${label}必须是不小于 ${min} 的数字`)
  return n
}

export function int(value: unknown, label: string, fallback = 0): number {
  const n = num(value, label)
  return n === null ? fallback : Math.trunc(n)
}

export const bool = (value: unknown) => value === true || value === 1 || value === '1' || value === 'true'

export function oneOf<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return options.includes(value as T) ? (value as T) : fallback
}

export function strList(value: unknown, maxItems = 30, maxLen = 300): string[] {
  if (!Array.isArray(value)) return []
  return value
    .map((v) => str(v, maxLen))
    .filter((v): v is string => !!v)
    .slice(0, maxItems)
}

export interface FaqItem {
  question: string
  answer: string
}
export function faqList(value: unknown): FaqItem[] {
  if (!Array.isArray(value)) return []
  return value
    .map((v) => ({ question: str(v?.question, 300), answer: str(v?.answer, 3000) }))
    .filter((v): v is FaqItem => !!v.question && !!v.answer)
    .slice(0, 30)
}

export interface ImageItem {
  url: string
  alt: string
  title: string
}
export function imageList(value: unknown): ImageItem[] {
  if (!Array.isArray(value)) return []
  return value
    .map((v) => ({ url: safeUrl(v?.url), alt: str(v?.alt, 300) ?? '', title: str(v?.title, 300) ?? '' }))
    .filter((v): v is ImageItem => !!v.url)
    .slice(0, 30)
}

export interface VideoItem {
  type: 'youtube' | 'vimeo' | 'local'
  url: string
  title: string
}
export function videoList(value: unknown): VideoItem[] {
  if (!Array.isArray(value)) return []
  return value
    .map((v) => ({
      type: oneOf(v?.type, ['youtube', 'vimeo', 'local'] as const, 'youtube'),
      url: safeUrl(v?.url),
      title: str(v?.title, 300) ?? '',
    }))
    .filter((v): v is VideoItem => !!v.url)
    .slice(0, 10)
}

/** 只允许站内上传路径或 http(s) 链接，挡掉 javascript: 之类 */
export function safeUrl(value: unknown): string | null {
  const s = str(value, 2000)
  if (!s) return null
  if (s.startsWith('/uploads/')) return s
  try {
    const u = new URL(s)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null
  } catch {
    return null
  }
}
