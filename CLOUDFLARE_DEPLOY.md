# 部署到 Cloudflare（Workers + D1 + R2 + Pages）

本文档描述把这个独立站完整部署到 Cloudflare 边缘的全部步骤。

---

## 前提

- 有 Cloudflare 账号（免费额度够用；生产建议升 Workers Paid，$5/月）
- 本机安装了 Node.js 18+ 和 pnpm
- 安装 Wrangler：`npm install -g wrangler`
- 登录：`wrangler login`

---

## 步骤 1：创建 D1 数据库

```bash
cd backend
wrangler d1 create store
```

把输出里的 `database_id` 填进 `backend/wrangler.toml`：

```toml
[[d1_databases]]
binding = "DB"
database_name = "store"
database_id = "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"   # ← 粘在这里
```

---

## 步骤 2：创建 R2 存储桶（图片/视频）

```bash
wrangler r2 bucket create store-uploads
```

`wrangler.toml` 里的 `bucket_name = "store-uploads"` 已预填，不用改。

---

## 步骤 3：运行数据库迁移

```bash
# 本地（开发时）
wrangler d1 migrations apply store --local

# 生产
wrangler d1 migrations apply store
```

---

## 步骤 4：设置密钥

```bash
# JWT 签名密钥（必须，建议 openssl rand -hex 48 生成）
wrangler secret put JWT_SECRET

# 可选：预设管理员账号（否则部署后自动生成随机密码，在 wrangler tail 日志里查看）
wrangler secret put ADMIN_EMAIL      # 例如 admin@yourstore.com
wrangler secret put ADMIN_PASSWORD   # 至少 10 位
```

---

## 步骤 5：部署后端 Worker

```bash
cd backend
pnpm install
wrangler deploy
```

部署成功后会给出 Worker 地址，格式类似：
`https://store-api.<YOUR_SUBDOMAIN>.workers.dev`

---

## 步骤 6：部署前台（Cloudflare Pages + OpenNext）

```bash
cd frontend
pnpm install
```

把后端地址填进 `frontend/wrangler.toml`：

```toml
[vars]
BACKEND_URL = "https://store-api.<YOUR_SUBDOMAIN>.workers.dev"
```

然后构建并部署：

```bash
npx opennextjs-cloudflare build
wrangler pages deploy
```

---

## 步骤 7：绑定自定义域名

在 Cloudflare Dashboard → Workers & Pages → 你的项目 → Custom domains，
分别给后端和前台绑上你的域名：

- `api.yourstore.com` → 后端 Worker
- `www.yourstore.com`（或根域）→ 前台 Pages

---

## 步骤 8：首次登录必做

1. 打开 `https://www.yourstore.com/admin`
2. 账号密码：`wrangler tail` 日志里看，或你在步骤 4 设置的值
3. **改密码**（设置 → 账号）
4. 设置 → 店铺信息 → 把网站域名填成你的正式域名（`https://www.yourstore.com`）
5. 设置 → 在线支付 → 填 Stripe / PayPal 密钥

---

## 本地开发工作流

```bash
# 终端 1：后端
cd backend
wrangler d1 migrations apply store --local
wrangler dev          # http://127.0.0.1:8787

# 终端 2：前台（开发时仍用 Next.js dev server，代理到本地 Worker）
cd frontend
pnpm dev              # http://127.0.0.1:3000  （代理 /api → :8787）
```

---

## 迁移现有数据

如果你本地已经有数据（`backend/data/store.db`），可以用以下方式导入：

```bash
# 1. 导出本地 SQLite 为 SQL
sqlite3 backend/data/store.db .dump > local_data.sql

# 2. 检查 / 编辑 SQL（去掉不兼容 D1 的语句，如 PRAGMA）

# 3. 导入到 D1 生产库
wrangler d1 execute store --file=local_data.sql

# 4. 上传图片到 R2
# 用 Cloudflare Dashboard 或 wrangler r2 object put 批量上传
# backend/uploads/ 下的所有文件都需要上传到 R2 的对应路径
```

---

## 备份

D1 没有自动在 Worker 内备份的接口，需要在本地/CI 执行：

```bash
wrangler d1 export store --output backup-$(date +%F).sql
```

建议放进 GitHub Actions 每日执行，存到 Artifact 或 R2 的 `backups/` 前缀下。

---

## 费用参考（Cloudflare 2026 价目）

| 服务 | 免费额度 | 超出单价 |
|---|---|---|
| Workers | 10万 请求/天 | $0.30/百万请求 |
| D1 | 500万 读/天，10万 写/天 | $0.001/百万读，$1/百万写 |
| R2 | 10 GB 存储，10万 Class A 操作/月 | $0.015/GB，$4.5/百万 Class A |
| Pages | 无限部署，500 构建/月 | 免费 |

普通独立站的初期流量免费额度完全够用。

---

## 注意事项

- **bcrypt rounds = 8**：Workers 的 CPU 时间有限制，8 轮约 50-100ms，足以防暴力破解
- **node:async_hooks**：需要在 `wrangler.toml` 中保留 `compatibility_flags = ["nodejs_compat"]`
- **图片优化**：sharp 不支持 Workers，原图直接存 R2；如需 WebP 转换，启用 Cloudflare Images（付费功能）
- **Stripe webhook**：回调地址设置为 `https://api.yourstore.com/api/public/payments/stripe/webhook`
