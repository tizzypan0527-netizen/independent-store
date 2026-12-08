'use client'

import { useEffect, useState } from 'react'
import { Moon, Sun } from 'lucide-react'

export type AdminTheme = 'light' | 'dark'
const KEY = 'admin-theme'

/** 在页面渲染前就设置好主题，避免先白后黑的闪烁（内联在 <head> 里执行） */
export const themeBootScript = `try{var t=localStorage.getItem('${KEY}');if(t!=='light'&&t!=='dark'){t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}document.documentElement.setAttribute('data-admin-theme',t)}catch(e){}`

export function ThemeToggle() {
  const [theme, setTheme] = useState<AdminTheme>('light')

  useEffect(() => {
    setTheme(document.documentElement.getAttribute('data-admin-theme') === 'dark' ? 'dark' : 'light')
  }, [])

  const toggle = () => {
    const next: AdminTheme = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    document.documentElement.setAttribute('data-admin-theme', next)
    try {
      localStorage.setItem(KEY, next)
    } catch {
      // 忽略
    }
  }

  const label = theme === 'dark' ? '切换到浅色模式' : '切换到深色模式'
  return (
    <button type="button" className="a-icon-btn" onClick={toggle} aria-label={label} title={label}>
      {theme === 'dark' ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
    </button>
  )
}
