const cart = require('../../utils/cart')

Page({
  data: {
    lines: [],
    count: 0,
    total: 0,
  },

  onShow() {
    this.refresh()
  },

  refresh() {
    const lines = cart.read()
    this.setData({ lines, count: cart.count(lines), total: cart.total(lines) })
  },

  changeQty(event) {
    const { slug, delta } = event.currentTarget.dataset
    const line = this.data.lines.find((item) => item.slug === slug)
    if (!line) return
    const next = line.qty + Number(delta)
    if (next < 1) {
      cart.remove(slug)
    } else {
      cart.setQty(slug, next)
    }
    this.refresh()
  },

  removeLine(event) {
    cart.remove(event.currentTarget.dataset.slug)
    this.refresh()
  },

  goShopping() {
    wx.switchTab({ url: '/pages/index/index' })
  },

  goCheckout() {
    if (!this.data.lines.length) return
    wx.navigateTo({ url: '/pages/checkout/checkout' })
  },
})
