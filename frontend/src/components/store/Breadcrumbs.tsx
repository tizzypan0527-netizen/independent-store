import Link from 'next/link'
import type { PublicSettings } from '@/lib/types'
import { JsonLd, absoluteUrl } from '@/lib/seo'

export interface Crumb {
  name: string
  href: string
}

/** 面包屑导航 + BreadcrumbList 结构化数据 */
export function Breadcrumbs({ items, settings }: { items: Crumb[]; settings: PublicSettings }) {
  // 前台是英文站，面包屑也用英文（结构化数据同样会读这里）
  const all = [{ name: 'Home', href: '/' }, ...items]
  return (
    <>
      <nav aria-label="Breadcrumb" className="breadcrumbs wrap">
        <ol>
          {all.map((c, i) =>
            i === all.length - 1 ? (
              <li key={c.href} aria-current="page">
                {c.name}
              </li>
            ) : (
              <li key={c.href}>
                <Link href={c.href}>{c.name}</Link>
              </li>
            ),
          )}
        </ol>
      </nav>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: all.map((c, i) => ({
            '@type': 'ListItem',
            position: i + 1,
            name: c.name,
            item: absoluteUrl(settings, c.href),
          })),
        }}
      />
    </>
  )
}
