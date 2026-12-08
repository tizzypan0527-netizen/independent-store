const BACKEND = process.env.BACKEND_URL || 'http://127.0.0.1:4000'

// Google Merchant Center 商品 Feed：由后端按数据库里的已发布商品生成
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const res = await fetch(`${BACKEND}/api/public/feed/google-merchant.xml`, { cache: 'no-store' })
    if (res.ok) {
      return new Response(await res.text(), {
        headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' },
      })
    }
    // 未开启时返回 404，让 Merchant Center 明确知道 Feed 不存在，而不是拿到空文件
    return new Response('Feed not enabled. Turn it on in Admin → SEO → Product Feed.', {
      status: 404,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
    })
  } catch {
    return new Response('Feed temporarily unavailable.', {
      status: 503,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
    })
  }
}
