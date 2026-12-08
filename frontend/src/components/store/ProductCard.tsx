import Link from 'next/link'
import type { Product } from '@/lib/types'
import { money } from '@/lib/format'
import { t } from '@/lib/i18n'

export function ProductCard({ product, currency }: { product: Product; currency: string }) {
  const image = product.images[0]
  // 只询盘且隐藏价格 → 显示 Price on request
  const showPrice = !(product.salesMode === 'inquiry' && product.hidePrice)
  const onSale = showPrice && product.compareAtPrice !== null && product.compareAtPrice > product.price
  const href = `/products/${product.slug}`
  return (
    <article className="product-card">
      {/* 图片链接对读屏软件隐藏，避免和标题链接重复朗读 */}
      <Link href={href} className="product-media" tabIndex={-1} aria-hidden="true">
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={image.url} alt={image.alt || product.name} loading="lazy" />
        ) : (
          <div className="media-empty">{product.name.slice(0, 1)}</div>
        )}
        {onSale && <span className="badge badge-sale">{t.product.sale}</span>}
        {product.salesMode !== 'inquiry' && product.stock <= 0 && <span className="badge badge-soldout">{t.product.soldOut}</span>}
        {product.salesMode === 'inquiry' && <span className="badge badge-soldout">{t.product.quote}</span>}
      </Link>
      <div className="product-body">
        {product.category && <span className="product-cat">{product.category.name}</span>}
        <h3 className="product-name">
          <Link href={href}>{product.name}</Link>
        </h3>
        <div className="price-row">
          <span className="price">{showPrice ? money(product.price, currency, t.locale) : t.product.priceOnRequest}</span>
          {onSale && (
            <s className="price-compare">
              <span className="sr-only">{t.product.originalPrice}</span>
              {money(product.compareAtPrice!, currency, t.locale)}
            </s>
          )}
          {product.moq ? <span className="price-compare">{t.product.moqShort(product.moq)}</span> : null}
        </div>
      </div>
    </article>
  )
}
