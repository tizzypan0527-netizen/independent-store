// AI 全能助手端到端验证
// 没有真实 API Key，所以在本地起一个「兼容 OpenAI 的假接口」，验证整条链路：
// 诊断 → 生成 → 预览 → 写入 → 批量修复 → 编辑器改写 → 未配置时的报错
import http from 'node:http'

const BASE = 'http://127.0.0.1:3000'
const MOCK_PORT = 4399
const EMAIL = 'admin@example.com'
const PASSWORD = 'HKZzjBEeHvkb'

let cookie = ''
let pass = 0
let fail = 0
const failures = []
let settingsBackup = null
let mock = null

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

/** 假 AI：根据提示词判断该返回什么，内容里带标记便于断言 */
function startMock() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let body = ''
      req.on('data', (chunk) => { body += chunk })
      req.on('end', () => {
        let payload = {}
        try {
          payload = JSON.parse(body)
        } catch {
          payload = {}
        }
        const messages = Array.isArray(payload.messages) ? payload.messages : []
        const system = String(messages.find((m) => m.role === 'system')?.content ?? '')
        const user = String(messages.find((m) => m.role === 'user')?.content ?? '')

        let content
        if (system.includes('alt text for product photos')) {
          content = JSON.stringify(['MOCK-ALT: warm bulb on a wooden table', 'MOCK-ALT: close-up of the filament'])
        } else if (system.includes('You edit HTML fragments')) {
          content = '<p>MOCK-REWRITE: polished copy that is much nicer.</p>'
        } else if (system.includes('homepage copy')) {
          content = JSON.stringify({
            heroEyebrow: 'MOCK-EYEBROW',
            heroTitle: 'MOCK-HERO-TITLE',
            heroSubtitle: 'MOCK-HERO-SUB',
            heroTrust: ['MOCK-TRUST-1', 'MOCK-TRUST-2'],
            homeRangeTitle: 'MOCK-RANGE',
            homeRangeText: 'MOCK-RANGE-TEXT',
            homeStats: [{ value: 'MOCK-99', label: 'MOCK-STAT' }],
            homeBlocks: [{ kicker: 'MOCKK', title: 'MOCK-BLOCK', body: 'MOCK-BLOCK-BODY', points: ['MOCK-P1'], linkText: 'Shop' }],
            homeFaq: [{ question: 'MOCK-Q?', answer: 'MOCK-A.' }],
            homeCtaTitle: 'MOCK-CTA',
            homeCtaText: 'MOCK-CTA-TEXT',
            homeCtaLabel: 'MOCK-CTA-LABEL',
            metaTitle: 'MOCK-HOME-META',
            metaDescription: 'MOCK-HOME-DESC',
          })
        } else {
          content = JSON.stringify({
            title: 'MOCK-CONTENT-TITLE',
            shortDescription: 'MOCK-SHORT-DESC',
            contentHtml: '<p>MOCK-BODY</p><h2>MOCK H2</h2><ul><li>MOCK-LI</li></ul>',
            keyPoints: ['MOCK-POINT-1', 'MOCK-POINT-2'],
            faq: [{ question: 'MOCK-FAQ-Q', answer: 'MOCK-FAQ-A' }],
            metaTitle: 'MOCK-META-TITLE',
            metaDescription: 'MOCK-META-DESC',
            metaKeywords: 'mock, keyword',
            h1: 'MOCK-H1',
          })
        }

        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }] }))
        void user
      })
    })
    server.listen(MOCK_PORT, '127.0.0.1', () => resolve(server))
  })
}

async function cleanup() {
  if (settingsBackup) await putJson('/api/admin/settings', settingsBackup)
  if (mock) mock.close()
}

async function main() {
  console.log('\n=== 启动假 AI 接口 ===')
  mock = await startMock()
  check(`假接口监听 ${MOCK_PORT}`, true)

  check('登录成功', (await postJson('/api/admin/auth/login', { email: EMAIL, password: PASSWORD })).status === 200)
  settingsBackup = (await j('/api/admin/settings')).data

  console.log('\n=== 未配置 AI 时给明确提示 ===')
  await putJson('/api/admin/settings', { ...settingsBackup, aiEnabled: false, aiApiKey: '' })
  const notReady = (await j('/api/admin/ai/diagnose')).data
  check('诊断仍可用', notReady.status !== 400 && Array.isArray(notReady.issues))
  check('标记为未就绪', notReady.ready === false)
  const refused = await postJson('/api/admin/ai/generate', { kind: 'product', brief: 'x' })
  check('没启用 AI 时生成被拒', refused.status === 400, String(refused.status))
  check('提示指向设置', String(refused.data.error).includes('AI'), refused.data.error)

  console.log('\n=== 接上假 AI ===')
  await putJson('/api/admin/settings', {
    ...settingsBackup,
    aiEnabled: true,
    aiBaseUrl: `http://127.0.0.1:${MOCK_PORT}`,
    aiModel: 'mock-model',
    aiApiKey: 'test-key',
  })
  const diag = (await j('/api/admin/ai/diagnose')).data
  check('诊断返回就绪', diag.ready === true)
  check('诊断列出问题', Array.isArray(diag.issues) && diag.issues.length > 0, String(diag.issues?.length))
  check('问题带可修标记与动作', diag.issues.some((i) => i.fixable && i.action))
  check('问题按区域分组可用', diag.issues.every((i) => typeof i.area === 'string' && i.area.length > 0))

  console.log('\n=== 生成商品内容（写已有商品） ===')
  const product = (await j('/api/admin/products?limit=1')).data.items[0]
  const before = (await j(`/api/admin/products/${product.id}`)).data
  const generated = await postJson('/api/admin/ai/generate', { kind: 'product', id: product.id, brief: '强调耐用' })
  check('生成成功', generated.status === 200, JSON.stringify(generated.data).slice(0, 160))
  check('返回 meta 标题', generated.data.fields?.metaTitle === 'MOCK-META-TITLE', generated.data.fields?.metaTitle)
  check('返回正文 HTML', String(generated.data.fields?.contentHtml).includes('<p>'))
  check('返回要点数组', Array.isArray(generated.data.fields?.keyPoints) && generated.data.fields.keyPoints.length === 2)
  check('生成时不写库（还没变）', (await j(`/api/admin/products/${product.id}`)).data.metaTitle === before.metaTitle)

  const applied = await postJson('/api/admin/ai/apply', {
    kind: 'product', id: product.id, fields: generated.data.fields,
  })
  check('写入成功', applied.status === 200 && applied.data.action === 'updated', JSON.stringify(applied.data).slice(0, 140))
  const after = (await j(`/api/admin/products/${product.id}`)).data
  check('库里的 meta 标题变了', after.metaTitle === 'MOCK-META-TITLE', after.metaTitle)
  check('正文写进去了', String(after.contentHtml).includes('MOCK-BODY'))
  check('要点写进去了', after.keyPoints.includes('MOCK-POINT-1'))
  check('FAQ 写进去了', after.faq?.[0]?.question === 'MOCK-FAQ-Q')

  // 变更历史里应该有这次的记录，可以回滚
  const revisions = (await j(`/api/admin/seo/revisions?entity=product&entityId=${product.id}`)).data
  check('AI 的改动进了变更历史', (revisions.items ?? []).length > 0, String(revisions.items?.length))

  console.log('\n=== 新建草稿（不指定 id） ===')
  const created = await postJson('/api/admin/ai/apply', {
    kind: 'post',
    fields: { title: 'MOCK-NEW-POST', contentHtml: '<p>MOCK-BODY</p>', metaTitle: 'MOCK-META-TITLE' },
    create: true,
  })
  check('新建成功', created.status === 200 && created.data.action === 'created', JSON.stringify(created.data).slice(0, 140))
  check('新内容是草稿', created.data.id ? (await j(`/api/admin/posts/${created.data.id}`)).data.status === 'draft' : false)
  const newPostId = created.data.id

  console.log('\n=== 首页文案 ===')
  const homeGen = await postJson('/api/admin/ai/generate', { kind: 'home', brief: '卖家居照明' })
  check('生成首页文案', homeGen.status === 200 && homeGen.data.fields?.heroTitle === 'MOCK-HERO-TITLE')
  const homeApplied = await postJson('/api/admin/ai/apply', { kind: 'home', fields: homeGen.data.fields })
  check('首页文案写入设置', homeApplied.status === 200 && homeApplied.data.action === 'updated', JSON.stringify(homeApplied.data).slice(0, 160))
  const home = await (await fetch(`${BASE}/`)).text()
  check('首页真的变了', home.includes('MOCK-HERO-TITLE') && home.includes('MOCK-STAT'))
  check('数字条/区块也写进去了', home.includes('MOCK-BLOCK') && home.includes('MOCK-TRUST-1'))

  console.log('\n=== 编辑器改写 ===')
  const rewritten = await postJson('/api/admin/ai/rewrite', {
    html: '<p>old copy</p>', mode: 'polish',
  })
  check('改写接口 200', rewritten.status === 200, JSON.stringify(rewritten.data).slice(0, 120))
  check('返回新 HTML', String(rewritten.data.html).includes('MOCK-REWRITE'))
  const badMode = await postJson('/api/admin/ai/rewrite', { html: '<p>x</p>', mode: 'hack' })
  check('未知改写方式被拒', badMode.status === 400, String(badMode.status))
  const emptyHtml = await postJson('/api/admin/ai/rewrite', { html: '   ', mode: 'polish' })
  check('空内容被拒', emptyHtml.status === 400, String(emptyHtml.status))

  console.log('\n=== 批量修复 ===')
  // 先故意清掉一张图的 Alt，才能验证「AI 补 Alt」真的写回去了
  const clearedImages = before.images.map((img, i) => (i === 0 ? { ...img, alt: '' } : img))
  await putJson(`/api/admin/products/${product.id}`, { ...before, images: clearedImages })
  const altFix = await postJson('/api/admin/ai/fix', { action: 'fill_alt', limit: 2 })
  check('补 Alt 执行成功', altFix.status === 200, JSON.stringify(altFix.data).slice(0, 160))
  check('补 Alt 至少修好一个', altFix.data.fixed >= 1, `fixed=${altFix.data.fixed}`)
  const altProduct = (await j(`/api/admin/products/${product.id}`)).data
  check('图片 Alt 里出现了 AI 文案', altProduct.images.some((img) => String(img.alt).includes('MOCK-ALT')), JSON.stringify(altProduct.images.map((i) => i.alt)))

  const faqFix = await postJson('/api/admin/ai/fix', { action: 'fill_faq', limit: 1 })
  check('补 FAQ 执行成功', faqFix.status === 200 && faqFix.data.attempted >= 0, JSON.stringify(faqFix.data).slice(0, 160))

  const badAction = await postJson('/api/admin/ai/fix', { action: 'delete_everything', limit: 1 })
  check('未知修复动作被拒', badAction.status === 400, String(badAction.status))

  console.log('\n=== 清理 ===')
  if (newPostId) await j(`/api/admin/posts/${newPostId}`, { method: 'DELETE' })
  // 商品改回原样（用备份数据直接写回）
  await putJson(`/api/admin/products/${product.id}`, {
    ...before,
    images: before.images,
  })
  await cleanup()
  const restored = (await j('/api/admin/settings')).data
  check('设置已恢复', restored.aiEnabled === settingsBackup.aiEnabled && restored.heroTitle === settingsBackup.heroTitle)
  mock = null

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
