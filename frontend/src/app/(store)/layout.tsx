import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import Script from 'next/script'
import { SiteHeader } from '@/components/store/SiteHeader'
import { SiteFooter } from '@/components/store/SiteFooter'
import VitalsReporter from '@/components/store/VitalsReporter'
import { ServiceWorkerRegistrar } from '@/components/store/ServiceWorkerRegistrar'
import { getCategories, getPages, getSettings } from '@/lib/server-api'
import { JsonLd, absoluteUrl, siteBase } from '@/lib/seo'
import { t } from '@/lib/i18n'

// 每次请求都读取最新数据（后台改完，前台刷新即可看到）
export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const s = await getSettings()
  return {
    metadataBase: siteBase(s),
    title: { absolute: s.defaultMetaTitle || `${s.storeName} - ${s.storeTagline}` },
    description: s.defaultMetaDescription || s.storeDescription,
    keywords: s.defaultMetaKeywords || undefined,
    // Google Search Console 的 HTML 标记验证
    verification: s.gscVerification ? { google: s.gscVerification } : undefined,
  }
}

// GA4 / GTM 的 ID 只允许固定格式，防止注入脚本
const GA4_RE = /^G-[A-Z0-9]{4,20}$/
const GTM_RE = /^GTM-[A-Z0-9]{4,12}$/
// 像素 ID 也只放数字/字母，挡掉带引号的注入
const PIXEL_RE = /^[A-Za-z0-9_-]{4,40}$/

export default async function StoreLayout({ children }: { children: ReactNode }) {
  const [settings, categories, pages] = await Promise.all([getSettings(), getCategories(), getPages()])
  const ga4 = GA4_RE.test(settings.ga4MeasurementId) ? settings.ga4MeasurementId : ''
  const gtm = GTM_RE.test(settings.gtmContainerId) ? settings.gtmContainerId : ''
  const metaPixel = PIXEL_RE.test(settings.metaPixelId) ? settings.metaPixelId : ''
  const tiktokPixel = PIXEL_RE.test(settings.tiktokPixelId) ? settings.tiktokPixelId : ''
  const pinterestTag = PIXEL_RE.test(settings.pinterestTagId) ? settings.pinterestTagId : ''

  const organization = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: settings.storeName,
    url: absoluteUrl(settings, '/'),
    description: settings.storeDescription,
    logo: settings.logoUrl ? absoluteUrl(settings, settings.logoUrl) : undefined,
    email: settings.contactEmail || undefined,
    telephone: settings.contactPhone || undefined,
  }

  return (
    <div className="store">
      <a href="#main" className="skip-link">
        {t.skipToContent}
      </a>
      <JsonLd data={organization} />
      {settings.announcementEnabled && settings.announcementText && (
        <div className="announcement" role="region" aria-label={t.announcementLabel}>
          {settings.announcementLink ? (
            <a href={settings.announcementLink}>{settings.announcementText}</a>
          ) : (
            <span>{settings.announcementText}</span>
          )}
        </div>
      )}
      <SiteHeader settings={settings} categories={categories} />
      <main id="main">{children}</main>
      <SiteFooter settings={settings} categories={categories} pages={pages} />

      {ga4 && (
        <>
          <Script src={`https://www.googletagmanager.com/gtag/js?id=${ga4}`} strategy="afterInteractive" />
          <Script id="ga4" strategy="afterInteractive">
            {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${ga4}');`}
          </Script>
        </>
      )}
      {gtm && (
        <Script id="gtm" strategy="afterInteractive">
          {`(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${gtm}');`}
        </Script>
      )}
      {/* 第三方像素：只有填了 ID 才注入，留空不加载任何脚本 */}
      {metaPixel && (
        <Script id="meta-pixel" strategy="afterInteractive">
          {`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${metaPixel}');fbq('track','PageView');`}
        </Script>
      )}
      {tiktokPixel && (
        <Script id="tiktok-pixel" strategy="afterInteractive">
          {`!function(w,d,t){w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie"];ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.load=function(e,n){var i="https://analytics.tiktok.com/i18n/pixel/events.js";ttq._i=ttq._i||{};ttq._i[e]=[];ttq._i[e]._u=i;ttq._t=ttq._t||{};ttq._t[e]=+new Date;ttq._o=ttq._o||{};ttq._o[e]=n||{};var o=d.createElement("script");o.type="text/javascript";o.async=!0;o.src=i+"?sdkid="+e+"&lib="+t;var a=d.getElementsByTagName("script")[0];a.parentNode.insertBefore(o,a)};ttq.load('${tiktokPixel}');ttq.page()}(window,document,'ttq');`}
        </Script>
      )}
      {pinterestTag && (
        <Script id="pinterest-tag" strategy="afterInteractive">
          {`!function(e){if(!window.pintrk){window.pintrk=function(){window.pintrk.queue.push(Array.prototype.slice.call(arguments))};var n=window.pintrk;n.queue=[],n.version="3.0";var t=document.createElement("script");t.async=!0,t.src=e;var r=document.getElementsByTagName("script")[0];r.parentNode.insertBefore(t,r)}}("https://s.pinimg.com/ct/core.js");pintrk('load','${pinterestTag}');pintrk('page');`}
        </Script>
      )}
      {/* 真实用户性能采集：后台「SEO 与 GEO → 性能指标」里看 p75 */}
      {settings.vitalsEnabled && <VitalsReporter />}
      {/* PWA：注册 Service Worker，手机可「添加到主屏幕」当 App 用 */}
      <ServiceWorkerRegistrar />
    </div>
  )
}
