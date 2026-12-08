import type { Metadata } from 'next'
import { Suspense } from 'react'
import { LoginForm } from './LoginForm'

export const metadata: Metadata = { title: '登录' }

export default function LoginPage() {
  return (
    <main className="a-login">
      <Suspense>
        <LoginForm />
      </Suspense>
    </main>
  )
}
