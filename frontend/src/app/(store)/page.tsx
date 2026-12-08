import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { getSettings, listPosts, listProducts } from '@/lib/server-api'
import { money } from '@/lib/format'
import { t } from '@/lib/i18n'
import { JsonLd, absoluteUrl } from '@/lib/seo'

/**
 * 首页
 *
 * 所有文案都来自后台「在线商店」：
 * 大图区、商品区标题、数字条、图文区块、常见问题、底部行动区都可以改，
 * 换品类不用改代码。商品卡片的价格和图片来自真实数据。
 */

interface Stat { value: string; label: string }
interface Block {
  kicker?: string
  title: string
  body: string
  points?: string[]
  image?: string
  imageAlt?: string
  link?: string
  linkText?: string
}
interface Faq { question: string; answer: string }

function parseJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback
  try {
    const parsed = JSON.parse(raw) as unknown
    return (Array.isArray(parsed) ? parsed : fallback) as T
  } catch {
    return fallback
  }
}

export default async function HomePage() {
  const [settings, featured, latest, posts] = await Promise.all([
    getSettings(),
    listProducts({ featured: true, limit: 6 }),
    listProducts({ sort: 'newest', limit: 6 }),
    listPosts({ limit: 3 }),
  ])
  const showcase = (featured.items.length ? featured.items : latest.items).slice(0, 3)
  const currency = settings.currency || 'USD'

  const trust = parseJson<string[]>(settings.heroTrust, [])
  const stats = parseJson<Stat[]>(settings.homeStats, []).slice(0, 4)
  const blocks = parseJson<Block[]>(settings.homeBlocks, [])
  const faq = parseJson<Faq[]>(settings.homeFaq, [])

  return (
    <>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'WebSite',
          name: settings.storeName,
          url: absoluteUrl(settings, '/'),
          potentialAction: {
            '@type': 'SearchAction',
            target: `${absoluteUrl(settings, '/products')}?q={search_term_string}`,
            'query-input': 'required name=search_term_string',
          },
        }}
      />
      {showcase.length > 0 && (
        <JsonLd
          data={{
            '@context': 'https://schema.org',
            '@type': 'ItemList',
            itemListElement: showcase.map((product, index) => ({
              '@type': 'ListItem',
              position: index + 1,
              url: absoluteUrl(settings, `/products/${product.slug}`),
              name: product.name,
            })),
          }}
        />
      )}
      {faq.length > 0 && (
        <JsonLd
          data={{
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: faq.map((item) => ({
              '@type': 'Question',
              name: item.question,
              acceptedAnswer: { '@type': 'Answer', text: item.answer },
            })),
          }}
        />
      )}

      {/* ── 大图区 ── */}
      <section className="home-hero">
        <div className="wrap home-hero-inner">
          {settings.heroEyebrow && <p className="home-eyebrow">{settings.heroEyebrow}</p>}
          <h1>{settings.heroTitle || settings.storeName}</h1>
          {settings.heroSubtitle && <p className="home-sub">{settings.heroSubtitle}</p>}
          <div className="home-cta">
            <Link href={settings.heroCtaLink || '/products'} className="btn btn-primary">
              {settings.heroCtaText || t.catalog.allProducts}
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
            <Link href="/products" className="btn">
              {t.catalog.allProducts}
            </Link>
          </div>
          {trust.length > 0 && (
            <ul className="home-trust">
              {trust.slice(0, 4).map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          )}
        </div>
        {settings.heroImage && (
          <div className="wrap home-hero-shot">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={settings.heroImage}
              alt={settings.heroImageAlt || settings.storeName}
              fetchPriority="high"
            />
          </div>
        )}
      </section>

      {/* ── 商品 ── */}
      <section className="home-section" id="range">
        <div className="wrap">
          <header className="home-section-head">
            <h2>{settings.homeRangeTitle || settings.homeFeaturedTitle || 'Our bestsellers'}</h2>
            {settings.homeRangeText && <p className="home-lede">{settings.homeRangeText}</p>}
          </header>
          {showcase.length ? (
            <div className="home-products">
              {showcase.map((product) => (
                <Link key={product.id} href={`/products/${product.slug}`} className="home-product">
                  <div className="home-product-media">
                    {product.images[0] ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={product.images[0].url} alt={product.images[0].alt || product.name} loading="lazy" />
                    ) : null}
                  </div>
                  <div className="home-product-body">
                    {product.category && <span className="home-product-tag">{product.category.name}</span>}
                    <h3>{product.name}</h3>
                    <p>{product.shortDescription}</p>
                    <p className="home-product-price">
                      {product.hidePrice
                        ? t.product.priceOnRequest
                        : money(product.price, currency, t.locale)}
                      {!product.hidePrice && product.compareAtPrice ? (
                        <s>{money(product.compareAtPrice, currency, t.locale)}</s>
                      ) : null}
                    </p>
                    <span className="home-product-more">
                      {t.catalog.allProducts} <ArrowRight size={15} aria-hidden="true" />
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <div className="empty">{t.catalog.empty}</div>
          )}
        </div>
      </section>

      {/* ── 数字条 ── */}
      {stats.length > 0 && (
        <section className="home-stats" aria-label={settings.storeName}>
          <div className="wrap">
            {stats.map((stat) => (
              <div key={stat.value + stat.label} className="home-stat">
                <strong>{stat.value}</strong>
                <span>{stat.label}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ── 图文区块（左右交替） ── */}
      {blocks.map((block, index) => (
        <section
          key={block.title + index}
          className={`home-section${index > 0 ? ' is-tight' : ''}`}
          id={`block-${index + 1}`}
        >
          <div className={`wrap home-split${index % 2 === 1 ? ' is-reverse' : ''}`}>
            {block.image && (
              <div className="home-split-media">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={block.image} alt={block.imageAlt || block.title} loading="lazy" />
              </div>
            )}
            <div className="home-split-body">
              {block.kicker && <p className="home-kicker">{block.kicker}</p>}
              <h2>{block.title}</h2>
              {block.body && <p>{block.body}</p>}
              {block.points && block.points.length > 0 && (
                <ul className="home-list">
                  {block.points.filter(Boolean).map((point) => (
                    <li key={point}>{point}</li>
                  ))}
                </ul>
              )}
              {block.link && (
                <div>
                  <Link href={block.link} className="btn">
                    {block.linkText || t.catalog.allProducts}
                    <ArrowRight size={17} aria-hidden="true" />
                  </Link>
                </div>
              )}
            </div>
          </div>
        </section>
      ))}

      {/* ── 常见问题 ── */}
      {faq.length > 0 && (
        <section className="home-section home-faq" id="faq">
          <div className="wrap">
            <header className="home-section-head">
              <h2>{t.content.faq}</h2>
            </header>
            {faq.map((item) => (
              <details key={item.question}>
                <summary>{item.question}</summary>
                <div className="home-answer">{item.answer}</div>
              </details>
            ))}
          </div>
        </section>
      )}

      {/* ── 底部行动区 ── */}
      {(settings.homeCtaTitle || settings.homeCtaText) && (
        <section className="home-cta-band">
          <div className="wrap">
            <h2>{settings.homeCtaTitle}</h2>
            {settings.homeCtaText && <p>{settings.homeCtaText}</p>}
            <Link href="/products" className="btn btn-primary">
              {settings.homeCtaLabel || t.catalog.allProducts}
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
          </div>
        </section>
      )}

      {posts.items.length > 0 && settings.homeShowBlog && (
        <section className="home-section is-tight" id="journal">
          <div className="wrap">
            <header className="home-section-head">
              <h2>{t.nav.blog}</h2>
            </header>
            <div className="post-grid">
              {posts.items.map((post) => (
                <article key={post.id} className="post-card">
                  <h3>
                    <Link href={`/blog/${post.slug}`}>{post.title}</Link>
                  </h3>
                  {post.excerpt && <p className="muted">{post.excerpt}</p>}
                </article>
              ))}
            </div>
          </div>
        </section>
      )}
    </>
  )
}
