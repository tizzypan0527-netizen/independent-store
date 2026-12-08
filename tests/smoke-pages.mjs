// 最终冒烟：前台 + 后台所有关键页面能不能打开
const BASE = 'http://127.0.0.1:3000'
const PAGES = [
  ['/', '首页'],
  ['/products', '商品列表'],
  ['/products/aurora-a19-led-bulb-9w', '商品详情'],
  ['/cart', '购物车'],
  ['/checkout', '结账'],
  ['/blog', '博客'],
  ['/pages/about', '内容页'],
  ['/sitemap.xml', 'sitemap'],
  ['/robots.txt', 'robots'],
  ['/llms.txt', 'llms.txt'],
  ['/admin', '后台概览'],
  ['/admin/orders', '订单'],
  ['/admin/inquiries', '询盘'],
  ['/admin/products', '商品'],
  ['/admin/reviews', '评价'],
  ['/admin/inventory', '库存'],
  ['/admin/customers', '客户'],
  ['/admin/discounts', '折扣'],
  ['/admin/analytics', '数据分析'],
  ['/admin/shipping', '运费与税费'],
  ['/admin/users', '后台账号'],
  ['/admin/backup', '备份'],
  ['/admin/online-store', '在线商店'],
  ['/admin/settings', '设置'],
  ['/admin/seo', 'SEO 健康检查'],
]

const res = await fetch(`${BASE}/api/admin/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: 'admin@example.com', password: 'HKZzjBEeHvkb' }),
})
const cookie = (res.headers.getSetCookie?.() ?? []).find((c) => c.startsWith('admin_token='))?.split(';')[0] ?? ''

let ok = 0
const bad = []
for (const [path, label] of PAGES) {
  const r = await fetch(BASE + path, { headers: cookie ? { cookie } : {} })
  if (r.status === 200) {
    ok++
    console.log(`  ✅ ${label} ${path}`)
  } else {
    bad.push(`${label} ${path} → ${r.status}`)
    console.log(`  ❌ ${label} ${path} → ${r.status}`)
  }
}
console.log(`\n${ok}/${PAGES.length} 页面正常`)
if (bad.length) {
  console.log('异常页面：')
  bad.forEach((b) => console.log(' -', b))
  process.exitCode = 1
}
