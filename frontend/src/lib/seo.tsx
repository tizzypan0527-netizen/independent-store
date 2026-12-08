import type { Metadata } from 'next'
import type { PublicSettings, VideoItem } from './types'

/** 输出 JSON-LD 结构化数据；转义 < 防止内容跳出 script 标签 */
export function JsonLd({ data }: { data: unknown }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }}
    />
  )
}

export function siteBase(settings: PublicSettings): URL | undefined {
  try {
    return new URL(settings.siteUrl)
  } catch {
    return undefined
  }
}

export function absoluteUrl(settings: PublicSettings, path: string) {
  const base = siteBase(settings)
  return base ? new URL(path, base).toString() : path
}

interface PageMetaInput {
  settings: PublicSettings
  /** 后台填写的 Meta Title：填了就原样使用，不再拼店铺名 */
  metaTitle?: string
  /** 没填 Meta Title 时用的名称，会自动拼成「名称 | 店铺名」 */
  fallbackTitle: string
  description?: string
  keywords?: string
  path: string
  image?: string
  type?: 'website' | 'article'
}

/** 统一生成 TKD、canonical 和社交分享卡片 */
export function pageMeta(input: PageMetaInput): Metadata {
  const { settings } = input
  const description = input.description || settings.defaultMetaDescription || settings.storeDescription
  const keywords = input.keywords || settings.defaultMetaKeywords
  const image = input.image ? absoluteUrl(settings, input.image) : undefined
  const title = input.metaTitle || `${input.fallbackTitle} | ${settings.storeName}`
  return {
    title: { absolute: title },
    description,
    keywords: keywords || undefined,
    alternates: { canonical: input.path },
    openGraph: {
      title,
      description,
      url: input.path,
      siteName: settings.storeName,
      type: input.type ?? 'website',
      images: image ? [{ url: image }] : undefined,
    },
    twitter: { card: image ? 'summary_large_image' : 'summary', title, description, images: image ? [image] : undefined },
  }
}

/** 把 YouTube / Vimeo 链接转成嵌入地址；无法识别时返回 null（不渲染） */
export function videoEmbed(video: VideoItem): { kind: 'iframe' | 'video'; src: string } | null {
  if (video.type === 'local') return video.url.startsWith('/uploads/') ? { kind: 'video', src: video.url } : null
  let url: URL
  try {
    url = new URL(video.url)
  } catch {
    return null
  }
  if (video.type === 'youtube') {
    const id =
      url.hostname === 'youtu.be'
        ? url.pathname.slice(1)
        : url.searchParams.get('v') ?? url.pathname.match(/\/(?:embed|shorts|live)\/([\w-]+)/)?.[1]
    return id && /^[\w-]{6,20}$/.test(id) ? { kind: 'iframe', src: `https://www.youtube-nocookie.com/embed/${id}` } : null
  }
  const id = url.pathname.match(/(\d{6,})/)?.[1]
  return id ? { kind: 'iframe', src: `https://player.vimeo.com/video/${id}` } : null
}
