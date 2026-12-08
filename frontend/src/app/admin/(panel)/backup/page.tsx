'use client'

import { useCallback, useEffect, useState } from 'react'
import { Database, Download, HardDriveDownload, RefreshCw } from 'lucide-react'
import { adminApi } from '@/lib/admin-api'
import { dateTime, fileSize } from '@/lib/format'
import type { BackupFile, BackupListResult } from '@/lib/types'
import { errorText, useToast } from '@/components/admin/fields'

/**
 * 备份
 *
 * 数据库是「VACUUM INTO」生成的一致副本（不是直接复制文件，正在写入时复制会拿到半个事务）；
 * 上传文件现场打成 tar 下载。恢复只能手工做，见页面底部说明。
 */
export default function BackupPage() {
  const [data, setData] = useState<BackupListResult | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const toast = useToast()

  const load = useCallback(() => {
    adminApi.get<BackupListResult>('/backups').then(setData).catch((e) => setError(errorText(e)))
  }, [])

  useEffect(load, [load])

  const backupNow = async () => {
    setBusy(true)
    setError('')
    try {
      const created = await adminApi.post<BackupFile>('/backups')
      toast.show(`已生成备份 ${created.name}（${fileSize(created.bytes)}）`)
      load()
    } catch (e) {
      setError(errorText(e, '备份失败'))
    } finally {
      setBusy(false)
    }
  }

  const total = data?.items.reduce((n, b) => n + b.bytes, 0) ?? 0

  return (
    <>
      <div className="a-page-head">
        <h1>备份</h1>
        <div className="a-actions">
          <button type="button" className="a-btn a-btn-primary" onClick={backupNow} disabled={busy}>
            <Database size={16} aria-hidden="true" /> {busy ? '备份中…' : '立即备份数据库'}
          </button>
        </div>
      </div>

      {error && <p className="a-alert a-alert-error" role="alert" style={{ marginBottom: 12 }}>{error}</p>}

      <div className="a-card" style={{ marginBottom: 16 }}>
        <h2 style={{ marginTop: 0 }}>自动备份</h2>
        <p className="a-hint" style={{ margin: 0 }}>
          后端启动 90 秒后检查一次，之后每 6 小时检查；距上次备份超过 20 小时就自动备份一份，
          只保留最近 {data?.keep ?? 20} 份。想再稳妥一点，可以定期把下面的文件下载到自己电脑或对象存储。
        </p>
        {data && (
          <dl className="a-kv" style={{ marginTop: 12 }}>
            <dt>数据库文件</dt>
            <dd><code>{data.dbFile}</code></dd>
            <dt>备份目录</dt>
            <dd><code>{data.dir}</code></dd>
            <dt>上传目录</dt>
            <dd><code>{data.uploadsDir}</code></dd>
          </dl>
        )}
      </div>

      <div className="a-card a-card-flush" style={{ marginBottom: 16 }}>
        <div className="a-card-head" style={{ padding: '14px 16px 0' }}>
          <h2>数据库备份（{data?.items.length ?? 0} 份，共 {fileSize(total)}）</h2>
          <button type="button" className="a-btn" onClick={load}>
            <RefreshCw size={14} aria-hidden="true" /> 刷新
          </button>
        </div>
        <div className="a-table-wrap">
          <table className="a-table">
            <caption className="sr-only">数据库备份列表</caption>
            <thead>
              <tr>
                <th scope="col">文件</th>
                <th scope="col">大小</th>
                <th scope="col">时间</th>
                <th scope="col"><span className="sr-only">操作</span></th>
              </tr>
            </thead>
            <tbody>
              {!data ? (
                <tr><td colSpan={4} className="a-hint" role="status">加载中…</td></tr>
              ) : data.items.length === 0 ? (
                <tr><td colSpan={4} className="a-empty">还没有备份，点右上角「立即备份数据库」</td></tr>
              ) : (
                data.items.map((b) => (
                  <tr key={b.name}>
                    <td><code>{b.name}</code></td>
                    <td>{fileSize(b.bytes)}</td>
                    <td className="a-hint">{dateTime(b.createdAt)}</td>
                    <td>
                      <a className="a-btn" href={`/api/admin/backups/${encodeURIComponent(b.name)}`}>
                        <Download size={14} aria-hidden="true" /> 下载
                      </a>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="a-card" style={{ marginBottom: 16 }}>
        <h2 style={{ marginTop: 0 }}>上传文件</h2>
        <p className="a-hint">
          图片和视频不在数据库里，单独打包成 tar 下载。文件多的时候会比较大，建议在网络好的时候下。
        </p>
        <a className="a-btn" href="/api/admin/backups/uploads.tar">
          <HardDriveDownload size={15} aria-hidden="true" /> 下载全部上传文件（tar）
        </a>
      </div>

      <div className="a-card">
        <h2 style={{ marginTop: 0 }}>怎么恢复</h2>
        <ol style={{ margin: '0 0 0 18px', padding: 0, lineHeight: 1.9 }}>
          <li>先停掉后端服务（PM2 执行 <code>pm2 stop store-api</code>）。</li>
          <li>把下载的备份文件复制到服务器，覆盖 <code>backend/data/store.db</code>。</li>
          <li>顺便删掉同目录下的 <code>store.db-wal</code> 和 <code>store.db-shm</code>，否则旧日志会盖回来。</li>
          <li>重新启动后端，登录后台确认数据。</li>
        </ol>
        <p className="a-hint" style={{ marginBottom: 0 }}>
          恢复不做成一键按钮是有意的：覆盖数据库是不可逆操作，在网页上点错一次就没了。需要的话可以让我改成命令行脚本。
        </p>
      </div>

      {toast.node}
    </>
  )
}
