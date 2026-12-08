// 前后端共用的数据结构（与 backend/src/repo.ts 的输出保持一致）

export interface Faq {
  question: string
  answer: string
}
export interface ImageItem {
  url: string
  alt: string
  title: string
}
export interface VideoItem {
  type: 'youtube' | 'vimeo' | 'local'
  url: string
  title: string
}

export interface Seo {
  metaTitle: string
  metaDescription: string
  metaKeywords: string
  h1: string
}

export interface Category extends Seo {
  id: string
  name: string
  slug: string
  description: string
  image: string
  parentId: string | null
  sortOrder: number
  productCount?: number
  createdAt: string
  updatedAt: string
}

export interface ProductVariant {
  id: string
  option1: string
  option2: string
  option3: string
  /** 展示名，例如 "E26 / 2-pack" */
  title: string
  sku: string
  /** null = 沿用商品主价格 */
  price: number | null
  compareAtPrice: number | null
  costPrice: number | null
  stock: number
  image: string
  position: number
}

export interface Product extends Seo {
  id: string
  name: string
  slug: string
  status: 'draft' | 'active' | 'archived'
  featured: boolean
  /** retail=只零售；inquiry=只询盘；both=两者都有 */
  salesMode: SalesMode
  hidePrice: boolean
  moq: number | null
  price: number
  compareAtPrice: number | null
  costPrice?: number | null
  sku: string
  stock: number
  /** 选项组名称，例如 ["Base type", "Pack size"] */
  options: string[]
  variantCount: number
  /** 只在商品详情接口返回（列表接口不带，避免 N+1） */
  variants?: ProductVariant[]
  /** 已通过审核的评价汇总（用于星级展示和 AggregateRating） */
  rating?: { count: number; average: number }
  categoryId: string | null
  category: { name: string; slug: string } | null
  tags: string[]
  shortDescription: string
  contentHtml: string
  keyPoints: string[]
  faq: Faq[]
  images: ImageItem[]
  videos: VideoItem[]
  ogImage: string
  createdAt: string
  updatedAt: string
  publishedAt: string | null
  /** 带预览令牌访问时为 true（草稿也能读到） */
  preview?: boolean
}

export interface Page extends Seo {
  id: string
  title: string
  slug: string
  status: 'draft' | 'active'
  contentHtml: string
  keyPoints: string[]
  faq: Faq[]
  createdAt: string
  updatedAt: string
  publishedAt: string | null
  preview?: boolean
}

export interface MediaItem {
  id: string
  url: string
  kind: 'image' | 'video'
  mime: string
  size: number
  originalName: string
  alt: string
  title: string
  createdAt: string
}

export interface PublicSettings {
  storeName: string
  storeTagline: string
  storeDescription: string
  logoUrl: string
  contactEmail: string
  contactPhone: string
  currency: string
  siteUrl: string
  defaultLocale: string
  heroTitle: string
  heroSubtitle: string
  heroImage: string
  heroCtaText: string
  defaultMetaTitle: string
  defaultMetaDescription: string
  defaultMetaKeywords: string
  ga4MeasurementId: string
  gscVerification: string
  gtmContainerId: string
  vitalsEnabled: boolean
  inquiryEnabled: boolean
  inquiryTitle: string
  inquiryIntro: string
  inquirySuccess: string
  inquiryWhatsapp: string
  heroImageAlt: string
  heroCtaLink: string
  homeFeaturedTitle: string
  homeShowCategories: boolean
  homeShowBlog: boolean
  navMenu: string
  // 评价 / 促销通栏 / 像素
  reviewEnabled: boolean
  announcementEnabled: boolean
  announcementText: string
  announcementLink: string
  metaPixelId: string
  tiktokPixelId: string
  pinterestTagId: string
  // 首页可编辑区块（JSON 字符串，前端自己 parse）
  heroEyebrow: string
  heroTrust: string
  homeRangeTitle: string
  homeRangeText: string
  homeStats: string
  homeBlocks: string
  homeFaq: string
  homeCtaTitle: string
  homeCtaText: string
  homeCtaLabel: string
}

export interface Settings extends PublicSettings {
  llmsAutoUpdate: boolean
  llmsIntro: string
  robotsCustom: string
  aiCrawlerPolicy: string
  indexNowEnabled: boolean
  indexNowKey: string
  aiEnabled: boolean
  aiBaseUrl: string
  aiModel: string
  aiApiKey: string
  aiTone: string
  alertEnabled: boolean
  alertTo: string
  alertFrom: string
  resendApiKey: string
  alertNotFoundHits: string
  weeklyReportEnabled: boolean
  merchantFeedEnabled: boolean
  merchantFeedBrand: string
  merchantFeedCondition: string
  googleServiceAccount: string
  gscProperty: string
  ga4PropertyId: string
  bingApiKey: string
  checkoutEnabled: boolean
  shippingFlatRate: string
  freeShippingOver: string
  paymentBankTransfer: boolean
  paymentCod: boolean
  bankTransferNote: string
  bankDetails: string
  orderNotifyEmail: string
  // 阶段 7：在线支付
  paymentStripe: boolean
  stripeSecretKey: string
  stripePublishableKey: string
  stripeWebhookSecret: string
  paymentPaypal: boolean
  paypalClientId: string
  paypalClientSecret: string
  paypalMode: string
  inquiryNotifyEmail: string
  // 分区运费与税费
  shippingZones: string
  taxEnabled: boolean
  taxLabel: string
  taxRate: string
  taxIncluded: boolean
  taxZones: string
  // 评价 / 通栏 / 像素 / 未付款提醒
  reviewAutoApprove: boolean
  unpaidReminderEnabled: boolean
  unpaidReminderHours: string
}

// ── SEO V2：爬虫日志、性能、变更历史、告警 ──

export interface BotHit {
  id: number
  bot: string
  path: string
  referrer: string
  kind: string
  createdAt: string
}

export interface BotLogResponse {
  summary: {
    days: number
    total: number
    byBot: { bot: string; kind: string; n: number; last: string }[]
    byPath: { path: string; n: number }[]
    referrers: { referrer: string; n: number }[]
  }
  daily: { day: string; crawler: number; referral: number }[]
  log: { total: number; items: BotHit[] }
  page: number
  limit: number
}

export type VitalRating = 'good' | 'needs-improvement' | 'poor' | 'unknown'

export interface VitalsReport {
  days: number
  total: number
  enabled: boolean
  overall: {
    metric: string
    samples: number
    p75: number
    median: number
    goodRate: number
    rating: VitalRating
  }[]
  byDevice: { device: string; samples: number; lcp: number; inp: number; cls: number }[]
  pages: { path: string; samples: number; p75: number; rating: VitalRating }[]
}

export interface Revision {
  id: number
  entity: 'product' | 'page' | 'post'
  entityId: string
  label: string
  source: string
  changed: string[]
  createdAt: string
}

export interface RevisionDetail {
  id: number
  entity: 'product' | 'page' | 'post'
  entityId: string
  label: string
  createdAt: string
  exists: boolean
  fields: { field: string; label: string; before: string; current: string }[]
}

export interface AlertEntry {
  id: number
  kind: string
  subject: string
  body: string
  status: string
  createdAt: string
}

export interface AlertResponse {
  items: AlertEntry[]
  config: {
    enabled: boolean
    to: string
    from: string
    hasKey: boolean
    notFoundHits: string
    weeklyReportEnabled: boolean
  }
}

// ── SEO V3 ──

export interface KeywordPlan {
  intent: string
  primary: string[]
  longTail: string[]
  suggestedTitle: string
  suggestedDescription: string
  createdAt?: string
}

export interface OutlineSection {
  heading: string
  points: string[]
}

export interface OutlinePlan {
  title: string
  outline: OutlineSection[]
  createdAt?: string
}

export interface LinkSuggestion {
  fromLabel: string
  fromUrl: string
  toLabel: string
  toUrl: string
  anchor: string
  reason: string
  snippet: string
  suggested?: string
}

export interface GeoCheck {
  id: string
  label: string
  ok: boolean
  detail: string
  fix: string
  fixUrl: string
  weight: number
}

export interface GeoReport {
  score: number
  passed: number
  total: number
  checks: GeoCheck[]
  stats: {
    products: number
    posts: number
    pages: number
    withFaq: number
    withKeyPoints: number
    withMarkdownReady: number
    aiBotsBlocked: number
  }
  generatedAt: string
}

export interface MerchantFeedReport {
  enabled: boolean
  count: number
  skipped: number
  issues: { slug: string; name: string; problems: string[] }[]
  base: string
  feedUrl: string
  currency: string
  brand: string
  condition: string
  bytes: number
}

export interface SearchDataStatus {
  google: { configured: boolean; email: string; property: string; ga4PropertyId: string }
  bing: { configured: boolean }
}

export interface GscReport {
  property: string
  range: { startDate: string; endDate: string; days: number }
  summary: { clicks: number; impressions: number; ctr: number; position: number }
  queries: { query: string; clicks: number; impressions: number; ctr: number; position: number }[]
  pages: { page: string; clicks: number; impressions: number; ctr: number; position: number }[]
  daily: { date: string; clicks: number; impressions: number; ctr: number; position: number }[]
}

export interface Ga4Report {
  propertyId: string
  days: number
  total: { sessions: number; users: number; views: number; conversions: number }
  daily: { date: string; sessions: number; users: number; views: number; conversions: number }[]
}

export interface BingReport {
  siteUrl: string
  queries: { query: string; clicks: number; impressions: number; position: number }[]
  pages: { page: string; clicks: number; impressions: number; position: number }[]
}

export interface Redirect {
  id: string
  fromPath: string
  toPath: string
  statusCode: number
  hits: number
  note: string
  createdAt: string
  updatedAt: string
}

export interface SeoIssue {
  level: 'error' | 'warn' | 'tip'
  area: 'SEO' | 'GEO' | '链接'
  title: string
  problem: string
  fix: string
  url: string
}

export interface AuditReport {
  generatedAt: string
  base: string
  counts: { products: number; posts: number; pages: number; categories: number; images: number; redirects: number; notFound: number }
  warnings: string[]
  notFound: { path: string; hits: number; referrer: string; lastSeen: string }[]
  brokenLinks: { page: string; pageUrl: string; target: string; kind: '链接' | '图片'; reason: string }[]
  duplicates: { field: '标题' | '描述'; value: string; pages: string[] }[]
  headings: { page: string; pageUrl: string; issues: string[] }[]
  structured: { page: string; pageUrl: string; missing: string[] }[]
  sitemap: { total: number; problems: { url: string; reason: string }[] }
  images: {
    total: number
    missingAlt: number
    heavy: number
    nonModern: number
    rows: { url: string; page: string; size: number; mime: string; alt: string }[]
  }
  orphans: { page: string; pageUrl: string }[]
  links: { from: string; to: string; anchor: string }[]
  scores: { page: string; pageUrl: string; score: number; deductions: string[] }[]
  canonical: { url: string; problem: string }[]
}

export interface SeoOverview {
  score: number
  checks: { ok: boolean; label: string; kind: 'SEO' | 'GEO' }[]
  issues: SeoIssue[]
  counts: { errors: number; warns: number; tips: number; products: number; posts: number; pages: number; redirects: number }
  generatedAt: string
  indexNow: { enabled: boolean; key: string }
  bots: { name: string; label: string; weight: number }[]
  policy: string
  robotsExtra: string
  llmsIntro: string
  siteUrl: string
  previewUrls: { robots: string; sitemap: string; llms: string; llmsFull: string }
}

export type SalesMode = 'retail' | 'inquiry' | 'both'

export type InquiryStatus = 'new' | 'contacted' | 'quoted' | 'won' | 'lost' | 'spam'

export interface Post extends Seo {
  id: string
  title: string
  slug: string
  status: 'draft' | 'active'
  excerpt: string
  coverImage: string
  coverAlt: string
  author: string
  tags: string[]
  contentHtml: string
  keyPoints: string[]
  faq: Faq[]
  createdAt: string
  updatedAt: string
  publishedAt: string | null
  preview?: boolean
}

export interface Inquiry {
  id: string
  productId: string | null
  productName: string
  productSlug: string
  name: string
  email: string
  company: string
  phone: string
  country: string
  quantity: string
  message: string
  sourceUrl: string
  referrer: string
  status: InquiryStatus
  note: string
  createdAt: string
  updatedAt: string
}

export interface Paged<T> {
  items: T[]
  total: number
  page: number
  limit: number
}

// ── 阶段 5：订单与客户 ──

export type OrderStatus = 'pending' | 'paid' | 'processing' | 'shipped' | 'delivered' | 'cancelled' | 'refunded'
export type OrderPaymentStatus = 'unpaid' | 'paid' | 'refunded' | 'failed'

export interface OrderItem {
  id: string
  productId: string | null
  name: string
  slug: string
  image: string
  sku: string
  variantId: string | null
  variantTitle: string
  qty: number
  unitPrice: number
  total: number
}

export interface OrderShipping {
  name: string
  address1: string
  address2: string
  city: string
  state: string
  country: string
  postalCode: string
}

export interface Order {
  id: string
  number: string
  email: string
  name: string
  phone: string
  company: string
  status: OrderStatus
  statusLabel: string
  paymentStatus: OrderPaymentStatus
  paymentMethod: string
  subtotal: number
  shippingFee: number
  discount: number
  couponCode: string
  total: number
  currency: string
  shipping: OrderShipping
  note: string
  adminNote: string
  trackingNumber: string
  trackingUrl: string
  customerId: string | null
  createdAt: string
  paidAt: string | null
  shippedAt: string | null
  /** 税费（按分区税率算出来的） */
  taxAmount: number
  taxRate: number
  taxLabel: string
  /** 命中的运费分区名，空表示用了统一运费 */
  shippingZone: string
  refundedAmount: number
  lineCount?: number
  itemCount?: number
}

export interface OrderShipment {
  id: string
  carrier: string
  trackingNumber: string
  trackingUrl: string
  note: string
  shippedAt: string
}

export interface OrderTimelineEvent {
  id: string
  type: string
  message: string
  by: string
  at: string
}

export interface OrderDetail extends Order {
  items: OrderItem[]
  shipments: OrderShipment[]
  timeline: OrderTimelineEvent[]
}

// ── 分区运费与税费 ──

export interface ShippingZone {
  name: string
  /** 国家名（与结账页下拉框一致），"*" 表示其余所有国家 */
  countries: string[]
  rate: number
  perItem: number
  freeOver: number
}

export interface TaxZone {
  name: string
  countries: string[]
  /** 百分比 */
  rate: number
}

export interface CheckoutQuote {
  enabled: boolean
  currency?: string
  subtotal?: number
  netSubtotal?: number
  discount?: number
  couponCode?: string
  couponError?: string
  itemCount?: number
  shippingFee?: number
  zoneName?: string
  taxAmount?: number
  taxRate?: number
  taxLabel?: string
  taxIncluded?: boolean
  total?: number
}

export interface OrderCounts {
  all: number
  pending: number
  paid: number
  processing: number
  shipped: number
  delivered: number
  cancelled: number
  refunded: number
  unpaid: number
  toShip: number
}

export interface OrderListResult extends Paged<Order> {
  counts: OrderCounts
  statusOptions: { id: OrderStatus; label: string }[]
}

export interface OrderStats {
  allTime: { n: number; total: number }
  today: { n: number; total: number }
  last7: { n: number; total: number }
  last30: { n: number; total: number }
  currency: string
  counts: OrderCounts
}

export interface Customer {
  id: string
  email: string
  name: string
  phone: string
  company: string
  ordersCount: number
  totalSpent: number
  firstOrderAt: string | null
  lastOrderAt: string | null
  createdAt: string
}

export interface CustomerDetail extends Customer {
  note: string
  orders: Order[]
}

// ── 阶段 6：数据分析 ──

export interface AnalyticsKpi {
  revenue: number
  revenueChange: number
  orders: number
  ordersChange: number
  aov: number
  aovChange: number
  units: number
  unitsChange: number
  discount: number
  newCustomers: number
  newCustomersChange: number
  paidRate: number
}

export interface SalesPoint {
  date: string
  orders: number
  paidOrders: number
  revenue: number
}

export interface AnalyticsOverview {
  period: { days: number; start: string; end: string }
  kpi: AnalyticsKpi
  previous: { revenue: number; orders: number }
  series: SalesPoint[]
  topProducts: { name: string; slug: string; units: number; revenue: number }[]
  funnel: {
    created: number
    paid: number
    shipped: number
    delivered: number
    cancelled: number
    awaitingPayment: number
    paidRate: number
    fulfilledRate: number
  }
  payments: { method: string; orders: number; revenue: number }[]
  countries: { country: string; orders: number; revenue: number }[]
  coupons: { code: string; orders: number; discount: number; revenue: number }[]
  lowStock: { id: string; name: string; slug: string; stock: number }[]
  activeDays: number
}

// ── 阶段 7：折扣码 ──

export type CouponType = 'percentage' | 'fixed_amount'

export interface Coupon {
  id: string
  code: string
  type: CouponType
  value: number
  minOrderAmount: number | null
  maxDiscountAmount: number | null
  maxUses: number | null
  usedCount: number
  validFrom: string
  validUntil: string
  active: boolean
  description: string
  createdAt: string
  updatedAt: string
}

export interface CouponCounts {
  all: number
  active: number
  scheduled: number
  expired: number
  inactive: number
}

export interface CouponListResult extends Paged<Coupon> {
  counts: CouponCounts
}

// ── 全局搜索 / 备份 / CSV 导入 ──

export interface SearchHit {
  id: string
  title: string
  subtitle: string
  href: string
  meta: string
}

export interface SearchGroup {
  key: string
  label: string
  items: SearchHit[]
}

export interface GlobalSearchResult {
  query: string
  total: number
  groups: SearchGroup[]
}

export interface BackupFile {
  name: string
  bytes: number
  createdAt: string
}

export interface BackupListResult {
  items: BackupFile[]
  dir: string
  dbFile: string
  uploadsDir: string
  keep: number
}

export interface CsvImportResult {
  created: number
  updated: number
  failed: { line: number; message: string }[]
  warnings: { line: number; message: string }[]
}

export interface PreviewLink {
  token: string
  path: string
}

export interface MediaReplaceResult extends MediaItem {
  replacedInPlace: boolean
  previousUrl: string
}

// ── 商品评价 ──

export interface Review {
  id: string
  productId: string
  productName: string
  productSlug: string
  name: string
  email: string
  rating: number
  title: string
  comment: string
  status: 'pending' | 'approved' | 'rejected'
  verified: boolean
  reply: string
  createdAt: string
}

export interface ReviewListResult extends Paged<Review> {
  counts: Record<string, number>
}

// ── 库存 ──

export interface InventoryRow {
  id: string
  name: string
  slug: string
  sku: string | null
  stock: number
  status: string
  has_variants: number
  price: number
  images: string
  variant_count: number
}

export interface InventoryResult {
  items: InventoryRow[]
  counts: { all: number; low: number; out: number }
  filter: string
  search: string
}

// ── 后台账号 ──

export interface AdminUserRow {
  id: string
  email: string
  name: string
  role: 'owner' | 'admin' | 'staff'
  lastLoginAt: string | null
  createdAt: string
}

export interface UsersResult {
  items: AdminUserRow[]
  roles: string[]
}

// ── 图片优化 ──

export interface ImageOptimizeStats {
  pending: number
  bytes: number
  updatedAt: string
}

export interface ImageOptimizeResult {
  converted: number
  skipped: number
  bytesBefore: number
  bytesAfter: number
  failures: string[]
}

// ── AI 全能助手 ──

export interface AiIssue {
  id: string
  area: '内容' | 'SEO' | '图片' | '转化' | '运营' | '商品'
  title: string
  detail: string
  count: number
  fixable: boolean
  action?: string
  link?: string
}

export interface AiDiagnose {
  issues: AiIssue[]
  ready: boolean
  config: { enabled: boolean; hasKey: boolean; model: string }
}

export interface AiGenerateFields {
  title?: string
  name?: string
  shortDescription?: string
  excerpt?: string
  contentHtml?: string
  keyPoints?: string[]
  faq?: { question: string; answer: string }[]
  metaTitle?: string
  metaDescription?: string
  metaKeywords?: string
  h1?: string
  imageAlts?: string[]
  tags?: string[]
  heroEyebrow?: string
  heroTitle?: string
  heroSubtitle?: string
  heroTrust?: string[]
  homeRangeTitle?: string
  homeRangeText?: string
  homeStats?: { value: string; label: string }[]
  homeBlocks?: { kicker: string; title: string; body: string; points: string[]; linkText: string }[]
  homeFaq?: { question: string; answer: string }[]
  homeCtaTitle?: string
  homeCtaText?: string
  homeCtaLabel?: string
}

export interface AiGenerateResult {
  fields: AiGenerateFields
  existing?: { id: string; label: string; contentHtml?: string; keyPoints?: string; faq?: string }
}

export interface AiFixResult {
  action: string
  attempted: number
  fixed: number
  failed: { label: string; error: string }[]
}

export interface AiApplyResult {
  kind: string
  id?: string
  action: 'created' | 'updated'
  applied?: string[]
}
