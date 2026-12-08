'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { adminApi } from '@/lib/admin-api'
import { useAdminUser } from '@/components/admin/AdminShell'
import { dateTime } from '@/lib/format'
import type { AdminUserRow, UsersResult } from '@/lib/types'
import { errorText, useToast } from '@/components/admin/fields'

const ROLE_LABEL: Record<string, string> = {
  owner: '店主',
  admin: '管理员',
  staff: '员工',
}

const ROLE_HINT: Record<string, string> = {
  owner: '唯一账号，什么都能做',
  admin: '管商品、订单、内容、评价、SEO；不能改账号和支付密钥',
  staff: '看订单、回询盘、改库存；设置类只读',
}

/** 后台账号管理（只有店主能进来改） */
export default function UsersPage() {
  const me = useAdminUser()
  const [data, setData] = useState<UsersResult | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState({ email: '', name: '', password: '', role: 'staff' })
  const toast = useToast()

  const load = useCallback(() => {
    adminApi.get<UsersResult>('/users').then(setData).catch((e) => setError(errorText(e)))
  }, [])

  useEffect(load, [load])

  const create = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await adminApi.post('/users', form)
      toast.show('账号已创建')
      setForm({ email: '', name: '', password: '', role: 'staff' })
      load()
    } catch (err) {
      setError(errorText(err, '创建失败'))
    } finally {
      setBusy(false)
    }
  }

  const patch = async (user: AdminUserRow, body: Record<string, unknown>, message: string) => {
    setBusy(true)
    setError('')
    try {
      await adminApi.put(`/users/${user.id}`, body)
      toast.show(message)
      load()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  const resetPassword = (user: AdminUserRow) => {
    const password = window.prompt(`给 ${user.email} 设置新密码（至少 10 位）`)
    if (!password) return
    void patch(user, { password }, '密码已重置')
  }

  const remove = async (user: AdminUserRow) => {
    if (!window.confirm(`确定删除账号 ${user.email}？删除后无法登录。`)) return
    try {
      await adminApi.del(`/users/${user.id}`)
      toast.show('已删除')
      load()
    } catch (err) {
      setError(errorText(err))
    }
  }

  if (me?.role !== 'owner') {
    return (
      <>
        <div className="a-page-head"><h1>后台账号</h1></div>
        <p className="a-alert" role="alert" style={{ background: 'var(--surface-2)', padding: 14, borderRadius: 10 }}>
          只有店主账号可以管理其它账号。当前登录的是「{ROLE_LABEL[me?.role ?? 'staff']}」。
        </p>
      </>
    )
  }

  return (
    <>
      <div className="a-page-head">
        <h1>后台账号</h1>
        <span className="a-sub-title">给同事开独立账号，别再共用主密码</span>
      </div>

      {error && <p className="a-alert a-alert-error" role="alert" style={{ marginBottom: 12 }}>{error}</p>}

      <div className="a-card a-card-flush" style={{ marginBottom: 16 }}>
        <div className="a-table-wrap">
          <table className="a-table">
            <caption className="sr-only">后台账号列表</caption>
            <thead>
              <tr>
                <th scope="col">账号</th>
                <th scope="col">角色</th>
                <th scope="col">最近登录</th>
                <th scope="col"><span className="sr-only">操作</span></th>
              </tr>
            </thead>
            <tbody>
              {(data?.items ?? []).map((user) => (
                <tr key={user.id}>
                  <td>
                    <strong>{user.name || user.email}</strong>
                    <div className="a-hint">{user.email}</div>
                  </td>
                  <td>
                    {user.role === 'owner' ? (
                      <span className="a-badge a-badge-success">店主</span>
                    ) : (
                      <>
                        <label className="sr-only" htmlFor={`role-${user.id}`}>{user.email} 的角色</label>
                        <select
                          id={`role-${user.id}`}
                          className="a-select"
                          value={user.role}
                          disabled={busy}
                          onChange={(e) => void patch(user, { role: e.target.value }, '角色已更新')}
                        >
                          {['admin', 'staff'].map((role) => (
                            <option key={role} value={role}>{ROLE_LABEL[role]}</option>
                          ))}
                        </select>
                      </>
                    )}
                    <div className="a-hint">{ROLE_HINT[user.role]}</div>
                  </td>
                  <td className="a-hint">{user.lastLoginAt ? dateTime(user.lastLoginAt) : '还没登录过'}</td>
                  <td>
                    <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                      <button type="button" className="a-btn" onClick={() => resetPassword(user)}>重置密码</button>
                      {user.role !== 'owner' && (
                        <button type="button" className="a-icon-btn" aria-label={`删除 ${user.email}`} onClick={() => void remove(user)}>
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <form className="a-card" onSubmit={create}>
        <h2 style={{ marginTop: 0 }}>新增账号</h2>
        <div className="a-row">
          <div className="a-field">
            <label htmlFor="u-email">邮箱</label>
            <input id="u-email" className="a-input" type="email" required value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </div>
          <div className="a-field">
            <label htmlFor="u-name">显示名</label>
            <input id="u-name" className="a-input" value={form.name} maxLength={80}
              onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="a-field">
            <label htmlFor="u-pass">初始密码</label>
            <input id="u-pass" className="a-input" type="password" required minLength={10} value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })} />
            <p className="a-hint">至少 10 位；创建后让对方自己改</p>
          </div>
          <div className="a-field">
            <label htmlFor="u-role">角色</label>
            <select id="u-role" className="a-select" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              <option value="staff">员工 — {ROLE_HINT.staff}</option>
              <option value="admin">管理员 — {ROLE_HINT.admin}</option>
            </select>
          </div>
        </div>
        <button type="submit" className="a-btn a-btn-primary" disabled={busy} style={{ marginTop: 12 }}>
          <Plus size={15} aria-hidden="true" /> 创建账号
        </button>
      </form>

      {toast.node}
    </>
  )
}
