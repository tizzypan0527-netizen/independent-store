import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
// 样式都按 .store / .admin 作用域隔离，统一在根布局引入
import '@/styles/base.css'
import '@/styles/store.css'
import '@/styles/store-catalog.css'
import '@/styles/store-detail.css'
import '@/styles/store-checkout.css'
import '@/styles/store-home.css'
import '@/styles/admin.css'
import '@/styles/admin-ui.css'
import '@/styles/admin-forms.css'
import '@/styles/admin-analytics.css'
import '@/styles/responsive.css'

export const metadata: Metadata = {
  title: { default: 'Store', template: '%s' },
  manifest: '/manifest.webmanifest',
  applicationName: 'Store',
  appleWebApp: { capable: true, statusBarStyle: 'black-translucent', title: 'Store' },
  icons: {
    icon: [{ url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180' }],
  },
  formatDetection: { telephone: false },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // 手机上左右滑动不缩放整页，表单聚焦时也不会突然放大
  maximumScale: 5,
  themeColor: '#05070c',
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // 前台是英文（lang="en"），后台在 .admin 容器上单独标记 lang="zh-CN"
    // 后台会在 <html> 上写入主题属性，避免水合警告
    <html lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  )
}
