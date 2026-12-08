// Workers 版媒体处理：multer + 本地磁盘 → Hono multipart + R2。
// SVG 仍然不允许上传（可嵌脚本）。
import sanitizeHtml from 'sanitize-html'
import { current } from './db'
import { HttpError } from './http'

const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.avif'])
const VIDEO_EXT = new Set(['.mp4', '.webm'])

export const mediaKind = (filename: string): 'image' | 'video' => {
  const ext = filename.slice(filename.lastIndexOf('.')).toLowerCase()
  return IMAGE_EXT.has(ext) ? 'image' : 'video'
}

/** 文件存储路径规则：uploads/YYYY/MM/uuid.ext */
function makeKey(originalName: string): string {
  const ext = originalName.slice(originalName.lastIndexOf('.')).toLowerCase()
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const id = crypto.randomUUID()
  return `${year}/${month}/${id}${ext}`
}

/** 对外 URL（Worker 代理 R2，格式保持 /uploads/...，前台无需变动） */
export const publicUrl = (key: string) => `/uploads/${key}`

/** 从对外 URL 反推 R2 key */
export const urlToKey = (url: string) => url.startsWith('/uploads/') ? url.slice('/uploads/'.length) : url

export interface UploadResult {
  key: string
  url: string
  kind: 'image' | 'video'
  mime: string
  size: number
  originalName: string
}

/** 把 Hono 解析出的 File 对象上传到 R2，返回元数据 */
export async function uploadFile(file: File): Promise<UploadResult> {
  const name = file.name ?? 'file'
  const ext = name.slice(name.lastIndexOf('.')).toLowerCase()
  if (!IMAGE_EXT.has(ext) && !VIDEO_EXT.has(ext)) {
    throw new HttpError(400, `不支持的文件类型：${ext || '无扩展名'}（支持 jpg/png/gif/webp/avif/mp4/webm）`)
  }
  if (file.size > 100 * 1024 * 1024) {
    throw new HttpError(400, '文件太大（单个最大 100MB）')
  }

  const { env } = current()
  const key = makeKey(name)
  const buffer = await file.arrayBuffer()
  await env.BUCKET.put(key, buffer, {
    httpMetadata: { contentType: file.type || 'application/octet-stream' },
  })

  return {
    key,
    url: publicUrl(key),
    kind: mediaKind(name),
    mime: file.type || 'application/octet-stream',
    size: file.size,
    originalName: name,
  }
}

/** 从 R2 删除一个上传文件 */
export async function removeUpload(url: string): Promise<void> {
  if (!url.startsWith('/uploads/')) return
  const { env } = current()
  const key = urlToKey(url)
  await env.BUCKET.delete(key)
}

/** 富文本（Tiptap 输出）白名单清洗 */
export function sanitizeContent(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: [
      'p', 'br', 'hr', 'strong', 'b', 'em', 'i', 'u', 's', 'mark', 'sub', 'sup', 'a', 'span',
      'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code',
      'img', 'figure', 'figcaption', 'table', 'thead', 'tbody', 'tr', 'th', 'td',
      'iframe', 'video', 'source', 'div',
    ],
    allowedAttributes: {
      a: ['href', 'target', 'rel', 'title'],
      img: ['src', 'alt', 'title', 'width', 'height', 'loading'],
      iframe: ['src', 'width', 'height', 'allow', 'allowfullscreen', 'frameborder', 'title'],
      video: ['src', 'width', 'height', 'controls', 'autoplay', 'muted', 'loop', 'playsinline', 'poster'],
      source: ['src', 'type'],
      td: ['colspan', 'rowspan'],
      th: ['colspan', 'rowspan', 'scope'],
      '*': ['class', 'id', 'style', 'data-*'],
    },
    allowedStyles: {
      '*': {
        'text-align': [/^(left|center|right|justify)$/],
        'color': [/^.+$/],
        'background-color': [/^.+$/],
        'width': [/^\d+(%|px|em|rem)?$/],
        'height': [/^\d+(%|px|em|rem)?$/],
      },
    },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowedSchemesByTag: { img: ['http', 'https', 'data'] },
  })
}
