// 后台浏览器端请求：走同源 /api/admin（Next.js 代理到后端），登录态在 httpOnly cookie 里
export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData
  const res = await fetch(`/api/admin${path}`, {
    method,
    credentials: 'same-origin',
    headers: body && !isForm ? { 'content-type': 'application/json' } : undefined,
    body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    // 登录失效：跳回登录页（登录接口本身除外）
    if (res.status === 401 && !path.startsWith('/auth/login') && typeof window !== 'undefined') {
      const next = encodeURIComponent(window.location.pathname + window.location.search)
      window.location.href = `/admin/login?next=${next}`
    }
    throw new ApiError(res.status, (data as { error?: string }).error || `请求失败（${res.status}）`)
  }
  return data as T
}

export const adminApi = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body ?? {}),
  del: <T>(path: string) => request<T>('DELETE', path),
  upload: <T>(path: string, form: FormData) => request<T>('POST', path, form),
}

export interface AdminUser {
  id: string
  name: string
  email: string
  role: 'owner' | 'admin' | 'staff'
  last_login_at?: string | null
}
