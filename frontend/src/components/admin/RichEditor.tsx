'use client'

import { useState } from 'react'
import { EditorContent, Node, useEditor, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Link from '@tiptap/extension-link'
import Image from '@tiptap/extension-image'
import Placeholder from '@tiptap/extension-placeholder'
import Table from '@tiptap/extension-table'
import TableRow from '@tiptap/extension-table-row'
import TableHeader from '@tiptap/extension-table-header'
import TableCell from '@tiptap/extension-table-cell'
import {
  Bold, Code2, Heading2, Heading3, Heading4, Image as ImageIcon, Italic, Link as LinkIcon, List, ListOrdered,
  Minus, Quote, Redo2, Sparkles, Strikethrough, Table as TableIcon, Undo2, Unlink, Video, Youtube,
} from 'lucide-react'
import { videoEmbed } from '@/lib/seo'
import { adminApi } from '@/lib/admin-api'
import { MediaPicker } from './MediaPicker'

const IFRAME_ALLOW = 'accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen'

// 视频块：YouTube/Vimeo 输出 iframe，本地视频输出 <video>（后端白名单允许这两种）
const VideoEmbed = Node.create({
  name: 'videoEmbed',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return { src: { default: null }, kind: { default: 'iframe' }, title: { default: '' } }
  },
  parseHTML() {
    return [
      {
        tag: 'iframe[src]',
        getAttrs: (el) => ({ src: (el as HTMLElement).getAttribute('src'), kind: 'iframe', title: (el as HTMLElement).getAttribute('title') ?? '' }),
      },
      { tag: 'video[src]', getAttrs: (el) => ({ src: (el as HTMLElement).getAttribute('src'), kind: 'video' }) },
    ]
  },
  renderHTML({ node }) {
    const { src, kind, title } = node.attrs as { src: string; kind: string; title: string }
    if (kind === 'video') return ['video', { src, controls: 'controls', preload: 'metadata', class: 'video-embed' }]
    return ['iframe', { src, title: title || '视频', class: 'video-embed', allow: IFRAME_ALLOW, allowfullscreen: 'true', loading: 'lazy' }]
  },
})

const SAFE_LINK = /^(https?:\/\/|mailto:|tel:|\/)/i

interface Props {
  value: string
  onChange: (html: string) => void
  label: string
  placeholder?: string
}

export function RichEditor({ value, onChange, label, placeholder }: Props) {
  const [source, setSource] = useState(false)
  const [html, setHtml] = useState('')
  const [picker, setPicker] = useState<'image' | 'video' | null>(null)

  const editor = useEditor({
    immediatelyRender: false, // Next.js 服务端渲染时不直接渲染编辑器，避免水合不一致
    extensions: [      // H1 留给页面标题，正文只用 H2～H4
      StarterKit.configure({ heading: { levels: [2, 3, 4] } }),
      Link.configure({ openOnClick: false, autolink: true, HTMLAttributes: { rel: 'noopener noreferrer', target: null } }),
      Image.configure({ HTMLAttributes: { loading: 'lazy' } }),
      Placeholder.configure({ placeholder: placeholder ?? '开始写内容…' }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      VideoEmbed,
    ],
    content: value,
    editorProps: {
      attributes: { class: 'a-prose', 'aria-label': label, role: 'textbox', 'aria-multiline': 'true' },
    },
    onUpdate: ({ editor }) => onChange(editor.isEmpty ? '' : editor.getHTML()),
  })

  if (!editor) return <div className="a-editor"><p className="a-hint" style={{ padding: 12 }}>编辑器加载中…</p></div>

  /** 让 AI 改写选中段落（没选就是全文），失败不破坏现有内容 */
  const aiRewrite = async (mode: 'polish' | 'expand' | 'shorten' | 'translate_en' | 'custom') => {
    const { from, to, empty } = editor.state.selection
    const target = empty ? editor.getHTML() : editor.state.doc.textBetween(from, to, '\n\n')
    if (!target.trim()) return window.alert('先选中一段文字，或者先把内容写出来')

    let instruction = ''
    if (mode === 'custom') {
      const input = window.prompt('想让 AI 怎么改？例如：写得更像给美国中产家庭看的，强调耐用')
      if (!input) return
      instruction = input
    }
    const label = mode === 'polish' ? '润色' : mode === 'expand' ? '扩写' : mode === 'shorten' ? '精简' : mode === 'translate_en' ? '翻译成英文' : '改写'
    const button = window.confirm(`用 AI ${empty ? '改写全文' : '改写选中的这段文字'}？`) // 先确认再调用，避免误点花钱
    if (!button) return

    editor.view.dom.setAttribute('data-ai-busy', '1')
    try {
      const result = await adminApi.post<{ html: string }>('/ai/rewrite', { html: target, mode, instruction })
      if (!result.html) return
      if (empty) {
        editor.commands.setContent(result.html, true)
        onChange(result.html)
      } else {
        editor.chain().focus().insertContentAt({ from, to }, result.html).run()
      }
    } catch (error) {
      window.alert(`AI ${label}失败：${error instanceof Error ? error.message : '未知错误'}`)
    } finally {
      editor.view.dom.removeAttribute('data-ai-busy')
    }
  }

  const toggleSource = () => {
    if (source) editor.commands.setContent(html, true)
    else setHtml(editor.getHTML())
    setSource(!source)
  }

  return (
    <div className="a-editor">
      <Toolbar editor={editor} source={source} onToggleSource={toggleSource} onPick={setPicker} onAi={aiRewrite} />
      {source ? (
        <>
          <label className="sr-only" htmlFor="html-source">{label}（HTML 源码）</label>
          <textarea id="html-source" className="a-source" value={html} spellCheck={false}
            onChange={(e) => { setHtml(e.target.value); onChange(e.target.value) }} />
          <p className="a-hint" style={{ padding: '6px 12px' }}>保存时会自动去掉不安全的标签（如 script、非 YouTube/Vimeo 的 iframe）。</p>
        </>
      ) : (
        <EditorContent editor={editor} />
      )}
      <MediaPicker
        open={picker !== null}
        kind={picker ?? 'image'}
        multiple={picker === 'image'}
        onClose={() => setPicker(null)}
        onSelect={(items) => {
          const chain = editor.chain().focus()
          for (const m of items) {
            if (m.kind === 'image') chain.setImage({ src: m.url, alt: m.alt, title: m.title || undefined })
            else chain.insertContent({ type: 'videoEmbed', attrs: { src: m.url, kind: 'video', title: m.title } })
          }
          chain.run()
        }}
      />
    </div>
  )
}

function Toolbar({ editor, source, onToggleSource, onPick, onAi }: {
  editor: Editor
  source: boolean
  onToggleSource: () => void
  onPick: (kind: 'image' | 'video') => void
  onAi: (mode: 'polish' | 'expand' | 'shorten' | 'translate_en' | 'custom') => void
}) {
  const c = () => editor.chain().focus()

  const setLink = () => {
    const prev = (editor.getAttributes('link').href as string | undefined) ?? 'https://'
    const url = window.prompt('链接地址（https://… 或站内路径 /products/…）', prev)
    if (url === null) return
    if (url.trim() === '') return c().unsetLink().run()
    if (!SAFE_LINK.test(url.trim())) return window.alert('只支持 http(s)、mailto、tel 或以 / 开头的站内链接')
    c().extendMarkRange('link').setLink({ href: url.trim() }).run()
  }

  const embedVideo = () => {
    const url = window.prompt('粘贴 YouTube 或 Vimeo 视频链接')
    if (!url) return
    const type = /youtu\.?be/i.test(url) ? 'youtube' : /vimeo\.com/i.test(url) ? 'vimeo' : null
    const embed = type && videoEmbed({ type, url: url.trim(), title: '' })
    if (!embed) return window.alert('没能识别这个链接，请粘贴 YouTube 或 Vimeo 的视频页面地址')
    const title = window.prompt('视频标题（用于无障碍和 SEO，可留空）') ?? ''
    c().insertContent({ type: 'videoEmbed', attrs: { src: embed.src, kind: 'iframe', title } }).run()
  }

  const editAlt = () => {
    const alt = window.prompt('图片 Alt 文本（描述图片内容）', (editor.getAttributes('image').alt as string) ?? '')
    if (alt !== null) c().updateAttributes('image', { alt }).run()
  }

  const inTable = editor.isActive('table')
  const off = source

  return (
    <div className="a-toolbar" role="toolbar" aria-label="编辑工具">
      <T label="二级标题" on={editor.isActive('heading', { level: 2 })} off={off} run={() => c().toggleHeading({ level: 2 }).run()}><Heading2 size={16} /></T>
      <T label="三级标题" on={editor.isActive('heading', { level: 3 })} off={off} run={() => c().toggleHeading({ level: 3 }).run()}><Heading3 size={16} /></T>
      <T label="四级标题" on={editor.isActive('heading', { level: 4 })} off={off} run={() => c().toggleHeading({ level: 4 }).run()}><Heading4 size={16} /></T>
      <span className="a-tool-sep" />
      <T label="加粗" on={editor.isActive('bold')} off={off} run={() => c().toggleBold().run()}><Bold size={16} /></T>
      <T label="斜体" on={editor.isActive('italic')} off={off} run={() => c().toggleItalic().run()}><Italic size={16} /></T>
      <T label="删除线" on={editor.isActive('strike')} off={off} run={() => c().toggleStrike().run()}><Strikethrough size={16} /></T>
      <T label="插入或编辑链接" on={editor.isActive('link')} off={off} run={setLink}><LinkIcon size={16} /></T>
      <T label="移除链接" off={off || !editor.isActive('link')} run={() => c().unsetLink().run()}><Unlink size={16} /></T>
      <span className="a-tool-sep" />
      <T label="无序列表" on={editor.isActive('bulletList')} off={off} run={() => c().toggleBulletList().run()}><List size={16} /></T>
      <T label="有序列表" on={editor.isActive('orderedList')} off={off} run={() => c().toggleOrderedList().run()}><ListOrdered size={16} /></T>
      <T label="引用" on={editor.isActive('blockquote')} off={off} run={() => c().toggleBlockquote().run()}><Quote size={16} /></T>
      <T label="分隔线" off={off} run={() => c().setHorizontalRule().run()}><Minus size={16} /></T>
      <span className="a-tool-sep" />
      <T label="插入图片（媒体库）" off={off} run={() => onPick('image')}><ImageIcon size={16} /></T>
      {editor.isActive('image') && <button type="button" className="a-tool a-tool-text" onClick={editAlt}>编辑 Alt</button>}
      <T label="嵌入 YouTube / Vimeo 视频" off={off} run={embedVideo}><Youtube size={16} /></T>
      <T label="插入本地视频（媒体库）" off={off} run={() => onPick('video')}><Video size={16} /></T>
      <T label="插入表格" off={off || inTable} run={() => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}><TableIcon size={16} /></T>
      {inTable && !off && (
        <>
          <button type="button" className="a-tool a-tool-text" onClick={() => c().addRowAfter().run()}>+行</button>
          <button type="button" className="a-tool a-tool-text" onClick={() => c().addColumnAfter().run()}>+列</button>
          <button type="button" className="a-tool a-tool-text" onClick={() => c().deleteRow().run()}>删行</button>
          <button type="button" className="a-tool a-tool-text" onClick={() => c().deleteColumn().run()}>删列</button>
          <button type="button" className="a-tool a-tool-text" onClick={() => c().deleteTable().run()}>删表格</button>
        </>
      )}
      <span className="a-tool-sep" />
      {/* AI 改写：对选中段落生效，没选就是全文 */}
      <button type="button" className="a-tool a-tool-text a-tool-ai" disabled={off}
        title="用 AI 改写选中段落（没选就是全文）" onMouseDown={(e) => e.preventDefault()}
        onClick={() => onAi('polish')}>
        <Sparkles size={15} aria-hidden="true" /> AI 润色
      </button>
      <button type="button" className="a-tool a-tool-text" disabled={off} onMouseDown={(e) => e.preventDefault()} onClick={() => onAi('expand')}>扩写</button>
      <button type="button" className="a-tool a-tool-text" disabled={off} onMouseDown={(e) => e.preventDefault()} onClick={() => onAi('shorten')}>精简</button>
      <button type="button" className="a-tool a-tool-text" disabled={off} onMouseDown={(e) => e.preventDefault()} onClick={() => onAi('translate_en')}>译成英文</button>
      <button type="button" className="a-tool a-tool-text" disabled={off} onMouseDown={(e) => e.preventDefault()} onClick={() => onAi('custom')}>自定义…</button>
      <span className="a-tool-sep" />
      <T label="撤销" off={off || !editor.can().undo()} run={() => c().undo().run()}><Undo2 size={16} /></T>
      <T label="重做" off={off || !editor.can().redo()} run={() => c().redo().run()}><Redo2 size={16} /></T>
      <T label={source ? '返回可视化编辑' : '编辑 HTML 源码'} on={source} run={onToggleSource}><Code2 size={16} /></T>
    </div>
  )
}

/** 工具栏按钮；on 传了布尔值时是切换按钮（带 aria-pressed） */
function T({ label, on, off, run, children }: { label: string; on?: boolean; off?: boolean; run: () => unknown; children: React.ReactNode }) {
  return (
    <button type="button" className="a-tool" aria-label={label} title={label} aria-pressed={on} disabled={off}
      // 防止点击按钮时编辑器失去选区
      onMouseDown={(e) => e.preventDefault()} onClick={() => run()}>
      <span aria-hidden="true" style={{ display: 'contents' }}>{children}</span>
    </button>
  )
}
