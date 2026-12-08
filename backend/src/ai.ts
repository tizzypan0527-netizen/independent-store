import { getSettings } from './settings'
import { HttpError } from './http'

// AI 助手：调用兼容 OpenAI 格式的接口（DeepSeek、OpenAI、通义千问等）
// Key 只存在本地数据库，请求直接从这台服务器发出

export interface ChatMessage {
  role: 'system' | 'user'
  content: string
}

export async function aiChat(messages: ChatMessage[], options: { json?: boolean; maxTokens?: number; temperature?: number } = {}) {
  const s = getSettings()
  if (!s.aiEnabled) throw new HttpError(400, '请先在「SEO 与 GEO → AI 助手」里启用 AI')
  if (!s.aiApiKey) throw new HttpError(400, '请先填写 AI 接口的 API Key')

  const base = (s.aiBaseUrl || 'https://api.deepseek.com').replace(/\/+$/, '')
  const url = /\/v\d+$/.test(base) ? `${base}/chat/completions` : `${base}/v1/chat/completions`
  const body: Record<string, unknown> = {
    model: s.aiModel || 'deepseek-chat',
    messages,
    temperature: options.temperature ?? 0.4,
    max_tokens: options.maxTokens ?? 2000,
    stream: false,
  }
  // 不强制 JSON 模式：一些网关/模型不支持 response_format，会直接返回空内容。
  // 提示词里已经要求只输出 JSON，解析时再兜底剥掉 ``` 包裹。

  let res: Response
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${s.aiApiKey}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    })
  } catch (error) {
    throw new HttpError(502, `连不上 AI 接口：${error instanceof Error ? error.message : '网络错误'}`)
  }

  const text = await res.text()
  if (!res.ok) throw new HttpError(502, `AI 接口返回 ${res.status}：${text.slice(0, 300)}`)

  const parsed = parseResponse(text)
  if (parsed.content) return parsed.content

  throw new HttpError(502, parsed.detail)
}

interface Parsed {
  content: string
  detail: string
}

/** 兼容：普通 JSON、SSE 流、推理模型（内容在 reasoning_content）、以及个别网关的包装格式 */
function parseResponse(text: string): Parsed {
  const trimmed = text.trim()
  if (!trimmed) return { content: '', detail: 'AI 接口返回了空响应，请检查接口地址和模型名' }

  // 有些网关即使 stream:false 也返回 SSE
  if (/^data:/m.test(trimmed)) {
    const chunks: string[] = []
    for (const line of trimmed.split('\n')) {
      const value = line.replace(/^data:\s*/, '').trim()
      if (!value || value === '[DONE]') continue
      try {
        const piece = pickContent(JSON.parse(value))
        if (piece) chunks.push(piece)
      } catch {
        // 忽略解析不了的行
      }
    }
    if (chunks.length) return { content: chunks.join(''), detail: '' }
    return { content: '', detail: 'AI 返回的是流式数据但没有可用内容，换个模型或关闭流式输出' }
  }

  let data: unknown
  try {
    data = JSON.parse(trimmed)
  } catch {
    return { content: '', detail: `AI 接口返回的不是 JSON（${trimmed.slice(0, 120)}）` }
  }
  const content = pickContent(data)
  if (content) return { content, detail: '' }

  // 把 finish_reason 之类的原因带出来，方便判断是长度不够还是模型不兼容
  const obj = data as Record<string, unknown>
  const choices = Array.isArray(obj.choices) ? (obj.choices as Record<string, unknown>[]) : []
  const first = choices[0] as Record<string, unknown> | undefined
  const message = first?.message as Record<string, unknown> | undefined
  const reason = String(first?.finish_reason ?? message?.finish_reason ?? '')
  const hints: string[] = []
  if (reason === 'length') hints.push('输出被长度限制截断了，可以把模型换成非推理模型，或减少一次优化的数量')
  if (message && 'reasoning_content' in message) hints.push('这是推理模型，答案可能在 reasoning 里')
  if (obj.error) hints.push(`接口报错：${JSON.stringify(obj.error).slice(0, 160)}`)
  const detail = `AI 没有返回内容${hints.length ? `（${hints.join('；')}）` : ''}。原始响应：${trimmed.slice(0, 200)}`
  return { content: '', detail }
}

function pickContent(raw: unknown): string {
  if (typeof raw === 'string') return raw
  if (!raw || typeof raw !== 'object') return ''
  const obj = raw as Record<string, unknown>

  // OpenAI 标准：choices[0].message.content（可能是字符串或分段数组）
  const choices = Array.isArray(obj.choices) ? obj.choices : []
  const first = choices[0] as Record<string, unknown> | undefined
  const message = first?.message as Record<string, unknown> | undefined
  const direct = textOf(message?.content) || textOf((first as Record<string, unknown> | undefined)?.text)
  if (direct) return direct

  // 流式 delta
  const delta = textOf((first as Record<string, unknown> | undefined)?.delta && ((first as Record<string, unknown>).delta as Record<string, unknown>)?.content)
  if (delta) return delta

  // 少数网关把结果放在这些字段里
  for (const key of ['output_text', 'text', 'content', 'response', 'answer', 'result']) {
    const value = textOf(obj[key])
    if (value) return value
  }
  const data = obj.data as Record<string, unknown> | undefined
  if (data) {
    const nested = textOf(data.content) || textOf(data.text) || textOf(data.answer)
    if (nested) return nested
  }
  return ''
}

/** content 可能是字符串，也可能是 [{type:'text',text:'...'}] 分段 */
function textOf(value: unknown): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) {
    return value
      .map((part) => {
        if (typeof part === 'string') return part
        if (part && typeof part === 'object') {
          const p = part as Record<string, unknown>
          if (typeof p.text === 'string') return p.text
          if (typeof p.content === 'string') return p.content
        }
        return ''
      })
      .join('')
  }
  if (value && typeof value === 'object') {
    const v = value as Record<string, unknown>
    if (typeof v.text === 'string') return v.text
  }
  return ''
}

/** 解析 AI 返回的 JSON（模型偶尔会包一层 ```json） */
export function parseAiJson<T>(raw: string): T {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim()
  try {
    return JSON.parse(cleaned) as T
  } catch {
    const start = cleaned.indexOf('{')
    const end = cleaned.lastIndexOf('}')
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as T
      } catch {
        // 继续走下面的报错
      }
    }
    throw new HttpError(502, 'AI 返回的内容不是合法 JSON，请重试或换一个模型')
  }
}
