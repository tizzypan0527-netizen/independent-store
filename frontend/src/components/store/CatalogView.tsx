import Link from 'next/link'
import type { Category, Paged, Product, PublicSettings } from '@/lib/types'
import { t } from '@/lib/i18n'
import { ProductCard } from './ProductCard'

interface Props {
  basePath: string
  settings: PublicSettings
  categories: Category[]
  activeCategory?: string
  result: Paged<Product>
  q: string
  sort: string
}

const SORTS = ['newest', 'price_asc', 'price_desc', 'name'] as const

/** 商品列表（全部商品 / 分类页共用）。用普通 GET 表单，无需 JS 也能搜索和排序 */
export function CatalogView({ basePath, settings, categories, activeCategory, result, q, sort }: Props) {
  const pages = Math.max(1, Math.ceil(result.total / result.limit))
  const pageHref = (page: number) => {
    const params = new URLSearchParams()
    if (q) params.set('q', q)
    if (sort && sort !== 'newest') params.set('sort', sort)
    if (page > 1) params.set('page', String(page))
    const qs = params.toString()
    return qs ? `${basePath}?${qs}` : basePath
  }

  return (
    <>
      <form className="toolbar" action={basePath} role="search">
        <label className="sr-only" htmlFor="catalog-q">
          {t.catalog.searchLabel}
        </label>
        <input id="catalog-q" className="input" type="search" name="q" defaultValue={q} placeholder={t.catalog.searchPlaceholder} />
        <label className="sr-only" htmlFor="catalog-sort">
          {t.catalog.sortLabel}
        </label>
        <select id="catalog-sort" className="select" name="sort" defaultValue={sort || 'newest'}>
          {SORTS.map((value) => (
            <option key={value} value={value}>
              {t.catalog.sorts[value]}
            </option>
          ))}
        </select>
        <button type="submit" className="btn btn-primary">
          {t.catalog.search}
        </button>
      </form>

      {categories.length > 0 && (
        <nav className="chips" aria-label={t.catalog.filterLabel}>
          <Link href="/products" className="chip" aria-current={!activeCategory ? 'page' : undefined}>
            {t.catalog.all}
          </Link>
          {categories.map((c) => (
            <Link
              key={c.id}
              href={`/collections/${c.slug}`}
              className="chip"
              aria-current={activeCategory === c.slug ? 'page' : undefined}
            >
              {c.name}
            </Link>
          ))}
        </nav>
      )}

      <p className="result-count" aria-live="polite">
        {t.catalog.count(result.total)}
      </p>

      {result.items.length ? (
        <div className="product-grid">
          {result.items.map((p) => (
            <ProductCard key={p.id} product={p} currency={settings.currency} />
          ))}
        </div>
      ) : (
        <div className="empty">
          <p>{t.catalog.empty}</p>
          <Link href={basePath} className="btn btn-ghost">
            {t.catalog.clear}
          </Link>
        </div>
      )}

      {pages > 1 && (
        <nav className="pagination" aria-label={t.catalog.pagination}>
          {Array.from({ length: pages }, (_, i) => i + 1).map((n) =>
            n === result.page ? (
              <span key={n} aria-current="page">
                {n}
              </span>
            ) : (
              <Link key={n} href={pageHref(n)}>
                {n}
              </Link>
            ),
          )}
        </nav>
      )}
    </>
  )
}
