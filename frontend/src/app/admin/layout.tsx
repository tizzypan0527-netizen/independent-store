import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { themeBootScript } from '@/components/admin/theme'

// 后台不允许被搜索引擎和 AI 收录
export const metadata: Metadata = {
  title: { default: '后台管理', template: '%s · 后台管理' },
  robots: { index: false, follow: false, nocache: true },
}

export default function AdminRootLayout({ children }: { children: ReactNode }) {
  return (
    <div className="admin" lang="zh-CN">
      <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
      {children}
    </div>
  )
}
