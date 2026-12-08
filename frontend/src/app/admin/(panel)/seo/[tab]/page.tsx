import { redirect } from 'next/navigation'
import SeoPanel, { type SeoTab } from '@/components/admin/SeoPanel'

const TABS: SeoTab[] = [
  'health', 'audit', 'content', 'keywords', 'visibility', 'bots', 'vitals', 'search-data', 'feed',
  'history', 'alerts', 'redirects', 'robots', 'crawlers', 'llms', 'indexnow', 'assistant',
]

export default async function SeoSectionPage({ params }: { params: Promise<{ tab: string }> }) {
  const { tab } = await params
  if (!TABS.includes(tab as SeoTab)) redirect('/admin/seo')
  return <SeoPanel initialTab={tab as SeoTab} />
}
