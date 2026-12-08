// Cloudflare Workers 入口
import { Hono } from 'hono'
import { secureHeaders } from 'hono/secure-headers'
import { HTTPException } from 'hono/http-exception'
import type { Env } from './env'
import { scope } from './db'
import { adminRouter } from './routes/admin'
import { publicRouter } from './routes/public'
import { ensureOwner } from './seed'
import { loadSettings } from './settings'
import { HttpError } from './http'
import type { Env as HonoEnv } from 'hono'

const app = new Hono<{ Bindings: Env }>()

// 安全响应头（相当于旧版 helmet）
app.use('*', secureHeaders())

// 每个请求都在 AsyncLocalStorage scope 里运行，让所有模块直接访问 DB + env
app.use('*', async (c, next) => {
  await scope.run({ db: c.env.DB, env: c.env, cache: new Map() }, async () => {
    // 确保第一个管理员和示例数据存在（幂等，大多数请求里直接跳过）
    await ensureOwner()
    // 把设置读进请求缓存，让 getSettings() 在整个请求内同步可用
    await loadSettings()
    await next()
  })
})

// R2 文件代理：/uploads/* → R2 Bucket
app.get('/uploads/*', async (c) => {
  const key = c.req.path.replace(/^\/uploads\//, '')
  if (!key) return c.notFound()
  const obj = await c.env.BUCKET.get(key)
  if (!obj) return c.notFound()
  const contentType = obj.httpMetadata?.contentType ?? 'application/octet-stream'
  return new Response(obj.body, {
    headers: {
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=2592000, immutable',
      'ETag': obj.etag ?? '',
    },
  })
})

app.get('/api/health', (c) => c.json({ status: 'ok', time: new Date().toISOString() }))

app.route('/api/public', publicRouter)
app.route('/api/admin', adminRouter)

// 兜底 404
app.all('/api/*', (c) => c.json({ error: '接口不存在' }, 404))

// 统一错误处理
app.onError((err, c) => {
  if (err instanceof HttpError) {
    return c.json({ error: err.message }, err.status as 400 | 401 | 403 | 404 | 409 | 500)
  }
  if (err instanceof HTTPException) {
    return c.json({ error: err.message }, err.status)
  }
  console.error('[worker] Unhandled error:', err)
  return c.json({ error: '服务器内部错误' }, 500)
})

// Cron Trigger：每小时执行告警检查、备份检查、未付款提醒
export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    const { runAlerts } = await import('./alerts')
    const { runReminders } = await import('./reminders')
    await scope.run({ db: env.DB, env, cache: new Map() }, async () => {
      await loadSettings()
      ctx.waitUntil(runAlerts())
      ctx.waitUntil(runReminders())
    })
  },
}
