import type { Faq, VideoItem } from '@/lib/types'
import { JsonLd, videoEmbed } from '@/lib/seo'
import { t } from '@/lib/i18n'

/** 要点摘要（GEO：方便 AI 提取关键事实） */
export function KeyPoints({ points }: { points: string[] }) {
  if (!points.length) return null
  return (
    <section className="key-points" aria-labelledby="key-points-title">
      <h2 id="key-points-title">{t.content.keyPoints}</h2>
      <ul>
        {points.map((p, i) => (
          <li key={i}>{p}</li>
        ))}
      </ul>
    </section>
  )
}

/** 常见问题 + FAQPage 结构化数据 */
export function FaqSection({ faq }: { faq: Faq[] }) {
  if (!faq.length) return null
  return (
    <section className="detail-section" aria-labelledby="faq-title">
      <h2 id="faq-title">{t.content.faq}</h2>
      <div className="faq">
        {faq.map((item, i) => (
          <details key={i}>
            <summary>{item.question}</summary>
            <div className="answer">{item.answer}</div>
          </details>
        ))}
      </div>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: faq.map((item) => ({
            '@type': 'Question',
            name: item.question,
            acceptedAnswer: { '@type': 'Answer', text: item.answer },
          })),
        }}
      />
    </section>
  )
}

/** 富文本正文：后端保存时已做白名单清洗 */
export function Prose({ html }: { html: string }) {
  if (!html.trim()) return null
  return <div className="prose" dangerouslySetInnerHTML={{ __html: html }} />
}

export function VideoList({ videos }: { videos: VideoItem[] }) {
  const embeds = videos.map((v) => ({ v, e: videoEmbed(v) })).filter((x) => x.e)
  if (!embeds.length) return null
  return (
    <section className="detail-section" aria-labelledby="video-title">
      <h2 id="video-title">{t.content.videos}</h2>
      <div className="video-grid">
        {embeds.map(({ v, e }, i) => (
          <div key={i} className="video-frame">
            {e!.kind === 'iframe' ? (
              <iframe
                src={e!.src}
                title={v.title || t.content.video(i + 1)}
                loading="lazy"
                allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                allowFullScreen
              />
            ) : (
              <video src={e!.src} controls preload="metadata" aria-label={v.title || t.content.video(i + 1)} />
            )}
          </div>
        ))}
      </div>
    </section>
  )
}
