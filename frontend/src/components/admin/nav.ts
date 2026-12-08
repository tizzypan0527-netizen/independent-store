// 后台侧边栏结构（参考 Shopify：业务模块在上，销售渠道居中，设置在底部）
// ready=false 的模块已经占好位置，会在后续阶段实现
export interface NavItem {
  href: string
  label: string
  icon: string
  ready: boolean
  children?: { href: string; label: string; ready: boolean }[]
}

export const NAV_GROUPS: { title?: string; items: NavItem[] }[] = [
  {
    items: [
      { href: '/admin', label: '概览', icon: 'home', ready: true },
      { href: '/admin/orders', label: '订单', icon: 'orders', ready: true },
      { href: '/admin/inquiries', label: '询盘', icon: 'inquiries', ready: true },
      {
        href: '/admin/products',
        label: '商品',
        icon: 'products',
        ready: true,
        children: [{ href: '/admin/products/categories', label: '分类', ready: true }],
      },
      { href: '/admin/customers', label: '客户', icon: 'customers', ready: true },
      { href: '/admin/reviews', label: '评价', icon: 'reviews', ready: true },
      { href: '/admin/inventory', label: '库存', icon: 'inventory', ready: true },
      { href: '/admin/discounts', label: '折扣', icon: 'discounts', ready: true },
      { href: '/admin/content', label: '内容', icon: 'content', ready: true,
        children: [
          { href: '/admin/content/pages', label: '页面', ready: true },
          { href: '/admin/content/blog', label: '博客', ready: true },
          { href: '/admin/content/media', label: '媒体库', ready: true },
        ] },
      { href: '/admin/analytics', label: '数据分析', icon: 'analytics', ready: true },
    ],
  },
  {
    title: '增长',
    items: [
      { href: '/admin/ai', label: 'AI 助手', icon: 'ai', ready: true },
      { href: '/admin/seo', label: 'SEO 与 GEO', icon: 'seo', ready: true,
        children: [
          { href: '/admin/seo', label: '健康检查', ready: true },
          { href: '/admin/seo/audit', label: '问题扫描', ready: true },
          { href: '/admin/seo/content', label: '内容与图片', ready: true },
          { href: '/admin/seo/keywords', label: '关键词与内链', ready: true },
          { href: '/admin/seo/visibility', label: 'AI 可见性', ready: true },
          { href: '/admin/seo/bots', label: 'AI 爬虫日志', ready: true },
          { href: '/admin/seo/vitals', label: '性能指标', ready: true },
          { href: '/admin/seo/search-data', label: '搜索数据', ready: true },
          { href: '/admin/seo/feed', label: '商品 Feed', ready: true },
          { href: '/admin/seo/history', label: '变更历史', ready: true },
          { href: '/admin/seo/alerts', label: '告警与周报', ready: true },
          { href: '/admin/seo/redirects', label: '301 重定向', ready: true },
          { href: '/admin/seo/robots', label: 'robots.txt', ready: true },
          { href: '/admin/seo/crawlers', label: 'AI 爬虫开关', ready: true },
          { href: '/admin/seo/llms', label: 'llms.txt', ready: true },
          { href: '/admin/seo/indexnow', label: 'IndexNow', ready: true },
          { href: '/admin/seo/assistant', label: 'AI 助手', ready: true },
        ] },
    ],
  },
  {
    title: '销售渠道',
    items: [{ href: '/admin/online-store', label: '在线商店', icon: 'store', ready: true }],
  },
  {
    items: [
      { href: '/admin/settings', label: '设置', icon: 'settings', ready: true },
      { href: '/admin/shipping', label: '运费与税费', icon: 'truck', ready: true },
      { href: '/admin/users', label: '后台账号', icon: 'users2', ready: true },
      { href: '/admin/backup', label: '备份', icon: 'database', ready: true },
    ],
  },
]

/** 每个占位模块的说明：哪个阶段做、会有什么功能 */
export const MODULE_PLANS: Record<string, { title: string; stage: string; features: string[] }> = {
  orders: { title: '订单', stage: '阶段 5', features: ['订单列表与状态筛选（未付款 / 未发货 / 已完成）', '付款状态与发货状态分开管理', '填写物流单号、取消与退款', '订单备注与导出'] },
  products: { title: '商品', stage: '阶段 2', features: ['商品列表、搜索、批量上下架', 'Tiptap 富文本详情（插图片、表格、YouTube/Vimeo/本地视频）', '价格、原价、成本价、SKU、库存', 'TKD、H1、URL 别名、图片 Alt、FAQ、要点摘要'] },
  categories: { title: '分类', stage: '阶段 2', features: ['多级分类与排序', '分类页 TKD、H1、描述'] },
  customers: { title: '客户', stage: '阶段 5', features: ['客户列表与消费金额', '订单记录、标签、封禁'] },
  discounts: { title: '折扣', stage: '阶段 7', features: ['百分比 / 固定金额优惠码', '最低消费、使用次数、有效期'] },
  content: { title: '内容', stage: '阶段 3', features: ['页面（关于我们、政策等）', '博客文章', '媒体库（已可用）'] },
  pages: { title: '页面', stage: '阶段 3', features: ['Tiptap 编辑器、插入视频', '每页独立 TKD、H1、FAQ、要点摘要'] },
  analytics: { title: '数据分析', stage: '阶段 6', features: ['GA4 实时访客、流量来源、转化（OAuth 读取）', 'Google Search Console 关键词、点击、展示、排名、索引状态', '站内销售趋势与商品排行'] },
  seo: { title: 'SEO', stage: '阶段 4', features: ['sitemap.xml 自动生成与提交', 'robots.txt 在线编辑', '301 重定向', 'SEO 健康检查（缺 TKD、缺 Alt、H1 问题、断链）'] },
  geo: { title: 'GEO / AI 可见性', stage: '阶段 4 + 6', features: ['llms.txt / llms-full.txt 自动生成与编辑', '页面 Markdown 版本', 'AI 爬虫开关（GPTBot、ClaudeBot、PerplexityBot 等）', 'AI 爬虫访问日志、AI 引荐流量统计', 'GEO 健康检查、IndexNow 推送'] },
  'online-store': { title: '在线商店', stage: '阶段 3', features: ['首页装修：大图、标语、按钮', '选择首页展示的商品', '导航菜单'] },
}
