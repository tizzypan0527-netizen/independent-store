'use client'

import { useEffect } from 'react'

// 真实用户性能采集（Core Web Vitals）。
// 只上报路径和数值，不采集 IP、Cookie 或任何个人信息；
// 用原生 PerformanceObserver 实现，不引入第三方脚本，避免自己先把页面拖慢。

type Metric = 'LCP' | 'CLS' | 'INP' | 'FCP' | 'TTFB'

const reported = new Set<Metric>()

function send(metric: Metric, value: number) {
  if (reported.has(metric)) return
  reported.add(metric)
  const body = JSON.stringify({
    metric,
    value: Math.round(value * 1000) / 1000,
    path: window.location.pathname,
    device: window.matchMedia('(max-width: 768px)').matches ? 'mobile' : 'desktop',
  })
  // 页面卸载时 fetch 可能被取消，beacon 更可靠
  if (navigator.sendBeacon) {
    navigator.sendBeacon('/api/public/vitals', new Blob([body], { type: 'application/json' }))
    return
  }
  void fetch('/api/public/vitals', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true })
}

export default function VitalsReporter() {
  useEffect(() => {
    if (typeof window === 'undefined' || !('PerformanceObserver' in window)) return

    let cls = 0
    let clsSupported = false
    let lcp = 0
    let inp = 0
    const observers: PerformanceObserver[] = []

    const observe = (type: string, handler: (entry: PerformanceEntry) => void) => {
      try {
        const observer = new PerformanceObserver((list) => list.getEntries().forEach(handler))
        observer.observe({ type, buffered: true } as PerformanceObserverInit)
        observers.push(observer)
        return true
      } catch {
        // 浏览器不支持这个 entry 类型时直接跳过
        return false
      }
    }

    observe('largest-contentful-paint', (entry) => {
      lcp = entry.startTime
    })

    clsSupported = observe('layout-shift', (entry) => {
      const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean }
      // 用户主动操作造成的位移（点击、输入）不计入 CLS
      if (!shift.hadRecentInput) cls += shift.value
    })

    observe('event', (entry) => {
      const event = entry as PerformanceEntry & { interactionId?: number; duration: number }
      // 只有真实交互（有 interactionId）才算 INP
      if (event.interactionId && event.duration > inp) inp = event.duration
    })

    observe('paint', (entry) => {
      if (entry.name === 'first-contentful-paint') send('FCP', entry.startTime)
    })

    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
    if (navigation?.responseStart) send('TTFB', navigation.responseStart)

    const flush = () => {
      if (lcp) send('LCP', lcp)
      // CLS 为 0 也是有效结果（页面没有任何跳动），照样记录
      if (clsSupported) send('CLS', cls)
      if (inp) send('INP', inp)
      observers.forEach((observer) => observer.disconnect())
    }

    // 页面隐藏时（切换标签、关闭）把攒下的指标发出去
    const onHide = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', flush)

    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [])

  return null
}
