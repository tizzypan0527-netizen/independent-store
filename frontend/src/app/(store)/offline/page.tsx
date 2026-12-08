import type { Metadata } from 'next'
import Link from 'next/link'

export const metadata: Metadata = { title: 'You are offline', robots: { index: false, follow: false } }

/**
 * 断网提示页：Service Worker 在离线时返回它。
 * 只放一个明确的行动指引，不假装页面还在线。
 */
export default function OfflinePage() {
  return (
    <div className="wrap">
      <div className="empty" style={{ padding: '80px 0', textAlign: 'center' }}>
        <h1 style={{ fontSize: 24 }}>You are offline</h1>
        <p className="note" style={{ marginTop: 10 }}>
          We cannot reach the store right now. Check your connection and try again — items already in your cart are still there.
        </p>
        <p style={{ marginTop: 22 }}>
          <Link className="btn btn-primary" href="/">Try again</Link>
        </p>
      </div>
    </div>
  )
}
