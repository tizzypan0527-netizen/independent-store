// Workers 版图片优化：sharp 在 Workers 中不可用，原图直接存入 R2。
// 如需 WebP 转换，启用 Cloudflare Images（付费功能）。
import * as db from './db'
import { nowIso } from './lib/util'

export interface OptimizeResult {
  url: string
  bytes: number
  converted: boolean
  reason?: string
}

/** no-op：Worker 不支持 sharp，原图原样保留 */
export async function optimizeImage(url: string): Promise<OptimizeResult> {
  return { url, bytes: 0, converted: false, reason: 'WebP 转换在 Workers 中不可用（可开启 Cloudflare Images 实现）' }
}

/** no-op 批量转换 */
export async function convertAllImages(_limit = 200): Promise<{
  converted: number
  skipped: number
  bytesBefore: number
  bytesAfter: number
  failures: string[]
}> {
  return { converted: 0, skipped: 0, bytesBefore: 0, bytesAfter: 0, failures: [] }
}

/** 待优化图片统计 */
export async function imageOptimizationStats() {
  const row = await db.get<{ n: number; bytes: number }>(
    `SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM media WHERE kind = 'image' AND url NOT LIKE '%.webp'`,
  )
  return { pending: row?.n ?? 0, bytes: row?.bytes ?? 0, updatedAt: nowIso(), note: 'WebP conversion unavailable in Workers — enable Cloudflare Images for automatic optimization.' }
}
