// 后端地址：Cloudflare Workers 上的 API（本地 wrangler dev 是 8787）
const BACKEND_URL = process.env.BACKEND_URL || 'http://127.0.0.1:8787'

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // 把后端地址内联进服务端代码（process.env.BACKEND_URL），rewrites 也在构建期固化
  env: {
    BACKEND_URL: BACKEND_URL,
  },
  // Cloudflare Workers 不支持 sharp，禁用内置图片优化
  images: {
    unoptimized: true,
  },
  // sharp 仅作为可选依赖被 Next 内部引用，标记为外部包避免打包器解析原生模块
  serverExternalPackages: ['sharp'],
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
