import * as db from './db'
import { HttpError } from './http'
import { sanitizeContent } from './media'
import { captureBefore, recordRevision } from './revisions'
import { newId, notFound, nowIso, parseJson, slugify, uniqueSlug } from './lib/util'
import {
  bool, faqList, imageList, int, num, oneOf, requiredStr, safeUrl, str, strList, videoList,
} from './lib/validate'

// ───────── 通用 ─────────

type SlugTable = 'products' | 'categories' | 'pages' | 'posts'

async function slugTaken(table: SlugTable, slug: string, excludeId?: string) {
  return !!(await db.get(`SELECT 1 FROM ${table} WHERE slug = ? AND id != ?`, slug, excludeId ?? ''))
}

/**
 * 用户填了 slug 就校验唯一；编辑时留空则保留原 slug（改名不改网址，避免 SEO 损失）；
 * 新建时留空就按名称自动生成并去重
 */
async function resolveSlug(table: SlugTable, input: unknown, fallbackName: string, id?: string) {
  const wanted = slugify(str(input, 200) ?? '')
  if (wanted) {
    if (await slugTaken(table, wanted, id)) throw new HttpError(409, `URL 别名 "${wanted}" 已被占用`)
    return wanted
  }
  if (id) {
    const existing = await db.get<{ slug: string }>(`SELECT slug FROM ${table} WHERE id = ?`, id)
    if (existing) return existing.slug
  }
  return uniqueSlug(async (slug) => slugTaken(table, slug, id), fallbackName)
}

const seoFields = (b: Record<string, unknown>) => ({
  meta_title: str(b.metaTitle, 200),
  meta_description: str(b.metaDescription, 500),
  meta_keywords: str(b.metaKeywords, 300),
  h1: str(b.h1, 200),
})

const seoOut = (r: db.Row) => ({
  metaTitle: r.meta_title ?? '',
  metaDescription: r.meta_description ?? '',
  metaKeywords: r.meta_keywords ?? '',
  h1: r.h1 ?? '',
})

async function upsert(table: string, id: string | undefined, data: Record<string, db.Param>) {
  const now = nowIso()
  if (id) {
    const keys = Object.keys(data)
    const result = await db.run(
      `UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`,
      ...keys.map((k) => data[k]), now, id,
    )
    if (result.meta.changes === 0) throw new HttpError(404, '记录不存在')
    return id
  }
  const newRowId = newId()
  const row = { id: newRowId, ...data, created_at: now, updated_at: now }
  const keys = Object.keys(row)
  await db.run(
    `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`,
    ...keys.map((k) => (row as Record<string, db.Param>)[k]),
  )
  return newRowId
}

/** 首次变成 active 时记录发布时间 */
async function publishedAt(table: string, id: string | undefined, status: string): Promise<string | null> {
  const prev = id ? await db.get<{ published_at: string | null }>(`SELECT published_at FROM ${table} WHERE id = ?`, id) : undefined
  if (prev?.published_at) return prev.published_at
  return status === 'active' ? nowIso() : null
}

// ───────── 分类 ─────────

export function categoryOut(r: db.Row) {
  return {
    id: r.id as string,
    name: r.name as string,
    slug: r.slug as string,
    description: r.description ?? '',
    image: r.image ?? '',
    parentId: r.parent_id ?? null,
    sortOrder: r.sort_order as number,
    productCount: (r.product_count as number | undefined) ?? undefined,
    ...seoOut(r),
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
  }
}

export async function listCategories(onlyActiveCounts = false) {
  const countFilter = onlyActiveCounts ? "AND p.status = 'active'" : ''
  return (await db.all(
    `SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id ${countFilter}) AS product_count
     FROM categories c ORDER BY c.sort_order, c.name`,
  )).map(categoryOut)
}

export async function getCategory(by: 'id' | 'slug', value: string) {
  const r = await db.get(`SELECT * FROM categories WHERE ${by} = ?`, value)
  return r ? categoryOut(r) : null
}

export async function saveCategory(body: Record<string, unknown>, id?: string) {
  const name = requiredStr(body.name, '分类名称', 100)
  const parentId = str(body.parentId, 64)
  if (parentId && parentId === id) throw new HttpError(400, '不能把分类设为自己的上级')
  if (parentId && !(await db.get('SELECT 1 FROM categories WHERE id = ?', parentId))) throw new HttpError(400, '上级分类不存在')
  // 防止循环：不能把分类挂到它自己的子孙分类下面
  if (parentId && id) {
    let cursor: string | null = parentId
    for (let depth = 0; cursor && depth < 50; depth++) {
      if (cursor === id) throw new HttpError(400, '不能把分类移动到它自己的子分类下面')
      cursor = (await db.get<{ parent_id: string | null }>('SELECT parent_id FROM categories WHERE id = ?', cursor))?.parent_id ?? null
    }
  }
  const savedId = await upsert('categories', id, {
    name,
    slug: await resolveSlug('categories', body.slug, name, id),
    description: str(body.description, 2000),
    image: safeUrl(body.image),
    parent_id: parentId,
    sort_order: int(body.sortOrder, '排序'),
    ...seoFields(body),
  })
  return (await getCategory('id', savedId))!
}

export async function deleteCategory(id: string) {
  if ((await db.run('DELETE FROM categories WHERE id = ?', id)).meta.changes === 0) throw new HttpError(404, '分类不存在')
}

// ───────── 商品 ─────────

export const PRODUCT_STATUS = ['draft', 'active', 'archived'] as const
/** retail=只零售（加购物车）；inquiry=只询盘（B2B）；both=两者都显示 */
export const SALES_MODES = ['retail', 'inquiry', 'both'] as const

// ───────── 商品变体 ─────────

export interface ProductVariant {
  id: string
  option1: string
  option2: string
  option3: string
  /** 展示用标题，例如 "E26 / 2-pack" */
  title: string
  sku: string
  /** 为空表示沿用商品主价格 */
  price: number | null
  compareAtPrice: number | null
  costPrice: number | null
  stock: number
  image: string
  position: number
}

export const variantTitle = (v: { option1: string; option2: string; option3: string }) =>
  [v.option1, v.option2, v.option3].filter(Boolean).join(' / ')

function variantOut(r: db.Row): ProductVariant {
  return {
    id: r.id as string,
    option1: (r.option1 ?? '') as string,
    option2: (r.option2 ?? '') as string,
    option3: (r.option3 ?? '') as string,
    title: variantTitle({
      option1: (r.option1 ?? '') as string,
      option2: (r.option2 ?? '') as string,
      option3: (r.option3 ?? '') as string,
    }),
    sku: (r.sku ?? '') as string,
    price: (r.price as number | null) ?? null,
    compareAtPrice: (r.compare_at_price as number | null) ?? null,
    costPrice: (r.cost_price as number | null) ?? null,
    stock: (r.stock as number) ?? 0,
    image: (r.image ?? '') as string,
    position: (r.position as number) ?? 0,
  }
}

export async function listVariants(productId: string): Promise<ProductVariant[]> {
  return (await db.all('SELECT * FROM product_variants WHERE product_id = ? ORDER BY position, created_at', productId)).map(variantOut)
}

export async function getVariant(id: string): Promise<ProductVariant | null> {
  const r = await db.get(`SELECT v.*, p.id AS pid FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.id = ?`, id)
  return r ? variantOut(r) : null
}

interface VariantInput {
  id?: string
  option1: string
  option2: string
  option3: string
  sku: string
  price: number | null
  compareAtPrice: number | null
  costPrice: number | null
  stock: number
  image: string
}

/** 校验并清洗前端传来的变体数组（最多 200 个，同名组合去重） */
function variantInputs(raw: unknown): VariantInput[] {
  if (!Array.isArray(raw)) return []
  const out: VariantInput[] = []
  const seen = new Set<string>()
  for (const entry of raw.slice(0, 200)) {
    const item = (entry ?? {}) as Record<string, unknown>
    const option1 = str(item.option1, 80) ?? ''
    const option2 = str(item.option2, 80) ?? ''
    const option3 = str(item.option3, 80) ?? ''
    if (!option1) continue
    const key = `${option1}|${option2}|${option3}`.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push({
      id: typeof item.id === 'string' && item.id ? item.id : undefined,
      option1, option2, option3,
      sku: str(item.sku, 100) ?? '',
      price: num(item.price, '变体价格'),
      compareAtPrice: num(item.compareAtPrice, '变体原价'),
      costPrice: num(item.costPrice, '变体成本价'),
      stock: Math.max(0, int(item.stock, '变体库存')),
      image: safeUrl(item.image) ?? '',
    })
  }
  return out
}

/** 把变体写入数据库：有 id 的更新、没 id 的新建、没出现在列表里的删掉 */
async function syncVariants(productId: string, inputs: VariantInput[]) {
  const now = nowIso()
  const keep = new Set<string>()
  for (const [index, v] of inputs.entries()) {
    if (v.id) {
      const found = await db.get('SELECT id FROM product_variants WHERE id = ? AND product_id = ?', v.id, productId)
      if (found) {
        keep.add(v.id)
        await db.run(
          `UPDATE product_variants SET option1 = ?, option2 = ?, option3 = ?, sku = ?, price = ?,
             compare_at_price = ?, cost_price = ?, stock = ?, image = ?, position = ?, updated_at = ?
           WHERE id = ?`,
          v.option1, v.option2, v.option3, v.sku, v.price, v.compareAtPrice, v.costPrice, v.stock, v.image,
          index, now, v.id,
        )
        continue
      }
    }
    const id = newId()
    keep.add(id)
    await db.run(
      `INSERT INTO product_variants (id, product_id, option1, option2, option3, sku, price, compare_at_price,
        cost_price, stock, image, position, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, productId, v.option1, v.option2, v.option3, v.sku, v.price, v.compareAtPrice, v.costPrice, v.stock, v.image,
      index, now, now,
    )
  }
  // 删掉这次没提交的（用户在后台删掉的那几行）
  const existing = await db.all<{ id: string }>('SELECT id FROM product_variants WHERE product_id = ?', productId)
  for (const row of existing) {
    if (!keep.has(row.id)) await db.run('DELETE FROM product_variants WHERE id = ?', row.id)
  }
}

export function productOut(r: db.Row) {
  return {
    id: r.id as string,
    name: r.name as string,
    slug: r.slug as string,
    status: r.status as (typeof PRODUCT_STATUS)[number],
    featured: !!r.featured,
    salesMode: (r.sales_mode ?? 'both') as (typeof SALES_MODES)[number],
    hidePrice: !!r.hide_price,
    moq: (r.moq as number | null) ?? null,
    price: r.price as number,
    compareAtPrice: (r.compare_at_price as number | null) ?? null,
    costPrice: (r.cost_price as number | null) ?? null,
    sku: r.sku ?? '',
    stock: r.stock as number,
    categoryId: r.category_id ?? null,
    category: r.category_name ? { name: r.category_name as string, slug: r.category_slug as string } : null,
    tags: parseJson<string[]>(r.tags, []),
    /** 选项组名称，例如 ["Base type","Pack size"] */
    options: parseJson<string[]>(r.options, []),
    variantCount: Number(r.variant_count ?? 0),
    shortDescription: r.short_description ?? '',
    contentHtml: r.content_html as string,
    keyPoints: parseJson<string[]>(r.key_points, []),
    faq: parseJson<{ question: string; answer: string }[]>(r.faq, []),
    images: parseJson<{ url: string; alt: string; title: string }[]>(r.images, []),
    videos: parseJson<{ type: string; url: string; title: string }[]>(r.videos, []),
    ...seoOut(r),
    ogImage: r.og_image ?? '',
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
    publishedAt: r.published_at ?? null,
  }
}
export type ProductBase = ReturnType<typeof productOut>
/** 单条读取时带上变体明细；列表接口不带（避免 N+1） */
export type Product = ProductBase & { variants: ProductVariant[] }

const PRODUCT_SELECT = `SELECT p.*, c.name AS category_name, c.slug AS category_slug,
    (SELECT COUNT(*) FROM product_variants v WHERE v.product_id = p.id) AS variant_count
  FROM products p LEFT JOIN categories c ON c.id = p.category_id`

export interface ProductQuery {
  status?: string
  search?: string
  categorySlug?: string
  featured?: boolean
  sort?: string
  limit: number
  offset: number
}

const SORTS: Record<string, string> = {
  newest: 'p.created_at DESC',
  updated: 'p.updated_at DESC',
  price_asc: 'p.price ASC',
  price_desc: 'p.price DESC',
  name: 'p.name COLLATE NOCASE ASC',
}

export async function listProducts(q: ProductQuery) {
  const where: string[] = []
  const params: db.Param[] = []
  if (q.status) { where.push('p.status = ?'); params.push(q.status) }
  if (q.featured) where.push('p.featured = 1')
  if (q.categorySlug) { where.push('c.slug = ?'); params.push(q.categorySlug) }
  if (q.search) {
    where.push('(p.name LIKE ? OR p.sku LIKE ? OR p.short_description LIKE ?)')
    const like = `%${q.search.replace(/[%_]/g, '')}%`
    params.push(like, like, like)
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const total = ((await db.get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM products p LEFT JOIN categories c ON c.id = p.category_id ${whereSql}`, ...params,
  ))?.n) ?? 0
  const items = (await db.all(
    `${PRODUCT_SELECT} ${whereSql} ORDER BY ${SORTS[q.sort ?? ''] ?? SORTS.newest} LIMIT ? OFFSET ?`,
    ...params, q.limit, q.offset,
  )).map(productOut)
  return { items, total }
}

export async function getProduct(by: 'id' | 'slug', value: string): Promise<Product | null> {
  const r = await db.get(`${PRODUCT_SELECT} WHERE p.${by} = ?`, value)
  if (!r) return null
  const base = productOut(r)
  return { ...base, variants: await listVariants(base.id) }
}

export async function statusCounts() {
  const rows = await db.all<{ status: string; n: number }>('SELECT status, COUNT(*) AS n FROM products GROUP BY status')
  const counts: Record<string, number> = { all: 0, draft: 0, active: 0, archived: 0 }
  for (const r of rows) { counts[r.status] = r.n; counts.all += r.n }
  return counts
}

export async function saveProduct(body: Record<string, unknown>, id?: string) {
  const name = requiredStr(body.name, '商品名称', 200)
  const status = oneOf(body.status, PRODUCT_STATUS, 'draft')
  const categoryId = str(body.categoryId, 64)
  if (categoryId && !(await db.get('SELECT 1 FROM categories WHERE id = ?', categoryId))) throw new HttpError(400, '分类不存在')
  const moq = num(body.moq, '最小起订量')

  const options = strList(body.options, 3, 40)
  const variants = variantInputs(body.variants)
  if (variants.length > 0 && options.length === 0) throw new HttpError(400, '请先填写规格名称（例如「螺口类型」）')
  const hasVariants = variants.length > 0
  const variantStock = variants.reduce((sum, v) => sum + v.stock, 0)

  const before = await captureBefore('product', id)
  const savedId = await upsert('products', id, {
    name,
    slug: await resolveSlug('products', body.slug, name, id),
    status,
    featured: bool(body.featured) ? 1 : 0,
    sales_mode: oneOf(body.salesMode, SALES_MODES, 'both'),
    hide_price: bool(body.hidePrice) ? 1 : 0,
    moq: moq === null ? null : Math.max(1, Math.trunc(moq)),
    price: num(body.price, '价格', { allowNull: false })!,
    compare_at_price: num(body.compareAtPrice, '原价'),
    cost_price: num(body.costPrice, '成本价'),
    sku: str(body.sku, 100),
    stock: hasVariants ? variantStock : int(body.stock, '库存'),
    options: JSON.stringify(options),
    has_variants: hasVariants ? 1 : 0,
    category_id: categoryId,
    tags: JSON.stringify(strList(body.tags, 30, 50)),
    short_description: str(body.shortDescription, 1000),
    content_html: sanitizeContent(str(body.contentHtml, 200_000) ?? ''),
    key_points: JSON.stringify(strList(body.keyPoints, 10, 300)),
    faq: JSON.stringify(faqList(body.faq)),
    images: JSON.stringify(imageList(body.images)),
    videos: JSON.stringify(videoList(body.videos)),
    og_image: safeUrl(body.ogImage),
    published_at: await publishedAt('products', id, status),
    ...seoFields(body),
  })
  await syncVariants(savedId, hasVariants ? variants : [])
  await recordRevision('product', savedId, before)
  return (await getProduct('id', savedId))!
}

export async function bulkUpdateProducts(ids: string[], action: string) {
  const map: Record<string, string> = {
    activate: "status = 'active', published_at = COALESCE(published_at, ?)",
    draft: "status = 'draft'",
    archive: "status = 'archived'",
    feature: 'featured = 1',
    unfeature: 'featured = 0',
    mode_retail: "sales_mode = 'retail'",
    mode_inquiry: "sales_mode = 'inquiry'",
    mode_both: "sales_mode = 'both'",
  }
  if (action === 'delete') {
    await db.tx(async (q) => { for (const id of ids) q.run('DELETE FROM products WHERE id = ?', id) })
    return
  }
  const set = map[action]
  if (!set) throw new HttpError(400, '未知的批量操作')
  const now = nowIso()
  await db.tx(async (q) => {
    for (const id of ids) {
      if (action === 'activate') q.run(`UPDATE products SET ${set}, updated_at = ? WHERE id = ?`, now, now, id)
      else q.run(`UPDATE products SET ${set}, updated_at = ? WHERE id = ?`, now, id)
    }
  })
}

export async function deleteProduct(id: string) {
  if ((await db.run('DELETE FROM products WHERE id = ?', id)).meta.changes === 0) throw new HttpError(404, '商品不存在')
}

/**
 * 复制商品：用于「同系列再来一款」。
 * 新商品固定是草稿（避免半成品出现在前台），slug 自动加 -copy 后缀，
 * 推荐位清空，创建时间重新算。
 */
export async function duplicateProduct(id: string) {
  const source = (await getProduct('id', id)) ?? notFound('商品')
  const name = `${source.name} (copy)`.slice(0, 200)
  const slug = await uniqueSlug(async (s) => slugTaken('products', s), `${source.slug}-copy`)
  return saveProduct({
    name,
    slug,
    status: 'draft',
    featured: false,
    salesMode: source.salesMode,
    hidePrice: source.hidePrice,
    moq: source.moq,
    price: source.price,
    compareAtPrice: source.compareAtPrice,
    costPrice: source.costPrice,
    sku: source.sku ? `${source.sku}-copy` : '',
    stock: source.stock,
    categoryId: source.categoryId,
    tags: source.tags,
    shortDescription: source.shortDescription,
    contentHtml: source.contentHtml,
    keyPoints: source.keyPoints,
    faq: source.faq,
    images: source.images,
    videos: source.videos,
    options: source.options,
    variants: source.variants.map((v) => ({
      option1: v.option1, option2: v.option2, option3: v.option3,
      sku: v.sku, price: v.price, compareAtPrice: v.compareAtPrice,
      costPrice: v.costPrice, stock: v.stock, image: v.image,
    })),
    ogImage: source.ogImage,
    metaTitle: source.metaTitle,
    metaDescription: source.metaDescription,
    metaKeywords: source.metaKeywords,
    h1: source.h1,
  })
}

// ───────── 页面 ─────────

export function pageOut(r: db.Row) {
  return {
    id: r.id as string,
    title: r.title as string,
    slug: r.slug as string,
    status: r.status as 'draft' | 'active',
    contentHtml: r.content_html as string,
    keyPoints: parseJson<string[]>(r.key_points, []),
    faq: parseJson<{ question: string; answer: string }[]>(r.faq, []),
    ...seoOut(r),
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
    publishedAt: r.published_at ?? null,
  }
}

export const listPages = async (onlyActive = false) =>
  (await db.all(`SELECT * FROM pages ${onlyActive ? "WHERE status = 'active'" : ''} ORDER BY title`)).map(pageOut)

export async function getPage(by: 'id' | 'slug', value: string) {
  const r = await db.get(`SELECT * FROM pages WHERE ${by} = ?`, value)
  return r ? pageOut(r) : null
}

export async function savePage(body: Record<string, unknown>, id?: string) {
  const title = requiredStr(body.title, '页面标题', 200)
  const status = oneOf(body.status, ['draft', 'active'] as const, 'draft')
  const before = await captureBefore('page', id)
  const savedId = await upsert('pages', id, {
    title,
    slug: await resolveSlug('pages', body.slug, title, id),
    status,
    content_html: sanitizeContent(str(body.contentHtml, 200_000) ?? ''),
    key_points: JSON.stringify(strList(body.keyPoints, 10, 300)),
    faq: JSON.stringify(faqList(body.faq)),
    published_at: await publishedAt('pages', id, status),
    ...seoFields(body),
  })
  await recordRevision('page', savedId, before)
  return (await getPage('id', savedId))!
}

export async function deletePage(id: string) {
  if ((await db.run('DELETE FROM pages WHERE id = ?', id)).meta.changes === 0) throw new HttpError(404, '页面不存在')
}

// ───────── 博客文章 ─────────

export function postOut(r: db.Row) {
  return {
    id: r.id as string,
    title: r.title as string,
    slug: r.slug as string,
    status: r.status as 'draft' | 'active',
    excerpt: r.excerpt ?? '',
    coverImage: r.cover_image ?? '',
    coverAlt: r.cover_alt ?? '',
    author: r.author ?? '',
    tags: parseJson<string[]>(r.tags, []),
    contentHtml: r.content_html as string,
    keyPoints: parseJson<string[]>(r.key_points, []),
    faq: parseJson<{ question: string; answer: string }[]>(r.faq, []),
    ...seoOut(r),
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
    publishedAt: r.published_at ?? null,
  }
}

export async function listPosts(q: { onlyActive?: boolean; search?: string; limit: number; offset: number }) {
  const where: string[] = []
  const params: db.Param[] = []
  if (q.onlyActive) where.push("status = 'active'")
  if (q.search) {
    where.push('(title LIKE ? OR excerpt LIKE ?)')
    const like = `%${q.search.replace(/[%_]/g, '')}%`
    params.push(like, like)
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const total = ((await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM posts ${whereSql}`, ...params))?.n) ?? 0
  const order = q.onlyActive ? 'COALESCE(published_at, created_at) DESC' : 'updated_at DESC'
  const items = (await db.all(`SELECT * FROM posts ${whereSql} ORDER BY ${order} LIMIT ? OFFSET ?`, ...params, q.limit, q.offset)).map(postOut)
  return { items, total }
}

export async function getPost(by: 'id' | 'slug', value: string) {
  const r = await db.get(`SELECT * FROM posts WHERE ${by} = ?`, value)
  return r ? postOut(r) : null
}

export async function savePost(body: Record<string, unknown>, id?: string) {
  const title = requiredStr(body.title, '文章标题', 200)
  const status = oneOf(body.status, ['draft', 'active'] as const, 'draft')
  const before = await captureBefore('post', id)
  const savedId = await upsert('posts', id, {
    title,
    slug: await resolveSlug('posts', body.slug, title, id),
    status,
    excerpt: str(body.excerpt, 500),
    cover_image: safeUrl(body.coverImage),
    cover_alt: str(body.coverAlt, 300),
    author: str(body.author, 100),
    tags: JSON.stringify(strList(body.tags, 30, 50)),
    content_html: sanitizeContent(str(body.contentHtml, 200_000) ?? ''),
    key_points: JSON.stringify(strList(body.keyPoints, 10, 300)),
    faq: JSON.stringify(faqList(body.faq)),
    published_at: await publishedAt('posts', id, status),
    ...seoFields(body),
  })
  await recordRevision('post', savedId, before)
  return (await getPost('id', savedId))!
}

export async function deletePost(id: string) {
  if ((await db.run('DELETE FROM posts WHERE id = ?', id)).meta.changes === 0) throw new HttpError(404, '文章不存在')
}

// ───────── 媒体库 ─────────

export function mediaOut(r: db.Row) {
  return {
    id: r.id as string,
    url: r.url as string,
    kind: r.kind as 'image' | 'video',
    mime: r.mime as string,
    size: r.size as number,
    originalName: r.original_name ?? '',
    alt: r.alt ?? '',
    title: r.title ?? '',
    createdAt: r.created_at as string,
  }
}

export const listMedia = async (search = '', kind?: string) => {
  const where: string[] = []
  const params: db.Param[] = []
  if (search) { where.push('original_name LIKE ?'); params.push(`%${search}%`) }
  if (kind === 'image' || kind === 'video') { where.push('kind = ?'); params.push(kind) }
  const sql = where.length ? `WHERE ${where.join(' AND ')}` : ''
  return (await db.all(`SELECT * FROM media ${sql} ORDER BY created_at DESC LIMIT 500`, ...params)).map(mediaOut)
}
