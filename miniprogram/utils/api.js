// 统一的后端调用：失败时把后端返回的英文提示原样抛出来，页面直接显示
function request(path, options = {}) {
  const app = getApp()
  return new Promise((resolve, reject) => {
    wx.request({
      url: app.globalData.apiBase + path,
      method: options.method || 'GET',
      data: options.data,
      timeout: 20000,
      header: { 'content-type': 'application/json' },
      success(res) {
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(res.data)
        else reject(new Error((res.data && res.data.error) || 'Request failed (' + res.statusCode + ')'))
      },
      fail(err) {
        reject(new Error(err.errMsg || 'Network error'))
      },
    })
  })
}

module.exports = {
  request,
  listProducts: (page = 1, limit = 20) => request('/products?page=' + page + '&limit=' + limit),
  getProduct: (slug) => request('/products/' + encodeURIComponent(slug)),
  checkoutConfig: () => request('/checkout-config'),
  validateCoupon: (code, subtotal) => request('/coupons/validate', { method: 'POST', data: { code, subtotal } }),
  createOrder: (payload) => request('/orders', { method: 'POST', data: payload }),
  createInquiry: (payload) => request('/inquiries', { method: 'POST', data: payload }),
  getOrder: (number, email) =>
    request('/orders/' + encodeURIComponent(number) + '?email=' + encodeURIComponent(email)),
}
