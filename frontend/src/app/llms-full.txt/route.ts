const BACKEND = process.env.BACKEND_URL || 'http://127.0.0.1:4000'

export const dynamic = 'force-dynamic'

export async function GET() {
  const res = await fetch(`${BACKEND}/api/public/llms-full.txt`, { cache: 'no-store' })
  if (!res.ok) return new Response('llms-full.txt 暂时不可用', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } })
  return new Response(await res.text(), {
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=300' },
  })
}
