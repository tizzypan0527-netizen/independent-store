'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { adminApi } from '@/lib/admin-api'
import type { Settings, ShippingZone, TaxZone } from '@/lib/types'
import { errorText, useToast } from '@/components/admin/fields'

/**
 * 运费与税费
 *
 * 分区运费：按收货国家分组配「基础运费 + 每件加收 + 满额免运」。
 * 没配分区时自动回落到「统一运费 + 满额免运」，所以老配置不会失效。
 * 国家名要和结账页下拉框里的写法一致（例如 United States）；写 * 表示其余所有国家。
 *
 * 税费：可以按国家设不同税率（欧盟 VAT、美国 sales tax），
 * 「价格已含税」适用于欧盟常见的含税标价。
 */

const PARSE = <T,>(raw: string): T[] => {
  try {
    const parsed = JSON.parse(raw || '[]')
    return Array.isArray(parsed) ? (parsed as T[]) : []
  } catch {
    return []
  }
}

const SHIP_PRESETS: { label: string; countries: string[]; rate: number }[] = [
  { label: '美国 / 加拿大', countries: ['United States', 'Canada'], rate: 9.9 },
  { label: '欧盟主要国家', countries: ['Germany', 'France', 'Italy', 'Spain', 'Netherlands', 'Belgium', 'Austria', 'Ireland', 'Poland', 'Sweden', 'Denmark', 'Finland', 'Portugal', 'Greece'], rate: 14 },
  { label: '英国', countries: ['United Kingdom'], rate: 12 },
  { label: '澳洲 / 新西兰', countries: ['Australia', 'New Zealand'], rate: 16 },
  { label: '日本 / 韩国 / 新加坡', countries: ['Japan', 'South Korea', 'Singapore', 'Malaysia', 'Thailand', 'Vietnam', 'Philippines'], rate: 12 },
  { label: '中东', countries: ['United Arab Emirates', 'Saudi Arabia', 'Qatar', 'Kuwait', 'Israel'], rate: 18 },
  { label: '其余国家（兜底）', countries: ['*'], rate: 20 },
]

const TAX_PRESETS: { label: string; countries: string[]; rate: number }[] = [
  { label: '德国 19%', countries: ['Germany'], rate: 19 },
  { label: '法国 20%', countries: ['France'], rate: 20 },
  { label: '意大利 22%', countries: ['Italy'], rate: 22 },
  { label: '西班牙 21%', countries: ['Spain'], rate: 21 },
  { label: '荷兰 21%', countries: ['Netherlands'], rate: 21 },
  { label: '英国 20%', countries: ['United Kingdom'], rate: 20 },
  { label: '美国（多数州不收）', countries: ['United States'], rate: 0 },
]

export default function ShippingPage() {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [zones, setZones] = useState<ShippingZone[]>([])
  const [taxes, setTaxes] = useState<TaxZone[]>([])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const toast = useToast()

  const load = useCallback(() => {
    adminApi
      .get<Settings>('/settings')
      .then((s) => {
        setSettings(s)
        setZones(PARSE<ShippingZone>(s.shippingZones))
        setTaxes(PARSE<TaxZone>(s.taxZones))
      })
      .catch((e) => setError(errorText(e)))
  }, [])

  useEffect(load, [load])

  const set = <K extends keyof Settings>(key: K, value: Settings[K]) =>
    setSettings((s) => (s ? { ...s, [key]: value } : s))

  const save = async () => {
    if (!settings) return
    setSaving(true)
    setError('')
    try {
      const saved = await adminApi.put<Settings>('/settings', {
        ...settings,
        shippingZones: JSON.stringify(zones),
        taxZones: JSON.stringify(taxes),
      })
      setSettings(saved)
      toast.show('已保存，前台结账页刷新即可生效')
    } catch (e) {
      setError(errorText(e, '保存失败'))
    } finally {
      setSaving(false)
    }
  }

  const zoneSummary = useMemo(
    () =>
      zones.map((z) => ({
        ...z,
        countryText: z.countries.join(', '),
      })),
    [zones],
  )

  if (!settings) {
    return error ? <p className="a-alert a-alert-error" role="alert">{error}</p> : <p className="a-hint" role="status">加载中…</p>
  }

  const patchZone = (index: number, patch: Partial<ShippingZone>) =>
    setZones((list) => list.map((z, i) => (i === index ? { ...z, ...patch } : z)))
  const patchTax = (index: number, patch: Partial<TaxZone>) =>
    setTaxes((list) => list.map((z, i) => (i === index ? { ...z, ...patch } : z)))

  return (
    <>
      <div className="a-page-head">
        <h1>运费与税费</h1>
        <div className="a-actions">
          <button type="button" className="a-btn a-btn-primary" onClick={save} disabled={saving}>
            {saving ? '保存中…' : '保存'}
          </button>
        </div>
      </div>

      {error && <p className="a-alert a-alert-error" role="alert" style={{ marginBottom: 12 }}>{error}</p>}

      <div className="a-card" style={{ marginBottom: 16 }}>
        <h2 style={{ marginTop: 0 }}>运费怎么算</h2>
        <p className="a-hint" style={{ margin: 0 }}>
          运费 = 该国家的「基础运费」+「每件加收 × 商品件数」；订单商品小计达到「满额免运」就把运费归零。
          下面配了分区后，<strong>没被任何分区覆盖的国家</strong>才会用右边的统一运费。
        </p>
        <div className="a-row" style={{ marginTop: 14 }}>
          <div className="a-field">
            <label htmlFor="flat">统一运费（兜底）</label>
            <input id="flat" className="a-input" type="number" min={0} step="0.01"
              value={settings.shippingFlatRate} onChange={(e) => set('shippingFlatRate', e.target.value)} />
            <p className="a-hint">没配分区时全都用这个价；填 0 表示免运费</p>
          </div>
          <div className="a-field">
            <label htmlFor="freeOver">满多少免运费（兜底）</label>
            <input id="freeOver" className="a-input" type="number" min={0} step="0.01"
              value={settings.freeShippingOver} onChange={(e) => set('freeShippingOver', e.target.value)} />
            <p className="a-hint">留空表示不免运费</p>
          </div>
        </div>
      </div>

      <div className="a-card a-card-flush" style={{ marginBottom: 16 }}>
        <div className="a-card-head" style={{ padding: '16px 18px 0' }}>
          <h2 style={{ margin: 0 }}>运费分区（{zones.length}）</h2>
          <button type="button" className="a-btn" onClick={() => setZones([...zones, { name: '', countries: [], rate: 0, perItem: 0, freeOver: 0 }])}>
            <Plus size={15} aria-hidden="true" /> 新增分区
          </button>
        </div>
        <p className="a-hint" style={{ padding: '0 18px' }}>
          国家名用英文全称，和结账页下拉框一致。想用「其余所有国家」就单独写一个 <code>*</code> 的分区。
        </p>
        <div style={{ padding: '0 18px 8px' }}>
          {SHIP_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className="a-btn"
              style={{ marginRight: 6, marginBottom: 6 }}
              onClick={() => setZones([...zones, { name: preset.label, countries: preset.countries, rate: preset.rate, perItem: 0, freeOver: 0 }])}
            >
              + {preset.label}
            </button>
          ))}
        </div>
        <div className="a-table-wrap">
          <table className="a-table">
            <caption className="sr-only">运费分区</caption>
            <thead>
              <tr>
                <th scope="col">分区名称</th>
                <th scope="col">国家（英文逗号分隔）</th>
                <th scope="col">基础运费</th>
                <th scope="col">每件加收</th>
                <th scope="col">满额免运</th>
                <th scope="col"><span className="sr-only">操作</span></th>
              </tr>
            </thead>
            <tbody>
              {zoneSummary.length === 0 ? (
                <tr><td colSpan={6} className="a-empty">还没有分区，全部国家都会用上面的统一运费</td></tr>
              ) : (
                zoneSummary.map((zone, index) => (
                  <tr key={index}>
                    <td>
                      <input className="a-input" value={zone.name} placeholder="例如 北美"
                        aria-label="分区名称" onChange={(e) => patchZone(index, { name: e.target.value })} />
                    </td>
                    <td>
                      <input className="a-input" value={zone.countryText} placeholder="United States, Canada 或 *"
                        aria-label="国家列表"
                        onChange={(e) => patchZone(index, { countries: e.target.value.split(/[,，]/).map((c) => c.trim()).filter(Boolean) })} />
                    </td>
                    <td>
                      <input className="a-input" type="number" min={0} step="0.01" value={zone.rate} aria-label="基础运费"
                        onChange={(e) => patchZone(index, { rate: Number(e.target.value) || 0 })} />
                    </td>
                    <td>
                      <input className="a-input" type="number" min={0} step="0.01" value={zone.perItem} aria-label="每件加收"
                        onChange={(e) => patchZone(index, { perItem: Number(e.target.value) || 0 })} />
                    </td>
                    <td>
                      <input className="a-input" type="number" min={0} step="0.01" value={zone.freeOver} aria-label="满额免运"
                        onChange={(e) => patchZone(index, { freeOver: Number(e.target.value) || 0 })} />
                    </td>
                    <td>
                      <button type="button" className="a-icon-btn" aria-label={`删除分区 ${zone.name || index + 1}`}
                        onClick={() => setZones(zones.filter((_, i) => i !== index))}>
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="a-card" style={{ marginBottom: 16 }}>
        <h2 style={{ marginTop: 0 }}>税费</h2>
        <div className="a-row">
          <div className="a-field">
            <label htmlFor="taxEnabled">
              <input id="taxEnabled" type="checkbox" checked={settings.taxEnabled}
                onChange={(e) => set('taxEnabled', e.target.checked)} /> 收取税费
            </label>
            <p className="a-hint">关掉时结账页不显示税，也不加钱</p>
          </div>
          <div className="a-field">
            <label htmlFor="taxLabel">税的名称</label>
            <input id="taxLabel" className="a-input" value={settings.taxLabel} maxLength={30}
              onChange={(e) => set('taxLabel', e.target.value)} />
            <p className="a-hint">例如 VAT / Sales Tax / GST</p>
          </div>
          <div className="a-field">
            <label htmlFor="taxRate">默认税率（%）</label>
            <input id="taxRate" className="a-input" type="number" min={0} step="0.1" value={settings.taxRate}
              onChange={(e) => set('taxRate', e.target.value)} />
            <p className="a-hint">没被下面分区覆盖的国家用这个税率</p>
          </div>
        </div>
        <div className="a-field" style={{ marginTop: 10 }}>
          <label htmlFor="taxIncluded">
            <input id="taxIncluded" type="checkbox" checked={settings.taxIncluded}
              onChange={(e) => set('taxIncluded', e.target.checked)} /> 商品价格已含税（欧盟常见）
          </label>
          <p className="a-hint">
            勾选后税额只做展示，不会在商品价格之外再加一次；不勾选则在结账时额外加收。
          </p>
        </div>
      </div>

      <div className="a-card a-card-flush">
        <div className="a-card-head" style={{ padding: '16px 18px 0' }}>
          <h2 style={{ margin: 0 }}>分国家税率（{taxes.length}）</h2>
          <button type="button" className="a-btn" onClick={() => setTaxes([...taxes, { name: '', countries: [], rate: 0 }])}>
            <Plus size={15} aria-hidden="true" /> 新增税率
          </button>
        </div>
        <div style={{ padding: '8px 18px' }}>
          {TAX_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className="a-btn"
              style={{ marginRight: 6, marginBottom: 6 }}
              onClick={() => setTaxes([...taxes, { name: preset.label, countries: preset.countries, rate: preset.rate }])}
            >
              + {preset.label}
            </button>
          ))}
        </div>
        <div className="a-table-wrap">
          <table className="a-table">
            <caption className="sr-only">分国家税率</caption>
            <thead>
              <tr>
                <th scope="col">名称</th>
                <th scope="col">国家（英文逗号分隔）</th>
                <th scope="col">税率（%）</th>
                <th scope="col"><span className="sr-only">操作</span></th>
              </tr>
            </thead>
            <tbody>
              {taxes.length === 0 ? (
                <tr><td colSpan={4} className="a-empty">还没有分国家税率，全部用默认税率</td></tr>
              ) : (
                taxes.map((zone, index) => (
                  <tr key={index}>
                    <td>
                      <input className="a-input" value={zone.name} placeholder="例如 德国 19%"
                        aria-label="税率名称" onChange={(e) => patchTax(index, { name: e.target.value })} />
                    </td>
                    <td>
                      <input className="a-input" value={zone.countries.join(', ')} placeholder="Germany"
                        aria-label="国家列表"
                        onChange={(e) => patchTax(index, { countries: e.target.value.split(/[,，]/).map((c) => c.trim()).filter(Boolean) })} />
                    </td>
                    <td>
                      <input className="a-input" type="number" min={0} step="0.1" value={zone.rate} aria-label="税率"
                        onChange={(e) => patchTax(index, { rate: Number(e.target.value) || 0 })} />
                    </td>
                    <td>
                      <button type="button" className="a-icon-btn" aria-label={`删除税率 ${zone.name || index + 1}`}
                        onClick={() => setTaxes(taxes.filter((_, i) => i !== index))}>
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {toast.node}
    </>
  )
}
