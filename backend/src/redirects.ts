import * as db from './db'
import { HttpError } from './http'
import { newId, nowIso } from './lib/util'
import { str } from './lib/validate'

// 301/302 重定向：旧网址跳新网址
// 规则：fromPath 必须以 / 开头且不含域名；toPath 可以是站内路径或完整网址

export interface Redirect {
  id: string
  fromPath: string
  toPath: string
  statusCode: number
  hits: number
  note: string
  createdAt: string
  updatedAt: string
}

type Row = {
  id: string
  from_path: string
  to_path: string
  status_code: number
  hits: number
  note: string | null
  created_at: string
  updated_at: string
}

function out(r: Row): Redirect {
  return {
    id: r.id,
    fromPath: r.from_path,
    toPath: r.to_path,
    statusCode: r.status_code,
    hits: r.hits,
    note: r.note ?? '',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** 统一路径：去掉查询串和结尾斜杠，保证 /a 和 /a/ 匹配同一条规则 */
export function normalizePath(value: string) {
  let path = value.trim()
  path = path.replace(/^https?:\/\/[^/]+/i, '')
  const [beforeQuery] = path.split(/[?#]/)
  path = beforeQuery.replace(/\/+$/, '')
  if (!path.startsWith('/')) path = `/${path}`
  return path === '/' ? '/' : path
}

export async function listRedirects(search = ''): Promise<Redirect[]> {
  const rows = search
    ? await db.all<Row>('SELECT * FROM redirects WHERE from_path LIKE ? OR to_path LIKE ? ORDER BY from_path',
        `%${search}%`, `%${search}%`)
    : await db.all<Row>('SELECT * FROM redirects ORDER BY from_path')
  return rows.map(out)
}

export async function getRedirect(id: string): Promise<Redirect | null> {
  const row = await db.get<Row>('SELECT * FROM redirects WHERE id = ?', id)
  return row ? out(row) : null
}

/** 前台用：返回 pathname → 目标 的最小映射 */
export async function redirectMap(): Promise<Record<string, string>> {
  const rows = await db.all<{ from_path: string; to_path: string }>('SELECT from_path, to_path FROM redirects')
  const map: Record<string, string> = {}
  for (const r of rows) map[r.from_path] = r.to_path
  return map
}

export async function resolveRedirect(pathname: string) {
  const from = normalizePath(pathname)
  let current = from
  // 最多跟 5 跳，避免循环把请求卡死
  for (let hop = 0; hop < 5; hop++) {
    const row = await db.get<{ to_path: string; status_code: number }>(
      'SELECT to_path, status_code FROM redirects WHERE from_path = ?', current)
    if (!row) return hop === 0 ? null : null
    if (hop === 0) return { toPath: row.to_path, statusCode: row.status_code }
    return { toPath: row.to_path, statusCode: row.status_code }
  }
  return null
}

export async function touchRedirect(pathname: string): Promise<void> {
  await db.run('UPDATE redirects SET hits = hits + 1 WHERE from_path = ?', normalizePath(pathname))
}

export async function saveRedirect(body: Record<string, unknown>, id?: string): Promise<Redirect> {
  const fromPath = normalizePath(str(body.fromPath, 500) ?? '')
  const toPathRaw = str(body.toPath, 1000) ?? ''
  if (!fromPath || fromPath === '/') throw new HttpError(400, '「旧网址」必须填写，且不能是首页')
  if (!toPathRaw.trim()) throw new HttpError(400, '「新网址」必须填写')
  const statusCode = Number(body.statusCode) === 302 ? 302 : 301
  const toPath = /^https?:\/\//i.test(toPathRaw.trim()) ? toPathRaw.trim() : normalizePath(toPathRaw)
  if (fromPath === toPath) throw new HttpError(400, '旧网址和新网址不能相同')
  if (fromPath.startsWith('/admin')) throw new HttpError(400, '后台地址不能设置重定向')

  // 防止循环：新网址不能又跳回旧网址
  const toNorm = normalizePath(toPath)
  if (toNorm && toNorm !== '/' && await redirectsBackTo(toNorm, fromPath)) {
    throw new HttpError(400, `会形成循环跳转：${toNorm} 已经跳回 ${fromPath}`)
  }

  const now = nowIso()
  const existing = id
    ? await db.get<Row>('SELECT * FROM redirects WHERE id = ?', id)
    : await db.get<Row>('SELECT * FROM redirects WHERE from_path = ?', fromPath)
  if (existing && existing.id !== id) throw new HttpError(409, `旧网址 ${fromPath} 已经有重定向了`)
  if (id && !existing) throw new HttpError(404, '重定向不存在')

  if (existing) {
    await db.run('UPDATE redirects SET from_path = ?, to_path = ?, status_code = ?, note = ?, updated_at = ? WHERE id = ?',
      fromPath, toPath, statusCode, str(body.note, 500) ?? '', now, existing.id)
    return (await getRedirect(existing.id))!
  }
  const newIdValue = newId()
  await db.run('INSERT INTO redirects (id, from_path, to_path, status_code, hits, note, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?, ?)',
    newIdValue, fromPath, toPath, statusCode, str(body.note, 500) ?? '', now, now)
  return (await getRedirect(newIdValue))!
}

async function redirectsBackTo(start: string, target: string): Promise<boolean> {
  let current = start
  for (let hop = 0; hop < 5; hop++) {
    const row = await db.get<{ to_path: string }>('SELECT to_path FROM redirects WHERE from_path = ?', current)
    if (!row) return false
    const next = normalizePath(row.to_path)
    if (next === target) return true
    if (next === current) return false
    current = next
  }
  return false
}

export async function deleteRedirect(id: string): Promise<void> {
  if ((await db.run('DELETE FROM redirects WHERE id = ?', id)).meta.changes === 0) throw new HttpError(404, '重定向不存在')
}
