'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'

/**
 * 从 Stripe 成功页回来时兜底查一次付款状态。
 * Stripe 的 webhook 有时会晚几十秒；主动问一次，页面就不会一直显示「待付款」。
 * 只是刷新状态，不改变金额，失败也不打扰用户。
 */
export function PaymentSync({ sessionId, enabled }: { sessionId?: string; enabled: boolean }) {
  const router = useRouter()
  const [tries, setTries] = useState(0)

  useEffect(() => {
    if (!sessionId || !enabled) return
    let cancelled = false
    const timer = setTimeout(() => {
      fetch('/api/public/payments/stripe/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId }),
      })
        .then(() => {
          if (cancelled) return
          router.refresh()
          // 第一次查不到（webhook 还没到）就再等几秒重试一次
          if (tries < 2) setTimeout(() => setTries((value) => value + 1), 4000)
        })
        .catch(() => {})
    }, 800)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [sessionId, enabled, router, tries])

  return null
}
