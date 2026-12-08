import * as db from './db'
import { str, bool } from './lib/validate'

// 店铺设置（key-value 存储）。新增设置项时在这里加默认值即可
export const DEFAULT_SETTINGS = {
  storeName: 'My Store',
  storeTagline: 'Quality goods, shipped worldwide',
  storeDescription: 'An independent store for well-made products.',
  logoUrl: '',
  contactEmail: '',
  contactPhone: '',
  currency: 'USD',
  siteUrl: 'http://localhost:3000',
  defaultLocale: 'en-US',

  heroTitle: "Find something you'll love",
  heroSubtitle: 'Carefully selected products, shipped worldwide.',
  heroImage: '',
  heroImageAlt: '',
  heroCtaText: 'Shop now',
  heroCtaLink: '/products',
  homeFeaturedTitle: '',
  homeShowCategories: true,
  homeShowBlog: true,
  navMenu: '',

  defaultMetaTitle: '',
  defaultMetaDescription: '',
  defaultMetaKeywords: '',

  ga4MeasurementId: '',
  gscVerification: '',
  gtmContainerId: '',

  llmsAutoUpdate: true,
  llmsIntro: '',
  robotsCustom: '',
  aiCrawlerPolicy: '',

  indexNowEnabled: false,
  indexNowKey: '',

  aiEnabled: false,
  aiBaseUrl: 'https://api.deepseek.com',
  aiModel: 'deepseek-chat',
  aiApiKey: '',
  aiTone: 'Friendly, specific, no marketing hype, no emoji. Short sentences.',

  vitalsEnabled: true,
  alertEnabled: true,
  alertTo: '',
  alertFrom: '',
  resendApiKey: '',
  alertNotFoundHits: '20',
  weeklyReportEnabled: false,

  merchantFeedEnabled: false,
  merchantFeedBrand: '',
  merchantFeedCondition: 'new',
  googleServiceAccount: '',
  gscProperty: '',
  ga4PropertyId: '',
  bingApiKey: '',

  checkoutEnabled: true,
  shippingFlatRate: '9.9',
  freeShippingOver: '',
  paymentBankTransfer: true,
  paymentCod: true,
  bankTransferNote: 'Please transfer the total to the account below and reply with the transfer reference. We ship as soon as the payment clears.',
  bankDetails: '',
  orderNotifyEmail: '',

  paymentStripe: false,
  stripeSecretKey: '',
  stripePublishableKey: '',
  stripeWebhookSecret: '',
  paymentPaypal: false,
  paypalClientId: '',
  paypalClientSecret: '',
  paypalMode: 'sandbox',

  inquiryNotifyEmail: '',
  inquiryEnabled: true,
  inquiryTitle: 'Request a quote',
  inquiryIntro: "Tell us what you need and we'll reply by email within 24 hours. Wholesale, custom and OEM orders welcome.",
  inquirySuccess: "Thanks! We've received your inquiry and will email you shortly.",
  inquiryWhatsapp: '',

  shippingZones: '[]',
  taxEnabled: false,
  taxLabel: 'VAT',
  taxRate: '',
  taxIncluded: false,
  taxZones: '[]',

  reviewEnabled: true,
  reviewAutoApprove: false,

  announcementEnabled: false,
  announcementText: 'Free shipping on orders over $99 — no code needed.',
  announcementLink: '',

  metaPixelId: '',
  tiktokPixelId: '',
  pinterestTagId: '',

  unpaidReminderEnabled: false,
  unpaidReminderHours: '24',

  heroEyebrow: '',
  heroTrust: JSON.stringify(['Free shipping over $99', '30-day returns', '2-year warranty']),
  homeRangeTitle: 'Our bestsellers',
  homeRangeText: 'Hand-picked products that customers keep coming back for.',
  homeStats: JSON.stringify([
    { value: '4.9/5', label: 'Average rating from verified buyers' },
    { value: '48h', label: 'Orders packed and dispatched within two working days' },
    { value: '30 days', label: 'No-questions return window on every order' },
  ]),
  homeBlocks: JSON.stringify([
    {
      kicker: 'Quality',
      title: 'Built to be used every day.',
      body: 'We pick suppliers by how their products hold up after a year, not by how they look in a catalogue photo.',
      points: ['Materials chosen for daily use', 'Every batch checked before it ships', 'Spare parts available on request'],
      image: '',
      imageAlt: '',
      link: '/products',
      linkText: 'Browse the range',
    },
  ]),
  homeFaq: JSON.stringify([
    {
      question: 'How long does shipping take?',
      answer: 'Orders leave our warehouse within two working days. Delivery is usually 3–7 working days depending on your country, and you get a tracking number by email as soon as the parcel is on its way.',
    },
    {
      question: 'What if I need to return something?',
      answer: 'You have 30 days from delivery to send it back, unused and in its original packaging. Email us with your order number and we will send the return instructions.',
    },
    {
      question: 'Do you ship internationally?',
      answer: 'Yes. We ship to most countries; the exact shipping cost for your address is shown at checkout before you pay.',
    },
  ]),
  homeCtaTitle: 'Ready when you are.',
  homeCtaText: 'Questions before ordering? Email us and a real person will reply — usually within one working day.',
  homeCtaLabel: 'Shop all products',
} satisfies Record<string, string | boolean>

export type Settings = typeof DEFAULT_SETTINGS
type Key = keyof Settings

const SETTINGS_CACHE_KEY = '__settings__'

function buildSettings(rows: { key: string; value: string }[]): Settings {
  const stored = Object.fromEntries(rows.map((r) => [r.key, r.value]))
  const result = { ...DEFAULT_SETTINGS } as Record<string, string | boolean>
  for (const key of Object.keys(DEFAULT_SETTINGS) as Key[]) {
    if (!(key in stored)) continue
    result[key] = typeof DEFAULT_SETTINGS[key] === 'boolean' ? stored[key] === 'true' : stored[key]
  }
  return result as Settings
}

/**
 * 把设置读入每请求缓存。
 * 在 worker.ts 中间件里每个请求调用一次，之后 getSettings() 同步可用。
 */
export async function loadSettings(): Promise<void> {
  const rows = await db.all<{ key: string; value: string }>('SELECT key, value FROM settings')
  db.current().cache.set(SETTINGS_CACHE_KEY, buildSettings(rows))
}

/**
 * 读缓存（同步）。必须在 loadSettings() await 之后调用；
 * 在 Cron handler 里直接用 await getSettingsAsync()。
 */
export function getSettings(): Settings {
  const s = db.current().cache.get(SETTINGS_CACHE_KEY) as Settings | undefined
  if (!s) throw new Error('Settings not loaded — did you forget loadSettings() in middleware?')
  return s
}

/** Cron handler / 单元测试等不走中间件的场合直接异步读取 */
export async function getSettingsAsync(): Promise<Settings> {
  const rows = await db.all<{ key: string; value: string }>('SELECT key, value FROM settings')
  return buildSettings(rows)
}

/** 只接受已知 key，未知字段直接忽略 */
export async function updateSettings(input: Record<string, unknown>): Promise<Settings> {
  await db.tx(async (q) => {
    for (const key of Object.keys(DEFAULT_SETTINGS) as Key[]) {
      if (!(key in input)) continue
      const value =
        typeof DEFAULT_SETTINGS[key] === 'boolean' ? String(bool(input[key])) : (str(input[key], 5000) ?? '')
      q.run(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        key, value,
      )
    }
  })
  // 刷新缓存
  await loadSettings()
  return getSettings()
}

/** 对公众可见的设置（不暴露密钥类字段） */
export function publicSettings() {
  const s = getSettings()
  return {
    storeName: s.storeName,
    storeTagline: s.storeTagline,
    storeDescription: s.storeDescription,
    logoUrl: s.logoUrl,
    contactEmail: s.contactEmail,
    contactPhone: s.contactPhone,
    currency: s.currency,
    siteUrl: s.siteUrl,
    defaultLocale: s.defaultLocale,
    heroTitle: s.heroTitle,
    heroSubtitle: s.heroSubtitle,
    heroImage: s.heroImage,
    heroCtaText: s.heroCtaText,
    heroImageAlt: s.heroImageAlt,
    heroCtaLink: s.heroCtaLink,
    homeFeaturedTitle: s.homeFeaturedTitle,
    homeShowCategories: s.homeShowCategories,
    homeShowBlog: s.homeShowBlog,
    navMenu: s.navMenu,
    defaultMetaTitle: s.defaultMetaTitle,
    defaultMetaDescription: s.defaultMetaDescription,
    defaultMetaKeywords: s.defaultMetaKeywords,
    ga4MeasurementId: s.ga4MeasurementId,
    gscVerification: s.gscVerification,
    gtmContainerId: s.gtmContainerId,
    vitalsEnabled: s.vitalsEnabled,
    inquiryEnabled: s.inquiryEnabled,
    inquiryTitle: s.inquiryTitle,
    inquiryIntro: s.inquiryIntro,
    inquirySuccess: s.inquirySuccess,
    inquiryWhatsapp: s.inquiryWhatsapp,
    taxEnabled: s.taxEnabled,
    taxLabel: s.taxLabel,
    taxIncluded: s.taxIncluded,
    reviewEnabled: s.reviewEnabled,
    announcementEnabled: s.announcementEnabled,
    announcementText: s.announcementText,
    announcementLink: s.announcementLink,
    metaPixelId: s.metaPixelId,
    tiktokPixelId: s.tiktokPixelId,
    pinterestTagId: s.pinterestTagId,
    heroEyebrow: s.heroEyebrow,
    heroTrust: s.heroTrust,
    homeRangeTitle: s.homeRangeTitle,
    homeRangeText: s.homeRangeText,
    homeStats: s.homeStats,
    homeBlocks: s.homeBlocks,
    homeFaq: s.homeFaq,
    homeCtaTitle: s.homeCtaTitle,
    homeCtaText: s.homeCtaText,
    homeCtaLabel: s.homeCtaLabel,
  }
}
