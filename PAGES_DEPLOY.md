# Cloudflare Pages 部署指南

本指南将帮助你通过 Cloudflare Pages 的 Git 集成部署 Next.js 前端。

## 前提条件

✅ **已完成**：
- 后端已部署到 Cloudflare Workers: `https://store-api.tizzypan0527.workers.dev`
- D1 数据库已创建并迁移完成
- R2 存储桶已创建
- 代码已提交到本地 Git 仓库

⏳ **待完成**：
- 将代码推送到 GitHub
- 在 Cloudflare 中设置 Pages 项目

## 步骤 1：推送代码到 GitHub

### 1.1 在 GitHub 上创建新仓库

1. 访问 https://github.com/new
2. 创建一个新仓库（例如：`ecommerce-store`）
3. **不要**初始化 README、.gitignore 或 license（我们已经有了）

### 1.2 推送本地代码

在项目根目录运行：

```bash
cd "D:/deepseek/独立站成功的开始"

# 添加 GitHub 远程仓库（替换为你的仓库地址）
git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPO.git

# 推送代码
git branch -M main
git push -u origin main
```

## 步骤 2：在 Cloudflare 中创建 Pages 项目

### 2.1 进入 Cloudflare Dashboard

1. 登录 https://dash.cloudflare.com
2. 选择你的账户：`tizzypan0527@gmail.com`
3. 在左侧菜单选择 **Workers & Pages**
4. 点击 **Create application** > **Pages** > **Connect to Git**

### 2.2 连接 GitHub 仓库

1. 授权 Cloudflare 访问你的 GitHub 账户
2. 选择刚才创建的仓库
3. 点击 **Begin setup**

### 2.3 配置构建设置

在设置页面填写以下信息：

**Project name**: `store-web` （或任何你喜欢的名称）

**Production branch**: `main`

**Framework preset**: 选择 **Next.js**

**Build command**:
```bash
cd frontend && pnpm install && pnpm build
```

**Build output directory**:
```
frontend/.next
```

**Root directory**: `/` （保持为根目录）

### 2.4 设置环境变量

点击 **Environment variables** 添加以下变量：

| Variable name | Value | Environment |
|--------------|-------|-------------|
| `BACKEND_URL` | `https://store-api.tizzypan0527.workers.dev` | Production & Preview |
| `NODE_ENV` | `production` | Production |
| `NODE_ENV` | `development` | Preview |
| `NODE_VERSION` | `24` | Production & Preview |

### 2.5 高级设置（可选）

在 **Build configurations** 下：

- **Node.js version**: 选择 `24` （如果选项中有的话）
- 或者确保项目根目录有 `.nvmrc` 文件（已创建，内容为 `24`）

### 2.6 开始部署

1. 点击 **Save and Deploy**
2. Cloudflare 将会：
   - Clone 你的 GitHub 仓库
   - 安装依赖
   - 构建 Next.js 应用
   - 部署到全球 CDN

部署通常需要 3-5 分钟。

## 步骤 3：验证部署

部署完成后，你会得到一个类似以下的 URL：

```
https://store-web.pages.dev
```

或者如果配置了自定义域名：

```
https://your-domain.com
```

### 验证清单：

- [ ] 首页可以正常访问
- [ ] 产品列表页面显示正常
- [ ] 管理后台可以登录（使用测试账号：admin/admin）
- [ ] API 请求正常工作（检查浏览器开发者工具的网络标签）

## 步骤 4：配置自定义域名（可选）

1. 在 Pages 项目页面，点击 **Custom domains**
2. 点击 **Set up a custom domain**
3. 输入你的域名
4. 按照提示添加 DNS 记录

Cloudflare 会自动处理 SSL 证书。

## 步骤 5：设置持续部署

现在每次你推送代码到 GitHub 的 `main` 分支，Cloudflare Pages 会自动重新部署。

预览分支：每个 Pull Request 都会自动部署到一个预览 URL。

## 常见问题

### Q: 构建失败怎么办？

A: 查看构建日志：
1. 在 Cloudflare Dashboard 中进入你的 Pages 项目
2. 点击失败的部署
3. 查看 **Build log** 获取详细错误信息

常见问题：
- Node.js 版本不匹配 → 确保 `.nvmrc` 文件存在
- 依赖安装失败 → 检查 `package.json` 和网络连接
- 构建命令错误 → 确认构建命令路径正确

### Q: API 请求 CORS 错误？

A: 检查后端 Worker 的 CORS 配置是否允许 Pages 域名。

### Q: 图片无法加载？

A: 确认：
1. `next.config.js` 中设置了 `images.unoptimized: true`
2. 图片路径正确
3. R2 存储桶的 CORS 设置正确

### Q: 如何查看部署日志？

A: 在 Cloudflare Dashboard 中：
1. Workers & Pages > 你的项目
2. 点击任何部署记录
3. 查看详细日志

## 下一步

部署成功后，你可以：

1. **配置监控**：设置 Cloudflare Analytics 和 Web Analytics
2. **性能优化**：启用 Cloudflare 的性能功能（Argo、Image Resizing 等）
3. **安全设置**：配置 WAF 规则、Rate Limiting
4. **备份策略**：定期备份 D1 数据库

## 技术支持

- Cloudflare Pages 文档: https://developers.cloudflare.com/pages/
- Next.js on Cloudflare: https://developers.cloudflare.com/pages/framework-guides/nextjs/
- 社区论坛: https://community.cloudflare.com/

---

**部署状态**：
- ✅ 后端：已部署
- ⏳ 前端：等待 Git 推送后在 Cloudflare Pages 中配置

祝部署顺利！🚀
