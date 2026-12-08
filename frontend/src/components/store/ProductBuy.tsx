'use client'

import { useMemo, useState } from 'react'
import { Minus, Plus, ShoppingBag } from 'lucide-react'
import { addToCart } from '@/lib/cart'
import { t } from '@/lib/i18n'
import { money } from '@/lib/format'
import type { ImageItem, ProductVariant } from '@/lib/types'

interface Props {
  slug: string
  name: string
  price: number
  stock: number
  image: string
  /** 选项组名称（为空表示这个商品没有规格） */
  options?: string[]
  variants?: ProductVariant[]
  currency: string
}

export function ProductBuy({ slug, name, price, stock, image, options = [], variants = [], currency }: Props) {
  const hasVariants = variants.length > 0 && options.length > 0
  // 默认选中「第一个有货的」变体，没有有货的就选第一个
  const [picked, setPicked] = useState<string[]>(() => {
    if (!hasVariants) return []
    const first = variants.findIndex((v) => v.stock > 0)
    const target = variants[first >= 0 ? first : 0]
    return [target.option1, target.option2, target.option3].slice(0, options.length)
  })
  const [qty, setQty] = useState(1)
  const [message, setMessage] = useState('')

  // 每组选项有哪些值
  const values: string[][] = useMemo(
    () =>
      options.map((_, index) => {
        const key = (['option1', 'option2', 'option3'] as const)[index]
        return [...new Set(variants.map((v) => v[key]).filter(Boolean))]
      }),
    [options, variants],
  )

  const current = hasVariants
    ? variants.find((v) =>
        [v.option1, v.option2, v.option3].slice(0, options.length).every((value, i) => value === picked[i]),
      ) ?? null
    : null

  const effPrice = current?.price ?? price
  const effStock = hasVariants ? (current?.stock ?? 0) : stock
  const effImage = current?.image || image
  const max = Math.max(1, Math.min(effStock, 99))
  const soldOut = !hasVariants ? stock <= 0 : !current || effStock <= 0

  const choose = (index: number, value: string) => {
    setPicked((prev) => {
      const next = [...prev]
      next[index] = value
      return next
    })
    setQty(1)
    setMessage('')
  }

  return (
    <div>
      {hasVariants && (
        <div className="variant-options">
          {options.map((label, index) => (
            <fieldset key={label + index} className="variant-group">
              <legend>{label}</legend>
              <div className="variant-values">
                {values[index].map((value) => (
                  <button
                    key={value}
                    type="button"
                    className="variant-chip"
                    aria-pressed={picked[index] === value}
                    onClick={() => choose(index, value)}
                  >
                    {value}
                  </button>
                ))}
              </div>
            </fieldset>
          ))}
          {current && (
            <p className="muted" style={{ fontSize: 13, margin: '2px 0 0' }}>
              {current.title} · {money(effPrice, currency, t.locale)}
            </p>
          )}
        </div>
      )}

      <div className="buy-row">
        <div className="qty" role="group" aria-label={t.product.quantity}>
          <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))} disabled={qty <= 1 || soldOut} aria-label={t.product.decrease}>
            <Minus size={16} aria-hidden="true" />
          </button>
          <input
            type="number"
            min={1}
            max={max}
            value={qty}
            aria-label={t.product.quantity}
            disabled={soldOut}
            onChange={(e) => setQty(Math.max(1, Math.min(max, Number(e.target.value) || 1)))}
          />
          <button type="button" onClick={() => setQty((q) => Math.min(max, q + 1))} disabled={qty >= max || soldOut} aria-label={t.product.increase}>
            <Plus size={16} aria-hidden="true" />
          </button>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          disabled={soldOut}
          onClick={() => {
            addToCart(
              {
                slug,
                name,
                price: effPrice,
                stock: effStock,
                image: effImage,
                variantId: current?.id,
                variantTitle: current?.title,
              },
              qty,
            )
            setMessage(t.product.added(name, qty))
          }}
        >
          <ShoppingBag size={18} aria-hidden="true" />
          {soldOut ? t.product.soldOut : t.product.addToCart}
        </button>
      </div>
      <p className="status-msg" role="status" aria-live="polite" style={{ marginTop: 10, minHeight: '1.5em' }}>
        {message}
      </p>
    </div>
  )
}

export function Gallery({ images, name }: { images: ImageItem[]; name: string }) {
  const [active, setActive] = useState(0)
  const current = images[active]
  return (
    <div>
      <div className="gallery-main">
        {current ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={current.url} alt={current.alt || name} title={current.title || undefined} />
        ) : (
          <div className="media-empty">{name.slice(0, 1)}</div>
        )}
      </div>
      {images.length > 1 && (
        <div className="gallery-thumbs">
          {images.map((img, i) => (
            <button
              key={img.url + i}
              type="button"
              className="gallery-thumb"
              aria-pressed={i === active}
              aria-label={t.product.viewImage(i + 1)}
              onClick={() => setActive(i)}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={img.url} alt="" loading="lazy" />
            </button>
          ))}
        </div>
      )}
      {/* 所有图片的 alt 都输出在 HTML 里，爬虫不点缩略图也能读到 */}
      {images.length > 1 && (
        <ul className="sr-only">
          {images.map((img, i) => (
            <li key={i}>{img.alt || t.product.imageOf(name, i + 1)}</li>
          ))}
        </ul>
      )}
    </div>
  )
}
