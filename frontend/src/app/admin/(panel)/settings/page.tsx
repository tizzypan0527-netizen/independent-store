'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { adminApi } from '@/lib/admin-api'
import type { Settings } from '@/lib/types'

type Field = {
  key: keyof Settings
  label: string
  hint?: string
  multiline?: boolean
  max?: number
  /** 密码类字段用 password，避免密钥明文显示在屏幕上 */
  type?: 'text' | 'password'
  /** 布尔开关渲染成勾选框 */
  bool?: boolean
  /** 有值时渲染成下拉框 */
  options?: { value: string; label: string }[]
}

/** 分组里的按钮（目前只有支付网关的「测试连接」） */
type GroupAction = { label: string; gateway: 'stripe' | 'paypal' }

// 设置分组：字段 key 与后端 DEFAULT_SETTINGS 一致
const GROUPS: { title: string; fields: Field[]; actions?: GroupAction[] }[] = [
  {
    title: '店铺信息',
    fields: [
      { key: 'storeName', label: '店铺名称' },
      { key: 'storeTagline', label: '一句话标语' },
      { key: 'storeDescription', label: '店铺简介', multiline: true, hint: '用于页脚、结构化数据，以及没填 Meta 描述时的默认描述' },
      { key: 'logoUrl', label: 'Logo 地址', hint: '可在媒体库上传后点「复制链接」粘贴到这里' },
      { key: 'contactEmail', label: '联系邮箱' },
      { key: 'contactPhone', label: '联系电话' },
      { key: 'currency', label: '货币代码', hint: '例如 USD、CNY、EUR' },
      { key: 'siteUrl', label: '网站正式域名', hint: '例如 https://www.example.com，用于 canonical、sitemap 和结构化数据' },
    ],
  },
  // 首页装修和导航菜单已移到「在线商店」页面
  {
    title: '全站默认 TKD',
    fields: [
      { key: 'defaultMetaTitle', label: '首页 Title', max: 60, hint: '建议 60 字符以内；不填则用「店铺名 - 标语」' },
      { key: 'defaultMetaDescription', label: '默认 Description', multiline: true, max: 160, hint: '建议 120～160 字符' },
      { key: 'defaultMetaKeywords', label: '默认 Keywords', hint: '用英文逗号分隔' },
    ],
  },
  {
    title: 'Google 服务',
    fields: [
      { key: 'gscVerification', label: 'Search Console 验证码', hint: '在 GSC 选「HTML 标记」验证，只填 content="…" 引号里的那串字符' },
      { key: 'ga4MeasurementId', label: 'GA4 衡量 ID', hint: '格式 G-XXXXXXXXXX，填写后前台自动加载统计代码' },
      { key: 'gtmContainerId', label: 'GTM 容器 ID', hint: '格式 GTM-XXXXXXX（可选）。GA4 和 GTM 二选一即可，避免重复统计' },
    ],
  },
  {
    title: '结账与运费',
    fields: [
      { key: 'shippingFlatRate', label: '统一运费', hint: '所有订单按这个金额收运费；填 0 表示免运费' },
      { key: 'freeShippingOver', label: '满多少免运费', hint: '留空表示不免；例如填 99 表示订单满 99 免运费' },
      { key: 'bankTransferNote', label: '银行转账说明', multiline: true, hint: '显示在结账成功页和确认邮件里，告诉顾客怎么付款' },
      { key: 'bankDetails', label: '银行账户信息', multiline: true, hint: '收款银行、账号、SWIFT 等，会跟在转账说明后面发给顾客' },
      { key: 'orderNotifyEmail', label: '新订单通知邮箱', hint: '有新订单时提醒谁；留空则用「告警与周报」里配的收件邮箱' },
    ],
  },
  {
    title: '在线支付',
    fields: [
      {
        key: 'paymentStripe', bool: true, label: '启用信用卡支付（Stripe）',
        hint: '开启并填好密钥后，结账页才会出现「信用卡」选项；顾客付完款由 Stripe 回调自动把订单标为已付款',
      },
      { key: 'stripeSecretKey', type: 'password', label: 'Stripe Secret Key', hint: '以 sk_ 开头。只存在你自己的数据库里，不会发到前台' },
      { key: 'stripePublishableKey', label: 'Stripe Publishable Key（可选）', hint: '以 pk_ 开头；当前流程用不到，留作以后接入自定义支付页' },
      {
        key: 'stripeWebhookSecret', type: 'password', label: 'Stripe Webhook 签名密钥',
        hint: '以 whsec_ 开头。回调地址填 https://你的域名/api/public/payments/stripe/webhook，事件勾选 checkout.session.completed',
      },
      { key: 'paymentPaypal', bool: true, label: '启用 PayPal', hint: '开启并填好 Client ID / Secret 后，结账页才会出现 PayPal 选项' },
      { key: 'paypalClientId', label: 'PayPal Client ID' },
      { key: 'paypalClientSecret', type: 'password', label: 'PayPal Secret' },
      {
        key: 'paypalMode', label: 'PayPal 环境',
        options: [{ value: 'sandbox', label: '沙箱（测试用，不真扣钱）' }, { value: 'live', label: '正式环境（真收钱）' }],
        hint: '先用沙箱跑一遍完整下单，确认没问题再切到正式环境',
      },
    ],
    actions: [{ label: '测试 Stripe 密钥', gateway: 'stripe' }, { label: '测试 PayPal 密钥', gateway: 'paypal' }],
  },
  {
    title: '询盘表单',
    fields: [
      { key: 'inquiryTitle', label: '表单标题', max: 60 },
      { key: 'inquiryIntro', label: '表单说明', multiline: true, max: 300, hint: '告诉客户你多久回复、支持批发 / 定制 / OEM 等' },
      { key: 'inquirySuccess', label: '提交成功提示', max: 200 },
      { key: 'inquiryWhatsapp', label: 'WhatsApp 号码（可选）', hint: '带国家区号，例如 8613800138000。填写后表单旁显示「WhatsApp 咨询」按钮' },
      { key: 'inquiryNotifyEmail', label: '询盘通知邮箱', hint: '有人提交询盘时发到这里；留空则依次用新订单通知邮箱、告警邮箱、联系邮箱' },
    ],
  },
  {
    title: 'AI 助手',
    fields: [
      { key: 'aiEnabled', bool: true, label: '启用 AI（写内容、修 SEO 问题都要它）' },
      { key: 'aiBaseUrl', label: '接口地址', hint: '默认 https://api.deepseek.com；任何兼容 OpenAI 的接口都行（OpenAI、通义、Kimi、自建网关）' },
      { key: 'aiModel', label: '模型名', hint: 'DeepSeek 填 deepseek-chat；OpenAI 填 gpt-4o-mini 之类' },
      { key: 'aiApiKey', type: 'password', label: 'API Key', hint: '只存在你自己的数据库里，不会发到前台' },
      {
        key: 'aiTone', label: '品牌语气', multiline: true, max: 300,
        hint: '会拼进每次写作的提示词。例如：Friendly, specific, no hype. Write for US homeowners, short sentences.',
      },
    ],
  },
  {
    title: '商品评价',
    fields: [      { key: 'reviewEnabled', bool: true, label: '在前台显示评价与评分表单', hint: '关掉后详情页不显示评价区块，也不输出 AggregateRating' },
      { key: 'reviewAutoApprove', bool: true, label: '新评价自动通过', hint: '不勾选则先进「评价 → 待审核」，通过后才显示（推荐）' },
    ],
  },
  {
    title: '促销通栏',
    fields: [
      { key: 'announcementEnabled', bool: true, label: '在页面最顶部显示一条通栏' },
      { key: 'announcementText', label: '通栏文字', max: 200, hint: '例如 Free shipping on orders over $99' },
      { key: 'announcementLink', label: '点击跳转链接（可选）', hint: '例如 /collections/light-bulbs 或完整网址' },
    ],
  },
  {
    title: '营销像素',
    fields: [
      { key: 'metaPixelId', label: 'Meta（Facebook / Instagram）Pixel ID', hint: '填了才注入脚本；留空不加载任何第三方代码' },
      { key: 'tiktokPixelId', label: 'TikTok Pixel ID' },
      { key: 'pinterestTagId', label: 'Pinterest Tag ID' },
    ],
  },
  {
    title: '未付款订单提醒',
    fields: [
      { key: 'unpaidReminderEnabled', bool: true, label: '自动给未付款的顾客发提醒邮件', hint: '需要先在上面配好 Resend API Key 和发件人' },
      { key: 'unpaidReminderHours', label: '下单后多少小时提醒', hint: '默认 24。每笔订单只提醒一次，不会反复骚扰' },
    ],
  },
]

export default function SettingsPage() {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState<null | 'stripe' | 'paypal'>(null)
  const [testMsg, setTestMsg] = useState('')

  useEffect(() => {
    adminApi.get<Settings>('/settings').then(setSettings).catch((e: Error) => setError(e.message))
  }, [])

  const set = (key: keyof Settings, value: string | boolean) =>
    setSettings((s) => (s ? { ...s, [key]: value } : s))

  const testGateway = async (gateway: 'stripe' | 'paypal') => {
    setTesting(gateway)
    setTestMsg('')
    const label = gateway === 'stripe' ? 'Stripe' : 'PayPal'
    try {
      await adminApi.post('/payments/test', { gateway })
      setTestMsg(`${label} 密钥可用（测试的是已保存的配置）`)
    } catch (err) {
      setTestMsg(`${label} 测试失败：${err instanceof Error ? err.message : '未知错误'}`)
    } finally {
      setTesting(null)
    }
  }

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!settings) return
    setSaving(true)
    setError('')
    setSaved('')
    try {
      setSettings(await adminApi.put<Settings>('/settings', settings))
      setSaved('设置已保存，前台刷新即可看到')
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  if (!settings) return error ? <p className="a-alert a-alert-error" role="alert">{error}</p> : <p className="a-hint" role="status">加载中…</p>

  return (
    <>
      <form onSubmit={onSubmit}>
        <div className="a-page-head">
          <h1>设置</h1>
          <div className="a-actions">
            <button type="submit" className="a-btn a-btn-primary" disabled={saving}>
              {saving ? '保存中…' : '保存'}
            </button>
          </div>
        </div>
        {error && <p className="a-alert a-alert-error" role="alert" style={{ marginBottom: 16 }}>{error}</p>}
        {saved && <p className="a-alert a-alert-success" role="status" style={{ marginBottom: 16 }}>{saved}</p>}

        {GROUPS.map((g) => (
          <section key={g.title} className="a-card" aria-labelledby={`g-${g.title}`}>
            <h2 id={`g-${g.title}`}>{g.title}</h2>
            {g.fields.map((f) => {
              const id = `f-${f.key}`
              const value = String(settings[f.key] ?? '')
              if (f.bool) {
                return (
                  <div key={f.key} className="a-field">
                    <label className="a-check" htmlFor={id}>
                      <input
                        id={id}
                        type="checkbox"
                        checked={settings[f.key] === true}
                        aria-describedby={f.hint ? `${id}-hint` : undefined}
                        onChange={(e) => set(f.key, e.target.checked)}
                      />
                      {f.label}
                    </label>
                    {f.hint && <span id={`${id}-hint`} className="a-hint">{f.hint}</span>}
                  </div>
                )
              }
              return (
                <div key={f.key} className="a-field">
                  <label className="a-label" htmlFor={id}>{f.label}</label>
                  {f.options ? (
                    <select
                      id={id}
                      className="a-input"
                      value={value}
                      aria-describedby={f.hint ? `${id}-hint` : undefined}
                      onChange={(e) => set(f.key, e.target.value)}
                    >
                      {f.options.map((option) => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                      ))}
                    </select>
                  ) : f.multiline ? (
                    <textarea
                      id={id}
                      className="a-textarea"
                      value={value}
                      aria-describedby={f.hint ? `${id}-hint` : undefined}
                      onChange={(e) => set(f.key, e.target.value)}
                    />
                  ) : (
                    <input
                      id={id}
                      className="a-input"
                      type={f.type ?? 'text'}
                      autoComplete="off"
                      value={value}
                      aria-describedby={f.hint ? `${id}-hint` : undefined}
                      onChange={(e) => set(f.key, e.target.value)}
                    />
                  )}
                  {f.hint && <span id={`${id}-hint`} className="a-hint">{f.hint}</span>}
                  {f.max && (
                    <span className={`a-counter${value.length > f.max ? ' over' : ''}`}>
                      {value.length} / {f.max}
                    </span>
                  )}
                </div>
              )
            })}
            {g.actions && (
              <div className="a-actions" style={{ marginTop: 12, gap: 8, flexWrap: 'wrap' }}>
                {g.actions.map((action) => (
                  <button
                    key={action.gateway}
                    type="button"
                    className="a-btn"
                    disabled={testing !== null}
                    onClick={() => testGateway(action.gateway)}
                  >
                    {testing === action.gateway ? '测试中…' : action.label}
                  </button>
                ))}
                {testMsg && <span className="a-hint" role="status">{testMsg}</span>}
              </div>
            )}
          </section>
        ))}

        <section className="a-card" aria-labelledby="g-geo">
          <h2 id="g-geo">GEO</h2>
          <label className="a-check">
            <input type="checkbox" checked={settings.llmsAutoUpdate} onChange={(e) => set('llmsAutoUpdate', e.target.checked)} />
            商品或页面更新时自动重新生成 llms.txt（阶段 4 生效）
          </label>
        </section>

        <section className="a-card" aria-labelledby="g-checkout-switch">
          <h2 id="g-checkout-switch">结账开关</h2>
          <label className="a-check">
            <input type="checkbox" checked={settings.checkoutEnabled} onChange={(e) => set('checkoutEnabled', e.target.checked)} />
            开放在线结账（关闭后顾客无法下单，已有订单不受影响）
          </label>
          <label className="a-check">
            <input type="checkbox" checked={settings.paymentBankTransfer} onChange={(e) => set('paymentBankTransfer', e.target.checked)} />
            允许银行转账（顾客下单后你人工确认收款）
          </label>
          <label className="a-check">
            <input type="checkbox" checked={settings.paymentCod} onChange={(e) => set('paymentCod', e.target.checked)} />
            允许货到付款
          </label>
        </section>

        <section className="a-card" aria-labelledby="g-inquiry-switch">
          <h2 id="g-inquiry-switch">询盘开关</h2>
          <label className="a-check">
            <input type="checkbox" checked={settings.inquiryEnabled} onChange={(e) => set('inquiryEnabled', e.target.checked)} />
            在商品页显示询盘表单（销售方式为「只询盘」或「零售 + 询盘」的商品）
          </label>
        </section>
      </form>
      <PasswordCard />
    </>
  )
}

function PasswordCard() {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const formEl = e.currentTarget
    const form = new FormData(formEl)
    if (form.get('newPassword') !== form.get('confirm')) {
      setMsg({ ok: false, text: '两次输入的新密码不一致' })
      return
    }
    try {
      await adminApi.post('/auth/password', { currentPassword: form.get('currentPassword'), newPassword: form.get('newPassword') })
      formEl.reset()
      setMsg({ ok: true, text: '密码已修改。记得删除 backend/data/INITIAL_ADMIN.txt' })
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : '修改失败' })
    }
  }

  return (
    <form className="a-card" onSubmit={onSubmit} aria-labelledby="pw-title">
      <h2 id="pw-title">账号与密码</h2>
      <div className="a-row">
        <div className="a-field">
          <label className="a-label" htmlFor="pw-cur">当前密码</label>
          <input id="pw-cur" name="currentPassword" type="password" className="a-input" autoComplete="current-password" required />
        </div>
        <div className="a-field" style={{ marginTop: 0 }}>
          <label className="a-label" htmlFor="pw-new">新密码（至少 10 位）</label>
          <input id="pw-new" name="newPassword" type="password" className="a-input" autoComplete="new-password" minLength={10} required />
        </div>
        <div className="a-field" style={{ marginTop: 0 }}>
          <label className="a-label" htmlFor="pw-confirm">再次输入新密码</label>
          <input id="pw-confirm" name="confirm" type="password" className="a-input" autoComplete="new-password" minLength={10} required />
        </div>
      </div>
      {msg && (
        <p className={`a-alert ${msg.ok ? 'a-alert-success' : 'a-alert-error'}`} role={msg.ok ? 'status' : 'alert'} style={{ marginTop: 12 }}>
          {msg.text}
        </p>
      )}
      <button type="submit" className="a-btn" style={{ marginTop: 14 }}>修改密码</button>
    </form>
  )
}
