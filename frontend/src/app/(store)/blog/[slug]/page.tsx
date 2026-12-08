import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Breadcrumbs } from '@/components/store/Breadcrumbs'
import { FaqSection, KeyPoints, Prose } from '@/components/store/ContentBlocks'
import { PreviewBanner } from '@/components/store/PreviewBanner'
import { getPost, getSettings } from '@/lib/server-api'
import { dateFmt, t } from '@/lib/i18n'
import { JsonLd, absoluteUrl, pageMeta } from '@/lib/seo'

type Params = Promise<{ slug: string }>
type Search = Promise<{ preview?: string | string[] }>

const tokenOf = (sp: { preview?: string | string[] }) => (typeof sp.preview === 'string' ? sp.preview : '')

export async function generateMetadata({ params, searchParams }: { params: Params; searchParams: Search }): Promise<Metadata> {
  const [{ slug }, sp] = await Promise.all([params, searchParams])
  const [settings, post] = await Promise.all([getSettings(), getPost(slug, tokenOf(sp))])
  if (!post) return { title: t.content.pageNotFound, robots: { index: false } }
  const meta = pageMeta({
    settings,
    metaTitle: post.metaTitle,
    fallbackTitle: post.title,
    description: post.metaDescription || post.excerpt,
    keywords: post.metaKeywords || post.tags.join(','),
    path: `/blog/${post.slug}`,
    image: post.coverImage,
    type: 'article',
  })
  return post.preview ? { ...meta, robots: { index: false, follow: false } } : meta
}

export default async function PostPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const [{ slug }, sp] = await Promise.all([params, searchParams])
  const [settings, post] = await Promise.all([getSettings(), getPost(slug, tokenOf(sp))])
  if (!post) notFound()
  const url = absoluteUrl(settings, `/blog/${post.slug}`)

  return (
    <>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'BlogPosting',
          headline: post.title,
          description: post.metaDescription || post.excerpt || undefined,
          image: post.coverImage ? [absoluteUrl(settings, post.coverImage)] : undefined,
          url,
          mainEntityOfPage: url,
          datePublished: post.publishedAt ?? post.createdAt,
          dateModified: post.updatedAt,
          author: { '@type': post.author && post.author !== settings.storeName ? 'Person' : 'Organization', name: post.author || settings.storeName },
          publisher: { '@type': 'Organization', name: settings.storeName },
          keywords: post.tags.join(', ') || undefined,
        }}
      />
      <Breadcrumbs
        settings={settings}
        items={[
          { name: t.nav.blog, href: '/blog' },
          { name: post.title, href: `/blog/${post.slug}` },
        ]}
      />
      {post.preview && <PreviewBanner editHref={`/admin/content/blog/${post.id}`} />}
      <article className="wrap" style={{ paddingBottom: 'var(--section)' }}>
        <header className="page-head">
          <h1>{post.h1 || post.title}</h1>
          <p className="muted" style={{ fontSize: 14 }}>
            {post.author && <>{t.content.by} {post.author} · </>}
            {post.publishedAt && (
              <>
                {t.content.published} <time dateTime={post.publishedAt}>{dateFmt(post.publishedAt)}</time>
              </>
            )}
            {post.publishedAt && post.updatedAt.slice(0, 10) !== post.publishedAt.slice(0, 10) && (
              <> · {t.content.updated} <time dateTime={post.updatedAt}>{dateFmt(post.updatedAt)}</time></>
            )}
          </p>
        </header>
        {post.coverImage && (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="post-hero" src={post.coverImage} alt={post.coverAlt || post.title} />
        )}
        <div style={{ display: 'grid', gap: 28, marginTop: 24 }}>
          <KeyPoints points={post.keyPoints} />
          <Prose html={post.contentHtml} />
        </div>
        {post.tags.length > 0 && (
          <ul className="tags" aria-label={t.product.tags} style={{ listStyle: 'none', margin: '28px 0 0', padding: 0 }}>
            {post.tags.map((tag) => <li key={tag} className="tag">{tag}</li>)}
          </ul>
        )}
        <div style={{ marginTop: 40 }}>
          <FaqSection faq={post.faq} />
        </div>
      </article>
    </>
  )
}
