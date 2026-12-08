const api = require('../../utils/api')
const cart = require('../../utils/cart')

Page({
  data: {
    lines: [],
    subtotal: 0,
    shipping: 0,
    discount: 0,
    total: 0,
    config: null,
    currency: 'USD',
    form: {
      email: '',
      name: '',
      phone: '',
      company: '',
      address1: '',
      city: '',
      state: '',
      postalCode: '',
      country: '',
      note: '',
    },
    payment: '',
    couponInput: '',
    coupon: null,
    couponError: '',
    couponBusy: false,
    busy: false,
    error: '',
    success: null,
    onlineOnly: false,
  },

  onLoad() {
    this.refresh()
    api
      .checkoutConfig()
      .then((config) => {
        const payment = (config.paymentMethods[0] || {}).id || ''
        this.setData({ config, currency: config.currency || 'USD', payment })
        this.recalc()
      })
      .catch((err) => this.setData({ error: err.message }))
  },

  refresh() {
    const lines = cart.read()
    this.setData({ lines, subtotal: cart.total(lines) })
    this.recalc()
  },

  recalc() {
    const config = this.data.config
    if (!config) return
    const discount = this.data.coupon ? this.data.coupon.discount : 0
    const net = Math.max(0, Math.round((this.data.subtotal - discount) * 100) / 100)
    const shipping =
      this.data.lines.length && !(config.freeShippingOver > 0 && net >= config.freeShippingOver)
        ? Number(config.shippingFlatRate) || 0
        : 0
    this.setData({ discount, shipping, total: Math.round((net + shipping) * 100) / 100 })
  },

  onInput(event) {
    const field = event.currentTarget.dataset.field
    this.setData({ ['form.' + field]: event.detail.value })
  },

  pickPayment(event) {
    this.setData({ payment: event.currentTarget.dataset.id })
  },

  onCouponInput(event) {
    this.setData({ couponInput: (event.detail.value || '').toUpperCase(), couponError: '' })
    if (this.data.coupon) {
      this.setData({ coupon: null })
      this.recalc()
    }
  },

  applyCoupon() {
    const code = this.data.couponInput.trim()
    if (!code) return
    this.setData({ couponBusy: true, couponError: '' })
    api
      .validateCoupon(code, this.data.subtotal)
      .then((result) => {
        this.setData({ coupon: { code: result.code, discount: result.discount }, couponBusy: false })
        this.recalc()
      })
      .catch((err) => this.setData({ coupon: null, couponError: err.message, couponBusy: false }))
  },

  removeCoupon() {
    this.setData({ coupon: null, couponInput: '', couponError: '' })
    this.recalc()
  },

  submit() {
    const form = this.data.form
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email)) {
      this.setData({ error: 'Please enter a valid email address.' })
      return
    }
    if (!form.name.trim() || !form.address1.trim() || !form.city.trim() || !form.postalCode.trim() || !form.country.trim()) {
      this.setData({ error: 'Please fill in your name, address, city, postal code and country.' })
      return
    }
    if (!this.data.payment) {
      this.setData({ error: 'Please choose a payment method.' })
      return
    }
    this.setData({ busy: true, error: '' })
    api
      .createOrder({
        email: form.email,
        name: form.name,
        phone: form.phone,
        company: form.company,
        address1: form.address1,
        city: form.city,
        state: form.state,
        postalCode: form.postalCode,
        country: form.country,
        note: form.note,
        paymentMethod: this.data.payment,
        couponCode: this.data.coupon ? this.data.coupon.code : '',
        items: this.data.lines.map((line) => ({ slug: line.slug, qty: line.qty })),
        sourceUrl: 'miniprogram:/pages/checkout/checkout',
        referrer: '',
      })
      .then((order) => {
        cart.clear()
        this.setData({
          busy: false,
          success: order,
          // 小程序里没法跳去 Stripe/PayPal 的托管页，明确提示顾客回网页付款
          onlineOnly: !!order.redirectUrl,
        })
      })
      .catch((err) => this.setData({ busy: false, error: err.message }))
  },

  copyNumber() {
    if (!this.data.success) return
    wx.setClipboardData({ data: this.data.success.number })
  },

  goHome() {
    wx.switchTab({ url: '/pages/index/index' })
  },
})
