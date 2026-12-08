import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Breadcrumbs } from '@/components/store/Breadcrumbs'
import { FaqSection, KeyPoints, Prose } from '@/components/store/ContentBlocks'
import { PreviewBanner } from '@/components/store/PreviewBanner'
import { getPage, getSettings } from '@/lib/server-api'
import { dateFmt, t } from '@/lib/i18n'
import { JsonLd, absoluteUrl, pageMeta } from '@/lib/seo'

type Params = Promise<{ slug: string }>
type Search = Promise<{ preview?: string | string[] }>

const tokenOf = (sp: { preview?: string | string[] }) => (typeof sp.preview === 'string' ? sp.preview : '')

export async function generateMetadata({ params, searchParams }: { params: Params; searchParams: Search }): Promise<Metadata> {
  const [{ slug }, sp] = await Promise.all([params, searchParams])
  const [settings, page] = await Promise.all([getSettings(), getPage(slug, tokenOf(sp))])
  if (!page) return { title: t.content.pageNotFound, robots: { index: false } }
  const meta = pageMeta({
    settings,
    metaTitle: page.metaTitle,
    fallbackTitle: page.title,
    description: page.metaDescription,
    keywords: page.metaKeywords,
    path: `/pages/${page.slug}`,
    type: 'article',
  })
  return page.preview ? { ...meta, robots: { index: false, follow: false } } : meta
}

export default async function ContentPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const [{ slug }, sp] = await Promise.all([params, searchParams])
  const [settings, page] = await Promise.all([getSettings(), getPage(slug, tokenOf(sp))])
  if (!page) notFound()

  return (
    <>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'WebPage',
          name: page.title,
          url: absoluteUrl(settings, `/pages/${page.slug}`),
          description: page.metaDescription || undefined,
          datePublished: page.publishedAt ?? undefined,
          dateModified: page.updatedAt,
          publisher: { '@type': 'Organization', name: settings.storeName },
        }}
      />
      <Breadcrumbs settings={settings} items={[{ name: page.title, href: `/pages/${page.slug}` }]} />
      {page.preview && <PreviewBanner editHref={`/admin/content/pages/${page.id}`} />}
      <article className="wrap" style={{ paddingBottom: 'var(--section)' }}>
        <header className="page-head">
          <h1>{page.h1 || page.title}</h1>
          <p className="muted" style={{ fontSize: 14 }}>
            {t.content.updated} <time dateTime={page.updatedAt}>{dateFmt(page.updatedAt)}</time>
          </p>
        </header>
        <div style={{ display: 'grid', gap: 28, marginTop: 24 }}>
          <KeyPoints points={page.keyPoints} />
          <Prose html={page.contentHtml} />
        </div>
        <div style={{ marginTop: 40 }}>
          <FaqSection faq={page.faq} />
        </div>
      </article>
    </>
  )
}
