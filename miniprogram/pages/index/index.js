const api = require('../../utils/api')
const cart = require('../../utils/cart')

Page({
  data: {
    products: [],
    loading: true,
    error: '',
    currency: 'USD',
    cartCount: 0,
  },

  onLoad() {
    this.load()
    api.checkoutConfig()
      .then((config) => this.setData({ currency: config.currency || 'USD' }))
      .catch(() => {})
  },

  onShow() {
    this.setData({ cartCount: cart.count() })
  },

  onPullDownRefresh() {
    this.load().then(() => wx.stopPullDownRefresh())
  },

  load() {
    this.setData({ loading: true, error: '' })
    return api
      .listProducts(1, 30)
      .then((data) => this.setData({ products: data.items || [], loading: false }))
      .catch((err) => this.setData({ error: err.message, loading: false }))
  },

  openProduct(event) {
    wx.navigateTo({ url: '/pages/product/product?slug=' + encodeURIComponent(event.currentTarget.dataset.slug) })
  },

  addToCart(event) {
    const product = this.data.products.find((item) => item.slug === event.currentTarget.dataset.slug)
    if (!product) return
    if (product.stock <= 0) {
      wx.showToast({ title: 'Out of stock', icon: 'none' })
      return
    }
    cart.add(product, 1)
    this.setData({ cartCount: cart.count() })
    wx.showToast({ title: 'Added to cart', icon: 'success' })
  },
})
