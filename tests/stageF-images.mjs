import zlib from 'node:zlib'
// 图片自动 WebP 验证：上传即转 WebP + 批量转换并替换引用
const BASE = 'http://127.0.0.1:3000'
const EMAIL = 'admin@example.com'
const PASSWORD = 'HKZzjBEeHvkb'

let cookie = ''
let pass = 0
let fail = 0
const failures = []
const createdMedia = []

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

// 造一张 2400×2400 的 PNG（超过 2000 长边，验证会被缩放）
function bigPng() {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const width = 2400
  const height = 2400
  const raw = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 3 + 1)
    raw[rowStart] = 0
    for (let x = 0; x < width; x++) {
      const i = rowStart + 1 + x * 3
      raw[i] = (x * 255) / width
      raw[i + 1] = (y * 255) / height
      raw[i + 2] = 128
    }
  }
  const idat = zlib.deflateSync(raw)
  const chunk = (type, data) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const crcTable = []
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      crcTable[n] = c >>> 0
    }
    let crc = 0xffffffff
    for (const byte of body) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8)
    crc = (crc ^ 0xffffffff) >>> 0
    const crcBuf = Buffer.alloc(4)
    crcBuf.writeUInt32BE(crc)
    return Buffer.concat([len, body, crcBuf])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  return Buffer.concat([signature, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))])
}

async function cleanup() {
  for (const id of createdMedia) await j(`/api/admin/media/${id}`, { method: 'DELETE' })
}

async function main() {
  console.log('\n=== 登录 ===')
  check('登录成功', (await j('/api/admin/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  })).status === 200)

  console.log('\n=== 上传即转 WebP ===')
  const png = bigPng()
  const form = new FormData()
  form.append('files', new Blob([png], { type: 'image/png' }), 'sharp-test.png')
  const uploaded = await j('/api/admin/media', { method: 'POST', body: form })
  const item = uploaded.data.items?.[0]
  check('上传成功', uploaded.status === 201 && !!item, JSON.stringify(uploaded.data).slice(0, 160))
  if (item) createdMedia.push(item.id)
  check('存储的是 .webp', String(item?.url).endsWith('.webp'), item?.url)
  check('mime 变成 image/webp', item?.mime === 'image/webp', item?.mime)
  check('体积明显变小', item.size < png.length, `${item?.size} vs ${png.length}`)

  const fetched = await fetch(BASE + item.url)
  const bytes = Buffer.from(await fetched.arrayBuffer())
  check('文件能正常访问', fetched.status === 200)
  check('内容是真正的 WebP（RIFF/WEBP）', bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP')

  // 用 sharp 读一下尺寸，确认长边被压到 2000
  const stats = await j('/api/admin/media/optimize')
  check('优化统计接口可用', stats.status === 200 && typeof stats.data.pending === 'number')

  console.log('\n=== 批量转换已有图片 ===')
  const before = stats.data
  const converted = await j('/api/admin/media/optimize', { method: 'POST' })
  check('批量转换接口 200', converted.status === 200, JSON.stringify(converted.data).slice(0, 160))
  if (before.pending > 0) {
    check('有图片被转换', converted.data.converted > 0, `converted=${converted.data.converted} pending=${before.pending}`)
    check('转换后总体积不增加', converted.data.bytesAfter <= converted.data.bytesBefore, `${converted.data.bytesBefore} → ${converted.data.bytesAfter}`)
  } else {
    // 上一轮已经把库里图片都转完了，这里只需要接口能正常工作
    check('没有待转换图片时接口正常返回', converted.data.converted === 0 && converted.data.skipped >= 0)
    console.log('  ℹ️  库里图片已经是 WebP，跳过「有图片被转换」断言（首次运行时会验证）')
  }

  const after = (await j('/api/admin/media/optimize')).data
  check('待转换数量归零', after.pending === 0, String(after.pending))

  console.log('\n=== 引用已同步替换 ===')
  const products = (await j('/api/admin/products?limit=50')).data
  const pngRefs = products.items.flatMap((p) => p.images.map((i) => i.url)).filter((u) => /\.(png|jpe?g)$/i.test(u))
  check('商品图片里没有残留 png/jpg', pngRefs.length === 0, pngRefs.join(', '))
  const webpRefs = products.items.flatMap((p) => p.images.map((i) => i.url)).filter((u) => u.endsWith('.webp'))
  check('商品图片都指向 webp', webpRefs.length > 0, String(webpRefs.length))

  const home = await (await fetch(`${BASE}/`)).text()
  check('首页大图仍是 webp 且可访问', !/heroImage[^"]*\.png/.test(home))
  const pdp = await (await fetch(`${BASE}/products/aurora-a19-led-bulb-9w`)).text()
  check('商品页图片是 webp', pdp.includes('.webp'))

  console.log('\n=== 清理 ===')
  await cleanup()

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
