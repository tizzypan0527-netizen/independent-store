import { getSettings } from './settings'

/**
 * 分区运费与税费
 *
 * 背景：独立站卖给不同国家，运费差很多（美国 $9.9、欧洲 $14、中东 $18），
 * 税费也不一样（欧盟含 VAT、美国各州 sales tax）。原来的「统一运费 + 满额免运」
 * 只够跑通流程，真正发货会被运费吃掉利润。
 *
 * 规则存在设置里（JSON），没配分区时自动回落到原来的统一运费，保证向后兼容。
 *
 * 设置结构：
 *   shippingZones = [{ name, countries[], rate, perItem, freeOver }]
 *   taxZones      = [{ name, countries[], rate }]
 * countries 里写国家名（和结账页下拉框里的名字一致），"*" 表示「其余所有国家」。
 */

export interface ShippingZone {
  name: string
  countries: string[]
  /** 基础运费 */
  rate: number
  /** 每件加收（可选） */
  perItem: number
  /** 满多少免运费，0 表示不免 */
  freeOver: number
}

export interface TaxZone {
  name: string
  countries: string[]
  /** 百分比，例如 20 表示 20% */
  rate: number
}

const num = (value: unknown): number => {
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? n : 0
}

function parseArray<T>(raw: string, map: (item: Record<string, unknown>) => T | null): T[] {
  try {
    const parsed = JSON.parse(raw || '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.map((item) => map((item ?? {}) as Record<string, unknown>)).filter((v): v is T => v !== null)
  } catch {
    return []
  }
}

const toCountries = (value: unknown): string[] =>
  Array.isArray(value) ? value.map((v) => String(v).trim()).filter(Boolean) : []

export function shippingZones(): ShippingZone[] {
  return parseArray(getSettings().shippingZones, (item) => {
    const name = String(item.name ?? '').trim()
    const countries = toCountries(item.countries)
    if (!name || !countries.length) return null
    return { name, countries, rate: num(item.rate), perItem: num(item.perItem), freeOver: num(item.freeOver) }
  })
}

export function taxZones(): TaxZone[] {
  return parseArray(getSettings().taxZones, (item) => {
    const name = String(item.name ?? '').trim()
    const countries = toCountries(item.countries)
    if (!name || !countries.length) return null
    return { name, countries, rate: num(item.rate) }
  })
}

const matches = (zone: { countries: string[] }, country: string) => {
  const target = country.trim().toLowerCase()
  if (!target) return false
  return zone.countries.some((c) => {
    const value = c.trim().toLowerCase()
    return value === '*' || value === target
  })
}

/** 先找精确匹配的国家，再找 "*" 兜底 */
function pickZone<T extends { countries: string[] }>(zones: T[], country: string): T | null {
  const list = [...zones].sort((a, b) => {
    const starA = a.countries.some((c) => c.trim() === '*') ? 1 : 0
    const starB = b.countries.some((c) => c.trim() === '*') ? 1 : 0
    return starA - starB
  })
  return list.find((zone) => matches(zone, country)) ?? null
}

export interface ShippingQuote {
  fee: number
  zoneName: string
  freeOver: number
  /** true 表示命中了后台配的分区；false 表示用的统一运费兜底 */
  zoned: boolean
}

/** 算运费：分区优先，没配分区就用原来的统一运费 */
export function shippingFor(country: string, subtotalAfterDiscount: number, itemCount: number): ShippingQuote {
  const s = getSettings()
  const zone = pickZone(shippingZones(), country)
  if (zone) {
    if (zone.freeOver > 0 && subtotalAfterDiscount >= zone.freeOver) {
      return { fee: 0, zoneName: zone.name, freeOver: zone.freeOver, zoned: true }
    }
    const fee = zone.rate + zone.perItem * Math.max(0, itemCount)
    return { fee: Math.round(fee * 100) / 100, zoneName: zone.name, freeOver: zone.freeOver, zoned: true }
  }
  // 兜底：沿用「统一运费 + 满额免运」
  const flat = Math.max(0, Number(s.shippingFlatRate) || 0)
  const freeOver = Number(s.freeShippingOver) || 0
  if (freeOver > 0 && subtotalAfterDiscount >= freeOver) return { fee: 0, zoneName: '', freeOver, zoned: false }
  return { fee: Math.round(flat * 100) / 100, zoneName: '', freeOver, zoned: false }
}

export interface TaxQuote {
  rate: number
  label: string
  /** true = 商品价格里已含税（欧盟常见），税额只用于显示，不再加到总价上 */
  included: boolean
  zoneName: string
}

export function taxFor(country: string): TaxQuote {
  const s = getSettings()
  if (!s.taxEnabled) return { rate: 0, label: s.taxLabel || 'Tax', included: !!s.taxIncluded, zoneName: '' }
  const zone = pickZone(taxZones(), country)
  const rate = zone ? zone.rate : num(s.taxRate)
  return { rate, label: s.taxLabel || 'Tax', included: !!s.taxIncluded, zoneName: zone?.name ?? '' }
}

export interface Totals {
  subtotal: number
  shippingFee: number
  taxAmount: number
  taxRate: number
  taxLabel: string
  taxIncluded: boolean
  zoneName: string
  /** 最终应付 = 折后小计 + 运费 + （未含税时的税额） */
  total: number
}

const money = (value: number) => Math.round(value * 100) / 100

/** 结账报价：小计（已折后）+ 运费 + 税 */
export function totalsFor(netSubtotal: number, country: string, itemCount: number): Totals {
  const shipping = shippingFor(country, netSubtotal, itemCount)
  const tax = taxFor(country)
  const taxAmount = money((netSubtotal * tax.rate) / 100)
  const total = money(netSubtotal + shipping.fee + (tax.included ? 0 : taxAmount))
  return {
    subtotal: netSubtotal,
    shippingFee: shipping.fee,
    taxAmount,
    taxRate: tax.rate,
    taxLabel: tax.label,
    taxIncluded: tax.included,
    zoneName: shipping.zoneName,
    total,
  }
}

/** 结账页展示用：把分区规则也告诉前端（但不让它自己算钱） */
export function shippingSummary() {
  const s = getSettings()
  return {
    zoned: shippingZones().length > 0,
    zones: shippingZones().map((z) => ({ name: z.name, countries: z.countries, rate: z.rate, perItem: z.perItem, freeOver: z.freeOver })),
    flatRate: Math.max(0, Number(s.shippingFlatRate) || 0),
    freeShippingOver: Number(s.freeShippingOver) || 0,
    tax: { enabled: !!s.taxEnabled, label: s.taxLabel, included: !!s.taxIncluded, rate: num(s.taxRate) },
  }
}
