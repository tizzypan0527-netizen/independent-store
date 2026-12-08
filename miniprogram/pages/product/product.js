const api = require('../../utils/api')
const cart = require('../../utils/cart')

Page({
  data: {
    slug: '',
    product: null,
    loading: true,
    error: '',
    qty: 1,
    cartCount: 0,
    // 询盘
    showInquiry: false,
    inquiry: { name: '', email: '', company: '', quantity: '', message: '' },
    inquiryBusy: false,
    inquiryDone: false,
    inquiryError: '',
    openedAt: 0,
    currency: 'USD',
  },

  onLoad(options) {
    this.setData({ slug: options.slug || '', openedAt: Date.now() })
    api
      .getProduct(options.slug || '')
      .then((product) => this.setData({ product, loading: false }))
      .catch((err) => this.setData({ error: err.message, loading: false }))
    api
      .checkoutConfig()
      .then((config) => this.setData({ currency: config.currency || 'USD' }))
      .catch(() => {})
  },

  onShow() {
    this.setData({ cartCount: cart.count() })
  },

  changeQty(event) {
    const delta = Number(event.currentTarget.dataset.delta)
    this.setData({ qty: Math.max(1, Math.min(99, this.data.qty + delta)) })
  },

  addToCart() {
    const product = this.data.product
    if (!product) return
    if (product.stock <= 0) {
      wx.showToast({ title: 'Out of stock', icon: 'none' })
      return
    }
    cart.add(product, this.data.qty)
    this.setData({ cartCount: cart.count() })
    wx.showToast({ title: 'Added to cart', icon: 'success' })
  },

  goCart() {
    wx.switchTab({ url: '/pages/cart/cart' })
  },

  toggleInquiry() {
    this.setData({ showInquiry: !this.data.showInquiry })
  },

  onInquiryInput(event) {
    const field = event.currentTarget.dataset.field
    const inquiry = Object.assign({}, this.data.inquiry, { [field]: event.detail.value })
    this.setData({ inquiry })
  },

  submitInquiry() {
    const form = this.data.inquiry
    if (!form.name.trim() || !form.email.trim() || form.message.trim().length < 10) {
      this.setData({ inquiryError: 'Please fill in your name, email and at least 10 characters of requirements.' })
      return
    }
    this.setData({ inquiryBusy: true, inquiryError: '' })
    api
      .createInquiry({
        name: form.name,
        email: form.email,
        company: form.company,
        quantity: form.quantity,
        message: form.message,
        productId: this.data.product ? this.data.product.id : '',
        sourceUrl: 'miniprogram:/pages/product/product?slug=' + this.data.slug,
        // 后端有最短填写时间校验（防机器人），这里如实上报
        elapsedMs: Date.now() - this.data.openedAt,
        website: '',
      })
      .then(() => this.setData({ inquiryDone: true, inquiryBusy: false }))
      .catch((err) => this.setData({ inquiryError: err.message, inquiryBusy: false }))
  },
})
