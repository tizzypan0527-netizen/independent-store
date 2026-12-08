const BACKEND = process.env.BACKEND_URL || 'http://127.0.0.1:4000'

export const dynamic = 'force-dynamic'

// 博客 RSS：聚合站和部分 AI 工具会读这个
export async function GET() {
  const base = (process.env.SITE_URL || 'http://localhost:3000').replace(/\/+$/, '')
  const res = await fetch(`${BACKEND}/api/public/posts?limit=50`, { cache: 'no-store' })
  if (!res.ok) return new Response('RSS 暂时不可用', { status: 503 })
  const data = (await res.json()) as { items: { title: string; slug: string; excerpt: string; contentHtml: string; createdAt: string; updatedAt: string }[] }
  const settingsRes = await fetch(`${BACKEND}/api/public/settings`, { cache: 'no-store' })
  const settings = settingsRes.ok ? ((await settingsRes.json()) as { storeName: string; storeDescription: string }) : { storeName: 'Store', storeDescription: '' }

  const escape = (value: string) =>
    value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

  const items = data.items
    .map(
      (post) => `    <item>
      <title>${escape(post.title)}</title>
      <link>${base}/blog/${encodeURIComponent(post.slug)}</link>
      <guid isPermaLink="true">${base}/blog/${encodeURIComponent(post.slug)}</guid>
      <description>${escape(post.excerpt || '')}</description>
      <content:encoded><![CDATA[${post.contentHtml}]]></content:encoded>
      <pubDate>${new Date(post.createdAt).toUTCString()}</pubDate>
    </item>`,
    )
    .join('\n')

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escape(settings.storeName)}</title>
    <link>${base}/</link>
    <description>${escape(settings.storeDescription || '')}</description>
    <language>en</language>
    <atom:link href="${base}/blog/rss.xml" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>
`

  return new Response(xml, {
    headers: { 'content-type': 'application/rss+xml; charset=utf-8', 'cache-control': 'public, max-age=600' },
  })
}
