import type { Metadata } from 'next'
import { NotFoundView } from '@/components/store/NotFoundView'
import { t } from '@/lib/i18n'

export const metadata: Metadata = { title: t.notFound.title, robots: { index: false } }

// 完全没有匹配到路由时显示（不带前台页头）
export default function RootNotFound() {
  return (
    <div className="store">
      <main id="main">
        <NotFoundView />
      </main>
    </div>
  )
}
