'use client'

import { useMemo, useState } from 'react'
import { Plus, Sparkles, Trash2 } from 'lucide-react'

/** 编辑器里的变体行（数字都用字符串，空的表示沿用商品主值） */
export interface VariantForm {
  id?: string
  option1: string
  option2: string
  option3: string
  sku: string
  price: string
  compareAtPrice: string
  costPrice: string
  stock: string
  image: string
}

export const EMPTY_VARIANT: VariantForm = {
  option1: '',
  option2: '',
  option3: '',
  sku: '',
  price: '',
  compareAtPrice: '',
  costPrice: '',
  stock: '0',
  image: '',
}

const OPTION_KEYS = ['option1', 'option2', 'option3'] as const

const titleOf = (v: VariantForm, depth: number) =>
  OPTION_KEYS.slice(0, depth).map((k) => v[k]).filter(Boolean).join(' / ')

const sameTuple = (a: VariantForm, b: VariantForm, depth: number) =>
  OPTION_KEYS.slice(0, depth).every((k) => a[k].trim().toLowerCase() === b[k].trim().toLowerCase())

/**
 * 规格与变体编辑器
 *
 * 用法：先给选项组起名（最多 3 组，例如「螺口类型」「包装数量」），
 * 再在「批量生成」里填每组的取值（逗号分隔），点生成就会产出所有组合。
 * 生成时**已有的行会保留**价格/库存/SKU，只补新组合 —— 改一次规格不会把填好的数据清掉。
 */
export function VariantsEditor({
  options,
  variants,
  onChange,
  mainPrice,
}: {
  options: string[]
  variants: VariantForm[]
  onChange: (next: { options: string[]; variants: VariantForm[] }) => void
  /** 商品主价格，用来当变体价格的占位提示 */
  mainPrice: string
}) {
  const [values, setValues] = useState<string[]>(['', '', ''])

  // 选项组数量：以名字非空的为准（至少 1 组，最多 3 组）
  const depth = Math.max(1, Math.min(3, options.filter(Boolean).length || 1))
  const totalStock = variants.reduce((n, v) => n + (Number(v.stock) || 0), 0)

  const setOptionName = (index: number, name: string) => {
    const next = [...options]
    while (next.length < 3) next.push('')
    next[index] = name
    onChange({ options: next.slice(0, 3), variants })
  }

  const comboCount = useMemo(() => {
    const parts = values.slice(0, depth).map((v) => v.split(/[,，]/).map((s) => s.trim()).filter(Boolean))
    if (parts.some((p) => p.length === 0)) return 0
    return parts.reduce((n, p) => n * p.length, 1)
  }, [values, depth])

  const generate = () => {
    const parts = values.slice(0, depth).map((v) => v.split(/[,，]/).map((s) => s.trim()).filter(Boolean))
    if (parts.some((p) => p.length === 0)) {
      window.alert('每一组选项至少填一个取值，用逗号分隔')
      return
    }
    const existing = variants.slice()
    const next: VariantForm[] = []
    const walk = (index: number, picked: string[]) => {
      if (index === parts.length) {
        const tuple = { ...EMPTY_VARIANT, option1: picked[0] ?? '', option2: picked[1] ?? '', option3: picked[2] ?? '' }
        const old = existing.find((v) => sameTuple(v, tuple, depth))
        next.push(old ? { ...old, ...tuple } : tuple)
        return
      }
      for (const value of parts[index]) walk(index + 1, [...picked, value])
    }
    walk(0, [])
    onChange({ options, variants: next })
  }

  const patch = (index: number, key: keyof VariantForm, value: string) => {
    onChange({ options, variants: variants.map((v, i) => (i === index ? { ...v, [key]: value } : v)) })
  }

  const removeRow = (index: number) => {
    onChange({ options, variants: variants.filter((_, i) => i !== index) })
  }

  const addRow = () => {
    onChange({ options, variants: [...variants, { ...EMPTY_VARIANT }] })
  }

  return (
    <section className="a-card" aria-labelledby="sec-variants">
      <h2 id="sec-variants" style={{ marginTop: 0 }}>规格与变体</h2>
      <p className="a-hint" style={{ marginTop: 0 }}>
        一个商品有多种规格（颜色、尺寸、包装数量…）时用这里。每个变体可以有独立的价格、库存、SKU 和图片；
        填了变体之后，上方「库存」会自动变成各规格库存之和。
      </p>

      <div className="a-variant-opts">
        {[0, 1, 2].map((index) => (
          <div key={index} className="a-field">
            <label htmlFor={`opt-${index}`}>选项 {index + 1} 名称{index > 0 && '（可选）'}</label>
            <input
              id={`opt-${index}`}
              className="a-input"
              value={options[index] ?? ''}
              maxLength={40}
              placeholder={['例如 Base type', '例如 Pack size', '例如 Finish'][index]}
              onChange={(e) => setOptionName(index, e.target.value)}
            />
          </div>
        ))}
      </div>

      <div className="a-variant-generate">
        <h3>批量生成组合</h3>
        {[0, 1, 2].slice(0, depth).map((index) => (
          <div key={index} className="a-field">
            <label htmlFor={`vals-${index}`}>
              {options[index] || `选项 ${index + 1}`} 的取值
            </label>
            <input
              id={`vals-${index}`}
              className="a-input"
              value={values[index] ?? ''}
              placeholder="用逗号分隔，例如 E26, E27"
              onChange={(e) => setValues((v) => v.map((old, i) => (i === index ? e.target.value : old)))}
            />
          </div>
        ))}
        <button type="button" className="a-btn a-btn-primary" onClick={generate}>
          <Sparkles size={15} aria-hidden="true" /> 生成 {comboCount || ''} 个组合
        </button>
        <p className="a-hint" style={{ margin: '6px 0 0' }}>
          生成会重排列表：已经填好的价格、库存、SKU 会按组合名对上，不会丢。
        </p>
      </div>

      {variants.length > 0 && (
        <>
          <div className="a-table-wrap" style={{ marginTop: 16 }}>
            <table className="a-table">
              <caption className="sr-only">变体列表</caption>
              <thead>
                <tr>
                  <th scope="col">规格</th>
                  <th scope="col">SKU</th>
                  <th scope="col">价格</th>
                  <th scope="col">原价</th>
                  <th scope="col">成本价</th>
                  <th scope="col">库存</th>
                  <th scope="col">图片地址</th>
                  <th scope="col"><span className="sr-only">操作</span></th>
                </tr>
              </thead>
              <tbody>
                {variants.map((v, index) => (
                  <tr key={v.id ?? `${v.option1}-${v.option2}-${v.option3}-${index}`}>
                    <td>
                      <strong>{titleOf(v, depth) || '—'}</strong>
                      {!v.id && <span className="a-badge" style={{ marginLeft: 6 }}>新</span>}
                    </td>
                    <td>
                      <input
                        className="a-input"
                        value={v.sku}
                        maxLength={100}
                        aria-label={`${titleOf(v, depth)} 的 SKU`}
                        onChange={(e) => patch(index, 'sku', e.target.value)}
                      />
                    </td>
                    <td>
                      <input
                        className="a-input"
                        type="number"
                        min={0}
                        step="0.01"
                        value={v.price}
                        placeholder={mainPrice || '沿用主价格'}
                        aria-label={`${titleOf(v, depth)} 的价格`}
                        onChange={(e) => patch(index, 'price', e.target.value)}
                      />
                    </td>
                    <td>
                      <input
                        className="a-input"
                        type="number"
                        min={0}
                        step="0.01"
                        value={v.compareAtPrice}
                        aria-label={`${titleOf(v, depth)} 的原价`}
                        onChange={(e) => patch(index, 'compareAtPrice', e.target.value)}
                      />
                    </td>
                    <td>
                      <input
                        className="a-input"
                        type="number"
                        min={0}
                        step="0.01"
                        value={v.costPrice}
                        aria-label={`${titleOf(v, depth)} 的成本价`}
                        onChange={(e) => patch(index, 'costPrice', e.target.value)}
                      />
                    </td>
                    <td>
                      <input
                        className="a-input"
                        type="number"
                        min={0}
                        step="1"
                        value={v.stock}
                        aria-label={`${titleOf(v, depth)} 的库存`}
                        onChange={(e) => patch(index, 'stock', e.target.value)}
                      />
                    </td>
                    <td>
                      <input
                        className="a-input"
                        value={v.image}
                        placeholder="/uploads/…（可留空）"
                        aria-label={`${titleOf(v, depth)} 的图片`}
                        onChange={(e) => patch(index, 'image', e.target.value)}
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="a-icon-btn"
                        onClick={() => removeRow(index)}
                        aria-label={`删除规格 ${titleOf(v, depth)}`}
                      >
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="a-variant-summary">
            <span>{variants.length} 个规格</span>
            <span>总库存 <strong>{totalStock}</strong></span>
            <button type="button" className="a-btn" onClick={addRow}>
              <Plus size={14} aria-hidden="true" /> 手动加一行
            </button>
          </div>
        </>
      )}

      {variants.length === 0 && (
        <p className="a-hint" style={{ marginBottom: 0 }}>
          还没有规格。只有一个款式的话不用管这里，直接填上方的价格和库存就行。
        </p>
      )}
    </section>
  )
}
