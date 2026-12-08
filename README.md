# E-Commerce Store - Cloudflare Full Stack

完整的电商独立站，前后端全部部署在 Cloudflare 上。

## 技术栈

### 后端
- **Cloudflare Workers** - 无服务器运行时
- **Hono** - 轻量级 Web 框架
- **D1** - Cloudflare SQL 数据库
- **R2** - 对象存储（图片/文件）

### 前端
- **Next.js 15** - React SSR 框架
- **Cloudflare Pages** - 静态站点托管和 SSR

## 项目结构

```
.
├── backend/           # Cloudflare Worker API
│   ├── src/          # 源代码
│   ├── migrations/   # D1 数据库迁移
│   └── wrangler.toml # Worker 配置
│
├── frontend/         # Next.js 前端
│   ├── src/         # 源代码
│   ├── public/      # 静态资源
│   └── wrangler.toml # Pages 配置
│
└── CLOUDFLARE_DEPLOY.md  # 详细部署指南
```

## 已部署服务

- **后端 API**: `https://store-api.tizzypan0527.workers.dev`
- **前端**: 待通过 Git 部署

## 本地开发

### 后端
```bash
cd backend
pnpm install
pnpm dev  # 运行在 http://localhost:8787
```

### 前端
```bash
cd frontend
pnpm install
pnpm dev  # 运行在 http://localhost:3000
```

## 部署到 Cloudflare

### 后端（已完成）
```bash
cd backend
wrangler deploy
```

### 前端（通过 Cloudflare Pages）
1. 将此仓库推送到 GitHub
2. 在 Cloudflare Dashboard 中创建 Pages 项目
3. 连接 GitHub 仓库
4. 配置构建设置：
   - **Framework preset**: Next.js
   - **Build command**: `cd frontend && pnpm install && pnpm build`
   - **Build output directory**: `frontend/.next`
   - **Root directory**: `/`
   - **Node version**: `24`

5. 添加环境变量：
   - `BACKEND_URL`: `https://store-api.tizzypan0527.workers.dev`
   - `NODE_ENV`: `production`

详细部署步骤请参考 `CLOUDFLARE_DEPLOY.md`

## 功能特性

- 产品管理（CRUD）
- 购物车和结账
- 订单管理
- 用户认证
- 评论系统
- SEO 优化
- 图片优化（禁用 sharp，使用 unoptimized 模式）
- 响应式设计

## 数据库

D1 数据库已初始化，包含以下表：
- products（产品）
- orders（订单）
- users（用户）
- reviews（评论）
- 等...

## 注意事项

- Next.js 配置已设置 `images.unoptimized: true` 以兼容 Cloudflare Workers
- 所有 API 请求通过 `/api` 路径代理到后端 Worker
- 上传的文件存储在 R2 bucket: `store-uploads`

## License

MIT
