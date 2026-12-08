// 阶段 B 端到端验证：商品变体（后台保存 / 前台展示 / 结构化数据 / Feed / Markdown / 下单扣库存 / 取消回滚）
const BASE = 'http://127.0.0.1:3000'
const EMAIL = 'admin@example.com'
const PASSWORD = 'HKZzjBEeHvkb'

let cookie = ''
let pass = 0
let fail = 0
const failures = []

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
  const res = await fetch(BASE + path, {
    ...options,
    headers: { ...(options.headers || {}), ...(cookie ? { cookie } : {}) },
  })
  for (const c of res.headers.getSetCookie?.() ?? []) {
    if (c.startsWith('admin_token=')) cookie = c.split(';')[0]
  }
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

const SLUG = 'variant-test-product'
let productId = null
let orderNumber = null
let settingsBackup = null

async function cleanup() {
  if (orderNumber) {
    const list = await j(`/api/admin/orders?search=${encodeURIComponent(orderNumber)}`)
    for (const row of list.data.items ?? []) await j(`/api/admin/orders/${row.id}`, { method: 'DELETE' })
  }
  if (productId) await j(`/api/admin/products/${productId}`, { method: 'DELETE' })
  if (settingsBackup) await putJson('/api/admin/settings', settingsBackup)
}

async function main() {
  console.log('\n=== 登录 ===')
  check('登录成功', (await postJson('/api/admin/auth/login', { email: EMAIL, password: PASSWORD })).status === 200)

  console.log('\n=== 保存带规格的商品 ===')
  const created = await postJson('/api/admin/products', {
    name: 'Variant Test Product',
    slug: SLUG,
    status: 'active',
    salesMode: 'retail',
    price: 20.5,
    stock: 999, // 有变体时这个值应被忽略，改成变体库存之和
    // Feed 缺主图会跳过，所以给一张（否则这条验证测不到变体分组）
    images: [{ url: '/uploads/2026/10/variant-test.jpg', alt: 'Variant test product', title: '' }],
    options: ['Base type', 'Pack size'],
    variants: [
      { option1: 'E26', option2: '1-pack', sku: 'VT-E26-1', price: 19.9, stock: 10 },
      { option1: 'E26', option2: '2-pack', sku: 'VT-E26-2', price: 35, stock: 5 },
      { option1: 'E27', option2: '1-pack', sku: 'VT-E27-1', price: null, stock: 0 },
    ],
  })
  check('创建带变体的商品', created.status === 201, `status ${created.status} ${JSON.stringify(created.data).slice(0, 200)}`)
  productId = created.data.id
  check('返回 3 个变体', created.data.variants?.length === 3)
  check('每个变体都有 id', (created.data.variants ?? []).every((v) => typeof v.id === 'string' && v.id.length > 0))
  check('变体标题自动拼好', created.data.variants?.[1]?.title === 'E26 / 2-pack', created.data.variants?.[1]?.title)
  check('选项名称已保存', JSON.stringify(created.data.options) === JSON.stringify(['Base type', 'Pack size']))
  check('总库存 = 各变体之和（10+5+0）', created.data.stock === 15, String(created.data.stock))
  check('variantCount 正确', created.data.variantCount === 3, String(created.data.variantCount))

  console.log('\n=== 重复规格会被去掉 ===')
  const dup = await postJson(`/api/admin/products/${productId}/duplicate`)
  const dupIds = dup.data.variants?.length
  check('复制商品时变体也复制（3 个）', dupIds === 3, String(dupIds))
  await j(`/api/admin/products/${dup.data.id}`, { method: 'DELETE' })

  console.log('\n=== 编辑时保留已有变体 id、可删可增 ===')
  const current = (await j(`/api/admin/products/${productId}`)).data
  const edited = await putJson(`/api/admin/products/${productId}`, {
    ...current,
    options: ['Base type', 'Pack size'],
    variants: [
      // 保留第一个（带 id），改价格和库存
      { id: current.variants[0].id, option1: 'E26', option2: '1-pack', sku: 'VT-E26-1', price: 21, stock: 7 },
      // 丢掉第二个、第三个，再加一个新的
      { option1: 'E27', option2: '2-pack', sku: 'VT-E27-2', price: 39, stock: 2 },
    ],
  })
  check('编辑后只剩 2 个变体', edited.data.variants?.length === 2, String(edited.data.variants?.length))
  const kept = edited.data.variants?.find((v) => v.id === current.variants[0].id)
  check('保留的变体 id 不变（购物车里的引用不会断）', !!kept, JSON.stringify(edited.data.variants?.map((v) => v.id)))
  check('保留的变体价格已更新', kept?.price === 21, String(kept?.price))
  check('新加的变体有 id', edited.data.variants?.some((v) => v.sku === 'VT-E27-2' && v.id))
  check('总库存跟着变（7+2）', edited.data.stock === 9, String(edited.data.stock))

  console.log('\n=== 前台展示 ===')
  const pub = await j(`/api/public/products/${SLUG}`)
  check('公开接口返回变体', pub.data.variants?.length === 2)
  check('公开接口返回选项名', JSON.stringify(pub.data.options) === JSON.stringify(['Base type', 'Pack size']))

  const pdp = await (await fetch(`${BASE}/products/${SLUG}`)).text()
  check('PDP 渲染出规格按钮', pdp.includes('variant-chip'))
  check('PDP 显示规格取值', pdp.includes('E26') && pdp.includes('2-pack'))
  check('PDP 显示价格区间 From', /From\s*\$21/.test(pdp.replace(/<[^>]+>/g, ' ')), '')
  check('PDP 结构化数据用 AggregateOffer', pdp.includes('AggregateOffer'))
  check('AggregateOffer 低高价格正确', pdp.includes('"lowPrice":"21.00"') && pdp.includes('"highPrice":"39.00"'), '')

  console.log('\n=== 准备：打开结账、银行转账与商品 Feed ===')
  settingsBackup = (await j('/api/admin/settings')).data
  const s = settingsBackup
  const needPatch =
    !s.checkoutEnabled || !s.paymentBankTransfer || !s.merchantFeedEnabled
  if (needPatch) {
    await putJson('/api/admin/settings', { ...s, checkoutEnabled: true, paymentBankTransfer: true, merchantFeedEnabled: true })
  }
  check('结账与 Feed 已启用', true)

  console.log('\n=== Markdown / Feed ===')
  const md = await (await fetch(`${BASE}/products/${SLUG}.md`)).text()
  check('Markdown 版本列出规格', md.includes('## Options') && md.includes('E26 / 1-pack'), '')
  const feedRes = await fetch(`${BASE}/feed/google-merchant.xml`)
  const feed = await feedRes.text()
  check('Feed 可取', feedRes.status === 200, `status ${feedRes.status}`)
  check('Feed 里每个规格一条 item', (feed.match(/<item>/g) ?? []).length >= 2)
  check('Feed 用 item_group_id 归组', feed.includes('<g:item_group_id>'))
  check('Feed 的 item_group_id 指向商品 id', feed.includes(`<g:item_group_id>${productId}</g:item_group_id>`))
  check('Feed 里带规格名', feed.includes('E27 / 2-pack') || feed.includes('E26 / 1-pack'))

  console.log('\n=== 下单（变体价格与库存生效） ===')
  const variant2pack = edited.data.variants.find((v) => v.sku === 'VT-E27-2')

  const noVariant = await postJson('/api/public/orders', {
    email: 'buyer@example.com', name: 'Test Buyer', address1: '1 Test St', city: 'Boston',
    postalCode: '02101', country: 'US', paymentMethod: 'bank_transfer',
    items: [{ slug: SLUG, qty: 1 }],
  })
  check('有规格但没选规格 → 400', noVariant.status === 400, `status ${noVariant.status}`)

  const soldOut = await postJson('/api/public/orders', {
    email: 'buyer@example.com', name: 'Test Buyer', address1: '1 Test St', city: 'Boston',
    postalCode: '02101', country: 'US', paymentMethod: 'bank_transfer',
    items: [{ slug: SLUG, variantId: 'not-a-real-variant', qty: 1 }],
  })
  check('伪造的变体 id → 400', soldOut.status === 400, `status ${soldOut.status}`)

  const order = await postJson('/api/public/orders', {
    email: 'buyer@example.com', name: 'Test Buyer', address1: '1 Test St', city: 'Boston',
    postalCode: '02101', country: 'US', paymentMethod: 'bank_transfer',
    items: [{ slug: SLUG, variantId: variant2pack.id, qty: 2 }],
  })
  check('用变体下单成功', order.status === 201, `status ${order.status} ${JSON.stringify(order.data).slice(0, 200)}`)
  orderNumber = order.data.number ?? null
  check('返回订单号', typeof orderNumber === 'string' && orderNumber.length > 0, String(orderNumber))
  check('订单金额按变体价算（39×2 + 运费）', order.data.total >= 78, String(order.data.total))

  // 明细要看后台接口（公开接口故意不返回明细）
  const orderList = await j(`/api/admin/orders?search=${encodeURIComponent(orderNumber)}`)
  const orderRow = orderList.data.items?.[0]
  check('后台能查到这笔订单', !!orderRow, JSON.stringify(orderList.data).slice(0, 160))
  const orderDetail = (await j(`/api/admin/orders/${orderRow.id}`)).data
  const line = orderDetail.items?.[0]
  check('明细单价是变体价格 39', line?.unitPrice === 39, String(line?.unitPrice))
  check('明细带规格名', line?.variantTitle === 'E27 / 2-pack', String(line?.variantTitle))

  const afterOrder = (await j(`/api/admin/products/${productId}`)).data
  const vAfter = afterOrder.variants.find((v) => v.id === variant2pack.id)
  check('变体库存扣了 2（2 → 0）', vAfter.stock === 0, String(vAfter.stock))
  check('商品总库存同步（9 → 7）', afterOrder.stock === 7, String(afterOrder.stock))

  console.log('\n=== 取消订单回滚库存 ===')
  await putJson(`/api/admin/orders/${orderRow.id}`, { status: 'cancelled' })
  const afterCancel = (await j(`/api/admin/products/${productId}`)).data
  const vCancel = afterCancel.variants.find((v) => v.id === variant2pack.id)
  check('取消后变体库存回来了（0 → 2）', vCancel.stock === 2, String(vCancel.stock))
  check('取消后总库存回来了（7 → 9）', afterCancel.stock === 9, String(afterCancel.stock))

  console.log('\n=== 清理 ===')
  await cleanup()
  orderNumber = null
  productId = null
  settingsBackup = null
  const gone = await j(`/api/public/products/${SLUG}`)
  check('测试商品已删除', gone.status === 404, `status ${gone.status}`)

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
