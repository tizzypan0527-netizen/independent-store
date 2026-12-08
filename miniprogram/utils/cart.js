// 购物车存在本地：小程序没有 localStorage，用 wx.storage
const KEY = 'store-cart'

function read() {
  try {
    const raw = wx.getStorageSync(KEY)
    return Array.isArray(raw) ? raw : []
  } catch (e) {
    return []
  }
}

function write(lines) {
  wx.setStorageSync(KEY, lines)
  return lines
}

function add(line, qty) {
  const lines = read()
  const found = lines.find((item) => item.slug === line.slug)
  if (found) found.qty = Math.min(99, found.qty + qty)
  else lines.push({ slug: line.slug, name: line.name, price: line.price, image: (line.images || [])[0] || '', qty: Math.min(99, qty) })
  return write(lines)
}

function setQty(slug, qty) {
  const lines = read().map((item) => (item.slug === slug ? Object.assign({}, item, { qty: Math.max(1, Math.min(99, qty)) }) : item))
  return write(lines)
}

function remove(slug) {
  return write(read().filter((item) => item.slug !== slug))
}

function clear() {
  return write([])
}

function count(lines) {
  return (lines || read()).reduce((sum, item) => sum + item.qty, 0)
}

function total(lines) {
  return Math.round((lines || read()).reduce((sum, item) => sum + item.price * item.qty, 0) * 100) / 100
}

module.exports = { read, add, setQty, remove, clear, count, total }
