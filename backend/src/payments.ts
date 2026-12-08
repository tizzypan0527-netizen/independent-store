import { HttpError } from './http'
import { getSettings } from './settings'
import { markOrderPaid, type OrderRow, type PaymentMethod } from './orders'

// 阶段 7：在线支付（Stripe + PayPal）
// 不装 SDK，直接调 HTTP 接口：少两个依赖，也少一处供应链风险。
// 没配密钥时不抛错——前台根本不会出现这两种付款方式；真调到这里会返回明确的 400。

// ───────── Web Crypto helpers（替代 node:crypto） ─────────

async function hmacHex(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data))
  return Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join('')
}

async function safeEqual(a: string, b: string): Promise<boolean> {
  if (a.length !== b.length) return false
  const ka = await crypto.subtle.importKey('raw', new TextEncoder().encode('cmp'),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const ha = await crypto.subtle.sign('HMAC', ka, new TextEncoder().encode(a))
  const hb = await crypto.subtle.sign('HMAC', ka, new TextEncoder().encode(b))
  const va = new Uint8Array(ha), vb = new Uint8Array(hb)
  let diff = 0
  for (let i = 0; i < va.length; i++) diff |= va[i] ^ vb[i]
  return diff === 0
}

// ─────────────────────────────────────────────────────────

const STRIPE_API = () => 'https://api.stripe.com'
const PAYPAL_API = () =>
  getSettings().paypalMode === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com'

export const ZERO_DECIMAL = new Set([
  'BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF',
])

/** 金额转最小货币单位（Stripe 要整数分；日元这类没有小数） */
export function minorUnits(amount: number, currency: string) {
  const value = Math.round(amount * 100) / 100
  return ZERO_DECIMAL.has(currency.toUpperCase()) ? Math.round(value) : Math.round(value * 100)
}

/** 网关按字符串收金额时用这个，避免 0.1+0.2 的浮点尾巴 */
export function amountString(amount: number, currency: string) {
  return ZERO_DECIMAL.has(currency.toUpperCase()) ? String(Math.round(amount)) : (Math.round(amount * 100) / 100).toFixed(2)
}

export function stripeConfigured() {
  const s = getSettings()
  return !!(s.paymentStripe && s.stripeSecretKey)
}

export function paypalConfigured() {
  const s = getSettings()
  return !!(s.paymentPaypal && s.paypalClientId && s.paypalClientSecret)
}

async function requestJson(
  url: string,
  init: RequestInit,
  timeoutMs = 15000,
): Promise<{ ok: boolean; status: number; body: Record<string, unknown>; text: string }> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) })
  const text = await res.text()
  let body: Record<string, unknown> = {}
  try {
    body = text ? (JSON.parse(text) as Record<string, unknown>) : {}
  } catch {
    body = {}
  }
  return { ok: res.ok, status: res.status, body, text }
}

function siteOrigin(fallback: string) {
  const base = (getSettings().siteUrl || fallback || '').trim().replace(/\/+$/, '')
  return base || fallback
}

export interface PaymentStart {
  /** 需要跳转到网关时返回地址 */
  redirectUrl?: string
  /** 0 元订单直接标记已付款 */
  paid?: boolean
}

/**
 * 下单后启动在线支付。
 * gateway 只认 stripe / paypal；其它付款方式由调用方自己处理。
 */
export async function startPayment(order: OrderRow, token: string, origin: string): Promise<PaymentStart> {
  const currency = (order.currency || 'USD').toUpperCase()
  if (order.total <= 0) {
    // 100% 折扣或全额抵扣：不需要真的刷卡
    await markOrderPaid(order.id, `free-${order.id.slice(0, 8)}`, order.paymentMethod as PaymentMethod)
    return { paid: true }
  }
  if (order.paymentMethod === 'stripe') return startStripe(order, token, origin, currency)
  if (order.paymentMethod === 'paypal') return startPaypal(order, token, origin, currency)
  return {}
}

// ───────── Stripe ─────────

async function startStripe(order: OrderRow, token: string, origin: string, currency: string): Promise<PaymentStart> {
  if (!stripeConfigured()) throw new HttpError(400, 'Card payment is not available right now.')
  const s = getSettings()
  const base = siteOrigin(origin)
  const successUrl = `${base}/orders/${order.number}?token=${token}&paid=1&session_id={CHECKOUT_SESSION_ID}`

  const form = new URLSearchParams()
  form.set('mode', 'payment')
  form.set('success_url', successUrl)
  form.set('cancel_url', `${base}/checkout?canceled=1`)
  form.set('customer_email', order.email)
  form.set('client_reference_id', order.number)
  form.set('line_items[0][quantity]', '1')
  form.set('line_items[0][price_data][currency]', currency.toLowerCase())
  form.set('line_items[0][price_data][unit_amount]', String(minorUnits(order.total, currency)))
  form.set('line_items[0][price_data][product_data][name]', `Order ${order.number} — ${s.storeName}`)
  form.set('metadata[order_number]', order.number)
  form.set('metadata[order_id]', order.id)

  let result
  try {
    result = await requestJson(`${STRIPE_API()}/v1/checkout/sessions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${s.stripeSecretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        // 同一张订单重复点「支付」不会重复建会话
        'Idempotency-Key': `order-${order.id}`,
      },
      body: form.toString(),
    })
  } catch (error) {
    console.error('Stripe 会话创建失败：', (error as Error).message)
    throw new HttpError(502, 'Payment could not be started. Please try again or choose another payment method.')
  }

  if (!result.ok) {
    const detail = String((result.body.error as { message?: string } | undefined)?.message ?? result.text).slice(0, 300)
    console.error('Stripe 返回错误：', result.status, detail)
    throw new HttpError(502, 'Payment could not be started. Please try again or choose another payment method.')
  }
  const url = String(result.body.url ?? '')
  if (!url) throw new HttpError(502, 'Payment could not be started. Please try again.')
  return { redirectUrl: url }
}

/**
 * 校验 Stripe 的 `Stripe-Signature` 头。
 * 算法：HMAC-SHA256(secret, `${t}.${rawBody}`)，与任一 v1 常量时间比较；默认容忍 5 分钟时钟偏差。
 */
export async function verifyStripeSignature(
  rawBody: string,
  header: string,
  secret: string,
  nowMs = Date.now(),
  toleranceSec = 300,
) {
  if (!header || !secret) return { ok: false as const, reason: 'missing' as const }
  const parts = header.split(',').map((part) => part.trim())
  let timestamp = ''
  const signatures: string[] = []
  for (const part of parts) {
    const [key, value] = part.split('=')
    if (key === 't') timestamp = value ?? ''
    if (key === 'v1' && value) signatures.push(value)
  }
  if (!timestamp || !signatures.length) return { ok: false as const, reason: 'malformed' as const }
  const ts = Number(timestamp)
  if (!Number.isFinite(ts)) return { ok: false as const, reason: 'malformed' as const }
  if (Math.abs(nowMs / 1000 - ts) > toleranceSec) return { ok: false as const, reason: 'timestamp' as const }

  const expected = await hmacHex(secret, `${timestamp}.${rawBody}`)
  let matched = false
  for (const sig of signatures) {
    if (await safeEqual(sig, expected)) { matched = true; break }
  }
  return matched ? { ok: true as const, reason: null } : { ok: false as const, reason: 'signature' as const }
}

export interface StripeEventResult {
  handled: boolean
  reference: string
  paid: boolean
  type: string
}

/** 处理 Stripe webhook 事件（只关心付款完成） */
export async function handleStripeEvent(event: unknown): Promise<StripeEventResult> {
  const payload = (event ?? {}) as { type?: string; data?: { object?: Record<string, unknown> } }
  const type = String(payload.type ?? '')
  const object = payload.data?.object ?? {}
  const reference = String(
    object.client_reference_id ?? (object.metadata as Record<string, unknown> | undefined)?.order_number ?? '',
  )
  const relevant = type === 'checkout.session.completed' || type === 'checkout.session.async_payment_succeeded'
  if (!relevant) return { handled: false, reference, paid: false, type }
  if (object.payment_status !== 'paid') return { handled: false, reference, paid: false, type }
  const transactionId = String(object.payment_intent ?? object.id ?? '')
  const paid = reference ? await markOrderPaid(reference, transactionId, 'stripe') : false
  return { handled: true, reference, paid, type }
}

/**
 * 兜底：主动问一次 Stripe 会话状态。
 * webhook 有时晚几十秒，买家回到成功页时查一下，页面就不会一直显示「待付款」。
 */
export async function confirmStripeSession(sessionId: string) {
  const s = getSettings()
  if (!stripeConfigured()) throw new HttpError(400, 'Card payment is not configured.')
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) throw new HttpError(400, 'Invalid session.')
  const result = await requestJson(`${STRIPE_API()}/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${s.stripeSecretKey}` },
  })
  if (!result.ok) throw new HttpError(502, 'Could not verify the payment yet. Refresh this page in a moment.')
  const reference = String(
    result.body.client_reference_id ?? (result.body.metadata as Record<string, unknown> | undefined)?.order_number ?? '',
  )
  const paid = result.body.payment_status === 'paid'
  if (paid && reference) await markOrderPaid(reference, String(result.body.payment_intent ?? sessionId), 'stripe')
  return { paid, reference }
}

// ───────── PayPal ─────────

async function paypalToken() {
  const s = getSettings()
  const auth = btoa(`${s.paypalClientId}:${s.paypalClientSecret}`)
  const result = await requestJson(`${PAYPAL_API()}/v1/oauth2/token`, {
    method: 'POST',
    headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials',
  })
  if (!result.ok || !result.body.access_token) {
    console.error('PayPal 取 token 失败：', result.status, result.text.slice(0, 200))
    throw new HttpError(502, 'PayPal is temporarily unavailable. Please try another payment method.')
  }
  return String(result.body.access_token)
}

async function startPaypal(order: OrderRow, token: string, origin: string, currency: string): Promise<PaymentStart> {
  if (!paypalConfigured()) throw new HttpError(400, 'PayPal is not available right now.')
  const s = getSettings()
  const base = siteOrigin(origin)
  const accessToken = await paypalToken()
  const returnUrl =
    `${base}/api/public/payments/paypal/return?order=${encodeURIComponent(order.number)}&view=${encodeURIComponent(token)}`
  const result = await requestJson(`${PAYPAL_API()}/v2/checkout/orders`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      'PayPal-Request-Id': `order-${order.id}`,
    },
    body: JSON.stringify({
      intent: 'CAPTURE',
      purchase_units: [{
        reference_id: order.number,
        description: `Order ${order.number}`,
        amount: { currency_code: currency, value: amountString(order.total, currency) },
      }],
      application_context: {
        brand_name: s.storeName.slice(0, 127),
        user_action: 'PAY_NOW',
        shipping_preference: 'NO_SHIPPING',
        return_url: returnUrl,
        cancel_url: `${base}/checkout?canceled=1`,
      },
    }),
  })
  if (!result.ok) {
    console.error('PayPal 建单失败：', result.status, result.text.slice(0, 300))
    throw new HttpError(502, 'PayPal could not be started. Please try again or choose another payment method.')
  }
  const links = (result.body.links as { rel?: string; href?: string }[] | undefined) ?? []
  const approve = links.find((link) => link.rel === 'approve' || link.rel === 'payer-action')?.href
  if (!approve) throw new HttpError(502, 'PayPal could not be started. Please try again.')
  return { redirectUrl: approve }
}

/** 买家从 PayPal 回来：扣款并标记订单已付 */
export async function capturePaypalOrder(paypalOrderId: string) {
  if (!paypalConfigured()) throw new HttpError(400, 'PayPal is not configured.')
  if (!/^[A-Za-z0-9-]{6,64}$/.test(paypalOrderId)) throw new HttpError(400, 'Invalid PayPal order.')
  const accessToken = await paypalToken()
  const result = await requestJson(`${PAYPAL_API()}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/capture`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: '{}',
  })
  // 已经扣过款时 PayPal 返回 422 ORDER_ALREADY_CAPTURED，也按成功处理
  const issue = String((result.body.details as { issue?: string }[] | undefined)?.[0]?.issue ?? '')
  const completed = result.body.status === 'COMPLETED' || issue === 'ORDER_ALREADY_CAPTURED'
  if (!completed) {
    console.error('PayPal 扣款失败：', result.status, result.text.slice(0, 300))
    throw new HttpError(502, 'PayPal payment did not complete. You can try again from the checkout page.')
  }
  const units =
    (result.body.purchase_units as
      | { reference_id?: string; payments?: { captures?: { id?: string }[] } }[]
      | undefined) ?? []
  const reference = String(units[0]?.reference_id ?? '')
  const captureId = String(units[0]?.payments?.captures?.[0]?.id ?? result.body.id ?? '')
  if (reference) await markOrderPaid(reference, captureId, 'paypal')
  return { reference, captureId, completed: true }
}

/** 后台「测试连接」：只验密钥能不能换到 token，不建单 */
export async function testPaypalCredentials() {
  // 没填密钥时给「未配置」，别报成「PayPal 暂时不可用」误导人
  if (!paypalConfigured()) throw new HttpError(400, 'PayPal is not configured.')
  const token = await paypalToken()
  return { ok: true, tokenLength: token.length }
}

/** 后台「测试连接」：查一次余额，能通说明密钥有效 */
export async function testStripeCredentials() {
  const s = getSettings()
  if (!s.stripeSecretKey) throw new HttpError(400, 'Stripe is not configured.')
  const result = await requestJson(`${STRIPE_API()}/v1/balance`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${s.stripeSecretKey}` },
  })
  if (!result.ok) {
    const detail = String((result.body.error as { message?: string } | undefined)?.message ?? result.text).slice(0, 200)
    throw new HttpError(400, `Stripe rejected the key: ${detail}`)
  }
  return { ok: true }
}

// ───────── 退款 ─────────

/**
 * 真正把钱退回去。
 *
 * Stripe：优先用订单里存的 payment_intent（webhook 会存 pi_…）；
 *   如果只存到 cs_… 的会话 id，就先查会话拿到 payment_intent 再退。
 * PayPal：用捕获 id 调 /v2/payments/captures/{id}/refund。
 *
 * 手工标记退款（银行转账、货到付款）走 recordRefund，不经过这里。
 */
export async function refundViaGateway(
  provider: 'stripe' | 'paypal',
  transactionId: string,
  amount: number,
  currency: string,
): Promise<{ ok: true; reference: string }> {
  if (provider === 'stripe') {
    if (!stripeConfigured()) throw new HttpError(400, 'Stripe is not configured.')
    const s = getSettings()
    let paymentIntent = transactionId
    // checkout 会话 id 不是 payment intent，先换一下
    if (paymentIntent.startsWith('cs_')) {
      const session = await requestJson(
        `${STRIPE_API()}/v1/checkout/sessions/${encodeURIComponent(paymentIntent)}`,
        { method: 'GET', headers: { Authorization: `Bearer ${s.stripeSecretKey}` } },
      )
      if (!session.ok) throw new HttpError(502, 'Could not look up the original payment on Stripe.')
      paymentIntent = String(session.body.payment_intent ?? '')
    }
    if (!paymentIntent.startsWith('pi_') && !paymentIntent.startsWith('ch_')) {
      throw new HttpError(400, 'This order has no Stripe payment reference to refund.')
    }
    const form = new URLSearchParams()
    form.set(paymentIntent.startsWith('pi_') ? 'payment_intent' : 'charge', paymentIntent)
    form.set('amount', String(Math.round(amount * 100)))
    const result = await requestJson(`${STRIPE_API()}/v1/refunds`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${s.stripeSecretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    })
    if (!result.ok) {
      console.error('Stripe 退款失败：', result.status, result.text.slice(0, 300))
      const message = (result.body.error as { message?: string } | undefined)?.message
      throw new HttpError(502, `Stripe refund failed: ${message || result.status}`)
    }
    return { ok: true, reference: String(result.body.id ?? '') }
  }

  if (!paypalConfigured()) throw new HttpError(400, 'PayPal is not configured.')
  if (!transactionId) throw new HttpError(400, 'This order has no PayPal capture to refund.')
  const accessToken = await paypalToken()
  const result = await requestJson(
    `${PAYPAL_API()}/v2/payments/captures/${encodeURIComponent(transactionId)}/refund`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        // 幂等：同一个请求 id 重试不会重复退款
        'PayPal-Request-Id': `refund-${transactionId}-${Math.round(amount * 100)}`,
      },
      body: JSON.stringify({
        amount: { value: amount.toFixed(2), currency_code: (currency || 'USD').toUpperCase() },
      }),
    },
  )
  if (!result.ok) {
    console.error('PayPal 退款失败：', result.status, result.text.slice(0, 300))
    const issue = (result.body.details as { issue?: string }[] | undefined)?.[0]?.issue
    throw new HttpError(502, `PayPal refund failed: ${issue || result.status}`)
  }
  return { ok: true, reference: String(result.body.id ?? '') }
}
