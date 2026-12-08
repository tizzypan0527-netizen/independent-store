import Link from 'next/link'
import type { Category, Page, PublicSettings } from '@/lib/types'
import { t } from '@/lib/i18n'

interface Props {
  settings: PublicSettings
  categories: Category[]
  pages: Pick<Page, 'id' | 'title' | 'slug'>[]
}

export function SiteFooter({ settings, categories, pages }: Props) {
  return (
    <footer className="site-footer">
      <div className="wrap footer-grid">
        <div>
          <h2>{settings.storeName}</h2>
          <p>{settings.storeDescription}</p>
        </div>
        <nav aria-label={t.footer.categories}>
          <h2>{t.footer.shop}</h2>
          <ul>
            <li>
              <Link href="/products">{t.nav.shopAll}</Link>
            </li>
            {categories.slice(0, 6).map((c) => (
              <li key={c.id}>
                <Link href={`/collections/${c.slug}`}>{c.name}</Link>
              </li>
            ))}
          </ul>
        </nav>
        <nav aria-label={t.footer.helpNav}>
          <h2>{t.footer.help}</h2>
          <ul>
            <li>
              <Link href="/blog">{t.nav.blog}</Link>
            </li>
            {pages.map((p) => (
              <li key={p.id}>
                <Link href={`/pages/${p.slug}`}>{p.title}</Link>
              </li>
            ))}
          </ul>
        </nav>
        {(settings.contactEmail || settings.contactPhone) && (
          <div>
            <h2>{t.footer.contact}</h2>
            <ul>
              {settings.contactEmail && (
                <li>
                  <a href={`mailto:${settings.contactEmail}`}>{settings.contactEmail}</a>
                </li>
              )}
              {settings.contactPhone && <li>{settings.contactPhone}</li>}
            </ul>
          </div>
        )}
      </div>
      <div className="wrap footer-bottom">
        © {new Date().getFullYear()} {settings.storeName}
      </div>
    </footer>
  )
}
