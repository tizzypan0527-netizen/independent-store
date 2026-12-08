'use client'

import { useCallback, useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react'
import { RefreshCw, Search, Trash2, Upload, Wand2 } from 'lucide-react'
import { adminApi } from '@/lib/admin-api'
import { fileSize } from '@/lib/format'
import type { ImageOptimizeResult, ImageOptimizeStats, MediaItem, MediaReplaceResult, Paged } from '@/lib/types'

type Kind = 'all' | 'image' | 'video'

export default function MediaPage() {
  const [kind, setKind] = useState<Kind>('all')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [data, setData] = useState<Paged<MediaItem> | null>(null)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')
  const [uploading, setUploading] = useState(false)
  const [over, setOver] = useState(false)
  const [optimize, setOptimize] = useState<ImageOptimizeStats | null>(null)
  const [optimizing, setOptimizing] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const load = useCallback(() => {
    const p = new URLSearchParams({ limit: '100' })
    if (kind !== 'all') p.set('kind', kind)
    if (query) p.set('search', query)
    adminApi.get<Paged<MediaItem>>(`/media?${p}`).then(setData).catch((e: Error) => setError(e.message))
  }, [kind, query])

  useEffect(load, [load])

  useEffect(() => {
    adminApi.get<ImageOptimizeStats>('/media/optimize').then(setOptimize).catch(() => {})
  }, [data])

  /** 把已有的 PNG/JPG 批量转 WebP（引用会一起换掉） */
  const runOptimize = async () => {
    if (!optimize?.pending) return
    if (!window.confirm(`把 ${optimize.pending} 张图片转成 WebP？已引用它们的位置会自动更新，完成后无法还原。`)) return
    setOptimizing(true)
    setError('')
    try {
      const result = await adminApi.post<ImageOptimizeResult>('/media/optimize')
      const saved = result.bytesBefore - result.bytesAfter
      setToast(`转换 ${result.converted} 张，省下 ${fileSize(Math.max(0, saved))}`)
      load()
      adminApi.get<ImageOptimizeStats>('/media/optimize').then(setOptimize).catch(() => {})
    } catch (e) {
      setError(e instanceof Error ? e.message : '转换失败')
    } finally {
      setOptimizing(false)
    }
  }

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(''), 2500)
    return () => clearTimeout(t)
  }, [toast])

  const uploadFiles = async (files: FileList | File[]) => {
    const list = Array.from(files)
    if (!list.length) return
    const form = new FormData()
    list.forEach((f) => form.append('files', f))
    setUploading(true)
    setError('')
    try {
      await adminApi.upload('/media', form)
      setToast(`已上传 ${list.length} 个文件`)
      load()
    } catch (e) {
      setError(e instanceof Error ? e.message : '上传失败')
    } finally {
      setUploading(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setOver(false)
    uploadFiles(e.dataTransfer.files)
  }

  const saveMeta = async (item: MediaItem, alt: string, title: string) => {
    if (alt === item.alt && title === item.title) return
    try {
      const updated = await adminApi.put<MediaItem>(`/media/${item.id}`, { alt, title })
      setData((d) => d && { ...d, items: d.items.map((m) => (m.id === item.id ? updated : m)) })
      setToast('已保存')
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败')
    }
  }

  const remove = async (item: MediaItem) => {
    if (!confirm(`确定删除「${item.originalName}」？已经用到这个文件的商品或页面会显示不出来。`)) return
    try {
      await adminApi.del(`/media/${item.id}`)
      setToast('已删除')
      load()
    } catch (e) {
      setError(e instanceof Error ? e.message : '删除失败')
    }
  }

  const copyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      setToast('链接已复制')
    } catch {
      setToast(url)
    }
  }

  const onSearch = (e: FormEvent) => {
    e.preventDefault()
    setQuery(search.trim())
  }

  /** 替换文件：保持同一条记录，扩展名相同的话网址都不变 */
  const replaceFile = async (item: MediaItem, file: File) => {
    const form = new FormData()
    form.append('file', file)
    try {
      const result = await adminApi.upload<MediaReplaceResult>(`/media/${item.id}/replace`, form)
      setData((d) => d && { ...d, items: d.items.map((m) => (m.id === item.id ? result : m)) })
      setToast(result.replacedInPlace ? '已原地替换，网址不变' : '已替换（扩展名变了，网址已更新，请检查引用）')
    } catch (e) {
      setError(e instanceof Error ? e.message : '替换失败')
    }
  }

  return (
    <>
      <div className="a-page-head">
        <h1>媒体库</h1>
        <div className="a-actions">
          <button type="button" className="a-btn a-btn-primary" onClick={() => inputRef.current?.click()} disabled={uploading}>
            <Upload size={16} aria-hidden="true" /> {uploading ? '上传中…' : '上传文件'}
          </button>
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/gif,image/webp,image/avif,video/mp4,video/webm"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => e.target.files && uploadFiles(e.target.files)}
      />

      <div
        className={`a-dropzone${over ? ' is-over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        把图片或视频拖到这里上传。支持 jpg / png / gif / webp / avif / mp4 / webm，单个文件最大 100MB。
        <br />
        每张图片都建议填写 Alt 文本：它会用在商品页图片上，搜索引擎和 AI 都会读取。
      </div>

      {optimize && optimize.pending > 0 && (
        <div className="a-card" style={{ marginTop: 12, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
          <div style={{ flex: 1, minWidth: 220 }}>
            <strong>{optimize.pending} 张图片还不是 WebP</strong>
            <p className="a-hint" style={{ margin: '4px 0 0' }}>
              共 {fileSize(optimize.bytes)}。转成 WebP 通常能省 60–80% 流量，商品页会明显变快；转换后所有引用都会自动换成新地址。
              新上传的图片已经自动转好了。
            </p>
          </div>
          <button type="button" className="a-btn a-btn-primary" disabled={optimizing} onClick={() => void runOptimize()}>
            <Wand2 size={15} aria-hidden="true" /> {optimizing ? '转换中…' : '一键转成 WebP'}
          </button>
        </div>
      )}

      {error && (
        <p className="a-alert a-alert-error" role="alert" style={{ marginTop: 12 }}>
          {error}
        </p>
      )}

      <div className="a-card a-card-flush" style={{ marginTop: 16 }}>
        <div className="a-tabs" role="tablist" aria-label="文件类型">
          {(['all', 'image', 'video'] as const).map((k) => (
            <button key={k} type="button" role="tab" className="a-tab" aria-selected={kind === k} onClick={() => setKind(k)}>
              {{ all: '全部', image: '图片', video: '视频' }[k]}
            </button>
          ))}
        </div>
        <form className="a-filters" onSubmit={onSearch} role="search" style={{ padding: '0 14px 12px' }}>
          <label className="sr-only" htmlFor="media-search">搜索文件</label>
          <input
            id="media-search"
            className="a-input"
            type="search"
            placeholder="搜索文件名、Alt 文本"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button type="submit" className="a-btn">
            <Search size={15} aria-hidden="true" /> 搜索
          </button>
          {query && (
            <button type="button" className="a-btn" onClick={() => { setSearch(''); setQuery('') }}>
              清除
            </button>
          )}
        </form>
        <div style={{ padding: 14 }}>
          {!data ? (
            <p className="a-hint" role="status">加载中…</p>
          ) : data.items.length === 0 ? (
            <p className="a-empty">{query ? `没有匹配「${query}」的文件` : '还没有文件'}</p>
          ) : (
            <div className="a-media-grid">
              {data.items.map((m) => (
                <MediaCard key={m.id} item={m} onSave={saveMeta} onDelete={remove} onCopy={copyUrl} onReplace={replaceFile} />
              ))}
            </div>
          )}
        </div>
      </div>

      {toast && (
        <div className="a-toast" role="status">
          {toast}
        </div>
      )}
    </>
  )
}

function MediaCard({
  item, onSave, onDelete, onCopy, onReplace,
}: {
  item: MediaItem
  onSave: (item: MediaItem, alt: string, title: string) => void
  onDelete: (item: MediaItem) => void
  onCopy: (url: string) => void
  onReplace: (item: MediaItem, file: File) => void
}) {
  const [alt, setAlt] = useState(item.alt)
  const [title, setTitle] = useState(item.title)
  const replaceInput = useRef<HTMLInputElement>(null)
  const altId = `alt-${item.id}`
  const titleId = `title-${item.id}`
  return (
    <div className="a-media-item">
      <div className="preview">
        {item.kind === 'image' ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.url} alt={item.alt || item.originalName} loading="lazy" />
        ) : (
          <video src={item.url} preload="metadata" muted aria-label={item.originalName} />
        )}
      </div>
      <div className="name" title={item.originalName}>
        {item.originalName} · {fileSize(item.size)}
      </div>
      {item.kind === 'image' && (
        <>
          <label className="sr-only" htmlFor={altId}>
            Alt 文本
          </label>
          <input
            id={altId}
            className="a-input"
            placeholder="Alt 文本（描述图片内容）"
            value={alt}
            maxLength={300}
            onChange={(e) => setAlt(e.target.value)}
            onBlur={() => onSave(item, alt, title)}
          />
        </>
      )}
      <label className="sr-only" htmlFor={titleId}>
        标题
      </label>
      <input
        id={titleId}
        className="a-input"
        placeholder="标题（可选）"
        value={title}
        maxLength={300}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={() => onSave(item, alt, title)}
      />
      <div style={{ display: 'flex', gap: 6 }}>
        <button type="button" className="a-btn" style={{ flex: 1 }} onClick={() => onCopy(item.url)}>
          复制链接
        </button>
        <button
          type="button"
          className="a-icon-btn"
          onClick={() => replaceInput.current?.click()}
          aria-label={`替换 ${item.originalName}`}
          title="用新文件替换（扩展名相同则网址不变）"
        >
          <RefreshCw size={16} aria-hidden="true" />
        </button>
        <button type="button" className="a-icon-btn" onClick={() => onDelete(item)} aria-label={`删除 ${item.originalName}`}>
          <Trash2 size={16} aria-hidden="true" />
        </button>
      </div>
      <input
        ref={replaceInput}
        type="file"
        hidden
        accept={item.kind === 'image' ? 'image/jpeg,image/png,image/gif,image/webp,image/avif' : 'video/mp4,video/webm'}
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) onReplace(item, file)
          if (replaceInput.current) replaceInput.current.value = ''
        }}
      />
    </div>
  )
}
