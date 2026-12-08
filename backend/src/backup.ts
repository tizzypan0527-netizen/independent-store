// Workers 版备份：
// - 数据库：引导用户用 `wrangler d1 export` 命令导出（无法在 Worker 内部访问 D1 底层文件）
// - 上传文件：列出 R2 对象；单个文件可通过 /uploads/<key> 下载
// - 自动备份：Cron Trigger 每小时检查，向 alert_log 写备份提示
import * as db from './db'
import { current } from './db'
import { nowIso } from './lib/util'

export interface BackupFile {
  name: string
  bytes: number
  createdAt: string
}

/** 列出 R2 里 backups/ 前缀下的数据库备份（通过 wrangler d1 export 上传的 .sql 文件） */
export async function listBackups(): Promise<BackupFile[]> {
  const { env } = current()
  const list = await env.BUCKET.list({ prefix: 'backups/', limit: 100 })
  return list.objects
    .filter((o) => o.key.endsWith('.sql') || o.key.endsWith('.db'))
    .map((o) => ({
      name: o.key.replace('backups/', ''),
      bytes: o.size,
      createdAt: o.uploaded.toISOString(),
    }))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
}

/** 返回数据库备份操作指引，记录一条 alert_log */
export async function createBackup(): Promise<{ message: string; command: string }> {
  await db.run(
    `INSERT INTO alert_log (kind, subject, body, status, created_at) VALUES ('backup', 'Manual backup requested', 'Run: wrangler d1 export store --output backup.sql', 'info', ?)`,
    nowIso(),
  )
  return {
    message: 'D1 数据库无法在 Worker 内部直接导出。请在本地或 CI 中运行以下命令：',
    command: 'wrangler d1 export store --output backup-$(date +%F).sql',
  }
}

/** 列出 R2 上传目录下的所有文件（用于资产清单） */
export async function listUploads(prefix = ''): Promise<{ key: string; size: number; url: string }[]> {
  const { env } = current()
  const list = await env.BUCKET.list({ prefix: prefix || undefined, limit: 1000 })
  return list.objects.map((o) => ({
    key: o.key,
    size: o.size,
    url: `/uploads/${o.key}`,
  }))
}

export function backupDirInfo() {
  return {
    note: 'Running on Cloudflare Workers. Database: D1. Files: R2.',
    exportCommand: 'wrangler d1 export store --output backup.sql',
    r2BucketBinding: 'BUCKET',
  }
}

export function backupDue(): boolean {
  // 在 Workers 里没有磁盘状态可以判断，始终返回 false（由 Cron 控制频率）
  return false
}

export function runScheduledBackup(): null {
  return null
}

export function startBackupScheduler(): void {
  // Cron Trigger 在 worker.ts 的 scheduled() 里处理，这里不需要 setInterval
}
