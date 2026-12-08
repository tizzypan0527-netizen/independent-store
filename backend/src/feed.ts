import * as db from './db'
import * as repo from './repo'
import { getSettings } from './settings'
import { htmlToMarkdown, siteBase } from './seo'

// Google Merchant Center 商品 Feed（RSS 2.0 + g: 命名空间）
// 用于 Google 购物广告和免费商品列表；提交到 Merchant Center 后定期自动抓取。
// 文档：https://support.google.com/merchants/answer/7052112

const CONDITIONS = ['new', 'refurbished', 'used'] as const

function escapeXml(value: string) {
  return String(value)
    // 控制字符会让 Feed 解析失败，先去掉
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/** Google 要求描述是纯文本，不能带 HTML */
function plainText(html: string, fallback: string) {
  const text = htmlToMarkdown(html || '')
    .replace(/[#*_>`]/g, '')
    .replace(/\[(.*?)\]\(.*?\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
  return (text || fallback).slice(0, 5000)
}

export function merchantCondition() {
  const value = getSettings().merchantFeedCondition
  return (CONDITIONS as readonly string[]).includes(value) ? value : 'new'
}

export interface MerchantIssue {
  slug: string
  name: string
  problems: string[]
}

export interface MerchantFeed {
  xml: string
  count: number
  skipped: number
  issues: MerchantIssue[]
  base: string
}

/**
 * 生成 Feed。缺图片、缺价格的商品会被跳过并给出原因，
 * 因为 Merchant Center 会直接拒收这类条目。
 */
export async function merchantFeed(): Promise<MerchantFeed> {
  const s = getSettings()
  const base = siteBase()
  const brand = (s.merchantFeedBrand || s.storeName || '').trim()
  const currency = (s.currency || 'USD').toUpperCase()
  const condition = merchantCondition()
  const products = (await repo.listProducts({ status: 'active', limit: 1000, offset: 0 })).items

  // 一次把所有变体捞出来，避免每个商品查一遍
  const variants = new Map<string, repo.ProductVariant[]>()
  if (products.length) {
    const rows = await db.all<Record<string, unknown>>(
      `SELECT v.*, v.product_id FROM product_variants v
       JOIN products p ON p.id = v.product_id
       WHERE p.status = 'active' ORDER BY v.position`,
    )
    for (const row of rows) {
      const list = variants.get(row.product_id as string) ?? []
      list.push({
        id: row.id as string,
        option1: (row.option1 ?? '') as string,
        option2: (row.option2 ?? '') as string,
        option3: (row.option3 ?? '') as string,
        title: repo.variantTitle({
          option1: (row.option1 ?? '') as string,
          option2: (row.option2 ?? '') as string,
          option3: (row.option3 ?? '') as string,
        }),
        sku: (row.sku ?? '') as string,
        price: (row.price as number | null) ?? null,
        compareAtPrice: (row.compare_at_price as number | null) ?? null,
        costPrice: null,
        stock: (row.stock as number) ?? 0,
        image: (row.image ?? '') as string,
        position: (row.position as number) ?? 0,
      })
      variants.set(row.product_id as string, list)
    }
  }

  const issues: MerchantIssue[] = []
  const items: string[] = []

  for (const product of products) {
    const problems: string[] = []
    const image = product.images.find((img) => img.url)?.url ?? ''
    if (!image) problems.push('缺主图（Merchant Center 必填）')
    if (!(product.price > 0)) problems.push('价格必须大于 0')
    if (!product.name.trim()) problems.push('缺商品名称')
    if (problems.length) {
      issues.push({ slug: product.slug, name: product.name, problems })
      continue
    }

    const link = `${base}/products/${encodeURIComponent(product.slug)}`
    const description = plainText(
      product.contentHtml,
      product.shortDescription || `${product.name} from ${s.storeName}.`,
    )
    const productVariants = variants.get(product.id) ?? []
    const baseLines = (extra: { id: string; title: string; price: number; stock: number; image: string; sku: string; group?: string }) => {
      const lines = [
        '    <item>',
        `      <g:id>${escapeXml(extra.id)}</g:id>`,
        `      <g:title>${escapeXml(extra.title.slice(0, 150))}</g:title>`,
        `      <g:description>${escapeXml(description)}</g:description>`,
        `      <g:link>${escapeXml(link)}</g:link>`,
        `      <g:image_link>${escapeXml(extra.image.startsWith('http') ? extra.image : `${base}${extra.image}`)}</g:image_link>`,
        `      <g:availability>${extra.stock > 0 ? 'in stock' : 'out of stock'}</g:availability>`,
        `      <g:price>${extra.price.toFixed(2)} ${currency}</g:price>`,
        `      <g:condition>${condition}</g:condition>`,
      ]
      if (extra.group) lines.push(`      <g:item_group_id>${escapeXml(extra.group)}</g:item_group_id>`)
      if (brand) lines.push(`      <g:brand>${escapeXml(brand.slice(0, 70))}</g:brand>`)
      if (extra.sku) lines.push(`      <g:mpn>${escapeXml(extra.sku.slice(0, 70))}</g:mpn>`)
      // 分类作为商品类型，帮助 Google 归类
      if (product.category) lines.push(`      <g:product_type>${escapeXml(product.category.name.slice(0, 200))}</g:product_type>`)
      lines.push('    </item>')
      return lines.join('\n')
    }

    if (productVariants.length > 0) {
      // 每个规格单独一条，用 item_group_id 归到同一个商品下（Google 的多规格商品规范）
      for (const variant of productVariants) {
        items.push(
          baseLines({
            id: `${product.id}-${variant.id}`,
            title: `${product.name} - ${variant.title}`,
            price: variant.price ?? product.price,
            stock: variant.stock,
            image: variant.image || image,
            sku: variant.sku || product.sku,
            group: product.id,
          }),
        )
      }
      continue
    }

    items.push(
      baseLines({
        id: product.id,
        title: product.name,
        price: product.price,
        stock: product.stock,
        image,
        sku: product.sku,
      }),
    )
  }

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">',
    '  <channel>',
    `    <title>${escapeXml(s.storeName)}</title>`,
    `    <link>${escapeXml(base)}</link>`,
    `    <description>${escapeXml(s.storeDescription || s.storeTagline)}</description>`,
    ...items,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n')

  return { xml, count: items.length, skipped: issues.length, issues, base }
}

/** 后台预览用：不返回整段 XML，只给统计和问题 */
export async function merchantFeedReport() {
  const feed = await merchantFeed()
  const s = getSettings()
  return {
    enabled: s.merchantFeedEnabled,
    count: feed.count,
    skipped: feed.skipped,
    issues: feed.issues,
    base: feed.base,
    feedUrl: '/feed/google-merchant.xml',
    currency: (s.currency || 'USD').toUpperCase(),
    brand: s.merchantFeedBrand || s.storeName,
    condition: merchantCondition(),
    bytes: new TextEncoder().encode(feed.xml).length,
  }
}
