'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { Menu, X } from 'lucide-react'

export interface MobileNavItem {
  label: string
  href: string
}

/**
 * 手机端抽屉菜单。
 * 只负责「展开/收起」这一层交互，链接仍然是服务端渲染好的，所以不禁用 JS 也能点。
 */
export function MobileNav({ items }: { items: MobileNavItem[] }) {
  const [open, setOpen] = useState(false)
  const pathname = usePathname()
  const buttonRef = useRef<HTMLButtonElement>(null)

  // 路由变化后自动收起，避免点完链接菜单还挡着页面
  useEffect(() => setOpen(false), [pathname])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = previous
    }
  }, [open])

  // 视口变宽时收起，不然抽屉会「卡」在桌面布局上
  useEffect(() => {
    const query = window.matchMedia('(min-width: 901px)')
    const onChange = () => query.matches && setOpen(false)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="nav-toggle"
        aria-expanded={open}
        aria-controls="store-mobile-menu"
        aria-label={open ? 'Close menu' : 'Open menu'}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
      </button>

      {open && (
        <nav className="mobile-menu" id="store-mobile-menu" aria-label="Main menu">
          {items.map((item) =>
            item.href.startsWith('/') ? (
              <Link key={item.href + item.label} href={item.href} onClick={() => setOpen(false)}>
                {item.label}
              </Link>
            ) : (
              <a key={item.href + item.label} href={item.href} target="_blank" rel="noopener noreferrer">
                {item.label}
              </a>
            ),
          )}
          <div className="mobile-menu-foot">
            <Link href="/products">Shop all products</Link>
            <Link href="/orders">Track your order</Link>
          </div>
        </nav>
      )}
    </>
  )
}
