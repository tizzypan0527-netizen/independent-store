import Link from 'next/link'
import { t } from '@/lib/i18n'

export function NotFoundView() {
  return (
    <div className="wrap section">
      <div className="empty">
        <h1>{t.notFound.title}</h1>
        <p className="muted" style={{ marginTop: 10 }}>
          {t.notFound.body}
        </p>
        <Link href="/" className="btn btn-primary">
          {t.notFound.home}
        </Link>
      </div>
    </div>
  )
}
