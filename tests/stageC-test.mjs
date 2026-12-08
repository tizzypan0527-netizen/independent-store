// 阶段 C 端到端验证：分区运费 / 税费 / 结账报价 / 多次发货 / 退款 / 打印单据
const BASE = 'http://127.0.0.1:3000'
const EMAIL = 'admin@example.com'
const PASSWORD = 'HKZzjBEeHvkb'

let cookie = ''
let pass = 0
let fail = 0
const failures = []
const orderIds = []
let settingsBackup = null
let slug = ''

function check(name, ok, detail = '') {
  if (ok) {
    pass++
    console.log(`  ✅ ${name}`)
  } else {
    fail++
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`)
    console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ''}`)
  }
}

async function api(path, options = {}) {
  const res = await fetch(BASE + path, { ...options, headers: { ...(options.headers || {}), ...(cookie ? { cookie } : {}) } })
  for (const c of res.headers.getSetCookie?.() ?? []) if (c.startsWith('admin_token=')) cookie = c.split(';')[0]
  return res
}
async function j(path, options) {
  const res = await api(path, options)
  const text = await res.text()
  let data
  try {
    data = JSON.parse(text)
  } catch {
    data = text
  }
  return { status: res.status, data }
}
const postJson = (p, b) => j(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })
const putJson = (p, b) => j(p, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })

const ZONES = [
  { name: 'North America', countries: ['United States', 'Canada'], rate: 9.9, perItem: 0, freeOver: 100 },
  { name: 'Europe', countries: ['Germany', 'France'], rate: 14, perItem: 2, freeOver: 0 },
  { name: 'Rest of world', countries: ['*'], rate: 20, perItem: 0, freeOver: 0 },
]
const TAXES = [
  { name: 'Germany 20%', countries: ['Germany'], rate: 20 },
  { name: 'US 0%', countries: ['United States'], rate: 0 },
]

const placeOrder = (country) =>
  postJson('/api/public/orders', {
    email: 'c-test@example.com', name: 'C Test', address1: '1 Test St', city: 'Berlin',
    postalCode: '10115', country, paymentMethod: 'bank_transfer',
    items: [{ slug, qty: 1 }],
  })

async function cleanup() {
  for (const id of orderIds) await j(`/api/admin/orders/${id}`, { method: 'DELETE' })
  if (settingsBackup) await putJson('/api/admin/settings', settingsBackup)
}

async function main() {
  console.log('\n=== 登录与准备 ===')
  check('登录成功', (await postJson('/api/admin/auth/login', { email: EMAIL, password: PASSWORD })).status === 200)

  const products = (await j('/api/public/products?limit=1')).data
  const product = products.items?.[0]
  slug = product?.slug ?? ''
  const basePrice = product?.price ?? 0
  check('拿到一个可售商品', !!slug, slug)

  settingsBackup = (await j('/api/admin/settings')).data
  const patched = await putJson('/api/admin/settings', {
    ...settingsBackup,
    checkoutEnabled: true,
    paymentBankTransfer: true,
    shippingZones: JSON.stringify(ZONES),
    taxEnabled: true,
    taxLabel: 'VAT',
    taxRate: '0',
    taxIncluded: false,
    taxZones: JSON.stringify(TAXES),
  })
  check('保存分区运费与税率', patched.status === 200)

  console.log('\n=== 结账配置 ===')
  const cfg = (await j('/api/public/checkout-config')).data
  check('配置里带上分区标记', cfg.shipping?.zoned === true)
  check('分区数量正确', cfg.shipping?.zones?.length === 3)
  check('配置里带上税费信息', cfg.tax?.enabled === true && cfg.tax?.label === 'VAT')

  console.log('\n=== 结账报价（服务端算钱） ===')
  const usQuote = (await postJson('/api/public/checkout/quote', { country: 'United States', items: [{ slug, qty: 1 }] })).data
  check('美国：命中北美分区', usQuote.zoneName === 'North America', String(usQuote.zoneName))
  check('美国：运费 9.9', usQuote.shippingFee === 9.9, String(usQuote.shippingFee))
  check('美国：税率为 0', usQuote.taxRate === 0, String(usQuote.taxRate))
  check('美国：合计 = 小计 + 运费', Math.abs(usQuote.total - (usQuote.netSubtotal + 9.9)) < 0.01, String(usQuote.total))

  const deQuote = (await postJson('/api/public/checkout/quote', { country: 'Germany', items: [{ slug, qty: 1 }] })).data
  check('德国：命中欧洲分区', deQuote.zoneName === 'Europe', String(deQuote.zoneName))
  check('德国：运费 = 14 + 每件 2', deQuote.shippingFee === 16, String(deQuote.shippingFee))
  check('德国：税率 20%', deQuote.taxRate === 20, String(deQuote.taxRate))
  const expectedTax = Math.round(deQuote.netSubtotal * 0.2 * 100) / 100
  check('德国：税额 = 折后小计 × 20%', Math.abs(deQuote.taxAmount - expectedTax) < 0.01, `${deQuote.taxAmount} vs ${expectedTax}`)
  check(
    '德国：合计 = 小计 + 运费 + 税',
    Math.abs(deQuote.total - (deQuote.netSubtotal + 16 + expectedTax)) < 0.01,
    String(deQuote.total),
  )

  const jpQuote = (await postJson('/api/public/checkout/quote', { country: 'Japan', items: [{ slug, qty: 1 }] })).data
  check('未覆盖国家走 * 兜底分区', jpQuote.zoneName === 'Rest of world', String(jpQuote.zoneName))
  check('兜底运费 20', jpQuote.shippingFee === 20, String(jpQuote.shippingFee))

  const freeQuote = (await postJson('/api/public/checkout/quote', { country: 'United States', items: [{ slug, qty: 40 }] })).data
  check('满额免运费生效', freeQuote.shippingFee === 0 && freeQuote.netSubtotal >= 100, `${freeQuote.shippingFee} / ${freeQuote.netSubtotal}`)

  console.log('\n=== 下单时金额与报价一致 ===')
  const order = await placeOrder('Germany')
  check('德国下单成功', order.status === 201, `status ${order.status} ${JSON.stringify(order.data).slice(0, 160)}`)
  const orderNumber = order.data.number
  check('订单金额 = 报价合计', Math.abs(order.data.total - deQuote.total) < 0.01, `${order.data.total} vs ${deQuote.total}`)

  const list = await j(`/api/admin/orders?search=${encodeURIComponent(orderNumber)}`)
  const row = list.data.items?.[0]
  check('后台能查到订单', !!row)
  orderIds.push(row.id)
  const detail = (await j(`/api/admin/orders/${row.id}`)).data
  check('订单记录了运费分区名', detail.shippingZone === 'Europe', String(detail.shippingZone))
  check('订单记录了税额', Math.abs(detail.taxAmount - expectedTax) < 0.01, String(detail.taxAmount))
  check('订单记录了税率', detail.taxRate === 20, String(detail.taxRate))
  check('订单记录了税名', detail.taxLabel === 'VAT', String(detail.taxLabel))
  check('新订单没有发货记录', Array.isArray(detail.shipments) && detail.shipments.length === 0)

  console.log('\n=== 多次发货 ===')
  await putJson(`/api/admin/orders/${row.id}`, { status: 'paid' })
  const ship1 = await postJson(`/api/admin/orders/${row.id}/shipments`, { carrier: 'DHL', trackingNumber: 'DHL123' })
  check('加第一条发货记录', ship1.status === 201 && ship1.data.id, JSON.stringify(ship1.data).slice(0, 120))
  let after = (await j(`/api/admin/orders/${row.id}`)).data
  check('第一条发货后订单变成已发货', after.status === 'shipped', after.status)
  check('订单上的运单号同步了', after.trackingNumber === 'DHL123', after.trackingNumber)

  const ship2 = await postJson(`/api/admin/orders/${row.id}/shipments`, { carrier: 'FedEx', trackingNumber: 'FDX456' })
  check('加第二个包裹', ship2.status === 201)
  after = (await j(`/api/admin/orders/${row.id}`)).data
  check('两条发货记录都在', after.shipments.length === 2, String(after.shipments.length))

  const badShip = await postJson(`/api/admin/orders/${row.id}/shipments`, {})
  check('承运商和运单号都空 → 400', badShip.status === 400, String(badShip.status))

  const delShip = await j(`/api/admin/orders/${row.id}/shipments/${ship2.data.id}`, { method: 'DELETE' })
  check('可以删除发货记录', delShip.status === 200 && delShip.data.shipments.length === 1)

  console.log('\n=== 退款 ===')
  const stockBefore = (await j(`/api/public/products/${slug}`)).data.stock
  const gatewayFail = await postJson(`/api/admin/orders/${row.id}/refund`, { amount: 1, gateway: true })
  check('线下付款不能走网关退款', gatewayFail.status === 400, String(gatewayFail.status))

  const partial = await postJson(`/api/admin/orders/${row.id}/refund`, { amount: 5, note: '部分退款测试' })
  check('部分退款成功', partial.status === 200, JSON.stringify(partial.data))
  check('累计退款金额为 5', partial.data.refundedAmount === 5, String(partial.data.refundedAmount))
  check('部分退款后状态不是已退款', partial.data.full === false)

  const tooMuch = await postJson(`/api/admin/orders/${row.id}/refund`, { amount: 9999 })
  const capped = tooMuch.data.refundedAmount
  check('超额退款按剩余金额封顶', capped === Math.round(detail.total * 100) / 100, `${capped} vs ${detail.total}`)
  check('全额退款后标记 full', tooMuch.data.full === true)

  const afterRefund = (await j(`/api/admin/orders/${row.id}`)).data
  check('订单状态变成已退款', afterRefund.status === 'refunded', afterRefund.status)
  check('付款状态变成已退款', afterRefund.paymentStatus === 'refunded', afterRefund.paymentStatus)

  const again = await postJson(`/api/admin/orders/${row.id}/refund`, { amount: 1 })
  check('已全额退款的订单不能再退', again.status === 400, String(again.status))

  console.log('\n=== 打印机 ===')
  const print = await api(`/admin/orders/${row.id}/print`)
  check('打印页可访问', print.status === 200, `status ${print.status}`)

  console.log('\n=== 清理 ===')
  // 用一单专门验证「退款时归还库存」
  const stockBefore2 = (await j(`/api/public/products/${slug}`)).data.stock
  const o2 = await placeOrder('United States')
  const l2 = await j(`/api/admin/orders?search=${encodeURIComponent(o2.data.number)}`)
  const r2 = l2.data.items[0]
  orderIds.push(r2.id)
  const stockAfterOrder = (await j(`/api/public/products/${slug}`)).data.stock
  check('下单扣了库存', stockAfterOrder === stockBefore2 - 1, `${stockBefore2} → ${stockAfterOrder}`)
  await putJson(`/api/admin/orders/${r2.id}`, { status: 'paid' })
  const full = await postJson(`/api/admin/orders/${r2.id}/refund`, { amount: 9999, restock: true })
  check('退款时可把库存退回', full.status === 200)
  const stockAfterRefund = (await j(`/api/public/products/${slug}`)).data.stock
  check('库存已回到下单前', stockAfterRefund === stockBefore2, `${stockAfterRefund} vs ${stockBefore2}`)
  check('订单里有退款时间线', (await j(`/api/admin/orders/${r2.id}`)).data.timeline.some((e) => e.type === 'refund'))

  await cleanup()
  const restored = (await j('/api/admin/settings')).data
  check('设置已恢复原样', restored.shippingZones === settingsBackup.shippingZones)

  console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
  if (failures.length) {
    console.log('\n失败项：')
    failures.forEach((f) => console.log(`  - ${f}`))
    process.exitCode = 1
  }
}

main().catch(async (error) => {
  console.error('\n脚本异常：', error)
  await cleanup().catch(() => {})
  process.exitCode = 1
})
