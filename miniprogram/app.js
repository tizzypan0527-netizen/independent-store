// 小程序入口：只要改 apiBase 这一处，指向你部署好的后端
App({
  globalData: {
    // 必须是 https，而且要加到「小程序后台 → 开发设置 → 服务器域名」
    apiBase: 'https://YOUR-DOMAIN.com/api/public',
    currency: 'USD',
  },
})
