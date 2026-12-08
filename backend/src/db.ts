// Cloudflare Workers 在 nodejs_compat 模式下支持 node:async_hooks，但 @cloudflare/workers-types 没有类型
// 类型声明放在 ./types.d.ts
import { AsyncLocalStorage } from 'node:async_hooks'
import type { Env } from './env'

export type Param = string | number | null
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>

export interface Scope {
  db: D1Database
  env: Env
  /** 每请求缓存袋：settings 等热点数据放这里，同请求内只查一次库 */
  cache: Map<string, unknown>
}

export const scope = new AsyncLocalStorage<Scope>()

/** 当前请求作用域里的 D1；不在请求内调用会直接报错，避免静默写错库 */
export function current(): Scope {
  const s = scope.getStore()
  if (!s) throw new Error('DB accessed outside of request scope (missing scope.run)')
  return s
}

/** 在请求入口包裹：worker.ts 里用 scope.run({ db, env }, () => handler) */
export const withScope = scope.run

export const all = async <T = Row>(sql: string, ...params: Param[]) =>
  (await current().db.prepare(sql).bind(...params).all<T>()).results

export const get = async <T = Row>(sql: string, ...params: Param[]) =>
  current().db.prepare(sql).bind(...params).first<T>()

export const run = async (sql: string, ...params: Param[]) =>
  current().db.prepare(sql).bind(...params).run()

/**
 * 事务：D1 没有交互式 BEGIN/COMMIT，用 batch（单次往返、原子执行）。
 * fn 返回的语句列表会被原子执行。
 */
export const batch = (stmts: D1PreparedStatement[]) => current().db.batch(stmts)

/** 准备一条语句（用于 batch） */
export const prepare = (sql: string) => current().db.prepare(sql)

/**
 * 事务替代：D1 没有交互式 BEGIN/COMMIT，用 batch（单次往返、原子执行）。
 * 用法：await tx(q => { q.run('UPDATE ...', id); q.run('DELETE ...', id) })
 */
export async function tx(fn: (q: { run: (sql: string, ...params: Param[]) => void }) => void | Promise<void>): Promise<void> {
  const stmts: { sql: string; params: Param[] }[] = []
  await fn({ run: (sql: string, ...params: Param[]) => { stmts.push({ sql, params }) } })
  if (stmts.length) await current().db.batch(stmts.map((s) => current().db.prepare(s.sql).bind(...s.params)))
}
