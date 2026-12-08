const BACKEND = process.env.BACKEND_URL || 'http://127.0.0.1:4000'

// 由后端根据后台设置和数据库内容生成，同源输出给爬虫
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const res = await fetch(`${BACKEND}/api/public/robots.txt`, { cache: 'no-store' })
    if (res.ok) {
      return new Response(await res.text(), {
        headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=300' },
      })
    }
  } catch {
    // 后端不可用时给一个保守版本，避免管理员页面被收录
  }
  return new Response('User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\n', {
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  })
}
