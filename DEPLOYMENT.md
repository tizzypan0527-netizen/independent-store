# 部署到 VPS（Ubuntu 22.04 / 24.04）

目标：`https://你的域名` 能打开店铺，后台能登录，支付回调能收到。

整套架构只有两个进程：

```
浏览器 ──HTTPS──> Nginx ──┬── /            ──> Next.js  (127.0.0.1:3000)
                          ├── /api/*       ──> Express  (127.0.0.1:4000)
                          └── /uploads/*   ──> Express  (127.0.0.1:4000)
```

两个进程都只监听 `127.0.0.1`，外网只能通过 Nginx 访问。

---

## 1. 服务器准备

最低配置：**1 核 2G 内存 / 20G SSD**（SQLite 很省资源，图片多了再升）。

```bash
# 安装 Node.js 22（用 NodeSource 源）
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs nginx
sudo npm i -g pnpm pm2

node -v      # 必须 >= 22.5
pnpm -v
```

> **Node 22.5 是硬要求**：后端用 Node 内置的 `node:sqlite`，低版本直接报 `ERR_UNKNOWN_BUILTIN_MODULE`。

## 2. 上传代码

```bash
sudo mkdir -p /var/www/store && sudo chown -R $USER:$USER /var/www/store
# 在本地执行（把 user@your-server 换成你的）
rsync -avz --exclude node_modules --exclude .next --exclude 'backend/data' --exclude 'backend/uploads' \
  ./ user@your-server:/var/www/store/
```

> `backend/data`（数据库）和 `backend/uploads`（上传的图）**不要覆盖**，它们是你的数据。
> 第一次部署时这两个目录不存在，程序会自动创建。

## 3. 装依赖

```bash
cd /var/www/store/backend && pnpm install
cd /var/www/store/frontend && pnpm install
```

## 4. 环境变量（可选）

后端 `backend/.env`（不建也能跑）：

```bash
PORT=4000
HOST=127.0.0.1
NODE_ENV=production
# 建议自己生成一个，别用自动生成的（换机器时会话会失效）
JWT_SECRET=把 openssl rand -hex 48 的输出粘这里
```

前台 `frontend/.env.production`：

```bash
BACKEND_URL=http://127.0.0.1:4000
```

> `JWT_SECRET` 不填时，后端会在 `backend/data/.jwt-secret` 随机生成一个。自动生成也没问题，只是**迁移服务器时要连这个文件一起搬**，否则所有人要重新登录。

## 5. 构建前台

```bash
cd /var/www/store/frontend
pnpm build
```

## 6. 用 PM2 常驻

```bash
cd /var/www/store/backend
pm2 start pnpm --name store-api -- start

cd /var/www/store/frontend
pm2 start pnpm --name store-web -- start

pm2 save
sudo env PATH=$PATH:/usr/bin pm2 startup systemd -u $USER --hp $HOME
```

`pm2 status` 里两个进程都应该是 `online`。查看日志：`pm2 logs store-api`。

## 7. Nginx 反向代理

新建 `/etc/nginx/sites-available/store`：

```nginx
server {
    listen 80;
    server_name example.com www.example.com;

    # 上传文件可能很大（视频）
    client_max_body_size 100M;

    # 接口直接打到 Express：支付 webhook 需要「原始请求体」验签，
    # 绕过 Next 的转发更安全，也少一层开销
    location /api/ {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 300s;
    }

    location /uploads/ {
        proxy_pass http://127.0.0.1:4000;
        proxy_set_header Host $host;
        expires 30d;
        add_header Cache-Control "public, immutable";
    }

    # 其余都交给 Next.js
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 300s;
    }
}
```

启用并测试：

```bash
sudo ln -s /etc/nginx/sites-available/store /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
```

> **先解析域名再申请证书**：把 `example.com` 的 A 记录指向服务器 IP，等生效。

## 8. HTTPS

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d example.com -d www.example.com
```

`certbot` 会自动改 Nginx 配置并加上 80→443 跳转，证书 90 天自动续期（`sudo certbot renew --dry-run` 可验证）。

## 9. 上线后必做的 6 件事

1. 打开 `https://你的域名/admin`，用 `backend/data/INITIAL_ADMIN.txt` 里的账号登录，**改密码**，然后删掉该文件
2. `设置 → 店铺信息 → 网站正式域名` 填 `https://你的域名`（**必须**，否则 canonical、sitemap、IndexNow、Merchant Center 全是 localhost）
3. `设置 → 结账与运费`：运费、免运费门槛、银行账号、新订单通知邮箱
4. `设置 → 在线支付`：填 Stripe / PayPal 密钥（见 [STRIPE_INTEGRATION.md](STRIPE_INTEGRATION.md)）
5. `SEO 与 GEO → 告警与周报`：填 Resend 的 API Key 和发件人，否则邮件不会真的发出去
6. `设置 → Google`：填 GSC 验证码 / GA4 ID；`SEO 与 GEO → 搜索数据` 里填服务账号 JSON，就能看关键词报表

## 10. 备份（每天一次就够）

数据只有两处：数据库文件 + 上传目录。

```bash
# 热备份：SQLite 官方的 .backup 命令，比直接 cp 安全
mkdir -p /var/backups/store
sqlite3 /var/www/store/backend/data/store.db ".backup '/var/backups/store/store-$(date +%F).db'"
tar -czf /var/backups/store/uploads-$(date +%F).tar.gz -C /var/www/store/backend uploads

# 只保留最近 14 天
find /var/backups/store -type f -mtime +14 -delete
```

放进 crontab（`crontab -e`）：

```cron
30 3 * * * sqlite3 /var/www/store/backend/data/store.db ".backup '/var/backups/store/store-$(date +\%F).db'"
35 3 * * * tar -czf /var/backups/store/uploads-$(date +\%F).tar.gz -C /var/www/store/backend uploads
```

> 如果服务器上没有 `sqlite3` 命令：`sudo apt install -y sqlite3`。
> 恢复：停掉 `store-api`，把备份的 `.db` 覆盖回去，再启动。

## 11. 更新代码

```bash
cd /var/www/store
git pull          # 或重新 rsync
cd backend && pnpm install
cd ../frontend && pnpm install && pnpm build
pm2 restart store-api store-web
```

> **改了前台页面/路由必须重新 `pnpm build`**，只 restart 不会生效。

## 12. 排错

| 现象 | 检查 |
|---|---|
| 502 Bad Gateway | `pm2 status` 是不是 online；`curl http://127.0.0.1:3000`、`curl http://127.0.0.1:4000/api/health` |
| 后台登录后立刻退出 | 反代有没有传 `X-Forwarded-Proto https`；`JWT_SECRET` 是否每次重启都变 |
| 上传图片 413 | Nginx `client_max_body_size` 调大 |
| 支付回调 400 Invalid signature | webhook 地址必须走 `/api/public/payments/stripe/webhook` 且 Nginx 没改写 body；`stripeWebhookSecret` 填的是**签名密钥**不是 API Key |
| 网站能开但样式错乱 | `pnpm build` 没跑完，或 `.next` 目录权限不对 |
| 数据库锁住 / `SQLITE_BUSY` | 别用外部工具长时间锁库；本项目是单进程写入，正常不会出现 |
| 中文乱码 | 服务器 locale `sudo locale-gen zh_CN.UTF-8 en_US.UTF-8`（一般不需要） |

## 13. 安全清单

- [ ] 已改管理员密码，`INITIAL_ADMIN.txt` 已删
- [ ] `JWT_SECRET` 已显式设置，且没有提交到 git
- [ ] 数据库和 `uploads/` 只在服务器上，不在公开目录
- [ ] Nginx 只暴露 80/443；3000/4000 只用 `127.0.0.1`
- [ ] 防火墙：`sudo ufw allow OpenSSH && sudo ufw allow 'Nginx Full' && sudo ufw enable`
- [ ] 备份在跑，并且**试过恢复**
- [ ] Stripe 用的是 `sk_live_`，webhook 密钥填对，测试过一次真实小额支付
