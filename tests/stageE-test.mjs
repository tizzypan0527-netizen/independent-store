// 阶段 E 端到端验证：首页可编辑区块（去灯泡硬编码）+ 后台多账号与权限
const BASE = 'http://127.0.0.1:3000'
const EMAIL = 'admin@example.com'
const PASSWORD = 'HKZzjBEeHvkb'
const STAFF_EMAIL = 'staff-test@example.com'
const STAFF_PASSWORD = 'staff-test-password-1'

const mainJar = { cookie: '' }

let pass = 0
let fail = 0
const failures = []
let settingsBackup = null
let staffId = ''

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

async function api(path, options = {}, jar = mainJar) {
  const res = await fetch(BASE + path, {
    ...options,
    headers: { ...(options.headers || {}), ...(jar.cookie ? { cookie: jar.cookie } : {}) },
  })
  for (const c of res.headers.getSetCookie?.() ?? []) if (c.startsWith('admin_token=')) jar.cookie = c.split(';')[0]
  return res
}
async function j(path, options, jar) {
  const res = await api(path, options, jar)
  const text = await res.text()
  let data
  try {
    data = JSON.parse(text)
  } catch {
    data = text
  }
  return { status: res.status, data }
}
const postJson = (p, b, jar) => j(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }, jar)
const putJson = (p, b, jar) => j(p, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }, jar)

async function cleanup() {
  if (staffId) await j(`/api/admin/users/${staffId}`, { method: 'DELETE' })
  if (settingsBackup) await putJson('/api/admin/settings', settingsBackup)
}

async function main() {
  console.log('\n=== 登录 ===')
  const login = await postJson('/api/admin/auth/login', { email: EMAIL, password: PASSWORD })
  check('店主登录成功', login.status === 200)
  check('返回角色是 owner', login.data.user?.role === 'owner', login.data.user?.role)

  settingsBackup = (await j('/api/admin/settings')).data

  console.log('\n=== 首页区块可编辑（不再写死灯泡文案） ===')
  const stats = [{ value: 'TEST-42', label: 'Edited stat label from admin' }]
  const blocks = [{ kicker: 'Test', title: 'Editable block title', body: 'This block comes from settings, not code.', points: ['Point A', 'Point B'], image: '', imageAlt: '', link: '/products', linkText: 'Go shop' }]
  const faq = [{ question: 'Editable FAQ question?', answer: 'Yes — this answer is stored in settings.' }]
  const saved = await putJson('/api/admin/settings', {
    ...settingsBackup,
    heroTrust: JSON.stringify(['Trust point one', 'Trust point two']),
    homeStats: JSON.stringify(stats),
    homeBlocks: JSON.stringify(blocks),
    homeFaq: JSON.stringify(faq),
    homeRangeTitle: 'Edited range title',
    homeCtaTitle: 'Edited CTA title',
  })
  check('保存首页区块', saved.status === 200)

  const home = await (await fetch(`${BASE}/`)).text()
  check('数字条来自设置', home.includes('TEST-42') && home.includes('Edited stat label from admin'))
  check('图文区块来自设置', home.includes('Editable block title') && home.includes('This block comes from settings, not code.'))
  check('区块要点渲染', home.includes('Point A') && home.includes('Point B'))
  check('常见问题来自设置', home.includes('Editable FAQ question?'))
  check('商品区标题来自设置', home.includes('Edited range title'))
  check('底部行动区来自设置', home.includes('Edited CTA title'))
  check('信任点来自设置', home.includes('Trust point one'))
  check('首页输出 FAQPage 结构化数据', home.includes('FAQPage'))
  check('灯泡专用文案已消失', !home.includes('Colour temperature') && !home.includes('Three bulbs, side by side'))
  // 商品链接仍会出现在首页，但那是从数据库读的商品卡片；这里确认写死的对比表已经移除
  check('写死的对比表已移除', !home.includes('Best for') && !home.includes('>Brightness<') && !home.includes('home-compare'))

  await putJson('/api/admin/settings', settingsBackup)

  console.log('\n=== 后台账号：创建 ===')
  const created = await postJson('/api/admin/users', {
    email: STAFF_EMAIL, name: 'Staff Test', password: STAFF_PASSWORD, role: 'staff',
  })
  check('创建员工账号', created.status === 201, JSON.stringify(created.data).slice(0, 140))
  staffId = created.data.id ?? ''

  const dup = await postJson('/api/admin/users', { email: STAFF_EMAIL, password: 'another-password-1', role: 'staff' })
  check('同邮箱不能重复建号', dup.status === 409, String(dup.status))

  const weak = await postJson('/api/admin/users', { email: 'weak@example.com', password: '123', role: 'staff' })
  check('弱密码被拒', weak.status === 400, String(weak.status))

  const owner2 = await postJson('/api/admin/users', { email: 'owner2@example.com', password: 'long-enough-pass', role: 'owner' })
  check('不能再建一个店主', owner2.status === 400, String(owner2.status))

  const list = await j('/api/admin/users')
  check('账号列表里有新账号', list.data.items.some((u) => u.email === STAFF_EMAIL))

  console.log('\n=== 员工权限受限 ===')
  const staffJar = { cookie: '' }
  const staffLogin = await postJson('/api/admin/auth/login', { email: STAFF_EMAIL, password: STAFF_PASSWORD }, staffJar)
  check('员工能登录', staffLogin.status === 200, `status ${staffLogin.status}`)
  check('员工角色是 staff', staffLogin.data.user?.role === 'staff')

  const staffSettings = await putJson('/api/admin/settings', { storeName: 'Hacked by staff' }, staffJar)
  check('员工不能改设置（403）', staffSettings.status === 403, String(staffSettings.status))

  const staffBackups = await j('/api/admin/backups', {}, staffJar)
  check('员工不能看备份（403）', staffBackups.status === 403, String(staffBackups.status))

  const staffCreate = await postJson('/api/admin/users', { email: 'x@example.com', password: 'long-enough-pass', role: 'admin' }, staffJar)
  check('员工不能建账号（403）', staffCreate.status === 403, String(staffCreate.status))

  const staffOrders = await j('/api/admin/orders?limit=1', {}, staffJar)
  check('员工仍能看订单', staffOrders.status === 200, String(staffOrders.status))

  const staffProducts = await j('/api/admin/products?limit=1', {}, staffJar)
  check('员工仍能看商品', staffProducts.status === 200, String(staffProducts.status))

  const shop = await fetch(`${BASE}/`)
  check('前台不受影响', shop.status === 200)

  console.log('\n=== 删除账号 ===')
  const delOwner = await j('/api/admin/users/' + list.data.items.find((u) => u.role === 'owner').id, { method: 'DELETE' })
  check('不能删除店主账号', delOwner.status === 400, String(delOwner.status))
  const del = await j(`/api/admin/users/${staffId}`, { method: 'DELETE' })
  check('删除员工账号', del.status === 200)
  staffId = ''
  const relogin = await postJson('/api/admin/auth/login', { email: STAFF_EMAIL, password: STAFF_PASSWORD }, { cookie: '' })
  check('删除后无法登录', relogin.status === 401, String(relogin.status))

  console.log('\n=== 后台页面 ===')
  for (const [path, label] of [['/admin/users', '账号'], ['/admin/online-store', '在线商店'], ['/', '首页']]) {
    const res = await api(path)
    check(`${label}页 200`, res.status === 200, `status ${res.status}`)
  }

  await cleanup()
  const restored = (await j('/api/admin/settings')).data
  check('设置已恢复', restored.homeRangeTitle === settingsBackup.homeRangeTitle)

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
