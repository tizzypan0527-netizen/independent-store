// Workers 版草稿预览令牌：node:crypto → Web Crypto API（SubtleCrypto）
// signPreview / verifyPreview 改为 async

import { current } from './db'

export type PreviewKind = 'product' | 'page' | 'post'

const TTL_MS = 2 * 60 * 60 * 1000

type Payload = { t: PreviewKind; id: string; e: number }

async function getKey(): Promise<CryptoKey> {
  const secret = current().env.JWT_SECRET
  const keyMat = new TextEncoder().encode(secret || 'dev-preview-key')
  return crypto.subtle.importKey('raw', keyMat, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
}

export async function signPreview(kind: PreviewKind, id: string): Promise<string> {
  const payload: Payload = { t: kind, id, e: Date.now() + TTL_MS }
  const body = btoa(JSON.stringify(payload)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
  const key = await getKey()
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body))
  const mac = btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
  return `${body}.${mac}`
}

export async function verifyPreview(token: unknown, kind: PreviewKind, id: string): Promise<boolean> {
  if (typeof token !== 'string' || token.length > 600) return false
  const dot = token.lastIndexOf('.')
  if (dot <= 0) return false
  const body = token.slice(0, dot)
  const mac = token.slice(dot + 1)

  try {
    const sigBytes = Uint8Array.from(atob(mac.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
    const key = await getKey()
    const valid = await crypto.subtle.verify('HMAC', key, sigBytes, new TextEncoder().encode(body))
    if (!valid) return false

    const payload = JSON.parse(atob(body.replace(/-/g, '+').replace(/_/g, '/'))) as Payload
    if (!payload || payload.t !== kind || payload.id !== id) return false
    if (typeof payload.e !== 'number' || payload.e < Date.now()) return false
    return true
  } catch {
    return false
  }
}
