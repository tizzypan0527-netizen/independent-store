import type { Metadata } from 'next'
import Link from 'next/link'
import { Breadcrumbs } from '@/components/store/Breadcrumbs'
import { getSettings, listPosts } from '@/lib/server-api'
import { dateFmt, t } from '@/lib/i18n'
import { pageMeta } from '@/lib/seo'
import { one, type SearchParams } from '@/lib/search-params'

export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const settings = await getSettings()
  const page = Math.max(1, Number.parseInt(one((await searchParams).page), 10) || 1)
  const meta = pageMeta({ settings, fallbackTitle: t.nav.blog, path: '/blog' })
  return page > 1 ? { ...meta, robots: { index: false, follow: true } } : meta
}

export default async function BlogPage({ searchParams }: { searchParams: SearchParams }) {
  const page = Math.max(1, Number.parseInt(one((await searchParams).page), 10) || 1)
  const [settings, result] = await Promise.all([getSettings(), listPosts({ page, limit: 12 })])
  const pages = Math.max(1, Math.ceil(result.total / result.limit))

  return (
    <>
      <Breadcrumbs settings={settings} items={[{ name: t.nav.blog, href: '/blog' }]} />
      <div className="wrap" style={{ paddingBottom: 'var(--section)' }}>
        <header className="page-head">
          <h1>{t.nav.blog}</h1>
        </header>
        {result.items.length ? (
          <div className="post-grid" style={{ marginTop: 24 }}>
            {result.items.map((p) => (
              <article key={p.id} className="post-card">
                {p.coverImage && (
                  <Link href={`/blog/${p.slug}`} className="post-cover" tabIndex={-1} aria-hidden="true">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.coverImage} alt={p.coverAlt || p.title} loading="lazy" />
                  </Link>
                )}
                <h2>
                  <Link href={`/blog/${p.slug}`}>{p.title}</Link>
                </h2>
                {p.excerpt && <p className="muted">{p.excerpt}</p>}
                {p.publishedAt && (
                  <time className="muted" dateTime={p.publishedAt} style={{ fontSize: 13 }}>
                    {dateFmt(p.publishedAt)}
                  </time>
                )}
              </article>
            ))}
          </div>
        ) : (
          <div className="empty" style={{ marginTop: 24 }}>{t.content.noPosts}</div>
        )}
        {pages > 1 && (
          <nav className="pagination" aria-label={t.catalog.pagination}>
            {Array.from({ length: pages }, (_, i) => i + 1).map((n) =>
              n === page ? (
                <span key={n} aria-current="page">{n}</span>
              ) : (
                <Link key={n} href={n > 1 ? `/blog?page=${n}` : '/blog'}>{n}</Link>
              ),
            )}
          </nav>
        )}
      </div>
    </>
  )
}
