import Link from 'next/link'
import type { Category, PublicSettings } from '@/lib/types'
import { t } from '@/lib/i18n'
import { CartLink } from './CartLink'
import { MobileNav } from './MobileNav'

interface MenuItem {
  label: string
  href: string
}

/** 读取后台「在线商店 → 导航菜单」；格式不对或为空时返回 null，使用默认菜单 */
function customMenu(raw: string): MenuItem[] | null {
  if (!raw.trim()) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return null
    const items = parsed
      .filter((m): m is MenuItem => typeof m?.label === 'string' && typeof m?.href === 'string')
      // 只允许站内路径或 http(s) 链接
      .filter((m) => m.label.trim() && (/^\/(?!\/)/.test(m.href) || /^https?:\/\//i.test(m.href)))
      .slice(0, 12)
    return items.length ? items : null
  } catch {
    return null
  }
}

export function SiteHeader({ settings, categories }: { settings: PublicSettings; categories: Category[] }) {
  const custom = customMenu(settings.navMenu ?? '')
  // 默认菜单：全部商品 + 前 5 个一级分类 + 博客 + 关于
  const menu: MenuItem[] = custom ?? [
    { label: t.nav.shopAll, href: '/products' },
    ...categories.filter((c) => !c.parentId).slice(0, 5).map((c) => ({ label: c.name, href: `/collections/${c.slug}` })),
    { label: t.nav.blog, href: '/blog' },
    { label: t.nav.about, href: '/pages/about' },
  ]
  return (
    <header className="site-header">
      <div className="wrap">
        <Link href="/" className="brand" aria-label={t.nav.storeHome(settings.storeName)}>
          {settings.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={settings.logoUrl} alt={settings.storeName} />
          ) : (
            <span className="brand-mark" aria-hidden="true">
              {settings.storeName.slice(0, 1)}
            </span>
          )}
          <span>{settings.storeName}</span>
        </Link>
        <nav className="nav" aria-label={t.nav.main}>
          {menu.map((m) =>
            m.href.startsWith('/') ? (
              <Link key={m.href + m.label} href={m.href}>{m.label}</Link>
            ) : (
              <a key={m.href + m.label} href={m.href} target="_blank" rel="noopener noreferrer">
                {m.label}<span className="sr-only"> {t.newTab}</span>
              </a>
            ),
          )}
        </nav>
        <MobileNav items={menu} />
        <CartLink />
      </div>
    </header>
  )
}
