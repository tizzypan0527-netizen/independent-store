'use client'

import { t } from '@/lib/i18n'

export default function StoreError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="wrap section">
      <div className="empty" role="alert">
        <h1>{t.error.title}</h1>
        <p className="muted" style={{ marginTop: 10 }}>
          {t.error.body}
        </p>
        <button type="button" className="btn btn-primary" onClick={reset}>
          {t.error.retry}
        </button>
      </div>
    </div>
  )
}
