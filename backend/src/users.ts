import * as db from './db'
import { HttpError } from './http'
import { hashPassword } from './auth'
import { newId, nowIso } from './lib/util'
import { requiredStr, str } from './lib/validate'

/**
 * 后台账号
 *
 * 三种角色：
 * - owner：唯一的店主账号，能做任何事，包括删别人、改支付密钥
 * - admin：可以管商品订单内容，但不能删账号、不能改支付/备份这类高危设置
 * - staff：只能看订单、回复询盘、改库存，设置和 SEO 只读
 *
 * 这一层只做「能不能调这个接口」的粗粒度控制；
 * 前台顾客不是这里的账号，互不影响。
 */

export const USER_ROLES = ['owner', 'admin', 'staff'] as const
export type UserRole = (typeof USER_ROLES)[number]

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export interface AdminUserRow {
  id: string
  email: string
  name: string
  role: UserRole
  lastLoginAt: string | null
  createdAt: string
}

const toUser = (r: db.Row): AdminUserRow => ({
  id: r.id as string,
  email: r.email as string,
  name: (r.name ?? '') as string,
  role: (r.role ?? 'staff') as UserRole,
  lastLoginAt: (r.last_login_at as string | null) ?? null,
  createdAt: r.created_at as string,
})

export async function listUsers(): Promise<AdminUserRow[]> {
  const rows = await db.all(
    "SELECT id, email, name, role, last_login_at, created_at FROM users ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, created_at"
  )
  return rows.map(toUser)
}

export async function createUser(body: Record<string, unknown>): Promise<AdminUserRow> {
  const email = requiredStr(body.email, '邮箱', 200).trim()
  if (!EMAIL_RE.test(email)) throw new HttpError(400, '邮箱格式不正确')
  if (await db.get('SELECT 1 FROM users WHERE lower(email) = lower(?)', email)) throw new HttpError(409, '这个邮箱已经有账号了')
  const name = str(body.name, 80) ?? email.split('@')[0]
  const password = requiredStr(body.password, '密码', 200)
  if (password.length < 10) throw new HttpError(400, '密码至少 10 位')
  const role = (USER_ROLES as readonly string[]).includes(String(body.role)) ? (String(body.role) as UserRole) : 'staff'
  if (role === 'owner') throw new HttpError(400, '店主账号只能有一个')

  const id = newId()
  const now = nowIso()
  await db.run(
    'INSERT INTO users (id, email, password_hash, name, role, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    id, email, hashPassword(password), name, role, now,
  )
  return toUser((await db.get('SELECT id, email, name, role, last_login_at, created_at FROM users WHERE id = ?', id))!)
}

export async function updateUser(id: string, body: Record<string, unknown>, actorId: string) {
  const target = await db.get<{ id: string; role: string }>('SELECT id, role FROM users WHERE id = ?', id)
  if (!target) throw new HttpError(404, '账号不存在')

  const patch: Record<string, db.Param> = {}
  if ('name' in body) {
    const name = str(body.name, 80)
    if (name) patch.name = name
  }
  if ('password' in body) {
    const password = requiredStr(body.password, '密码', 200)
    if (password.length < 10) throw new HttpError(400, '密码至少 10 位')
    patch.password_hash = hashPassword(password)
  }
  if ('role' in body) {
    const role = String(body.role)
    if (!(USER_ROLES as readonly string[]).includes(role)) throw new HttpError(400, '角色不合法')
    // 店主身份不能改，也不能把别人提成店主
    if (target.role === 'owner') throw new HttpError(400, '不能修改店主账号的角色')
    if (role === 'owner') throw new HttpError(400, '店主账号只能有一个')
    if (id === actorId) throw new HttpError(400, '不能改自己的角色，请让另一个管理员操作')
    patch.role = role
  }
  if (!Object.keys(patch).length) throw new HttpError(400, '没有要更新的内容')

  await db.run(
    `UPDATE users SET ${Object.keys(patch).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`,
    ...Object.values(patch), id,
  )
  return toUser((await db.get('SELECT id, email, name, role, last_login_at, created_at FROM users WHERE id = ?', id))!)
}

export async function deleteUser(id: string, actorId: string): Promise<void> {
  const target = await db.get<{ id: string; role: string }>('SELECT id, role FROM users WHERE id = ?', id)
  if (!target) throw new HttpError(404, '账号不存在')
  if (target.role === 'owner') throw new HttpError(400, '不能删除店主账号')
  if (id === actorId) throw new HttpError(400, '不能删除自己')
  await db.run('DELETE FROM users WHERE id = ?', id)
}
