# 快速开始（本地）

## 需要什么

- **Node.js 22.5 或更高**（后端用了 Node 内置的 `node:sqlite`，22.5 以下没有）
  ```bash
  node -v   # v22.5.0 以上
  ```
- **pnpm**（没装就 `npm i -g pnpm`）

## 1. 装依赖

```bash
cd backend && pnpm install
cd ../frontend && pnpm install
```

## 2. 启动后端（第一个终端）

```bash
cd backend
pnpm start
```

看到 `后端已启动：http://127.0.0.1:4000` 就成了。首次启动会：

- 建库 `backend/data/store.db` 并跑完所有迁移
- 建管理员账号，**初始密码写在 `backend/data/INITIAL_ADMIN.txt`**
- 种一个示例商品和一个示例分类（方便你先看效果）

## 3. 启动前台（第二个终端）

```bash
cd frontend
pnpm build
pnpm start
```

> 开发时想改代码即时生效，用 `pnpm dev`（端口也是 3000）。
> **注意**：`pnpm start` 是生产模式，改了页面/路由必须重新 `pnpm build`，否则新页面会 404。

## 4. 打开

| 地址 | 说明 |
|---|---|
| http://localhost:3000 | 英文前台（手机/平板/PC 都自适应） |
| http://localhost:3000/admin | 中文后台 |
| http://localhost:4000/api/health | 后端健康检查 |

后台账号：`backend/data/INITIAL_ADMIN.txt` 里的邮箱和密码。

## 5. 第一次进去建议先做这几件事

1. **改密码**，然后删掉 `backend/data/INITIAL_ADMIN.txt`
2. `设置 → 店铺信息`：店铺名、邮箱、货币、**网站正式域名**
3. `设置 → 结账与运费`：运费、满额免运费、银行账号、新订单通知邮箱
4. `商品`：把示例商品换成你自己的（图片、价格、库存、详情）
5. `设置 → 在线支付`：想收信用卡就填 Stripe 密钥（见 STRIPE_INTEGRATION.md）
6. 自己下一单试试：前台加购 → 结账 → 后台「订单」里应该能看到

## 常见问题

| 现象 | 原因 / 解决 |
|---|---|
| 后端报 `ERR_UNKNOWN_BUILTIN_MODULE: node:sqlite` | Node 版本太低，装 22.5+ |
| 打开 3000 端口是空白/404 | `pnpm start` 前没 `pnpm build`，或改了路由没重新 build |
| 后台一直显示「正在验证登录状态…」 | 后端没起来，或 4000 端口被占用 |
| 端口被占用 | 后端 `PORT=4001 pnpm start`；前台 `pnpm start -- -p 3001`（端口变了记得改 Nginx/环境变量） |
| 图片上传失败 | 检查 `backend/uploads/` 是否可写 |
| 邮件发不出去 | 没配 Resend（`SEO 与 GEO → 告警与周报`），订单照常创建，只是不发信 |

## 停止

两个终端各按 `Ctrl + C`。
