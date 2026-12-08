// Workers 版认证：jose（纯 JS JWT）+ bcryptjs（纯 JS）。
// bcrypt 轮数从 10 降到 8：Workers 的 CPU 时间配额更紧，8 轮仍够防在线爆破。
import bcrypt from 'bcryptjs'
import { SignJWT, jwtVerify } from 'jose'
import type { Context, Next } from 'hono'
import { getCookie } from 'hono/cookie'
import * as db from './db'
import { current } from './db'
import { HttpError } from './http'
import type { Env } from './env'

export const AUTH_COOKIE = 'admin_token'
const BCRYPT_ROUNDS = 8

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AppContext = Context<{ Bindings: Env; Variables: { userId: string; userRole: string } }, any, {}>

export const hashPassword = (plain: string) => bcrypt.hashSync(plain, BCRYPT_ROUNDS)
export const verifyPassword = (plain: string, hash: string) => bcrypt.compareSync(plain, hash)

const secretKey = () => {
  const { env } = current()
  if (!env.JWT_SECRET || env.JWT_SECRET.length < 32) {
    throw new HttpError(500, 'JWT_SECRET not configured (wrangler secret put JWT_SECRET)')
  }
  return new TextEncoder().encode(env.JWT_SECRET)
}

export const signToken = async (userId: string) =>
  new SignJWT({ sub: userId })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(secretKey())

export const cookieOptions = () => {
  const isProd = current().env.NODE_ENV === 'production'
  return {
    httpOnly: true as const,
    sameSite: 'Strict' as const,
    secure: isProd,
    path: '/',
    maxAge: 7 * 24 * 60 * 60,
  }
}

interface JwtPayload { sub?: string }

/** 后台接口统一鉴权（Hono middleware）：读 httpOnly cookie 或 Bearer token */
export async function requireAuth(c: AppContext, next: Next): Promise<Response | void> {
  const header = c.req.header('Authorization')
  const token = header?.startsWith('Bearer ') ? header.slice(7) : getCookie(c, AUTH_COOKIE)
  if (!token) throw new HttpError(401, '请先登录')

  let payload: JwtPayload
  try {
    const verified = await jwtVerify(token, secretKey())
    payload = verified.payload as JwtPayload
  } catch {
    throw new HttpError(401, '登录已过期，请重新登录')
  }

  const user = await db.get<{ id: string; role: string }>('SELECT id, role FROM users WHERE id = ?', payload.sub!)
  if (!user) throw new HttpError(401, '账号不存在')

  c.set('userId', user.id)
  c.set('userRole', user.role)
  await next()
}

/** 粗粒度角色校验：挂在 requireAuth 后面用 */
export function requireRole(...roles: string[]) {
  return async (c: AppContext, next: Next): Promise<Response | void> => {
    const role = c.get('userRole') ?? 'staff'
    if (!roles.includes(role)) throw new HttpError(403, '当前账号没有这个权限')
    await next()
  }
}
