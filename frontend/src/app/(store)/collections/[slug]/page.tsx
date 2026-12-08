import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Breadcrumbs } from '@/components/store/Breadcrumbs'
import { CatalogView } from '@/components/store/CatalogView'
import { getCategories, getCategory, getSettings, listProducts } from '@/lib/server-api'
import { pageMeta } from '@/lib/seo'
import { t } from '@/lib/i18n'
import { catalogQuery, type SearchParams } from '@/lib/search-params'

type Params = Promise<{ slug: string }>

export async function generateMetadata({ params, searchParams }: { params: Params; searchParams: SearchParams }): Promise<Metadata> {
  const { slug } = await params
  const [settings, category] = await Promise.all([getSettings(), getCategory(slug)])
  if (!category) return { title: t.content.collectionNotFound, robots: { index: false } }
  const meta = pageMeta({
    settings,
    metaTitle: category.metaTitle,
    fallbackTitle: category.name,
    description: category.metaDescription || category.description,
    keywords: category.metaKeywords,
    path: `/collections/${category.slug}`,
    image: category.image,
  })
  const { q, page } = catalogQuery(await searchParams)
  return q || page > 1 ? { ...meta, robots: { index: false, follow: true } } : meta
}

export default async function CollectionPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const { slug } = await params
  const { q, sort, page } = catalogQuery(await searchParams)
  const [settings, categories, category] = await Promise.all([getSettings(), getCategories(), getCategory(slug)])
  if (!category) notFound()
  // 用后端返回的 slug（已解码），避免路由参数里的 URL 编码被再次编码
  const result = await listProducts({ category: category.slug, search: q, sort, page, limit: 24 })

  return (
    <>
      <Breadcrumbs
        settings={settings}
        items={[
          { name: t.catalog.allProducts, href: '/products' },
          { name: category.name, href: `/collections/${category.slug}` },
        ]}
      />
      <div className="wrap" style={{ paddingBottom: 'var(--section)' }}>
        <header className="page-head">
          <h1>{category.h1 || category.name}</h1>
          {category.description && <p>{category.description}</p>}
        </header>
        <CatalogView
          basePath={`/collections/${category.slug}`}
          settings={settings}
          categories={categories}
          activeCategory={category.slug}
          result={result}
          q={q}
          sort={sort}
        />
      </div>
    </>
  )
}
