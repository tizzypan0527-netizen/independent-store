import type { MetadataRoute } from 'next'

/**
 * PWA 清单：让手机浏览器把网站「添加到主屏幕」后像 App 一样打开。
 * 名称跟随后台设置里的店铺名（generated at build/request time）。
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Store',
    short_name: 'Store',
    description: 'Shop online, or request a quote for wholesale and custom orders.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#05070c',
    theme_color: '#05070c',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'Shop', url: '/products' },
      { name: 'Track order', url: '/orders' },
    ],
  }
}
