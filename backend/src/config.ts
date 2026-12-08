// Workers 版配置：从 Env binding 读取，不再有文件 IO。
// DATA_DIR / UPLOAD_DIR 已不再需要（D1 + R2 替代）。
import type { Env } from './env'

export interface Config {
  jwtSecret: string
  isProd: boolean
}

export function getConfig(env: Env): Config {
  return {
    jwtSecret: env.JWT_SECRET ?? 'dev-secret-change-me',
    isProd: env.NODE_ENV === 'production',
  }
}
