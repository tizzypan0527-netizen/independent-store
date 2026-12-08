// 阶段 D 端到端验证：商品评价 / 库存管理 / 促销通栏 / 营销像素 / 未付款提醒配置
const BASE = 'http://127.0.0.1:3000'
const EMAIL = 'admin@example.com'
const PASSWORD = 'HKZzjBEeHvkb'
// 每次跑用不同邮箱，避免「30 天内只能评一次」把上一轮数据算进来
const STAMP = Date.now()
const TAG = `d-review-${STAMP}`

let cookie = ''
let pass = 0
let fail = 0
const failures = []
let settingsBackup = null
let slug = ''
let productId = ''
let variantProductId = ''
const createdReviews = []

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

const reviewBody = (over = {}) => ({
  name: 'D Test Buyer',
  email: `${TAG}@example.com`,
  rating: 5,
  title: 'Works great',
  comment: 'Bright and warm, arrived in three days. Would buy again.',
  elapsedMs: 5000,
  ...over,
})

async function cleanup() {
  for (const id of createdReviews) await j(`/api/admin/reviews/${id}`, { method: 'DELETE' })
  const rest = await j(`/api/admin/reviews?status=all&search=${encodeURIComponent('d-review-')}&limit=100`)
  for (const row of rest.data?.items ?? []) {
    if (row.email.includes(TAG)) await j(`/api/admin/reviews/${row.id}`, { method: 'DELETE' })
  }
  if (variantProductId) await j(`/api/admin/products/${variantProductId}`, { method: 'DELETE' })
  if (settingsBackup) await putJson('/api/admin/settings', settingsBackup)
}

async function main() {
  console.log('\n=== 登录与准备 ===')
  check('登录成功', (await postJson('/api/admin/auth/login', { email: EMAIL, password: PASSWORD })).status === 200)
  const product = (await j('/api/public/products?limit=1')).data.items?.[0]
  slug = product?.slug ?? ''
  productId = product?.id ?? ''
  check('拿到测试商品', !!slug, slug)

  settingsBackup = (await j('/api/admin/settings')).data
  await putJson('/api/admin/settings', { ...settingsBackup, reviewEnabled: true, reviewAutoApprove: false })

  console.log('\n=== 提交评价（防刷与校验） ===')
  const ok = await postJson(`/api/public/products/${slug}/reviews`, reviewBody())
  check('提交成功', ok.status === 201, `status ${ok.status} ${JSON.stringify(ok.data).slice(0, 120)}`)
  check('默认进待审核', ok.data.status === 'pending', String(ok.data.status))
  if (ok.data.id) createdReviews.push(ok.data.id)

  const dup = await postJson(`/api/public/products/${slug}/reviews`, reviewBody())
  check('同邮箱 30 天内重复评价被拒', dup.status === 409, String(dup.status))

  const honeypot = await postJson(`/api/public/products/${slug}/reviews`, reviewBody({ email: `x1-${STAMP}@example.com`, website: 'http://spam' }))
  check('蜜罐字段被填 → 拒绝', honeypot.status === 400, String(honeypot.status))

  const tooFast = await postJson(`/api/public/products/${slug}/reviews`, reviewBody({ email: `x2-${STAMP}@example.com`, elapsedMs: 100 }))
  check('提交太快 → 拒绝', tooFast.status === 400, String(tooFast.status))

  const short = await postJson(`/api/public/products/${slug}/reviews`, reviewBody({ email: `x3-${STAMP}@example.com`, comment: 'good' }))
  check('评论太短 → 拒绝', short.status === 400, String(short.status))

  const badRating = await postJson(`/api/public/products/${slug}/reviews`, reviewBody({ email: `x4-${STAMP}@example.com`, rating: 9 }))
  check('评分会被夹到 1-5', badRating.status === 201, String(badRating.status))
  if (badRating.data.id) createdReviews.push(badRating.data.id)

  console.log('\n=== 审核前不对外可见 ===')
  const before = (await j(`/api/public/products/${slug}/reviews`)).data
  check('公开接口看不到未审核评价', before.items.every((r) => r.email !== `${TAG}@example.com`))
  check('新评价不计入评分', before.rating.count === 0, String(before.rating.count))

  console.log('\n=== 后台审核 ===')
  const pending = (await j('/api/admin/reviews?status=pending&limit=100')).data
  const mine = pending.items.find((r) => r.id === ok.data.id)
  check('后台能看到待审核评价', !!mine, String(pending.items.length))
  const approved = await putJson(`/api/admin/reviews/${ok.data.id}`, { status: 'approved' })
  check('审核通过', approved.status === 200 && approved.data.status === 'approved')

  const after = (await j(`/api/public/products/${slug}/reviews`)).data
  check('通过后前台可见', after.items.length === 1, String(after.items.length))
  check('评分均分正确', after.rating.average === 5, String(after.rating.average))
  check('评分条数正确', after.rating.count === 1)

  const replied = await putJson(`/api/admin/reviews/${ok.data.id}`, { reply: 'Thanks for the kind words!' })
  check('可以加商家回复', replied.data.reply.includes('Thanks'))
  check('回复在前台可见', (await j(`/api/public/products/${slug}/reviews`)).data.items[0].reply.includes('Thanks'))

  console.log('\n=== 详情页结构化数据 ===')
  const pdp = await (await fetch(`${BASE}/products/${slug}`)).text()
  check('详情页有评价区块', pdp.includes('Customer reviews'))
  check('详情页有 AggregateRating', pdp.includes('AggregateRating'))
  check('AggregateRating 的条数是 1', pdp.includes('"reviewCount":1'), '')

  console.log('\n=== 库存管理 ===')
  const inv = (await j('/api/admin/inventory')).data
  check('库存接口 200', Array.isArray(inv.items))
  check('库存统计返回', typeof inv.counts?.all === 'number' && typeof inv.counts?.out === 'number')

  const current = inv.items.find((row) => row.id === productId)
  const before2 = current?.stock ?? 0
  const upd = await postJson('/api/admin/inventory', { updates: [{ id: productId, stock: before2 + 3 }] })
  check('批量改库存成功', upd.status === 200 && upd.data.updated === 1, JSON.stringify(upd.data))
  const afterStock = (await j(`/api/public/products/${slug}`)).data.stock
  check('库存真的改了', afterStock === before2 + 3, `${afterStock} vs ${before2 + 3}`)
  await postJson('/api/admin/inventory', { updates: [{ id: productId, stock: before2 }] })

  const vp = await postJson('/api/admin/products', {
    name: 'Inv Variant Test',
    slug: 'inv-variant-test',
    status: 'draft',
    price: 10,
    options: ['Size'],
    variants: [{ option1: 'S', stock: 4 }, { option1: 'M', stock: 6 }],
  })
  variantProductId = vp.data.id
  const skipped = await postJson('/api/admin/inventory', { updates: [{ id: variantProductId, stock: 99 }] })
  check('有规格的商品被跳过', skipped.data.skipped?.length === 1 && skipped.data.updated === 0, JSON.stringify(skipped.data))

  const outFilter = (await j('/api/admin/inventory?filter=out')).data
  check('可以只看售罄商品', outFilter.items.every((row) => row.stock <= 0))

  console.log('\n=== 促销通栏 ===')
  await putJson('/api/admin/settings', {
    ...settingsBackup, reviewEnabled: true, announcementEnabled: true,
    announcementText: 'Free shipping over $99 today', announcementLink: '',
  })
  const home = await (await fetch(`${BASE}/`)).text()
  check('首页出现通栏文字', home.includes('Free shipping over $99 today'))
  check('通栏带无障碍标签', home.includes('Store announcement'))

  console.log('\n=== 营销像素 ===')
  await putJson('/api/admin/settings', {
    ...settingsBackup, reviewEnabled: true, announcementEnabled: false,
    metaPixelId: '123456789012345', tiktokPixelId: '', pinterestTagId: '',
  })
  const home2 = await (await fetch(`${BASE}/`)).text()
  check('填了 Meta Pixel 才注入脚本', home2.includes('connect.facebook.net'))
  check('像素 ID 出现在脚本里', home2.includes('123456789012345'))

  await putJson('/api/admin/settings', { ...settingsBackup, reviewEnabled: true, metaPixelId: '"><script>alert(1)</script>' })
  const home3 = await (await fetch(`${BASE}/`)).text()
  check('非法像素 ID 不会注入（防注入）', !home3.includes('alert(1)'))

  console.log('\n=== 未付款提醒配置 ===')
  const reminder = await putJson('/api/admin/settings', { ...settingsBackup, unpaidReminderEnabled: true, unpaidReminderHours: '12' })
  check('提醒配置能保存', reminder.data.unpaidReminderEnabled === true && reminder.data.unpaidReminderHours === '12')

  console.log('\n=== 后台页面 ===')
  for (const [path, label] of [['/admin/reviews', '评价'], ['/admin/inventory', '库存']]) {
    const res = await api(path)
    check(`后台${label}页 200`, res.status === 200, `status ${res.status}`)
  }

  console.log('\n=== 删除评价 ===')
  const del = await j(`/api/admin/reviews/${ok.data.id}`, { method: 'DELETE' })
  check('删除评价成功', del.status === 200)
  createdReviews.splice(createdReviews.indexOf(ok.data.id), 1)
  check('删除后前台不再显示', (await j(`/api/public/products/${slug}/reviews`)).data.items.every((r) => r.id !== ok.data.id))

  console.log('\n=== 清理 ===')
  await cleanup()
  const restored = (await j('/api/admin/settings')).data
  check('设置已恢复', restored.metaPixelId === settingsBackup.metaPixelId && restored.announcementEnabled === settingsBackup.announcementEnabled)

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
