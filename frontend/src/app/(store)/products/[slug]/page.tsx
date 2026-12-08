import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Breadcrumbs } from '@/components/store/Breadcrumbs'
import { FaqSection, KeyPoints, Prose, VideoList } from '@/components/store/ContentBlocks'
import { Gallery, ProductBuy } from '@/components/store/ProductBuy'
import { InquiryForm } from '@/components/store/InquiryForm'
import { PreviewBanner } from '@/components/store/PreviewBanner'
import { ReviewsSection } from '@/components/store/ReviewsSection'
import { getProduct, getProductReviews, getSettings } from '@/lib/server-api'
import { money } from '@/lib/format'
import { dateFmt, t } from '@/lib/i18n'
import { JsonLd, absoluteUrl, pageMeta } from '@/lib/seo'

type Params = Promise<{ slug: string }>
type Search = Promise<{ preview?: string | string[] }>

/** 预览令牌只在带 ?preview= 时存在 */
const tokenOf = (sp: { preview?: string | string[] }) => (typeof sp.preview === 'string' ? sp.preview : '')

export async function generateMetadata({ params, searchParams }: { params: Params; searchParams: Search }): Promise<Metadata> {
  const [{ slug }, sp] = await Promise.all([params, searchParams])
  const [settings, product] = await Promise.all([getSettings(), getProduct(slug, tokenOf(sp))])
  if (!product) return { title: t.product.notFound, robots: { index: false } }
  const meta = pageMeta({
    settings,
    metaTitle: product.metaTitle,
    fallbackTitle: product.name,
    description: product.metaDescription || product.shortDescription,
    keywords: product.metaKeywords || product.tags.join(','),
    path: `/products/${product.slug}`,
    image: product.ogImage || product.images[0]?.url,
  })
  // 预览的是草稿，绝对不能被搜索引擎收录
  return product.preview ? { ...meta, robots: { index: false, follow: false } } : meta
}

export default async function ProductPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const [{ slug }, sp] = await Promise.all([params, searchParams])
  const [settings, product] = await Promise.all([getSettings(), getProduct(slug, tokenOf(sp))])
  if (!product) notFound()

  const url = absoluteUrl(settings, `/products/${product.slug}`)
  // 销售方式：零售显示购买按钮；询盘显示询盘表单；两者都有则都显示
  const canBuy = product.salesMode !== 'inquiry'
  const canInquire = product.salesMode !== 'retail' && settings.inquiryEnabled
  // 只询盘且隐藏价格 → Price on request，结构化数据里也不输出价格
  const showPrice = !(product.salesMode === 'inquiry' && product.hidePrice)

  // 有规格时展示价格区间（"From $19.90"），结构化数据用 AggregateOffer
  const variants = product.variants ?? []
  const variantPrices = variants.map((v) => v.price ?? product.price)
  const hasVariants = variants.length > 0 && variantPrices.length > 0
  const lowPrice = hasVariants ? Math.min(...variantPrices) : product.price
  const highPrice = hasVariants ? Math.max(...variantPrices) : product.price
  const priceRange = lowPrice !== highPrice

  const onSale = showPrice && product.compareAtPrice !== null && product.compareAtPrice > product.price
  // 评价：既用于页面展示，也用于 AggregateRating 结构化数据（Google 搜索里的星级）
  const reviewData = settings.reviewEnabled ? await getProductReviews(product.slug) : null
  const rating = reviewData?.rating ?? product.rating ?? { count: 0, average: 0 }
  const crumbs = [{ name: t.catalog.allProducts, href: '/products' }]
  if (product.category) crumbs.push({ name: product.category.name, href: `/collections/${product.category.slug}` })
  crumbs.push({ name: product.name, href: `/products/${product.slug}` })

  return (
    <>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'Product',
          name: product.name,
          description: product.metaDescription || product.shortDescription || undefined,
          sku: product.sku || undefined,
          category: product.category?.name,
          image: product.images.map((i) => absoluteUrl(settings, i.url)),
          url,
          brand: { '@type': 'Brand', name: settings.storeName },
          ...(rating.count > 0
            ? {
                aggregateRating: {
                  '@type': 'AggregateRating',
                  ratingValue: rating.average.toFixed(1),
                  reviewCount: rating.count,
                  bestRating: '5',
                  worstRating: '1',
                },
              }
            : {}),
          offers: showPrice
            ? hasVariants
              ? {
                  '@type': 'AggregateOffer',
                  url,
                  priceCurrency: settings.currency,
                  lowPrice: lowPrice.toFixed(2),
                  highPrice: highPrice.toFixed(2),
                  offerCount: variants.length,
                  availability: product.stock > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
                  itemCondition: 'https://schema.org/NewCondition',
                }
              : {
                  '@type': 'Offer',
                  url,
                  price: product.price.toFixed(2),
                  priceCurrency: settings.currency,
                  availability: product.stock > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
                  itemCondition: 'https://schema.org/NewCondition',
                  ...(product.moq ? { eligibleQuantity: { '@type': 'QuantitativeValue', minValue: product.moq } } : {}),
                }
            : undefined,
        }}
      />
      <Breadcrumbs settings={settings} items={crumbs} />
      {product.preview && <PreviewBanner editHref={`/admin/products/${product.id}`} />}

      <div className="wrap">
        <div className="pdp">
          <Gallery images={product.images} name={product.name} />
          <div className="pdp-info">
            {/* H1 可在后台单独设置，不填则用商品名 */}
            <h1>{product.h1 || product.name}</h1>
            <div className="pdp-price">
              {showPrice ? (
                <>
                  <span className="price">
                    {priceRange
                      ? t.product.fromPrice(money(lowPrice, settings.currency, t.locale))
                      : money(hasVariants ? lowPrice : product.price, settings.currency, t.locale)}
                  </span>
                  {onSale && !hasVariants && (
                    <s className="price-compare">
                      <span className="sr-only">{t.product.originalPrice}</span>
                      {money(product.compareAtPrice!, settings.currency, t.locale)}
                    </s>
                  )}
                </>
              ) : (
                <span className="price">{t.product.priceOnRequest}</span>
              )}
            </div>
            {canBuy && (
              <p className={`stock ${product.stock > 0 ? 'in' : 'out'}`}>
                {product.stock > 0 ? t.product.inStock(product.stock) : t.product.outOfStock}
              </p>
            )}
            {product.moq ? <p className="muted" style={{ fontSize: 14 }}>{t.product.moq(product.moq)}</p> : null}
            {product.shortDescription && <p className="pdp-short">{product.shortDescription}</p>}
            {canBuy && (
              <ProductBuy
                slug={product.slug}
                name={product.name}
                price={product.price}
                stock={product.stock}
                image={product.images[0]?.url ?? ''}
                options={product.options}
                variants={variants}
                currency={settings.currency}
              />
            )}
            {canInquire && (
              <a href="#inquiry" className={`btn ${canBuy ? 'btn-ghost' : 'btn-primary'}`} style={{ alignSelf: 'flex-start' }}>
                {canBuy ? t.product.getQuoteToo : t.product.getQuote}
              </a>
            )}
            <KeyPoints points={product.keyPoints} />
            {product.tags.length > 0 && (
              <ul className="tags" aria-label={t.product.tags} style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {product.tags.map((tag) => (
                  <li key={tag} className="tag">
                    {tag}
                  </li>
                ))}
              </ul>
            )}
            {product.sku && <p className="muted" style={{ fontSize: 14 }}>{t.product.sku}: {product.sku}</p>}
          </div>
        </div>

        {product.contentHtml.trim() && (
          <section className="detail-section" aria-labelledby="detail-title">
            <h2 id="detail-title">{t.product.details}</h2>
            <Prose html={product.contentHtml} />
          </section>
        )}
        <VideoList videos={product.videos} />
        <FaqSection faq={product.faq} />
        <ReviewsSection
          slug={product.slug}
          productName={product.name}
          reviews={reviewData?.items ?? []}
          rating={rating}
          enabled={settings.reviewEnabled}
        />
        {canInquire && (
          <InquiryForm
            productId={product.id}
            productName={product.name}
            moq={product.moq}
            title={settings.inquiryTitle}
            intro={settings.inquiryIntro}
            successText={settings.inquirySuccess}
            whatsapp={settings.inquiryWhatsapp}
          />
        )}
        <p className="muted" style={{ fontSize: 13, paddingBottom: 32 }}>
          {t.product.lastUpdated}: <time dateTime={product.updatedAt}>{dateFmt(product.updatedAt)}</time>
        </p>
      </div>
    </>
  )
}
