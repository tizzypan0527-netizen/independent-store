const BACKEND = process.env.BACKEND_URL || 'http://127.0.0.1:4000'

export const dynamic = 'force-dynamic'

// 每个页面的 Markdown 版本（中间件把 /products/x.md 改写到 /md/products/x）
export async function GET(_req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params
  if (!path?.length) return new Response('Not found', { status: 404 })
  const target = `${BACKEND}/api/public/md/${path.map(encodeURIComponent).join('/')}`
  const res = await fetch(target, { cache: 'no-store' })
  if (!res.ok) {
    return new Response('这个页面没有 Markdown 版本，或内容还没有发布。', {
      status: res.status === 404 ? 404 : 502,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    })
  }
  return new Response(await res.text(), {
    headers: {
      'content-type': 'text/markdown; charset=utf-8',
      'cache-control': 'public, max-age=300',
      'x-robots-tag': 'noindex',
    },
  })
}
