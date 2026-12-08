import { MODULE_PLANS } from './nav'

/** 还没实现的模块：显示它会在哪个阶段做、包含哪些功能 */
export function ModulePlaceholder({ id }: { id: string }) {
  const plan = MODULE_PLANS[id]
  if (!plan) return null
  return (
    <>
      <div className="a-page-head">
        <h1>{plan.title}</h1>
        <span className="a-badge a-badge-warn">{plan.stage}开发</span>
      </div>
      <div className="a-card">
        <h2>这个模块将包含</h2>
        <ul style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 6 }}>
          {plan.features.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
        <p className="a-hint" style={{ marginTop: 14 }}>
          数据库和接口已为这些功能预留字段，前台的 TKD、H1、FAQ、结构化数据已经可以读取这些字段。
        </p>
      </div>
    </>
  )
}
