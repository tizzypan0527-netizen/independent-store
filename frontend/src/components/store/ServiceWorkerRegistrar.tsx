'use client'

import { useEffect } from 'react'

/**
 * 注册 Service Worker（只在正式构建里注册，开发时不要缓存，不然改一次页面要清一次缓存）。
 * 作用：装到手机桌面后能离线打开提示页、静态资源走缓存，第二次访问更快。
 */
export function ServiceWorkerRegistrar() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return

    const register = () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        // 注册失败不影响任何功能，静默忽略
      })
    }
    if (document.readyState === 'complete') register()
    else window.addEventListener('load', register)
    return () => window.removeEventListener('load', register)
  }, [])

  return null
}
