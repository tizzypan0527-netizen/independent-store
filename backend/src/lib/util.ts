// Workers 版工具函数。express 类型已移除，randomUUID 直接用 globalThis.crypto。
import { HttpError } from '../http'

export const newId = () => crypto.randomUUID()
export const nowIso = () => new Date().toISOString()

export function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string' || value === '') return fallback
  try {
    return JSON.parse(value) as T
  } catch {
    return fallback
  }
}

// URL 别名：保留字母（含中文）和数字，其余转成连字符
export function slugify(input: string): string {
  return input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120)
}

/** 生成在指定表中唯一的 slug（async 版，exists 回调可以查库） */
export async function uniqueSlug(
  exists: (slug: string) => Promise<boolean>,
  base: string,
): Promise<string> {
  const root = slugify(base) || 'item'
  let candidate = root
  for (let i = 2; await exists(candidate); i++) candidate = `${root}-${i}`
  return candidate
}

/** query 参数解析（原 Express Request['query']，改为通用 Record） */
export function pageParams(query: Record<string, unknown>, defaultLimit = 20) {
  const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1)
  const limit = Math.min(100, Math.max(1, Number.parseInt(String(query.limit ?? defaultLimit), 10) || defaultLimit))
  return { page, limit, offset: (page - 1) * limit }
}

export function notFound(what: string): never {
  throw new HttpError(404, `${what}不存在`)
}
