'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import {
  BarChart3, BadgePercent, Bot, Boxes, Database, ExternalLink, FileText, Home, LogOut, Menu, MessageSquare,
  Package, Search, Settings, ShieldCheck, ShoppingCart, Sparkles, Star, Store, Truck, Users, type LucideIcon,
} from 'lucide-react'
import { adminApi, type AdminUser } from '@/lib/admin-api'
import { AdminSearch } from './AdminSearch'
import { NAV_GROUPS } from './nav'
import { ThemeToggle } from './theme'

const ICONS: Record<string, LucideIcon> = {
  home: Home, orders: ShoppingCart, inquiries: MessageSquare, products: Package, customers: Users, discounts: BadgePercent,
  content: FileText, analytics: BarChart3, seo: Search, geo: Bot, store: Store, settings: Settings, database: Database,
  truck: Truck, reviews: Star, inventory: Boxes, users2: ShieldCheck, ai: Sparkles,
}

const UserContext = createContext<AdminUser | null>(null)
export const useAdminUser = () => useContext(UserContext)

export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()
  const [user, setUser] = useState<AdminUser | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)

  // 进入后台先确认登录状态；未登录时 adminApi 会自动跳到登录页
  useEffect(() => {
    adminApi.get<{ user: AdminUser }>('/auth/me').then((r) => setUser(r.user)).catch(() => {})
  }, [])

  useEffect(() => setMenuOpen(false), [pathname])

  const logout = async () => {
    await adminApi.post('/auth/logout').catch(() => {})
    router.replace('/admin/login')
  }

  const isActive = (href: string) => (href === '/admin' ? pathname === '/admin' : pathname === href)
  const isParent = (href: string) => href !== '/admin' && pathname.startsWith(href + '/')

  if (!user) {
    return (
      <div className="a-login" role="status">
        <p className="a-hint">正在验证登录状态…</p>
      </div>
    )
  }

  return (
    <UserContext.Provider value={user}>
      <a href="#admin-main" className="skip-link">
        跳到主要内容
      </a>
      <div className="a-shell">
        <header className="a-topbar">
          <button
            type="button"
            className="a-icon-btn a-menu-btn"
            aria-label="打开导航菜单"
            aria-expanded={menuOpen}
            aria-controls="admin-sidebar"
            onClick={() => setMenuOpen((v) => !v)}
          >
            <Menu size={18} aria-hidden="true" />
          </button>
          <Link href="/admin" className="a-logo">
            <span className="a-logo-mark" aria-hidden="true">
              管
            </span>
            后台管理
          </Link>
          <AdminSearch />
          <div className="a-topbar-actions">
            <a href="/" target="_blank" rel="noopener" className="a-btn" title="在新标签页打开店铺">
              查看店铺 <ExternalLink size={14} aria-hidden="true" />
              <span className="sr-only">（新标签页）</span>
            </a>
            <ThemeToggle />
            <span className="a-hint" style={{ padding: '0 6px' }}>
              {user.name}
            </span>
            <button type="button" className="a-icon-btn" onClick={logout} aria-label="退出登录" title="退出登录">
              <LogOut size={18} aria-hidden="true" />
            </button>
          </div>
        </header>

        <aside id="admin-sidebar" className={`a-sidebar${menuOpen ? ' is-open' : ''}`}>
          <nav aria-label="后台导航">
            {NAV_GROUPS.map((group, gi) => (
              <div key={gi} className="a-nav-group">
                {group.title && <div className="a-nav-title">{group.title}</div>}
                <ul className="a-nav">
                  {group.items.map((item) => {
                    const Icon = ICONS[item.icon] ?? FileText
                    const showChildren = item.children && (isActive(item.href) || isParent(item.href))
                    return (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          aria-current={isActive(item.href) ? 'page' : undefined}
                          className={isParent(item.href) ? 'is-parent' : undefined}
                        >
                          <Icon size={17} aria-hidden="true" />
                          {item.label}
                          {!item.ready && <span className="a-soon">规划中</span>}
                        </Link>
                        {showChildren && (
                          <ul className="a-nav a-sub">
                            {item.children!.map((c) => (
                              <li key={c.href}>
                                <Link href={c.href} aria-current={isActive(c.href) ? 'page' : undefined}>
                                  {c.label}
                                  {!c.ready && <span className="a-soon">规划中</span>}
                                </Link>
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))}
          </nav>
        </aside>

        <main id="admin-main" className="a-main">
          <div className="a-container">{children}</div>
        </main>
      </div>
    </UserContext.Provider>
  )
}
