'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Upload, X } from 'lucide-react'
import { adminApi } from '@/lib/admin-api'
import type { MediaItem, Paged } from '@/lib/types'
import { errorText } from './fields'

interface Props {
  open: boolean
  kind: 'image' | 'video'
  multiple?: boolean
  onClose: () => void
  onSelect: (items: MediaItem[]) => void
}

/** 从媒体库选择图片/视频（也可以在弹窗里直接上传） */
export function MediaPicker({ open, kind, multiple = false, onClose, onSelect }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [items, setItems] = useState<MediaItem[] | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [error, setError] = useState('')
  const [uploading, setUploading] = useState(false)

  const load = useCallback(() => {
    adminApi
      .get<Paged<MediaItem>>(`/media?kind=${kind}&limit=100`)
      .then((r) => setItems(r.items))
      .catch((e) => setError(errorText(e)))
  }, [kind])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      setSelected([])
      setError('')
      load()
      dialog.showModal()
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open, load])

  const toggle = (id: string) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : multiple ? [...s, id] : [id]))

  const upload = async (files: FileList) => {
    if (!files.length) return
    const form = new FormData()
    Array.from(files).forEach((f) => form.append('files', f))
    setUploading(true)
    setError('')
    try {
      const r = await adminApi.upload<{ items: MediaItem[] }>('/media', form)
      const fresh = r.items.filter((m) => m.kind === kind)
      setItems((list) => [...fresh, ...(list ?? [])])
      setSelected((s) => (multiple ? [...fresh.map((m) => m.id), ...s] : fresh[0] ? [fresh[0].id] : s))
    } catch (e) {
      setError(errorText(e, '上传失败'))
    } finally {
      setUploading(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  const confirm = () => {
    const chosen = (items ?? []).filter((m) => selected.includes(m.id))
    // 按勾选顺序返回
    chosen.sort((a, b) => selected.indexOf(a.id) - selected.indexOf(b.id))
    onSelect(chosen)
    onClose()
  }

  const title = kind === 'image' ? '选择图片' : '选择视频'
  const accept = kind === 'image' ? 'image/jpeg,image/png,image/gif,image/webp,image/avif' : 'video/mp4,video/webm'

  return (
    <dialog ref={dialogRef} className="a-dialog" aria-labelledby="media-picker-title" onClose={onClose}>
      <div className="a-dialog-head">
        <h2 id="media-picker-title">{title}</h2>
        <button type="button" className="a-icon-btn" onClick={onClose} aria-label="关闭">
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      <div className="a-dialog-body">
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12 }}>
          <button type="button" className="a-btn" onClick={() => inputRef.current?.click()} disabled={uploading}>
            <Upload size={15} aria-hidden="true" /> {uploading ? '上传中…' : '上传新文件'}
          </button>
          <span className="a-hint">{multiple ? '可以选择多个' : '选择一个'}</span>
          <input ref={inputRef} type="file" multiple accept={accept} className="sr-only" tabIndex={-1} aria-hidden="true"
            onChange={(e) => e.target.files && upload(e.target.files)} />
        </div>
        {error && <p className="a-alert a-alert-error" role="alert" style={{ marginBottom: 12 }}>{error}</p>}
        {!items ? (
          <p className="a-hint" role="status">加载中…</p>
        ) : items.length === 0 ? (
          <p className="a-empty">媒体库里还没有{kind === 'image' ? '图片' : '视频'}，点「上传新文件」添加。</p>
        ) : (
          <div className="a-media-grid">
            {items.map((m) => {
              const isSel = selected.includes(m.id)
              return (
                <button key={m.id} type="button" className={`a-pick${isSel ? ' is-selected' : ''}`} aria-pressed={isSel}
                  onClick={() => toggle(m.id)} title={m.originalName}>
                  <span className="preview">
                    {m.kind === 'image' ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={m.url} alt="" loading="lazy" />
                    ) : (
                      <video src={m.url} preload="metadata" muted />
                    )}
                  </span>
                  <span className="name">{m.alt || m.originalName}</span>
                  {kind === 'image' && !m.alt && <span className="a-badge a-badge-warn">缺 Alt</span>}
                </button>
              )
            })}
          </div>
        )}
      </div>
      <div className="a-dialog-foot">
        <button type="button" className="a-btn" onClick={onClose}>取消</button>
        <button type="button" className="a-btn a-btn-primary" disabled={!selected.length} onClick={confirm}>
          使用所选{selected.length > 1 ? `（${selected.length}）` : ''}
        </button>
      </div>
    </dialog>
  )
}
