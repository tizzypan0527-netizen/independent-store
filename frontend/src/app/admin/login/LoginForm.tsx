'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { useState, type FormEvent } from 'react'
import { adminApi } from '@/lib/admin-api'

export function LoginForm() {
  const router = useRouter()
  const params = useSearchParams()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  // 只允许跳回后台内部地址，防止被利用成开放跳转
  const nextParam = params.get('next') ?? ''
  const next = nextParam.startsWith('/admin') && !nextParam.startsWith('/admin/login') ? nextParam : '/admin'

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    setError('')
    setLoading(true)
    try {
      await adminApi.post('/auth/login', { email: form.get('email'), password: form.get('password') })
      router.replace(next)
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败')
      setLoading(false)
    }
  }

  return (
    <div className="a-card">
      <h1>登录后台</h1>
      <p className="a-hint" style={{ marginBottom: 20 }}>
        首次登录的账号密码在 backend/data/INITIAL_ADMIN.txt
      </p>
      <form onSubmit={onSubmit} noValidate>
        <div className="a-field">
          <label className="a-label" htmlFor="email">
            邮箱
          </label>
          <input id="email" name="email" type="email" className="a-input" autoComplete="username" required autoFocus />
        </div>
        <div className="a-field">
          <label className="a-label" htmlFor="password">
            密码
          </label>
          <input id="password" name="password" type="password" className="a-input" autoComplete="current-password" required />
        </div>
        {error && (
          <p className="a-alert a-alert-error" role="alert" style={{ marginTop: 14 }}>
            {error}
          </p>
        )}
        <button type="submit" className="a-btn a-btn-primary" disabled={loading} style={{ width: '100%', marginTop: 18 }}>
          {loading ? '登录中…' : '登录'}
        </button>
      </form>
    </div>
  )
}
