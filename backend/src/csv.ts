import { all, get } from './db'
import * as repo from './repo'

/**
 * CSV 导入 / 导出（商品）
 *
 * - 导出：全字段扁平一行一个商品，直接用 Excel / Numbers 打开
 * - 导入：按 id → sku → slug 的顺序匹配已有商品；匹配不上就新建（新建一律是草稿，
 *   避免误把一批没检查的商品直接上架）。只更新 CSV 里**出现了的列**，
 *   这样「只导价格」这种局部更新不会把其它字段清空。
 * - 所有写入都走 repo.saveProduct，校验、slug 规则、富文本清洗、变更历史都与后台一致
 */

// ───────── 通用 CSV 读写 ─────────

/** 解析 CSV 文本（RFC 4180：双引号包裹、内部双引号转义、支持换行） */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  // 去掉 BOM，Excel 导出的 UTF-8 CSV 会带
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text

  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        field += ch
      }
      continue
    }
    if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      row.push(field)
      field = ''
    } else if (ch === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else if (ch !== '\r') {
      field += ch
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  // 丢掉整行都是空白的行（Excel 常在末尾留空行）
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''))
}

const escapeCell = (value: unknown): string => {
  const s = value === null || value === undefined ? '' : String(value)
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCsv(rows: unknown[][]): string {
  return rows.map((r) => r.map(escapeCell).join(',')).join('\r\n')
}

// ───────── 商品字段定义 ─────────

/** 表头顺序固定，导入时按表头名字取值，所以列顺序可以随便调 */
export const PRODUCT_CSV_HEADERS = [
  'id', 'name', 'slug', 'status', 'salesMode', 'featured', 'hidePrice', 'moq',
  'price', 'compareAtPrice', 'costPrice', 'sku', 'stock', 'categorySlug', 'tags',
  'shortDescription', 'contentHtml', 'keyPoints', 'faq', 'images', 'videos',
  'metaTitle', 'metaDescription', 'metaKeywords', 'h1', 'ogImage',
] as const

type Header = (typeof PRODUCT_CSV_HEADERS)[number]

const jsonCell = (value: unknown) => JSON.stringify(value ?? null)
const pipeCell = (list: string[]) => list.join(' | ')

const splitPipe = (value: string): string[] =>
  value.split('|').map((s) => s.trim()).filter(Boolean)

/**
 * 解析一个 JSON 单元格；空字符串返回 undefined（表示「这一列没填」），
 * 格式错误抛错让整行失败，避免静默丢数据
 */
function jsonCellParse(value: string, label: string): unknown {
  const text = value.trim()
  if (!text) return undefined
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(`${label} 不是合法的 JSON`)
  }
}

const truthy = (value: string) => /^(1|true|yes|y|是|已上架)$/i.test(value.trim())

/** 导出：所有商品（含草稿、归档）→ CSV 文本（带 UTF-8 BOM，Excel 中文不乱码） */
export async function productsCsvText(): Promise<string> {
  const products = (await all<Record<string, unknown>>(
    `SELECT p.*, c.slug AS category_slug FROM products p
     LEFT JOIN categories c ON c.id = p.category_id
     ORDER BY p.created_at DESC`,
  )).map((r) => repo.productOut(r))

  const rows: unknown[][] = [[...PRODUCT_CSV_HEADERS]]
  for (const p of products) {
    rows.push([
      p.id, p.name, p.slug, p.status, p.salesMode, p.featured ? 1 : 0, p.hidePrice ? 1 : 0, p.moq ?? '',
      p.price, p.compareAtPrice ?? '', p.costPrice ?? '', p.sku, p.stock, p.category?.slug ?? '',
      pipeCell(p.tags), p.shortDescription, p.contentHtml, pipeCell(p.keyPoints),
      jsonCell(p.faq), jsonCell(p.images), jsonCell(p.videos),
      p.metaTitle, p.metaDescription, p.metaKeywords, p.h1, p.ogImage,
    ])
  }
  return '﻿' + toCsv(rows)
}

/** 下载用的空模板：只有表头 + 一行示例 */
export function productsCsvTemplate(): string {
  const rows: unknown[][] = [
    [...PRODUCT_CSV_HEADERS],
    ['', 'Example product', '', 'draft', 'both', 0, 0, '',
      19.9, '', '', 'SKU-001', 100, '',
      'new | bestseller', 'One-line summary shown under the title.',
      '<p>Full description here.</p>', 'Point one | Point two',
      JSON.stringify([{ question: 'Is it in stock?', answer: 'Yes.' }]),
      JSON.stringify([{ url: '/uploads/2026/01/example.jpg', alt: 'Example', title: '' }]),
      '[]', 'SEO title', 'SEO description', 'keyword one, keyword two', 'Page H1', ''],
  ]
  return '﻿' + toCsv(rows)
}

export interface ImportResult {
  created: number
  updated: number
  failed: { line: number; message: string }[]
  /** 非致命提醒，例如分类找不到时被清空 */
  warnings: { line: number; message: string }[]
}

/**
 * 导入 CSV。行号是「在文件里的行号」（表头算第 1 行），方便对照 Excel。
 */
export async function importProductsCsv(text: string): Promise<ImportResult> {
  const table = parseCsv(text)
  if (table.length < 2) throw Object.assign(new Error('CSV 里没有数据行'), { status: 400 })

  const header = table[0].map((h) => h.trim())
  const index = new Map<string, number>()
  header.forEach((h, i) => index.set(h, i))
  // 至少要有一列能定位商品（新建时 name 是必填，更新时 id/slug/sku 任选）
  if (!['name', 'id', 'slug', 'sku'].some((key) => index.has(key))) {
    throw Object.assign(new Error('CSV 至少要包含 id、slug、sku、name 中的一列'), { status: 400 })
  }

  const result: ImportResult = { created: 0, updated: 0, failed: [], warnings: [] }
  const known = new Set(PRODUCT_CSV_HEADERS as readonly string[])
  for (const h of header) {
    if (h && !known.has(h)) result.warnings.push({ line: 1, message: `未知列「${h}」已忽略` })
  }

  const cell = (row: string[], key: Header): string | undefined => {
    const i = index.get(key)
    if (i === undefined) return undefined // 这一列没出现 → 不改
    return (row[i] ?? '').trim()
  }

  // 按 slug 找 id，用于匹配
  const idBySlug = new Map<string, string>()
  for (const r of await all<{ id: string; slug: string }>('SELECT id, slug FROM products')) {
    idBySlug.set(r.slug, r.id)
  }
  const idBySku = new Map<string, string>()
  for (const r of await all<{ id: string; sku: string | null }>("SELECT id, sku FROM products WHERE sku IS NOT NULL AND sku != ''")) {
    idBySku.set(String(r.sku).trim().toLowerCase(), r.id)
  }
  const categoryBySlug = new Map<string, string>()
  for (const r of await all<{ id: string; slug: string }>('SELECT id, slug FROM categories')) {
    categoryBySlug.set(r.slug, r.id)
  }

  for (let line = 2; line <= table.length; line++) {
    const row = table[line - 1]
    try {
      // ① 找到要更新的商品
      let targetId: string | undefined
      const rawId = cell(row, 'id')
      if (rawId !== undefined && rawId && await get('SELECT 1 FROM products WHERE id = ?', rawId)) targetId = rawId
      if (!targetId) {
        const rawSlug = cell(row, 'slug')
        if (rawSlug) targetId = idBySlug.get(rawSlug)
      }
      if (!targetId) {
        const rawSku = cell(row, 'sku')
        if (rawSku) targetId = idBySku.get(rawSku.toLowerCase())
      }

      // ② 以现有值为底，再覆盖 CSV 里出现的列（局部更新不清空别的字段）
      const current = targetId ? await repo.getProduct('id', targetId) : null
      const body: Record<string, unknown> = current ? { ...current, categoryId: current.categoryId } : {}

      const setIf = (key: Header, apply: (v: string) => void) => {
        const v = cell(row, key)
        if (v !== undefined) apply(v)
      }

      setIf('name', (v) => { if (v) body.name = v })
      setIf('slug', (v) => { if (v) body.slug = v })
      setIf('status', (v) => { if (v) body.status = v })
      setIf('salesMode', (v) => { if (v) body.salesMode = v })
      setIf('featured', (v) => { body.featured = truthy(v) })
      setIf('hidePrice', (v) => { body.hidePrice = truthy(v) })
      setIf('moq', (v) => { body.moq = v === '' ? null : Number(v) })
      setIf('price', (v) => { if (v !== '') body.price = Number(v.replace(/[^0-9.\-]/g, '')) })
      setIf('compareAtPrice', (v) => { body.compareAtPrice = v === '' ? null : Number(v.replace(/[^0-9.\-]/g, '')) })
      setIf('costPrice', (v) => { body.costPrice = v === '' ? null : Number(v.replace(/[^0-9.\-]/g, '')) })
      setIf('sku', (v) => { body.sku = v })
      setIf('stock', (v) => { if (v !== '') body.stock = Number(v) })
      setIf('categorySlug', (v) => {
        if (v === '') {
          body.categoryId = null
          return
        }
        const id = categoryBySlug.get(v)
        if (!id) {
          result.warnings.push({ line, message: `分类「${v}」不存在，已忽略该行分类` })
          return
        }
        body.categoryId = id
      })
      setIf('tags', (v) => { body.tags = splitPipe(v) })
      setIf('shortDescription', (v) => { body.shortDescription = v })
      setIf('contentHtml', (v) => { body.contentHtml = v })
      setIf('keyPoints', (v) => { body.keyPoints = splitPipe(v) })
      setIf('faq', (v) => {
        const parsed = jsonCellParse(v, 'faq')
        body.faq = parsed
      })
      setIf('images', (v) => { body.images = jsonCellParse(v, 'images') })
      setIf('videos', (v) => { body.videos = jsonCellParse(v, 'videos') })
      setIf('metaTitle', (v) => { body.metaTitle = v })
      setIf('metaDescription', (v) => { body.metaDescription = v })
      setIf('metaKeywords', (v) => { body.metaKeywords = v })
      setIf('h1', (v) => { body.h1 = v })
      setIf('ogImage', (v) => { body.ogImage = v })

      if (!targetId) {
        // 新建：没写价格时给 0，没写状态时强制草稿，避免误上架
        if (body.price === undefined) body.price = 0
        if (!body.status) body.status = 'draft'
        if (!body.name) throw new Error('新建商品必须有 name')
      }

      const saved = await repo.saveProduct(body, targetId)
      if (targetId) {
        result.updated++
      } else {
        result.created++
        idBySlug.set(saved.slug, saved.id)
        if (saved.sku) idBySku.set(saved.sku.toLowerCase(), saved.id)
      }
    } catch (error) {
      result.failed.push({ line, message: error instanceof Error ? error.message : '未知错误' })
    }
  }

  return result
}
