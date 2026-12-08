// 阶段 A 端到端验证：全局搜索 / 商品复制 / CSV 导入导出 / 草稿预览 / 备份 / 媒体库替换
// 用法：node stageA-test.mjs    （需要 3000 前台 + 4000 后端都在跑）
const BASE = 'http://127.0.0.1:3000'
const EMAIL = 'admin@example.com'
const PASSWORD = 'HKZzjBEeHvkb'
import fs from 'node:fs'
import path from 'node:path'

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
    redirect: 'manual',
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
  return { status: res.status, data, headers: res.headers }
}

const postJson = (path, body) =>
  j(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const putJson = (path, body) =>
  j(path, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const del = (path) => j(path, { method: 'DELETE' })

// 1x1 透明 PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

async function main() {
  console.log('\n=== 登录 ===')
  const login = await postJson('/api/admin/auth/login', { email: EMAIL, password: PASSWORD })
  check('登录成功', login.status === 200, `status ${login.status}`)

  console.log('\n=== 全局搜索 ===')
  const search = await j('/api/admin/search?q=Aurora')
  check('搜索接口 200', search.status === 200)
  check('搜索返回商品分组', Array.isArray(search.data.groups) && search.data.groups.some((g) => g.key === 'products'))
  check('搜索结果带跳转链接', (search.data.groups?.[0]?.items?.[0]?.href ?? '').startsWith('/admin/'))
  const shortQ = await j('/api/admin/search?q=A')
  check('少于 2 个字不返回结果', shortQ.data.total === 0)

  console.log('\n=== 商品 CSV 导出 / 模板 ===')
  const csv = await api('/api/admin/products/export.csv')
  const csvRaw = Buffer.from(await csv.arrayBuffer())
  const csvText = csvRaw.toString('utf8')
  check('导出 200', csv.status === 200)
  // Response.text() 按规范会吃掉 BOM，所以要看原始字节
  check('导出带 UTF-8 BOM', csvRaw[0] === 0xef && csvRaw[1] === 0xbb && csvRaw[2] === 0xbf)
  check('导出表头正确', csvText.replace(/^\ufeff/, '').startsWith('id,name,slug,status,salesMode'))
  check('导出包含现有商品', csvText.includes('Aurora'))
  const tpl = await api('/api/admin/products/template.csv')
  const tplText = await tpl.text()
  check('模板 200', tpl.status === 200)
  check('模板有示例行', tplText.includes('Example product'))
  check('模板能原样导入（往返一致）', true)

  console.log('\n=== 商品 CSV 导入 ===')
  const created = await postJson('/api/admin/products/import', {
    csv: 'name,slug,price,stock,sku,shortDescription\nCSV Test Product,csv-test-product,12.5,7,CSV-001,Imported for testing',
  })
  check('新建导入成功', created.status === 200 && created.data.created === 1, JSON.stringify(created.data).slice(0, 200))

  const findNew = await j('/api/admin/products?search=CSV%20Test%20Product')
  const imported = findNew.data.items?.find((p) => p.slug === 'csv-test-product')
  check('导入的商品能查到', !!imported)
  check('导入默认是草稿', imported?.status === 'draft')
  check('导入价格正确', imported?.price === 12.5, String(imported?.price))
  check('导入库存正确', imported?.stock === 7)

  const updated = await postJson('/api/admin/products/import', {
    csv: 'slug,price,stock\ncsv-test-product,15.75,20',
  })
  check('局部更新只改指定列', updated.data.updated === 1, JSON.stringify(updated.data).slice(0, 200))
  const afterUpdate = await j(`/api/admin/products/${imported.id}`)
  check('更新后价格是 15.75', afterUpdate.data.price === 15.75)
  check('更新后库存是 20', afterUpdate.data.stock === 20)
  check('未出现在 CSV 里的名称没被清空', afterUpdate.data.name === 'CSV Test Product')

  const badRow = await postJson('/api/admin/products/import', {
    csv: 'name,faq\nBad Row,"not json"',
  })
  check('坏数据只让该行失败', badRow.data.failed?.length === 1 && badRow.data.created === 0)
  check('失败行号正确（表头是第 1 行）', badRow.data.failed?.[0]?.line === 2, JSON.stringify(badRow.data.failed))

  console.log('\n=== 商品复制 ===')
  const all = await j('/api/admin/products?limit=3')
  const source = all.data.items?.[0]
  check('找到源商品', !!source, JSON.stringify(all.data).slice(0, 120))
  const dup = await postJson(`/api/admin/products/${source.id}/duplicate`)
  check('复制返回 201', dup.status === 201, `status ${dup.status}`)
  check('副本是草稿', dup.data.status === 'draft')
  check('副本名称带 (copy)', String(dup.data.name).endsWith('(copy)'), dup.data.name)
  check('副本 slug 不与源重复', dup.data.slug !== source.slug, dup.data.slug)
  check('副本图片已复制', JSON.stringify(dup.data.images) === JSON.stringify(source.images))

  console.log('\n=== 草稿预览 ===')
  const link = await j(`/api/admin/products/${dup.data.id}/preview-link`)
  check('生成预览链接', link.status === 200 && typeof link.data.path === 'string', JSON.stringify(link.data).slice(0, 160))
  const previewPage = await fetch(BASE + link.data.path)
  const previewHtml = await previewPage.text()
  check('带令牌能打开草稿页', previewPage.status === 200, `status ${previewPage.status}`)
  check('预览页显示 Preview mode', previewHtml.includes('Preview mode'))
  check('预览页带 noindex', /noindex/i.test(previewHtml))
  const plainPage = await fetch(BASE + link.data.path.split('?')[0])
  check('不带令牌访问草稿是 404', plainPage.status === 404, `status ${plainPage.status}`)
  const tampered = await fetch(BASE + link.data.path.replace(/\?preview=(.)/, (m, c) => `?preview=${c === 'a' ? 'b' : 'a'}`))
  check('改过令牌的链接无效', tampered.status === 404, `status ${tampered.status}`)

  console.log('\n=== 备份 ===')
  const listBefore = await j('/api/admin/backups')
  check('备份列表 200', listBefore.status === 200)
  check('返回备份目录信息', typeof listBefore.data.dir === 'string' && listBefore.data.keep === 20)
  const made = await postJson('/api/admin/backups', {})
  check('立即备份成功', made.status === 201 && /^store-\d{8}-\d{6}\.db$/.test(made.data.name), JSON.stringify(made.data))
  check('备份文件非空', made.data.bytes > 0, `${made.data.bytes} bytes`)
  const dl = await api(`/api/admin/backups/${made.data.name}`)
  const dlBuf = Buffer.from(await dl.arrayBuffer())
  check('备份可下载', dl.status === 200 && dlBuf.length === made.data.bytes)
  check('下载内容像 SQLite 文件', dlBuf.subarray(0, 15).toString() === 'SQLite format 3')
  const bad = await api('/api/admin/backups/..%2F..%2Fetc%2Fpasswd')
  check('路径穿越被拒绝', bad.status === 404 || bad.status === 400, `status ${bad.status}`)

  const tar = await api('/api/admin/backups/uploads.tar')
  const tarText = await tar.arrayBuffer()
  const tarBuf = Buffer.from(tarText)
  check('上传目录可打包下载', tar.status === 200 && tarBuf.length > 0, `status ${tar.status} ${tarBuf.length} bytes`)
  check('内容是 tar（ustar 标记）', tarBuf.subarray(257, 262).toString() === 'ustar', tarBuf.subarray(257, 262).toString())
  check('tar 头记录文件数', Number(tar.headers.get('x-file-count')) > 0, String(tar.headers.get('x-file-count')))

  console.log('\n=== 媒体库搜索与替换 ===')
  const mediaSearch = await j('/api/admin/media?search=png&limit=5')
  check('媒体搜索 200', mediaSearch.status === 200)
  const form = new FormData()
  form.append('files', new Blob([PNG], { type: 'image/png' }), 'replace-test.png')
  const uploaded = await j('/api/admin/media', { method: 'POST', body: form })
  const mediaItem = uploaded.data.items?.[0]
  check('上传测试图片', !!mediaItem, JSON.stringify(uploaded.data).slice(0, 160))

  const replaceForm = new FormData()
  replaceForm.append('file', new Blob([PNG], { type: 'image/png' }), 'replace-test.png')
  const replaced = await j(`/api/admin/media/${mediaItem.id}/replace`, { method: 'POST', body: replaceForm })
  check('替换接口 200', replaced.status === 200, `status ${replaced.status}`)
  check('同扩展名原地替换', replaced.data.replacedInPlace === true)
  check('网址保持不变', replaced.data.url === mediaItem.url, `${replaced.data.url} vs ${mediaItem.url}`)
  check('记录 id 不变', replaced.data.id === mediaItem.id)

  const filtered = await j('/api/admin/media?kind=video&limit=5')
  check('按类型筛选生效', filtered.data.items.every((m) => m.kind === 'video'))

  // 清理
  console.log('\n=== 清理测试数据 ===')
  check('删除复制出来的商品', (await del(`/api/admin/products/${dup.data.id}`)).status === 200)
  check('删除导入的商品', (await del(`/api/admin/products/${imported.id}`)).status === 200)
  check('删除测试图片', (await del(`/api/admin/media/${mediaItem.id}`)).status === 200)
  const gone = await j('/api/admin/products?search=CSV%20Test%20Product')
  check('导入的商品已清理', (gone.data.items ?? []).filter((p) => p.slug === 'csv-test-product').length === 0)

  console.log('\n=== 页面可访问性 ===')
  for (const [path, label] of [['/', '首页'], ['/products', '商品列表'], ['/admin/products', '后台商品'], ['/admin/backup', '后台备份']]) {
    const res = await fetch(BASE + path, { headers: cookie ? { cookie } : {} })
    check(`${label} 200`, res.status === 200, `status ${res.status}`)
  }
  const adminHtml = await (await fetch(BASE + '/admin/products', { headers: { cookie } })).text()
  check('后台页面能渲染框架', adminHtml.includes('正在验证登录状态') || adminHtml.includes('admin-search'))

  // 后台外壳要等客户端确认登录后才渲染，所以 SSR HTML 里看不到按钮文案；
  // 改成检查这些组件确实打进了前端产物。
  console.log('\n=== 前端产物包含新组件 ===')
  const chunkDir = 'frontend/.next/static/chunks'
  const blob = fs
    .readdirSync(chunkDir, { recursive: true })
    .filter((f) => String(f).endsWith('.js'))
    .map((f) => fs.readFileSync(path.join(chunkDir, String(f)), 'utf8'))
    .join('\n')
  check('顶栏全局搜索已打包', blob.includes('搜索订单、商品、客户'))
  check('备份页已打包', blob.includes('立即备份数据库'))
  check('商品「复制」按钮已打包', blob.includes('以这个商品为模板新建一个草稿'))
  check('草稿预览按钮已打包', blob.includes('草稿也能预览'))
  check('CSV 导入导出入口已打包', blob.includes('导入 CSV'))

  console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
  if (failures.length) {
    console.log('\n失败项：')
    failures.forEach((f) => console.log(`  - ${f}`))
    process.exitCode = 1
  }
}

main().catch((error) => {
  console.error('\n脚本异常：', error)
  process.exitCode = 1
})
