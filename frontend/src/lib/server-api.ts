// 服务端渲染时读取后端公开接口（只在服务器上运行，不会打包进浏览器）
import { cache } from 'react'
import type { Category, Page, Paged, Post, Product, PublicSettings, Review } from './types'

const BACKEND = process.env.BACKEND_URL || 'http://127.0.0.1:4000'

export class NotFoundError extends Error {}

async function get<T>(path: string): Promise<T> {
  // no-store：后台改完内容，前台刷新就能看到
  const res = await fetch(`${BACKEND}/api/public${path}`, { cache: 'no-store' })
  if (res.status === 404) throw new NotFoundError(path)
  if (!res.ok) throw new Error(`后端接口 ${path} 返回 ${res.status}`)
  return (await res.json()) as T
}

/** 404 转成 null，其他错误继续抛出（交给 error.tsx） */
async function orNull<T>(promise: Promise<T>): Promise<T | null> {
  try {
    return await promise
  } catch (error) {
    if (error instanceof NotFoundError) return null
    throw error
  }
}

// cache()：同一次请求里多个组件调用时只请求一次
export const getSettings = cache(() => get<PublicSettings>('/settings'))
export const getCategories = cache(() => get<Category[]>('/categories'))
export const getPages = cache(() => get<Pick<Page, 'id' | 'title' | 'slug' | 'updatedAt'>[]>('/pages'))

/**
 * Next.js 传进来的动态路由参数可能仍是 URL 编码形式（中文 slug 会变成 %E6%B5%8B…），
 * 先解码一次再编码，避免双重编码导致 404
 */
function seg(slug: string) {
  let decoded = slug
  try {
    decoded = decodeURIComponent(slug)
  } catch {
    // 不是合法的编码串，按原样使用
  }
  return encodeURIComponent(decoded)
}

/** 预览短链带过来的令牌：有就拼到查询串上，草稿内容才能读出来 */
const withPreview = (path: string, token?: string) =>
  token ? `${path}?preview=${encodeURIComponent(token)}` : path

export const getCategory = cache((slug: string) => orNull(get<Category>(`/categories/${seg(slug)}`)))
export const getProduct = cache((slug: string, preview = '') =>
  orNull(get<Product>(withPreview(`/products/${seg(slug)}`, preview))))
export const getPage = cache((slug: string, preview = '') =>
  orNull(get<Page>(withPreview(`/pages/${seg(slug)}`, preview))))
export const getPost = cache((slug: string, preview = '') =>
  orNull(get<Post>(withPreview(`/posts/${seg(slug)}`, preview))))

export const getProductReviews = cache((slug: string) =>
  orNull(get<{ items: Review[]; rating: { count: number; average: number } }>(`/products/${seg(slug)}/reviews`)))

export function listPosts(query: { page?: number; limit?: number } = {}) {  const params = new URLSearchParams()
  if (query.page) params.set('page', String(query.page))
  if (query.limit) params.set('limit', String(query.limit))
  return get<Paged<Post>>(`/posts?${params}`)
}

export interface ProductQuery {
  category?: string
  search?: string
  featured?: boolean
  sort?: string
  page?: number
  limit?: number
}

export function listProducts(query: ProductQuery = {}) {
  const params = new URLSearchParams()
  if (query.category) params.set('category', query.category)
  if (query.search) params.set('search', query.search)
  if (query.featured) params.set('featured', 'true')
  if (query.sort) params.set('sort', query.sort)
  if (query.page) params.set('page', String(query.page))
  if (query.limit) params.set('limit', String(query.limit))
  return get<Paged<Product>>(`/products?${params}`)
}
