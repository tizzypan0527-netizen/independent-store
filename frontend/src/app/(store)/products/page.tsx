import type { Metadata } from 'next'
import { Breadcrumbs } from '@/components/store/Breadcrumbs'
import { CatalogView } from '@/components/store/CatalogView'
import { getCategories, getSettings, listProducts } from '@/lib/server-api'
import { t } from '@/lib/i18n'
import { pageMeta } from '@/lib/seo'
import { catalogQuery, type SearchParams } from '@/lib/search-params'

export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const settings = await getSettings()
  const { q, page } = catalogQuery(await searchParams)
  const meta = pageMeta({ settings, fallbackTitle: t.catalog.allProducts, path: '/products' })
  // 搜索结果和翻页不进索引，避免产生大量重复页面
  return q || page > 1 ? { ...meta, robots: { index: false, follow: true } } : meta
}

export default async function ProductsPage({ searchParams }: { searchParams: SearchParams }) {
  const { q, sort, page } = catalogQuery(await searchParams)
  const [settings, categories, result] = await Promise.all([
    getSettings(),
    getCategories(),
    listProducts({ search: q, sort, page, limit: 24 }),
  ])
  return (
    <>
      <Breadcrumbs settings={settings} items={[{ name: t.catalog.allProducts, href: '/products' }]} />
      <div className="wrap" style={{ paddingBottom: 'var(--section)' }}>
        <header className="page-head">
          <h1>{q ? t.catalog.resultsFor(q) : t.catalog.allProducts}</h1>
        </header>
        <CatalogView basePath="/products" settings={settings} categories={categories} result={result} q={q} sort={sort} />
      </div>
    </>
  )
}
