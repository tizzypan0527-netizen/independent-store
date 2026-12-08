// 后端地址：Cloudflare Workers 上的 API（本地 wrangler dev 是 8787）
const BACKEND_URL = process.env.BACKEND_URL || 'http://127.0.0.1:8787'

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // Cloudflare Workers 不支持 sharp，禁用内置图片优化
  images: {
    unoptimized: true,
  },
  // 浏览器只访问 Next.js（同源），由它把 /api 和 /uploads 转给后端 Worker
  // beforeFiles：优先于页面路由匹配，避免被前台的兜底 404 路由拦截
  async rewrites() {
    return {
      beforeFiles: [
        { source: '/api/:path*', destination: `${BACKEND_URL}/api/:path*` },
        { source: '/uploads/:path*', destination: `${BACKEND_URL}/uploads/:path*` },
      ],
    }
  },
  experimental: {
    proxyTimeout: 300_000,
  },
}

module.exports = nextConfig
