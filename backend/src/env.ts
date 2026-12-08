// Cloudflare Workers bindings — accessed via c.env in every Hono handler

export interface Env {
  /** Cloudflare D1 database (replaces node:sqlite) */
  DB: D1Database
  /** Cloudflare R2 bucket for uploaded media (replaces local uploads/) */
  BUCKET: R2Bucket
  /** JWT signing secret — set via: wrangler secret put JWT_SECRET */
  JWT_SECRET: string
  /** Set to "production" in wrangler.toml [vars] */
  NODE_ENV?: string
  /** Optional: pre-set admin email for first-time setup */
  ADMIN_EMAIL?: string
  /** Optional: pre-set admin password for first-time setup */
  ADMIN_PASSWORD?: string
  [key: string]: string | D1Database | R2Bucket | undefined
}
