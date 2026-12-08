// 前台购物车：存在浏览器 localStorage 里（结账和订单在阶段 5 接入后端）
import { useSyncExternalStore } from 'react'

export interface CartLine {
  slug: string
  name: string
  price: number
  image: string
  stock: number
  qty: number
  /** 有规格的商品才有：变体 id 与展示名（例如 "E26 / 2-pack"） */
  variantId?: string
  variantTitle?: string
}

/** 同一商品的不同规格是两行，所以用 slug + 变体 id 做唯一键 */
export const lineKey = (l: { slug: string; variantId?: string }) =>
  l.variantId ? `${l.slug}::${l.variantId}` : l.slug

const KEY = 'store-cart-v1'
const EMPTY: CartLine[] = []
let cache: CartLine[] | null = null
const listeners = new Set<() => void>()

const isLine = (v: unknown): v is CartLine => {
  const l = v as CartLine
  return !!l && typeof l.slug === 'string' && typeof l.name === 'string' && Number.isFinite(l.price) && Number.isInteger(l.qty) && l.qty > 0
}

function load(): CartLine[] {
  if (cache) return cache
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    cache = Array.isArray(parsed) ? parsed.filter(isLine) : []
  } catch {
    cache = []
  }
  return cache
}

function save(next: CartLine[]) {
  cache = next
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // 隐私模式等情况下写不进去，只保留在内存里
  }
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  // 其他标签页修改购物车时同步
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      cache = null
      listener()
    }
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

export const useCart = () => useSyncExternalStore(subscribe, load, () => EMPTY)

const clampQty = (qty: number, stock: number) => Math.max(1, Math.min(Math.trunc(qty) || 1, Math.max(stock, 1), 99))

export function addToCart(item: Omit<CartLine, 'qty'>, qty: number) {
  const lines = load()
  const key = lineKey(item)
  const existing = lines.find((l) => lineKey(l) === key)
  if (existing) {
    save(lines.map((l) => (lineKey(l) === key ? { ...l, ...item, qty: clampQty(l.qty + qty, item.stock) } : l)))
  } else {
    save([...lines, { ...item, qty: clampQty(qty, item.stock) }])
  }
}

export function setQty(key: string, qty: number) {
  save(load().map((l) => (lineKey(l) === key ? { ...l, qty: clampQty(qty, l.stock) } : l)))
}

export function removeLine(key: string) {
  save(load().filter((l) => lineKey(l) !== key))
}

/** 下单成功后清空购物车 */
export function clearCart() {
  save([])
}

export const cartCount = (lines: CartLine[]) => lines.reduce((n, l) => n + l.qty, 0)
export const cartTotal = (lines: CartLine[]) => lines.reduce((n, l) => n + l.price * l.qty, 0)
