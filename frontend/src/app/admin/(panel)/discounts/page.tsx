'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Pencil, Plus, Trash2, X } from 'lucide-react'
import { adminApi } from '@/lib/admin-api'
import { dateTime, money } from '@/lib/format'
import type { Coupon, CouponListResult, CouponType } from '@/lib/types'
import { errorText } from '@/components/admin/fields'

const TABS = [
  { id: 'all', label: '全部' },
  { id: 'active', label: '进行中' },
  { id: 'scheduled', label: '未开始' },
  { id: 'expired', label: '已过期' },
  { id: 'inactive', label: '已停用' },
]

interface FormState {
  id?: string
  code: string
  type: CouponType
  value: string
  minOrderAmount: string
  maxDiscountAmount: string
  maxUses: string
  validFrom: string
  validUntil: string
  active: boolean
  description: string
}

const today = () => new Date().toISOString().slice(0, 10)
const inDays = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10)

const emptyForm = (): FormState => ({
  code: '',
  type: 'percentage',
  value: '10',
  minOrderAmount: '',
  maxDiscountAmount: '',
  maxUses: '',
  validFrom: today(),
  validUntil: inDays(30),
  active: true,
  description: '',
})

const fromCoupon = (coupon: Coupon): FormState => ({
  id: coupon.id,
  code: coupon.code,
  type: coupon.type,
  value: String(coupon.value),
  minOrderAmount: coupon.minOrderAmount === null ? '' : String(coupon.minOrderAmount),
  maxDiscountAmount: coupon.maxDiscountAmount === null ? '' : String(coupon.maxDiscountAmount),
  maxUses: coupon.maxUses === null ? '' : String(coupon.maxUses),
  validFrom: coupon.validFrom.slice(0, 10),
  validUntil: coupon.validUntil.slice(0, 10),
  active: coupon.active,
  description: coupon.description,
})

function statusOf(coupon: Coupon) {
  const now = Date.now()
  if (!coupon.active) return { id: 'inactive', label: '已停用', tone: 'a-badge' }
  if (new Date(coupon.validFrom).getTime() > now) return { id: 'scheduled', label: '未开始', tone: 'a-badge a-badge-warn' }
  if (new Date(coupon.validUntil).getTime() < now) return { id: 'expired', label: '已过期', tone: 'a-badge' }
  if (coupon.maxUses !== null && coupon.usedCount >= coupon.maxUses) return { id: 'used', label: '已用完', tone: 'a-badge a-badge-warn' }
  return { id: 'active', label: '进行中', tone: 'a-badge a-badge-success' }
}

export default function DiscountsPage() {
  const [status, setStatus] = useState('all')
  const [data, setData] = useState<CouponListResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [form, setForm] = useState<FormState | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const load = useCallback(() => {
    setBusy(true)
    adminApi.get<CouponListResult>(`/coupons?status=${status}&limit=100`)
      .then(setData)
      .catch((e) => setError(errorText(e, '加载折扣码失败')))
      .finally(() => setBusy(false))
  }, [status])

  useEffect(load, [load])

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((current) => (current ? { ...current, [key]: value } : current))

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!form) return
    setSaving(true)
    setFormError('')
    const payload = {
      code: form.code,
      type: form.type,
      value: form.value,
      minOrderAmount: form.minOrderAmount,
      maxDiscountAmount: form.maxDiscountAmount,
      maxUses: form.maxUses,
      validFrom: form.validFrom,
      validUntil: form.validUntil,
      active: form.active,
      description: form.description,
    }
    try {
      if (form.id) await adminApi.put(`/coupons/${form.id}`, payload)
      else await adminApi.post('/coupons', payload)
      setForm(null)
      load()
    } catch (e) {
      setFormError(errorText(e, '保存失败'))
    } finally {
      setSaving(false)
    }
  }

  const remove = async (coupon: Coupon) => {
    if (!window.confirm(`删除折扣码 ${coupon.code}？已经用过的订单不受影响。`)) return
    try {
      await adminApi.del(`/coupons/${coupon.id}`)
      load()
    } catch (e) {
      setError(errorText(e, '删除失败'))
    }
  }

  const items = data?.items ?? []
  const counts = data?.counts

  return (
    <>
      <div className="a-page-head">
        <h1>折扣码</h1>
        <span className="a-sub-title">满减、打折、限量都能设。前台结账页填码后金额由服务端重算，改前端数字没用。</span>
      </div>

      {error && <p className="a-alert a-alert-error" role="alert" style={{ marginBottom: 12 }}>{error}</p>}

      <div className="a-toolbar">
        <div className="a-seg" role="group" aria-label="按状态筛选">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={status === tab.id ? 'is-active' : ''}
              aria-pressed={status === tab.id}
              onClick={() => setStatus(tab.id)}
            >
              {tab.label}
              {tab.id !== 'all' && counts ? ` ${counts[tab.id as keyof typeof counts] ?? 0}` : counts ? ` ${counts.all}` : ''}
            </button>
          ))}
        </div>
        <button type="button" className="a-btn a-btn-primary" onClick={() => { setForm(emptyForm()); setFormError('') }}>
          <Plus size={15} aria-hidden="true" /> 新建折扣码
        </button>
      </div>

      {form && (
        <section className="a-card" style={{ marginBottom: 16 }}>
          <div className="a-card-head">
            <h2>{form.id ? '编辑折扣码' : '新建折扣码'}</h2>
            <button type="button" className="a-icon-btn" onClick={() => setForm(null)} aria-label="关闭">
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          <form onSubmit={submit}>
            <div className="a-coupon-form">
              <label className="a-label">
                折扣码
                <input
                  className="a-input"
                  value={form.code}
                  onChange={(e) => set('code', e.target.value.toUpperCase())}
                  placeholder="WELCOME10"
                  maxLength={40}
                  required
                />
              </label>
              <label className="a-label">
                类型
                <select className="a-input" value={form.type} onChange={(e) => set('type', e.target.value as CouponType)}>
                  <option value="percentage">按百分比打折</option>
                  <option value="fixed_amount">固定金额抵扣</option>
                </select>
              </label>
              <label className="a-label">
                {form.type === 'percentage' ? '折扣百分比（%）' : '抵扣金额'}
                <input
                  className="a-input"
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.value}
                  onChange={(e) => set('value', e.target.value)}
                  required
                />
              </label>
              <label className="a-label">
                最低订单金额（留空不限）
                <input
                  className="a-input"
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.minOrderAmount}
                  onChange={(e) => set('minOrderAmount', e.target.value)}
                  placeholder="例如 50"
                />
              </label>
              <label className="a-label">
                最多抵扣（留空不限）
                <input
                  className="a-input"
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.maxDiscountAmount}
                  onChange={(e) => set('maxDiscountAmount', e.target.value)}
                  placeholder="例如 20"
                />
              </label>
              <label className="a-label">
                可用次数（留空不限）
                <input
                  className="a-input"
                  type="number"
                  min="1"
                  step="1"
                  value={form.maxUses}
                  onChange={(e) => set('maxUses', e.target.value)}
                  placeholder="例如 100"
                />
              </label>
              <label className="a-label">
                开始日期
                <input className="a-input" type="date" value={form.validFrom} onChange={(e) => set('validFrom', e.target.value)} required />
              </label>
              <label className="a-label">
                结束日期
                <input className="a-input" type="date" value={form.validUntil} onChange={(e) => set('validUntil', e.target.value)} required />
              </label>
              <label className="a-label is-wide" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input type="checkbox" checked={form.active} onChange={(e) => set('active', e.target.checked)} />
                启用（取消勾选后前台用不了，但不会删除记录）
              </label>
              <label className="a-label is-wide">
                备注（只后台可见）
                <input
                  className="a-input"
                  value={form.description}
                  onChange={(e) => set('description', e.target.value)}
                  placeholder="例如：老客户回馈，邮件专属"
                  maxLength={300}
                />
              </label>
            </div>
            {formError && <p className="a-alert a-alert-error" role="alert" style={{ marginTop: 12 }}>{formError}</p>}
            <div className="a-form-actions" style={{ marginTop: 14 }}>
              <button type="submit" className="a-btn a-btn-primary" disabled={saving}>{saving ? '保存中…' : '保存'}</button>
              <button type="button" className="a-btn" onClick={() => setForm(null)}>取消</button>
            </div>
          </form>
        </section>
      )}

      <section className="a-card a-card-flush">
        {!items.length ? (
          <p className="a-empty">{busy ? '加载中…' : '还没有折扣码。点上面的「新建折扣码」开始。'}</p>
        ) : (
          <div className="a-table-wrap">
            <table className="a-table">
              <caption className="sr-only">折扣码列表</caption>
              <thead>
                <tr>
                  <th scope="col">折扣码</th>
                  <th scope="col">优惠</th>
                  <th scope="col">使用情况</th>
                  <th scope="col">有效期</th>
                  <th scope="col">状态</th>
                  <th scope="col" style={{ textAlign: 'right' }}>操作</th>
                </tr>
              </thead>
              <tbody>
                {items.map((coupon) => {
                  const badge = statusOf(coupon)
                  return (
                    <tr key={coupon.id}>
                      <td>
                        <code>{coupon.code}</code>
                        {coupon.description && <div className="a-hint" style={{ fontSize: 12 }}>{coupon.description}</div>}
                      </td>
                      <td>
                        {coupon.type === 'percentage'
                          ? `${coupon.value}% 折扣`
                          : `减 ${money(coupon.value, 'USD', 'zh-CN')}`}
                        {coupon.minOrderAmount ? <div className="a-hint" style={{ fontSize: 12 }}>满 {money(coupon.minOrderAmount, 'USD', 'zh-CN')} 可用</div> : null}
                        {coupon.maxDiscountAmount ? <div className="a-hint" style={{ fontSize: 12 }}>最多抵 {money(coupon.maxDiscountAmount, 'USD', 'zh-CN')}</div> : null}
                      </td>
                      <td>
                        {coupon.usedCount} / {coupon.maxUses ?? '不限'}
                      </td>
                      <td className="a-hint" style={{ fontSize: 12 }}>
                        {dateTime(coupon.validFrom)}<br />至 {dateTime(coupon.validUntil)}
                      </td>
                      <td><span className={badge.tone}>{badge.label}</span></td>
                      <td style={{ textAlign: 'right' }}>
                        <button type="button" className="a-icon-btn" onClick={() => { setForm(fromCoupon(coupon)); setFormError('') }} aria-label={`编辑 ${coupon.code}`}>
                          <Pencil size={15} aria-hidden="true" />
                        </button>
                        <button type="button" className="a-icon-btn" onClick={() => remove(coupon)} aria-label={`删除 ${coupon.code}`}>
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="a-hint" style={{ marginTop: 12 }}>
        提示：折扣按「商品小计」计算，运费另算；折后金额仍达到免运费门槛的照常免运费。
      </p>
    </>
  )
}
