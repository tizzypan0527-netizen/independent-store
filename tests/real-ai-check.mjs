// 用真实配置的 AI 接口做一次小规模验证（会花一点点额度，只在需要时手动跑）
const BASE = 'http://127.0.0.1:3000'

let cookie = ''
let pass = 0
let fail = 0

function check(name, ok, detail = '') {
  if (ok) {
    pass++
    console.log(`  ✅ ${name}`)
  } else {
    fail++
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

const login = await postJson('/api/admin/auth/login', { email: 'admin@example.com', password: 'HKZzjBEeHvkb' })
console.log('登录:', login.status === 200 ? 'ok' : 'fail')

const diag = (await j('/api/admin/ai/diagnose')).data
console.log(`AI 就绪: ${diag.ready}，接口模型: ${diag.config.model}，诊断出 ${diag.issues.length} 类问题`)
for (const issue of diag.issues) {
  console.log(`   - [${issue.area}] ${issue.title}${issue.fixable ? '（可 AI 修）' : ''}`)
}

console.log('\n=== 1) 真实改写一小段 ===')
const t0 = Date.now()
const rewrite = await postJson('/api/admin/ai/rewrite', {
  html: '<p>we sell light bulbs. they are good. buy them now.</p>',
  mode: 'polish',
})
console.log('耗时', Math.round((Date.now() - t0) / 1000), '秒')
check('改写返回 200', rewrite.status === 200, JSON.stringify(rewrite.data).slice(0, 200))
check('返回的是 HTML 片段', typeof rewrite.data.html === 'string' && rewrite.data.html.includes('<'))
console.log('\n--- 改写结果 ---\n' + String(rewrite.data.html).slice(0, 600))

console.log('\n=== 2) 真实生成商品文案（只预览，不写入） ===')
const product = (await j('/api/admin/products?limit=1')).data.items[0]
const t1 = Date.now()
const generate = await postJson('/api/admin/ai/generate', {
  kind: 'product',
  id: product.id,
  brief: '只需要补 meta 标题和描述，突出 2700K 暖光和 15000 小时寿命',
  fields: ['metaTitle', 'metaDescription'],
})
console.log('耗时', Math.round((Date.now() - t1) / 1000), '秒（商品：' + product.name + '）')
check('生成返回 200', generate.status === 200, JSON.stringify(generate.data).slice(0, 300))
const f = generate.data.fields || {}
check('有 meta 标题', typeof f.metaTitle === 'string' && f.metaTitle.length > 5, String(f.metaTitle))
check('有 meta 描述', typeof f.metaDescription === 'string' && f.metaDescription.length > 20, String(f.metaDescription))
console.log('\n--- 生成结果 ---')
console.log('metaTitle:', f.metaTitle)
console.log('metaDescription:', f.metaDescription)
console.log('keyPoints:', JSON.stringify(f.keyPoints))
console.log('faq 条数:', Array.isArray(f.faq) ? f.faq.length : 0)

console.log(`\n结果：${pass} 通过 / ${fail} 失败（这条脚本会消耗真实额度，只在需要时跑）`)
if (fail) process.exitCode = 1
