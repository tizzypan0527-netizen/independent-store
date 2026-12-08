// Workers 版公开路由：Express Router → Hono
import { Hono } from 'hono'
import * as repo from '../repo'
import { createInquiry } from '../inquiries'
import { getSettings, publicSettings } from '../settings'
import { notFound, pageParams } from '../lib/util'
import { llmsFullTxt, llmsTxt, markdownFor, robotsTxt, sitemapXml, AI_BOTS } from '../seo'
import { redirectMap, touchRedirect } from '../redirects'
import { knownPaths } from '../seo-audit'
import { recordBotHit, recordMiss, recordVital } from '../monitor'
import { merchantFeed } from '../feed'
import { checkoutConfig, createOrder, deleteOrder, getOrderForCustomer, quoteCheckout, type CheckoutLine } from '../orders'
import { validateCoupon } from '../coupons'
import { capturePaypalOrder, confirmStripeSession, handleStripeEvent, startPayment, verifyStripeSignature } from '../payments'
import { HttpError } from '../http'
import { verifyPreview } from '../preview'
import { createReview, ratingFor, reviewsForProduct } from '../reviews'
import type { Env } from '../env'

type App = Hono<{ Bindings: Env }>
export const publicRouter: App = new Hono<{ Bindings: Env }>()

// ───────── 询盘 ─────────

publicRouter.post('/inquiries', async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch(() => ({}))
  const result = await createInquiry(body, {
    ip: c.req.header('CF-Connecting-IP') ?? '',
    userAgent: c.req.header('user-agent') ?? '',
  })
  return c.json({ ok: true, id: result.id }, 201)
})

// ───────── 设置 ─────────

publicRouter.get('/settings', (c) => c.json(publicSettings()))

// ───────── 商品 ─────────

publicRouter.get('/products', async (c) => {
  const { page, limit, offset } = pageParams(c.req.query(), 24)
  const q = c.req.query()
  const result = await repo.listProducts({
    status: 'active',
    search: typeof q.search === 'string' ? q.search.slice(0, 100) : undefined,
    categorySlug: typeof q.category === 'string' ? q.category : undefined,
    featured: q.featured === 'true',
    sort: typeof q.sort === 'string' ? q.sort : undefined,
    limit,
    offset,
  })
  return c.json({ ...result, items: result.items.map(({ costPrice: _c, ...p }) => p), page, limit })
})

publicRouter.get('/products/:slug', async (c) => {
  const product = await repo.getProduct('slug', c.req.param('slug'))
  if (!product) notFound('商品')
  const preview = await verifyPreview(c.req.query('preview'), 'product', product.id)
  if (product.status !== 'active' && !preview) notFound('商品')
  const { costPrice: _c, ...rest } = product
  return c.json({ ...rest, rating: await ratingFor(product.id), preview })
})

publicRouter.get('/products/:slug/reviews', async (c) => {
  const product = await repo.getProduct('slug', c.req.param('slug'))
  if (!product) notFound('商品')
  if (!getSettings().reviewEnabled) return c.json({ items: [], rating: { count: 0, average: 0 } })
  return c.json({ items: await reviewsForProduct(product.id), rating: await ratingFor(product.id) })
})

publicRouter.post('/products/:slug/reviews', async (c) => {
  if (!getSettings().reviewEnabled) throw new HttpError(400, 'Reviews are turned off.')
  const body = (await c.req.json<Record<string, unknown>>().catch(() => ({}))) as Record<string, unknown>
  const result = await createReview({
    product: c.req.param('slug'),
    name: String(body.name ?? ''),
    email: String(body.email ?? ''),
    rating: Number(body.rating),
    title: String(body.title ?? ''),
    comment: String(body.comment ?? ''),
    website: String(body.website ?? ''),
    elapsedMs: Number(body.elapsedMs),
  })
  return c.json(result, 201)
})

// ───────── 分类 / 页面 / 文章 ─────────

publicRouter.get('/categories', async (c) => c.json(await repo.listCategories(true)))

publicRouter.get('/categories/:slug', async (c) => {
  const cat = await repo.getCategory('slug', c.req.param('slug'))
  return cat ? c.json(cat) : notFound('分类')
})

publicRouter.get('/pages', async (c) =>
  c.json((await repo.listPages(true)).map(({ id, title, slug, updatedAt }) => ({ id, title, slug, updatedAt }))))

publicRouter.get('/pages/:slug', async (c) => {
  const page = await repo.getPage('slug', c.req.param('slug'))
  if (!page) notFound('页面')
  const preview = await verifyPreview(c.req.query('preview'), 'page', page.id)
  if (page.status !== 'active' && !preview) notFound('页面')
  return c.json({ ...page, preview })
})

publicRouter.get('/posts', async (c) => {
  const { page, limit, offset } = pageParams(c.req.query(), 12)
  return c.json({ ...await repo.listPosts({ onlyActive: true, limit, offset }), page, limit })
})

publicRouter.get('/posts/:slug', async (c) => {
  const post = await repo.getPost('slug', c.req.param('slug'))
  if (!post) notFound('文章')
  const preview = await verifyPreview(c.req.query('preview'), 'post', post.id)
  if (post.status !== 'active' && !preview) notFound('文章')
  return c.json({ ...post, preview })
})

// ───────── SEO / GEO 文本文件 ─────────

publicRouter.get('/robots.txt', async (c) =>
  new Response(await robotsTxt(), { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=300' } }))

publicRouter.get('/sitemap.xml', async (c) =>
  new Response(await sitemapXml(), { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=300' } }))

publicRouter.get('/llms.txt', async (c) =>
  new Response(await llmsTxt(), { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=300' } }))

publicRouter.get('/llms-full.txt', async (c) =>
  new Response(await llmsFullTxt(), { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=300' } }))

publicRouter.get('/indexnow-key.txt', (c) => {
  const key = getSettings().indexNowKey
  if (!key) notFound('Key')
  return new Response(key, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
})

publicRouter.get('/redirects', async (c) =>
  c.json(await redirectMap(), 200, { 'Cache-Control': 'public, max-age=60' }))

// 路由缓存（每 5 秒刷新一次）
let routingCache: { at: number; data: { redirects: Record<string, string>; known: string[]; bots: string[] } } | null = null

publicRouter.get('/routing', async (c) => {
  if (routingCache && Date.now() - routingCache.at < 5000) return c.json(routingCache.data)
  const data = { redirects: await redirectMap(), known: await knownPaths(), bots: AI_BOTS.map((b) => b.name) }
  routingCache = { at: Date.now(), data }
  return c.json(data, 200, { 'Cache-Control': 'no-store' })
})

// ───────── 追踪上报 ─────────

function hostOf(url: string) { try { return new URL(url).hostname } catch { return '' } }
function detectBot(ua: string) { return AI_BOTS.find((b) => ua.toLowerCase().includes(b.name.toLowerCase()))?.name ?? null }

publicRouter.post('/track', async (c) => {
  const body = await c.req.json<{ type?: string; path?: string; ua?: string; referrer?: string }>().catch((): { type?: string; path?: string; ua?: string; referrer?: string } => ({} as { type?: string; path?: string; ua?: string; referrer?: string }))
  const type = body.type ?? ''
  const path = (body.path ?? '').slice(0, 500)
  const ua = (body.ua ?? '').slice(0, 300)
  const referrer = (body.referrer ?? '').slice(0, 500)
  if (path) {
    if (type === 'miss') await recordMiss(path, referrer)
    else if (type === 'bot') await recordBotHit('crawler', detectBot(ua) ?? 'unknown', path, referrer)
    else if (type === 'referral') await recordBotHit('referral', hostOf(referrer) || 'unknown', path, referrer)
  }
  return c.json({ ok: true })
})

publicRouter.post('/vitals', async (c) => {
  if (!getSettings().vitalsEnabled) return new Response(null, { status: 204 })
  const body = await c.req.json<{ path?: string; metric?: string; value?: unknown; device?: string }>().catch((): { path?: string; metric?: string; value?: unknown; device?: string } => ({} as { path?: string; metric?: string; value?: unknown; device?: string }))
  const metric = (body.metric ?? '').toUpperCase()
  const value = Number(body.value)
  const path = (body.path ?? '/').split('?')[0].slice(0, 300) || '/'
  const allowed = ['LCP', 'CLS', 'INP', 'FCP', 'TTFB']
  if (!allowed.includes(metric) || !Number.isFinite(value) || value < 0 || value > 600000) return new Response(null, { status: 204 })
  if (path.startsWith('/admin') || path.startsWith('/api')) return new Response(null, { status: 204 })
  await recordVital(path, metric, value, body.device ?? 'desktop')
  return new Response(null, { status: 204 })
})

// ───────── Markdown 页面 ─────────

publicRouter.get('/md/:type/:slug', async (c) => {
  const md = await markdownFor(c.req.param('type'), c.req.param('slug'))
  if (!md) notFound('Markdown')
  await touchRedirect(`/${c.req.param('type')}/${c.req.param('slug')}.md`)
  return new Response(md.body, { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } })
})

// ───────── Merchant Feed ─────────

publicRouter.get('/feed/google-merchant.xml', async (c) => {
  if (!getSettings().merchantFeedEnabled) notFound('商品 Feed')
  const feed = await merchantFeed()
  return new Response(feed.xml, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
  })
})

// ───────── 结账 ─────────

publicRouter.get('/checkout-config', async (c) => c.json(await checkoutConfig()))

publicRouter.post('/checkout/quote', async (c) => {
  const body = (await c.req.json<Record<string, unknown>>().catch(() => ({}))) as Record<string, unknown>
  return c.json(await quoteCheckout({
    items: Array.isArray(body.items) ? (body.items as CheckoutLine[]) : [],
    country: String(body.country ?? ''),
    couponCode: String(body.couponCode ?? ''),
  }))
})

publicRouter.post('/orders', async (c) => {
  const body = (await c.req.json<Record<string, unknown>>().catch(() => ({}))) as Record<string, unknown>
  const result = await createOrder({
    email: String(body.email ?? ''),
    name: String(body.name ?? ''),
    phone: String(body.phone ?? ''),
    company: String(body.company ?? ''),
    address1: String(body.address1 ?? ''),
    address2: String(body.address2 ?? ''),
    city: String(body.city ?? ''),
    state: String(body.state ?? ''),
    postalCode: String(body.postalCode ?? ''),
    country: String(body.country ?? ''),
    note: String(body.note ?? ''),
    paymentMethod: String(body.paymentMethod ?? ''),
    couponCode: String(body.couponCode ?? ''),
    items: Array.isArray(body.items) ? (body.items as CheckoutLine[]) : [],
    sourceUrl: String(body.sourceUrl ?? ''),
    referrer: String(body.referrer ?? ''),
    ip: c.req.header('CF-Connecting-IP') ?? '',
    userAgent: c.req.header('user-agent') ?? '',
  })

  const order = result.order
  let redirectUrl: string | null = null
  let paid = false
  if (order.paymentMethod === 'stripe' || order.paymentMethod === 'paypal') {
    try {
      const started = await startPayment(order, result.token, '')
      redirectUrl = started.redirectUrl ?? null
      paid = started.paid ?? false
    } catch (error) {
      await deleteOrder(order.id)
      throw error
    }
  }

  return c.json({
    number: result.order.number, token: result.token, total: result.order.total,
    discount: result.order.discount, couponCode: result.order.couponCode,
    currency: result.order.currency, email: result.order.email,
    paymentMethod: result.order.paymentMethod, redirectUrl, paid,
  }, 201)
})

publicRouter.post('/coupons/validate', async (c) => {
  const body = (await c.req.json<Record<string, unknown>>().catch(() => ({}))) as Record<string, unknown>
  const subtotal = Number(body.subtotal)
  if (!Number.isFinite(subtotal) || subtotal < 0) throw new HttpError(400, 'Invalid order total.')
  const result = await validateCoupon(String(body.code ?? ''), Math.min(subtotal, 1e9))
  return c.json({ code: result.code, discount: result.discount, type: result.coupon.type, value: result.coupon.value, description: result.coupon.description })
})

// ───────── 支付 Webhooks ─────────

publicRouter.post('/payments/stripe/webhook', async (c) => {
  const secret = getSettings().stripeWebhookSecret
  if (!secret) return c.json({ error: 'Webhook is not configured.' }, 400)
  const raw = await c.req.text()
  const check = await verifyStripeSignature(raw, c.req.header('stripe-signature') ?? '', secret)
  if (!check.ok) return c.json({ error: `Invalid signature (${check.reason ?? 'unknown'}).` }, 400)
  let event: unknown
  try { event = JSON.parse(raw) } catch { return c.json({ error: 'Invalid JSON.' }, 400) }
  const result = await handleStripeEvent(event)
  return c.json({ received: true, ...result })
})

publicRouter.post('/payments/stripe/confirm', async (c) => {
  const body = (await c.req.json<Record<string, unknown>>().catch(() => ({}))) as Record<string, unknown>
  return c.json(await confirmStripeSession(String(body.sessionId ?? '')))
})

publicRouter.get('/payments/paypal/return', async (c) => {
  const base = (getSettings().siteUrl || '').replace(/\/+$/, '')
  const orderNumber = c.req.query('order') ?? ''
  const view = c.req.query('view') ?? ''
  const paypalOrderId = c.req.query('token') ?? ''
  const back = (status: string) =>
    `${base}/orders/${encodeURIComponent(orderNumber)}?token=${encodeURIComponent(view)}&paypal=${status}`
  try {
    if (!orderNumber || !view || !paypalOrderId) throw new HttpError(400, 'Missing payment details.')
    if (!(await getOrderForCustomer(orderNumber, view))) throw new HttpError(404, 'Order not found.')
    await capturePaypalOrder(paypalOrderId)
    return c.redirect(back('success'), 302)
  } catch (error) {
    console.error('PayPal 回跳处理失败：', (error as Error).message)
    return c.redirect(back('failed'), 302)
  }
})

publicRouter.get('/orders/:number', async (c) => {
  const secret = c.req.query('token') ?? c.req.query('email') ?? ''
  const order = await getOrderForCustomer(c.req.param('number'), secret)
  if (!order) notFound('订单')
  return c.json({
    number: order.number, status: order.statusLabel, paymentStatus: order.paymentStatus,
    paymentMethod: order.paymentMethod, currency: order.currency, subtotal: order.subtotal,
    discount: order.discount, couponCode: order.couponCode, shippingFee: order.shippingFee,
    total: order.total, createdAt: order.createdAt, trackingNumber: order.trackingNumber,
    trackingUrl: order.trackingUrl, email: order.email, name: order.name, shipping: order.shipping,
    items: order.items.map((item) => ({ name: item.name, qty: item.qty, unitPrice: item.unitPrice, total: item.total })),
    timeline: order.timeline.map((event) => ({ type: event.type, message: event.message, at: event.at })),
  })
})
