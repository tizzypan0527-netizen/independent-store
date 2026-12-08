# 项目状态（交接速查）

> 用途：上下文压缩后靠这份文件快速恢复记忆。每次完成一个阶段就更新这里。
> 最后更新：阶段 8（后台补完 A–E 五组）全部完成，见文末「八、后台补完」。

## 一、技术栈与运行方式

- **前台 + 后台**：Next.js 15.5.28（App Router，服务端渲染）+ React 19.2.9 + TypeScript，在 `frontend/`
- **后端**：Express 4.21 + `node:sqlite`（Node 内置，无需装数据库），在 `backend/`，端口 **4000**
- **数据库文件**：`backend/data/store.db`（备份就复制这个文件）
- **上传目录**：`backend/uploads/`（通过 `/uploads/...` 访问）
- **Node.js**：用系统内置的 `C:\Users\admin\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe`（v24），本机没装全局 node
- **包管理**：内置 pnpm，registry 用 `https://registry.npmmirror.com`

### 启动命令（两个都要开）

```powershell
$env:PATH = "C:\Users\admin\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin;$env:PATH"

# 后端
cd backend; node .\node_modules\tsx\dist\cli.mjs src/index.ts

# 前台（先构建，或改用 next dev）
cd frontend; node .\node_modules\next\dist\bin\next build
cd frontend; node .\node_modules\next\dist\bin\next start -p 3000 -H 127.0.0.1
```

- 前台：http://127.0.0.1:3000/　后台：http://127.0.0.1:3000/admin
- 后台首次登录账号密码在 `backend/data/INITIAL_ADMIN.txt`（随机生成，未写进日志）
- 类型检查：各自目录 `node .\node_modules\typescript\bin\tsc --noEmit`

## 二、重要约定

- **前台是英文**（面向海外买家），所有前台文案集中在 `frontend/src/lib/i18n.ts`（`export const t`）。后台界面是中文。
- 风格令牌在 CSS 变量里，样式按 `.store` / `.admin` 作用域隔离，统一在 `frontend/src/app/layout.tsx` 引入。
- 后台深浅色主题：`<html data-admin-theme>` + localStorage，启动脚本在 `components/admin/theme.tsx`。
- 富文本(Tiptap 2.27.3)白名单清洗在 `backend/src/media.ts` → `sanitizeContent()`，只允许 YouTube/Vimeo iframe。
- 销售方式 `products.sales_mode`：`retail`(只零售) / `inquiry`(只询盘) / `both`(都显示)；`hide_price` 时显示 "Price on request"、结构化数据不输出价格；`moq` 最小起订量。
- 数据库迁移：`backend/src/db.ts` 里的 `migrations[]` 数组，靠 `PRAGMA user_version` 记录进度。**只能往后追加，不要改已发布的条目**。当前 version = 4。
- slug 规则：改名不改网址（编辑时留空则保留原 slug）；显式修改会校验唯一；中文/英文都转成连字符形式。

## 三、已完成的阶段

### 阶段 1：底座
- 后端 Express + SQLite：用户/分类/商品/页面/媒体/设置表，管理员 JWT 登录（httpOnly + SameSite=Strict cookie，登录限流）
- 媒体上传（图片/视频，拖拽、Alt 编辑、删除文件）
- 前台 Next.js 服务端渲染：首页、全部商品、分类页、商品详情、内容页、购物车
- 完整 SEO 输出：TKD、canonical、OG/Twitter、JSON-LD（Organization/WebSite/Product/FAQPage/BreadcrumbList/WebPage）、要点摘要、FAQ 区块
- 后台框架：侧边栏、深浅色、概览、媒体库、设置、占位模块

### 阶段 2：商品 + 分类
- 商品列表：状态标签+计数、搜索、分类筛选、排序、分页、批量操作（上下架/归档/推荐/删除/切销售方式）
- 商品编辑：Tiptap 富文本（H2-H4/表格/图片/YouTube/Vimeo/本地视频/HTML源码）、图片多选带 Alt、视频、价格库存、URL 别名、TKD、H1、要点摘要、FAQ、SEO/GEO 检查清单、未保存提醒
- 分类：多级、排序、TKD/H1/描述/图片、防循环、搜索结果预览

### 阶段 2.5：询盘（零售+询盘双模式）
- 商品页询盘表单（姓名/邮箱/公司/电话/国家/数量/需求），防垃圾（蜜罐+提交速度+IP 限流 10/小时），错误提示英文
- 后台「询盘」收件箱：状态（新/已联系/已报价/已成交/未成交/垃圾）、搜索、详情、邮件回复链接、内部备注、批量、CSV 导出（带 BOM，防公式注入）
- 概览页显示新询盘数量与最新询盘

### 阶段 3：内容管理 + 前台英文
- 前台全站改英文，`lang="en"`
- 页面管理（内容 → 页面）：CRUD，发布后出现在页脚
- 博客（内容 → 博客）：列表 + 编辑（封面/Alt/作者/标签/摘要/要点/FAQ/TKD）、前台 `/blog`、`/blog/[slug]` 带 BlogPosting 结构化数据
- 在线商店（/admin/online-store）：首页大图区（小标签/大标题H1/副标题/按钮/图片+Alt）、首页板块开关（分类、最新博客、推荐标题）、顶部导航菜单自定义（最多 12 项，过滤 `javascript:` 等不安全链接，留空用默认菜单）

### 阶段 4：SEO + GEO 文件（已完成）
- `sitemap.xml`：由数据库内容自动生成（首页、商品列表、分类、商品、博客、页面），带 lastmod/priority
- `robots.txt`：自动生成（禁后台/接口/购物车），在线追加自定义规则，12 个 AI 爬虫逐个允许/禁止
- `llms.txt` + `llms-full.txt`：给 AI 的站点索引和全文合集，开头介绍可自定义
- 页面 Markdown 版本：`/products/x.md`、`/collections/x.md`、`/blog/x.md`、`/pages/x.md`（中间件改写 → `/md/[...path]` 路由）
- 301 重定向管理（后台 → SEO 与 GEO → 301 重定向）：循环/重复校验、命中计数；`frontend/src/middleware.ts` 执行真正的 301
- SEO/GEO 健康检查：TKD、正文长度、FAQ、要点、图片 Alt、半年未更新、重定向链/断链，给 0-100 分
- IndexNow：生成 Key、`/api/public/indexnow-key.txt` 校验文件、发布商品/页面/文章后自动推送，也可手动推送全站
- 新增迁移 5：`redirects` 表；新增设置项 `llmsIntro`、`robotsCustom`、`aiCrawlerPolicy`、`indexNowEnabled`、`indexNowKey`、`aiEnabled`、`aiBaseUrl`、`aiModel`、`aiApiKey`
- **AI 助手（阶段 4 内）**：后台「SEO 与 GEO → AI 助手」填兼容 OpenAI 的接口（默认 DeepSeek：`https://api.deepseek.com` + `deepseek-chat`）
  - 一键补全缺失的 Meta 标题/描述/H1/要点/FAQ（每次最多 5 个页面，只补空的和过短的，不覆盖已有文案）
  - 生成 llms.txt 介绍、生成 robots.txt 补充规则、按旧网址推荐跳转目标
  - 代码：`backend/src/ai.ts`（调用）、`backend/src/seo-ai.ts`（提示词与写库）
- 后台 SEO 每个标签都有独立网址：`/admin/seo`、`/admin/seo/audit`、`/admin/seo/content`、`/admin/seo/redirects`、`/admin/seo/robots`、`/admin/seo/crawlers`、`/admin/seo/llms`、`/admin/seo/indexnow`、`/admin/seo/assistant`

### 阶段 4 · V1 站点诊断（已完成）
- **问题扫描**（`/admin/seo/audit`）：404 失效网址（含命中次数、一键建 301、删除记录）、断链（正文站内链接 + 图片）、重复标题/描述、标题层级跳级、结构化数据缺失、sitemap 问题、canonical/网址规范
- **内容与图片**（`/admin/seo/content`）：每个页面的内容评分（0–100，列出扣分项）、图片 SEO（缺 Alt/超 300KB/非 WebP，含正文插图）、孤儿页、现有内链清单
- **robots 规则测试器**（`/admin/seo/robots`）：输入路径+爬虫，按 Google 语义（最长匹配、同长 Allow 优先）判断能否抓取
- **RSS**：`/blog/rss.xml`
- **数据来源**：`backend/src/seo-audit.ts`（审计引擎）、`backend/src/monitor.ts`（404 与爬虫记录）；前台中间件上报 `/api/public/track`，中间件从 `/api/public/routing` 拿跳转表+已知路径+爬虫名单（缓存 5 秒）
- 迁移 6：`not_found_log`、`bot_hits` 两张表（爬虫日志表已建，V2 接界面）
- 修复的一个真实问题：robots.txt 里 AI 爬虫分组原本没有重复 `Disallow: /admin`，按 Google 规则 AI 爬虫实际能抓后台；现在每组都带上了后台/接口/购物车的禁止规则

### 阶段 4 · V2 监测与告警（已完成）
- **AI 爬虫日志**（`/admin/seo/bots`）：按天趋势（爬虫/引荐两条）、爬虫排行、AI 引荐来源、访问明细（可按类型筛选+分页）、清空日志；时间范围 7/14/30/90 天
- **性能指标**（`/admin/seo/vitals`）：真实访客的 Core Web Vitals（LCP/CLS/INP/FCP/TTFB），显示 p75、中位数、样本数、良好率、手机 vs 电脑拆分、最慢页面排行；可暂停采集/清空
  - 采集脚本 `frontend/src/components/store/VitalsReporter.tsx`：原生 PerformanceObserver，无第三方依赖，用 `sendBeacon` 上报，只记路径+数值（不记 IP/Cookie），后台页面不采集
  - p75 用**线性插值**计算（不是"取第 N 个"）：样本少时后者会低估长尾，把 5.6 秒的糟糕访问误判成"良好"
- **变更历史**（`/admin/seo/history`）：保存商品/页面/文章时自动快照，列出改了哪些字段、字段级「改之前 / 现在」对比、一键恢复
  - 只跟踪内容和 SEO 字段（标题/描述/关键词/H1/正文/要点/FAQ/图片等），价格库存不进历史，避免误恢复
  - 恢复动作本身也会记一条历史，可以反悔；每个对象最多保留 50 条
- **告警与周报**（`/admin/seo/alerts`）：失效网址累计命中超过阈值时提醒（24 小时内不重复），每周自动发诊断周报；可发测试邮件、预览周报、手动触发
  - 发信走 Resend HTTP 接口（不装依赖）：填 `Resend API Key` + 发件人 + 收件人。**不填也能用**——只在后台留记录，页面会提示未配置
  - 后端定时器每 30 分钟自动检查（`startAlertScheduler`，启动 2 分钟后首次运行）
- 迁移 7：`web_vitals`、`revisions`、`alert_log` 三张表
- 新增设置项：`vitalsEnabled`、`alertEnabled`、`alertTo`、`alertFrom`、`resendApiKey`、`alertNotFoundHits`、`weeklyReportEnabled`
- 新增接口：`/api/public/vitals`（性能上报）、`/api/admin/seo/{bots,vitals,revisions,alerts}` 及各自的子操作
- 新增后台标签页：`/admin/seo/bots`、`/admin/seo/vitals`、`/admin/seo/history`、`/admin/seo/alerts`（SEO 面板现在共 13 个标签）

## 四、剩余事项（都需要你提供账号或操作）

| 事项 | 说明 |
|---|---|
| **上线部署** | 买域名 → 解析 → HTTPS → 用 `DEPLOYMENT.md` 里的 PM2 + Nginx 方案跑起来。`设置 → 网站正式域名` 填成 `https://你的域名`，IndexNow / Merchant Center / canonical 才会生效 |
| 收款（可选） | Stripe / PayPal 代码已经写完，把密钥填进 `设置 → 在线支付` 就能用；沙箱可先测。需要你注册账号 |
| 微信支付（可选） | 小程序里收款必须接微信支付（企业主体 + 商户号 + 证书），本轮没做 |
| 小程序上线 | 代码在 `miniprogram/`，需要你的 AppID + 已备案 HTTPS 域名 + 类目资质，见 `miniprogram/README.md` |

### 阶段 5 订单 / 客户 / 结账（已完成）
- **前台结账**（`/checkout`，英文）：联系信息 + 收货地址 + 付款方式 + 订单备注 + 实时金额预览；提交成功后显示订单号、下一步怎么做、以及带 token 的查单链接
- **顾客查单**（`/orders`、`/orders/[number]`）：订单号 + 邮箱，或下单时返回的随机 token；**不带凭证一律 404**，防止被人遍历订单号
- **后台订单**（`/admin/orders`）
  - 列表：按状态分组（带计数）、搜索订单号/邮箱/姓名、付款状态筛选、下单日期区间、分页、CSV 导出（带 BOM 防 Excel 乱码）
  - 顶部统计：今日 / 近 7 天 / 近 30 天成交额、待发货数、未付款数
  - 详情：商品明细与合计、顾客与收货地址、顾客备注、操作记录时间线、改发货状态、改付款状态、填物流单号与查询链接、内部备注、重发邮件、删除
  - 状态机：`pending → paid → processing → shipped → delivered`，另有 `cancelled` / `refunded`；**已取消的订单不能改回其他状态**（防止库存被重复扣减/退还）
- **后台客户**（`/admin/customers`）：游客下单自动建档（邮箱唯一），显示订单数、累计消费、首次/最近下单；详情页可看该客户全部订单、加备注
- **库存联动**：下单立即扣库存；取消订单或删除订单时按商品维度还回去（只还一次）
- **安全要点（重要）**
  - 价格、运费、总价**全部服务端按数据库重新计算**，前端传来的 price/unitPrice 一律忽略——防止改 localStorage 一元买走
  - 只询盘（`sales_mode=inquiry`）和询价（`hide_price`）的商品不能在线下单，返回明确提示
  - 下单接口限流：同 IP 每小时 20 单，且 `skipFailedRequests`——**校验失败（输错邮箱等）不计数**，避免真实顾客手滑被锁
  - 订单删除/取消都会让库存回到正确值，测试覆盖过
- **邮件**：下单后给顾客发确认邮件、给店主发新订单提醒（复用 Resend 配置，收件人可用 `orderNotifyEmail` 指定）；没配 Resend 时订单照常创建，只是不发信
- 迁移 9：新建 `customers` 表；`orders` 补 `customer_id`/`company`/`shipping_name`/`tracking_number`/`tracking_url`/`shipping_method`/`source_url`/`referrer`/`view_token`/`emails_sent`
  - **沿用了迁移 3 就存在的 `orders`/`order_items`/`order_tracking`/`email_logs` 旧表**，没有另起一套；补索引时用 `CREATE INDEX IF NOT EXISTS`（旧表已经有同名索引，重复创建会让迁移失败回滚）
- 新增设置项：`checkoutEnabled`、`shippingFlatRate`、`freeShippingOver`、`paymentBankTransfer`、`paymentCod`、`bankTransferNote`、`bankDetails`、`orderNotifyEmail`
- 新增模块：`backend/src/orders.ts`（下单/查询/状态机/客户/CSV）、`backend/src/mailer.ts`（统一发信，告警和订单共用）
- 新增接口：`GET /api/public/checkout-config`、`POST /api/public/orders`、`GET /api/public/orders/:number`；后台 `/api/admin/orders*`、`/api/admin/customers*`
- 概览页（`/admin`）已改成销售视角：今日/近 7 天成交、待发货与未付款、最新订单

**这一阶段的边界**：没有接在线支付网关。银行转账和货到付款都是「下单后人工确认收款」，适合先跑起来；
要自动收款需要接 Stripe / PayPal（要你提供账号和密钥），这是下一个可选阶段。


### 阶段 4 · V3 关键词 / AI 可见性 / 搜索数据 / 商品 Feed（已完成）
- **关键词与内链**（`/admin/seo/keywords`）
  - 选一个商品/页面/文章，AI 给出搜索意图、核心关键词、长尾词、建议标题与描述（可复制）
  - 内容大纲：可以针对已有页面补结构，也可以只给主题从零生成；要求含"回答具体买家问题"和"怎么选"两类小节
  - 内链建议：规则扫描「正文提到了某页但没链过去」，给出锚文本和可直接粘贴的 `<a>` 代码；可再用 AI 优化锚文本
- **AI 可见性自检**（`/admin/seo/visibility`）：10 项 GEO 打分（llms.txt 介绍、AI 爬虫放行、FAQ 覆盖、要点覆盖、正文深度、sitemap、正式域名、Markdown 版本、IndexNow、结构化数据），每项给出当前情况、怎么改、跳转入口
- **搜索数据**（`/admin/seo/search-data`）：GSC / GA4 用**服务账号**接入（不需要 OAuth 回调），Bing 用 API Key
  - GSC：点击/展示/点击率/平均排名、热门搜索词、表现最好的页面
  - GA4：会话/用户/浏览量/转化
  - Bing：提交 sitemap、搜索词表现
  - 接口结果缓存 60 分钟（`api_cache` 表），避免触发配额
  - 「测试连接」会去 GSC 列资源，比对失败时列出这个服务账号实际能看到的资源，比单看 403 好排查
- **商品 Feed**（`/admin/seo/feed`）：Google Merchant Center 标准 RSS 2.0 Feed（`/feed/google-merchant.xml`）
  - 输出 g:id/title/description/link/image_link/availability/price/condition/brand/mpn/product_type
  - 描述自动转纯文本；缺主图或缺价格的商品**主动排除**并列出原因（否则会被 Merchant Center 拒收）
  - 开关关闭时返回 404，避免 Merchant Center 抓到空文件
- 迁移 8：`seo_ai_results`（AI 结果留档）、`api_cache`（外部接口缓存）
- 新增设置项：`merchantFeedEnabled`、`merchantFeedBrand`、`merchantFeedCondition`、`googleServiceAccount`、`gscProperty`、`ga4PropertyId`、`bingApiKey`
- SEO 面板现在共 17 个标签，标签栏可横向滚动
- **顺手修掉的真实问题**：AI 接口用的是**推理模型**（`deepseek-V4-flash`），原来的 `max_tokens` 太小（测试 300、llms 介绍 300、robots 规则 200），
  隐藏的 reasoning 会先把预算吃光导致正文为空，表现就是「点测试连接报错，但其实配置是对的」。
  现在测试提到 2000、llms/robots 提到 1200、关键词/大纲/锚文本 1500–2500。

## 五、已知问题 / 注意事项

- **文档**：根目录 `README.md`、`DEPLOYMENT.md`、`STRIPE_INTEGRATION.md` 已按真实技术栈（Express + SQLite + Next）重写；早期 PostgreSQL 方案的 `docker-compose.yml`、两个 `Dockerfile`、`backend/database-schema.sql`、`TESTING_OPTIMIZATION.md` 已删除（内容全错，留着会误导）。
- `frontend/next.config.js` 里 `output: 'standalone'` 需要 `NEXT_STANDALONE=1` 才启用（Windows 普通权限下创建符号链接会失败 EPERM）。
- 数据库里还有两张**不是本项目代码写的**空表（reviews / wishlists），是迁移 3 带来的，目前没用。`orders`/`order_items`/`order_tracking`/`email_logs` 已被阶段 5 正式沿用，`coupons` 已被阶段 7 正式沿用，**不要再另建订单表或优惠券表**。
- **在线支付已接但默认关闭**：Stripe / PayPal 的代码路径、回调验签、幂等都已实现并测过（见文末），但需要你在 `设置 → 在线支付` 里填密钥并打开开关，结账页才会出现这两个选项。没配密钥时前台只显示银行转账和货到付款。
- 前台 `dynamic = 'force-dynamic'`，每次请求读最新数据；后台改完前台刷新即可见。
- `frontend/pnpm-workspace.yaml` 里锁定了所有 Tiptap 包为 2.27.3（早期出现过 2.10/2.27 混装导致构建失败）。
- 页面样式与点击交互无法在终端里验证，需要你在浏览器里实际点一遍。
- **重定向缓存**：`frontend/src/middleware.ts` 对重定向表缓存 5 秒，后台新增重定向后最多 5 秒生效。
- **IndexNow / Feed / GSC 需要正式域名**：`设置 → 站点网址` 要填真实域名，`localhost` 提交会被搜索引擎忽略，Merchant Center 也抓不到。
- **改了前端路由或页面后必须重新 `next build`**：`next start` 不会热更新，新增的 `/feed/google-merchant.xml` 这类路由不重建就会一直是 404。
- 两个服务由我这边后台任务托管，会话结束会停，重新启动即可。

## 六、本轮新增：阶段 6 / 阶段 7 / 在线支付 / 自适应 / PWA / 小程序

### 阶段 6：数据分析（`/admin/analytics`）
- 后端 `backend/src/analytics.ts`：`analyticsOverview(days)` 一次返回 KPI + 每日序列 + 热销商品 + 转化漏斗 + 付款方式 + 国家分布 + 折扣码效果 + 库存预警；`salesCsv(days)` 导出带 BOM 的 CSV
- 口径：**收入只算 `paid/processing/shipped/delivered`**，取消/退款不计入；订单数含未付款，用来算付款率；日期按 **UTC** 切分（每天 0 点 UTC）
- 接口：`GET /api/admin/analytics?days=7|30|90`、`GET /api/admin/analytics/export?days=N`
- 前端：纯 CSS 柱状图（无图表库）+ 漏斗条 + 与上一周期对比的涨跌；无数据时显示空状态，不留白板
- 顺手修：后台没有 `--accent-2` 变量，原来的 `linear-gradient(..., var(--accent-2))` 整条声明失效，**图表柱子是隐形的**，改成单色 `var(--accent)`

### 阶段 7：折扣码（`/admin/discounts`）
- 后端 `backend/src/coupons.ts`：百分比 / 固定金额、最低订单额、最多抵扣、可用次数、有效期、启停、备注；`validateCoupon()` 校验、`redeemCoupon()` 核销、`releaseCoupon()` 退还、`couponPerformance()` 效果统计
- **沿用迁移 3 的 `coupons` 表**（字段刚好够用），没有新增迁移，`user_version` 仍是 9
- 核销放在下单事务里，用条件 UPDATE（`used_count < max_uses`）——**两个人同时用最后一张券不会超发**，抢不到就整单回滚
- 订单取消/删除会**退还核销次数**；订单表原有的 `discount_amount`/`coupon_id`/`coupon_code` 正式启用
- 接口：`GET/POST /api/admin/coupons`、`PUT/DELETE /api/admin/coupons/:id`、`POST /api/public/coupons/validate`（只回「能不能用、便宜多少」，不暴露券列表）
- 折扣按**商品小计**算，折后小计决定免运费门槛；前端只传「码」，金额服务端重算
- 询盘邮件提醒：`backend/src/inquiries.ts` 新增 `notifyNewInquiry()`，收件人优先级 `inquiryNotifyEmail → orderNotifyEmail → alertTo → contactEmail`，发信失败不影响询盘入库

### 在线支付（Stripe + PayPal）
- 后端 `backend/src/payments.ts`：不装 SDK，直接调 HTTP 接口
  - Stripe：创建 Checkout Session（`Idempotency-Key` 防重复建单）、**webhook 验签**（HMAC-SHA256 + 5 分钟时间窗 + 常量时间比较）、`confirmStripeSession()` 兜底查单
  - PayPal：OAuth 取 token → 建单 → 买家回跳时 `capture` 扣款（`ORDER_ALREADY_CAPTURED` 按成功处理）
  - 金额换算 `minorUnits()` 处理日元等零小数货币；`amountString()` 避免浮点尾巴
- 回调统一走 `orders.markOrderPaid()`：**幂等**（重复回调不重复记账），已取消的订单收到付款只记一条待人工核对的事件
- 路由：`POST /api/public/payments/stripe/webhook`（原始 body 验签，`index.ts` 里在 `express.json` 之前挂了 `express.raw`）、`POST /api/public/payments/stripe/confirm`、`GET /api/public/payments/paypal/return`
- 下单流程：先建订单（占库存）→ 再去网关拿跳转地址；**拿不到地址就把订单删掉并回滚库存**，不留占库存的死单；0 元订单（100% 折扣 + 免运费）直接标为已付款
- 新增设置：`paymentStripe`、`stripeSecretKey`、`stripePublishableKey`、`stripeWebhookSecret`、`paymentPaypal`、`paypalClientId`、`paypalClientSecret`、`paypalMode`、`inquiryNotifyEmail`
- 没填密钥时结账页**不会**出现卡片/PayPal 选项（服务端只认「开关 + 密钥都在」）
- 设置页新增「在线支付」分组，带**测试密钥**按钮（`POST /api/admin/payments/test`，Stripe 查余额、PayPal 换 token）

### 全站自适应（手机 / 平板 / PC）
- 新增 `frontend/src/styles/responsive.css`（断点 1024 / 900 / 640 / 420），`admin-analytics.css`
- 手机端顶部导航收进**抽屉菜单**（新组件 `MobileNav.tsx`，支持 Esc 关闭、路由切换自动收起、`aria-expanded`）
- 商品列表手机两列；购物车行缩略图变小、操作区换行；结账页表单在前、金额汇总在后（避免没填地址就先看到「提交订单」）；输入框在手机上强制 16px（iOS 不会自动放大）
- 后台侧边栏本来就是抽屉，本轮补了表格横向滚动、按钮换行、卡片单列
- **顺手修的两个真 bug**：
  - `.store .footer-grid { padding: 48px 0 }` 把 `.wrap` 的左右内边距清零了，手机上页脚文字贴边；改成只设上下 padding
  - `.store .btn` 没有背景色，非主按钮（Apply / Continue shopping 等）在深色主题上显示成浏览器默认浅灰；补上 `background/ color / border`

### PWA（可添加到手机主屏幕）
- `frontend/src/app/manifest.ts` → `/manifest.webmanifest`；图标在 `frontend/public/icons/`（192/512/maskable，脚本生成）
- `frontend/public/sw.js`：导航走「网络优先 + 离线兜底 `/offline`」，静态资源走「缓存优先」；**`/api` 和 `/admin` 永不缓存**
- `ServiceWorkerRegistrar.tsx` 只在 production 注册
- 根布局补了 `viewport`（`device-width`、`themeColor`）和 apple-touch-icon

### 微信小程序（`miniprogram/`）
- 4 个页面：商品列表、商品详情（含**询盘表单**）、购物车、结账（含折扣码 + 下单成功）
- 调用同一套 `/api/public/*`，所以小程序下的单和网页端是同一份数据
- **未运行验证**：需要你的 AppID + https 域名才能导入微信开发者工具，我这边没有。详见 `miniprogram/README.md` 的「已知限制」（小程序里 Stripe/PayPal 走不通，要收款得接微信支付）

### 本轮的验证
- `phase67-test.mjs` **50/50**：折扣码 CRUD（重复码 409、百分比 >100 拒绝、结束早于开始拒绝）、门槛/封顶/过期/停用/一次性券、用券下单金额与折扣、核销次数增减与退还、无效码下单 400、0 元订单直接已付、Stripe webhook **错误签名/缺签名/过期时间戳全部拒收、正确签名通过并把订单改成已付款、重复回调幂等**、询盘提交、数据分析接口与 CSV BOM
- `e2e.mjs` **14/14**：真实浏览器（CDP）加购 → 结账 → 填表 → 用折扣码 → 选货到付款 → 提交 → 成功页显示 `MY-20261022-0001`、折扣 −$9.98、合计 **$99.72**（99.80 − 9.98 + 9.90）；后台订单里折扣码与金额一致；**零页面报错**
- `regression.mjs` **40/40**：前台 10 个页面、SEO 端点（robots/sitemap/llms/llms-full/rss/manifest/sw/图标）、后台 11 个页面、关键接口
- 自适应：CDP 在 375 / 768 / 1440 三个宽度逐页检查，`scrollWidth == 视口宽度`（**无横向溢出**）、手机端抽屉菜单可展开（6 个链接）
- 测试数据全部清理：订单 0、折扣码 0、客户 0、询盘 0、示例商品库存回到 100

### 新增/改动的关键文件
`backend/src/{analytics,coupons,payments}.ts`、`backend/src/routes/{admin,public}.ts`、`backend/src/{orders,settings,inquiries,index}.ts`、
`frontend/src/app/admin/(panel)/{analytics,discounts}/page.tsx`、`frontend/src/app/(store)/{offline/page.tsx,checkout,orders/[number]}`、
`frontend/src/components/store/{CheckoutForm,MobileNav,PaymentSync,ServiceWorkerRegistrar}.tsx`、`frontend/src/styles/{responsive,admin-analytics}.css`、
`frontend/src/app/manifest.ts`、`frontend/public/{sw.js,icons/*}`、`miniprogram/**`

## 七、灯泡商品 + 首页改版（内容阶段）

品牌按「Aurora Lighting」示例搭好，`设置 → 店铺信息` 里可以随时改回自己的名字。

### 商品（3 个，分类 Light Bulbs）
| 商品 | 价格 | 定位 |
|---|---|---|
| Aurora A19 LED Bulb | $19.90（划线 $24.90） | 日常主力：9W/800lm/2700K/CRI 92/可调光 |
| Edison ST64 Filament Bulb | $14.90（划线 $18.90） | 复古装饰：6W/600lm/2200K/手绕灯丝 |
| Lumen Smart Wi-Fi Bulb | $34.90（划线 $44.90） | 智能：16M 色 + 2200–6500K/无需 Hub |

每个商品都做了：3 张图（主图 / 细节特写 / 尺寸图）、5 条 key points、6–7 条 FAQ、完整规格表、运行成本表、三款对比表、
「适用场景」清单、包装与保修说明；SEO 标题 ≤60 字符、描述 ≤160 字符、H1 单独设置、ogImage 指向主图。

内容参考了 Philips Hue / IKEA / LIFX / GE 这类成熟灯泡详情页的套路：
**参数表 + 场景 + 电费对比 + 色温解释 + 兼容性 FAQ + 保修承诺**，再补上「60W 等效是什么意思」这种买家真实疑问。

### 图片怎么来的
本地用 SVG 画出灯泡（玻璃渐变、螺口、灯丝、光晕、尺寸标注），再用 headless Chrome 转成 PNG：
1200×1200 产品图 9 张 + 1600×900 首页宽幅 1 张 + 三灯合影 1 张。**没有下载任何外部图片，不涉及版权**。
上传走后台媒体库（`/api/admin/media`），文件在 `backend/uploads/2026/10/`。

### 首页（`/`）重做
Apple 风格长页，从上到下：
1. Hero：大标题 + 一句话说明 + 玻璃按钮（Shop the range / Compare bulbs）+ 三个信任点 + 宽幅产品图
2. 三款产品卡（正方形图、标签、价格、划线价）
3. 三个数字条：92 CRI / 15,000 小时 / 省 85% 电
4. 灯丝工艺（图文左右）
5. 智能灯（反向图文）
6. 色温科普（2200K / 2700K / 4000K / 6500K 四张色卡）
7. 三款对比表（可横滑）
8. FAQ（手风琴）
9. 底部行动区 + 日志区

### 视觉
- **配色已换成小米官网的配色**（在小米官网实测 computed style 得到）：页面白底 `#ffffff`、区块 `#fafafa`、强调色小米橙 `#ff6700`、正文 `#1a1a1a`、次要文字 `#6b7280`
- 主按钮是实心小米橙；次要按钮是**白色玻璃**（`backdrop-filter: blur(18px)` + 内侧高光 + 轻投影），保留之前要的玻璃感
- 顶栏白色毛玻璃（blur 26px），滚动时内容从下面透出来；焦点环、价格、Sale 角标、数字条都统一用小米橙
- 所有深色写死的颜色都改成变量：`--bg / --bg-2 / --surface / --text / --muted / --border / --accent`
- 顺带修掉：面包屑还是中文「首页」→ 改成 `Home`（英文站的一致性）

### 商品图片：真实照片（不是矢量图）
- 10 张真实照片来自 **Pexels**（免费商用、无需署名），下载后裁成 1200×1200 / 首页 1600×900，上传到自己的媒体库，不依赖外链
- 每款 3 张：主图 + 细节 + 场景；A19 主图专门裁到「两只 A19 灯泡」，避开原图里的节能灯
- 来源、ID、授权和替换方法见根目录 `IMAGE-CREDITS.md`

### 验证
- 9 个页面全部 200（首页/商品列表/分类页/3 个 PDP/结账/后台首页/商品管理）
- sitemap.xml 已包含 3 个商品和 `light-bulbs` 分类；PDP 的 title/description/Product 结构化数据都正确
- 375 / 768 / 1440 三档截图检查：无横向溢出（对比表是容器内横滑，属预期），`scrollWidth == 视口宽度`
- 3 个商品各 3 张真实图，API 返回的 `images[0]` 就是列表/首页用的主图
- 示例商品已归档、空的「Sample Collection」分类已删除，店铺里现在只有这 3 个灯泡
- 截图存在 `screenshots/`：`home-1440.png`、`home-375.png`、`home-768.png`、`products-1440.png`、`collection-1440.png`、`pdp-a19-1440.png`、`pdp-a19-375.png`、`pdp-st64-1440.png`

### 首页文案在哪改
`frontend/src/app/(store)/page.tsx`（标题、三个数字、FAQ、色温说明都是文件里的常量）；
商品卡片、主图、价格来自后台数据，不用改代码。




## 八、后台补完（本轮，A–E 五组）

上一轮盘点出的缺口全部补完。数据库迁移从 9 走到 **12**，`PRAGMA user_version` 现在 = 12。

### A. 基础补完
- **顶栏全局搜索**（`backend/src/search.ts`）：一次查订单/商品/客户/询盘/页面/文章，↑↓ 选择、Enter 打开、Ctrl/⌘+K 聚焦。原来那个写着「阶段 2 开放」的 disabled 输入框已经删掉
- **商品复制**：商品列表每行一个复制按钮；编辑器里也有。副本固定是草稿、slug 自动去重、SKU 加 `-copy`、变体一起复制
- **商品 CSV 导入/导出**（`backend/src/csv.ts`）：导出全字段带 BOM；导入按 id→slug→sku 匹配，匹配不上就新建（一律草稿），**只更新 CSV 里出现了的列**，逐行报错并给出行号；另有模板下载
- **草稿预览**（`backend/src/preview.ts`）：后台签发 2 小时 HMAC 短链，前台 `/products/x?preview=…` 能看草稿，页面注入 `noindex`；预览请求不进 404 统计
- **备份**（`backend/src/backup.ts` + `/admin/backup`）：`VACUUM INTO` 生成一致副本（不是 cp）；启动 90 秒后检查、每 6 小时一次、距上次超 20 小时才备份、保留 20 份；上传目录可流式打包成 tar 下载；页面写了恢复步骤（刻意不提供一键恢复）
- **媒体库**：搜索（文件名/Alt/URL）、类型筛选、**替换文件**（扩展名相同则原地覆盖、网址不变，引用不会断）

### B. 商品变体（迁移 10）
- 新表 `product_variants`；`products` 加 `options`(JSON)/`has_variants`；`order_items` 加 `variant_id`/`variant_title`
- **总库存 = 各变体库存之和**，所以低库存提醒、Feed、订单扣减口径都不用改
- 后台上限 3 个选项组，可「批量生成组合」，生成时**已填好的价格/库存/SKU 按组合名对上，不会丢**；编辑时保留已有变体 id（购物车引用不断）
- 前台 PDP：规格选择器（胶囊按钮）、价格区间 `From $x`、按规格联动库存与图片；JSON-LD 改用 `AggregateOffer`
- 购物车行键改成 `slug::variantId`，同商品不同规格是两行；下单必须选规格（否则 400），伪造变体 id 也 400
- 扣库存/退库存同时作用于变体和商品总库存；Feed 每个规格单独一条并用 `g:item_group_id` 归组；Markdown 版本多一段 `## Options`

### C. 运费 / 税费 / 退款 / 打印 / 多次发货（迁移 11）
- **分区运费**（`backend/src/shipping.ts` + `/admin/shipping`）：按国家配「基础运费 + 每件加收 + 满额免运」，`*` 兜底；没配分区自动回落到原来的统一运费（向后兼容）；带北美/欧盟/英国/澳新/日韩新/中东等**预设按钮**
- **税费**：全局默认税率 + 分国家税率 + 「价格已含税」开关（欧盟含税标价）
- **结账报价接口** `POST /api/public/checkout/quote`：改数量/换国家/试折扣码都问后端，**预览金额与最终金额一定一致**（原来是前端自己算）
- `orders` 新增 `tax_amount`/`tax_rate`/`tax_label`/`shipping_zone`/`refunded_amount`
- **退款**（`/admin/orders/[id]`）：部分/全额、可勾选「退回库存」；勾「通过支付网关退款」会真的调 Stripe `/v1/refunds`（自动把 `cs_` 会话换成 `payment_intent`）或 PayPal `/v2/payments/captures/{id}/refund`（带幂等 `PayPal-Request-Id`）；线下付款只能记一笔退款
- **多次发货**：新表 `order_shipments`，一个订单可加多个承运商/运单号；第一条发货记录自动把订单推进到已发货
- **打印发票 / 装箱单**：`/admin/orders/[id]/print`，两种版式（含金额 / 不含金额），`@media print` 会隐藏侧边栏和按钮

### D. 评价 / 库存 / 通栏 / 像素 / 未付款提醒（迁移 12）
- **商品评价**（`backend/src/reviews.ts`）：蜜罐 + 提交耗时 + 同邮箱 30 天去重 + IP 限流（**失败请求不计数**，真顾客手滑不会被锁）；默认进审核队列；买过的人自动带「已验证购买」；后台可回复、可通过/拒绝/删除
  - 前台 PDP 评价区块 + AggregateRating 结构化数据（Google 搜索星级）
- **库存管理**（`/admin/inventory`）：全部/低库存(≤5)/已售罄三个视图，可就地改库存批量保存；**有规格的商品在这里只读**（改总库存会和变体打架）
- **促销通栏**：一句话 + 可选链接，显示在页面最顶部
- **营销像素**：Meta / TikTok / Pinterest，填了才注入；ID 过 `[A-Za-z0-9_-]{4,40}` 白名单，防止往脚本里塞引号
- **未付款订单提醒**（`backend/src/reminders.ts`）：每小时检查，超 N 小时还没付款的订单给顾客补一封邮件，每单只发一次；没配 Resend 时静默跳过
- **图片自动 WebP**（`backend/src/images.ts`，装了 `sharp` 0.35）：
  - 上传即转 WebP：长边压到 2000px、质量 82、按 EXIF 自动摆正；GIF 跳过（怕丢失动画），webp 且已够小则不重压
  - 媒体库新增「一键转成 WebP」：把库里已有的 PNG/JPG 批量转换，并把**商品图片/正文/OG、文章封面/正文、页面正文、设置里的 LOGO 与首页大图**里的引用一起换掉（`REPLACE()` 批量替换，引用不会断）
  - 替换文件现在也会先优化再比较扩展名，「上传 png 去替换 webp」依然能原地覆盖、网址不变
  - 本轮已把现有 23 张图片全部转成 WebP（最大一张 167KB）

### E. 多账号权限 + 首页通用化
- **后台账号**（`backend/src/users.ts` + `/admin/users`）：owner / admin / staff 三种角色；只有 owner 能建号改号删号；`admin` 能改设置但**不能碰支付测试和备份**；`staff` 改设置 403，但仍能看订单、商品
  - 不能删店主、不能删自己、不能改自己角色、不能建第二个店主
- **首页通用化**：把写死的灯泡文案（灯丝工艺 / 智能灯 / 色温科普 / 三款对比表）全部移除，改成后台「在线商店」里可编辑的：
  - 大图区小标签 + 信任点（最多 4 条）
  - 商品区标题与说明
  - 数字条（3–4 个「数字 + 说明」）
  - 图文区块（最多 6 个，左右交替、可加图片/要点/按钮）
  - 首页常见问题（同时输出 FAQPage 结构化数据）
  - 底部行动区
  - 换品类不用改代码

### 顺手修的问题
- 登录限流原来连**成功登录**也算次数，反复登录会被锁 → 改成 `skipSuccessfulRequests`（只限制失败尝试，这才是暴力破解的特征）
- 商品导入 CSV 原来要求必须有 name 或 id 列，「只改价格的局部更新」会被拒 → 现在 id/slug/sku/name 有任意一列即可
- `store.css` 里 `align-items: end` 触发 autoprefixer 警告 → 改 `flex-end`，构建零警告
- 评价限流同样加了 `skipFailedRequests`
- **删除订单没有删 `order_shipments`**，会留下指向不存在订单的孤儿发货记录 → 已补上（测试时从数据库里发现的）
- 媒体替换接口原来拿「上传文件名的扩展名」和旧扩展名比较，图片统一转 WebP 后会让「上传 png 替换 webp」永远换新地址 → 改成先优化再比较

### 验证
`tests/` 下 6 个脚本，对着真实运行的两个服务跑，共 **242 项全部通过**：

| 脚本 | 覆盖 | 结果 |
|---|---|---|
| `tests/stageA-test.mjs` | 全局搜索、CSV 导入导出、商品复制、草稿预览、备份（含 tar 与路径穿越）、媒体替换 | 66/66 |
| `tests/stageB-test.mjs` | 变体保存/编辑/复制、总库存口径、前台选择器与 AggregateOffer、Feed 归组、下单扣变体库存、取消回滚 | 41/41 |
| `tests/stageC-test.mjs` | 分区运费（含 `*` 兜底与满额免运）、分国家税率、报价与下单一致、多次发货、部分/全额退款、库存退还、打印页 | 48/48 |
| `tests/stageD-test.mjs` | 评价防刷五连、审核流、商家回复、AggregateRating、库存批量改、通栏、像素注入与防注入、未付款提醒配置 | 38/38 |
| `tests/stageE-test.mjs` | 首页区块全部来自设置、写死对比表已移除、建号/重复/弱密码/第二个店主、staff 403、删号后无法登录 | 33/33 |
| `tests/stageF-images.mjs` | 上传即转 WebP（内容确为 RIFF/WEBP）、批量转换、引用同步替换、没有残留 png/jpg | 16/16 |

辅助脚本：`tests/smoke-pages.mjs`（25 个页面全 200）、`tests/db-check.mjs`、`tests/db-inspect.mjs`、`tests/db-clean.mjs`、`tests/media-check.mjs`。

跑法：两个服务开着，然后 `node tests/stageA-test.mjs`（依次 A–F），最后 `node tests/smoke-pages.mjs`。

### 本轮新增/改动的关键文件
`backend/src/{search,csv,preview,backup,shipping,reviews,reminders,users,images}.ts`、
`backend/src/routes/{admin,public}.ts`、`backend/src/{orders,payments,settings,db,repo,feed,seo,index,auth}.ts`、
`frontend/src/components/admin/{AdminSearch,VariantsEditor}.tsx`、
`frontend/src/components/store/{ReviewsSection,PreviewBanner}.tsx`、
`frontend/src/app/admin/(panel)/{shipping,reviews,inventory,users,backup}`、
`frontend/src/app/admin/(panel)/orders/[id]/print/page.tsx`、
`frontend/src/app/(store)/{page.tsx,layout.tsx}`、`frontend/src/styles/{admin,admin-forms,store,store-detail}.css`
`backend/package.json`（新增 `sharp` 0.35.5，用于 WebP 转换）


## 九、AI 全能助手（本轮）

用户要求「全站问题都能用 AI 改，内容也能 AI 写」。现在后台多了一个独立的 **AI 助手**（`/admin/ai`，在「增长」组最上面），
和原来 SEO 下面那个只补 TKD 的 AI 不是一回事。

### 两个能力

**1. 全站诊断 + 一键修复**（`backend/src/ai-copilot.ts` → `diagnoseSite()` / `runFix()`）
把全站能被 AI 改的问题扫出来，按「内容 / SEO / 图片 / 转化 / 商品 / 运营」分组，每类一个问题卡片：

| 问题 | 修复动作 | AI 干什么 |
|---|---|---|
| 缺 Meta 标题/描述 | `fill_meta` | 按现有正文补 TKD，不改正文 |
| 缺要点摘要 | `fill_keypoints` | 4 条「一个事实一条」的短句 |
| 缺 FAQ | `fill_faq` | 4 组真实买家会问的问答 |
| 正文不到 300 字 | `fill_body` | 扩写到 350–700 字 HTML，**不许编造参数** |
| 商品缺简短描述 | `fill_short` | 价格下面那一两句 |
| 图片没 Alt | `fill_alt` | 按商品名和图片地址写 60–120 字的描述 |
| 内容还是中文 | `translate_en` | 译成英文，HTML 标签原样保留 |

不可修的（转 WebP、断链、售罄、待审评价、未付款订单）会给出跳转链接，不是所有问题都硬塞给 AI。
「能修的全修了」按钮会按顺序把每类跑一遍（每类一次最多 5 个，避免烧额度）。

**2. 写内容**（`generateContent()` → 预览 → `applyContent()`）
- 选类型：**商品 / 页面 / 文章 / 首页**；选目标（留空＝新建草稿）
- 写一句要求（可选）+ 品牌语气（设置里的 `aiTone`，会拼进每次提示词）
- 生成后**先给预览**：标题、简短描述、正文 HTML、要点、FAQ、TKD 都能在页面上直接改
- 点「写入」才落库：走 `repo.saveProduct/savePage/savePost`，所以富文本清洗、slug 规则、**变更历史（可回滚）** 都和手动编辑一样
- 首页类型直接写设置：大图区、信任点、商品区标题、数字条、图文区块、常见问题、底部行动区

**3. 编辑器里的 AI 改写**（`POST /ai/rewrite`）
商品/页面/文章正文的工具栏多了 `✨ AI 润色 / 扩写 / 精简 / 译成英文 / 自定义…`：
选中一段就改这一段，没选就改全文；点之前会弹确认（避免误点花钱），结果直接替换进编辑器，不想要可以 Ctrl+Z。

### 接口
| 接口 | 作用 |
|---|---|
| `GET /api/admin/ai/diagnose` | 全站诊断（不调用 AI，纯本地计算） |
| `POST /api/admin/ai/fix` | 批量修复，body `{action, limit≤10}` |
| `POST /api/admin/ai/generate` | 生成内容，**不写库** |
| `POST /api/admin/ai/apply` | 写入（可 `create:true` 新建草稿） |
| `POST /api/admin/ai/rewrite` | 改写一段 HTML |

`generate/apply/fix/rewrite` 需要 owner 或 admin，staff 调不了（避免乱花额度）。

### 设置
`设置 → AI 助手` 一组：开关、接口地址、模型名、API Key、**品牌语气**（新增 `aiTone`）。
默认 DeepSeek（`https://api.deepseek.com` + `deepseek-chat`），任何兼容 OpenAI 的接口都能用。

### 验证
- `tests/stageG-ai.mjs` **37/37**：本地起一个兼容 OpenAI 的假接口，验证「未配置时给明确提示 → 诊断 → 生成不落库 → 写入生效 → 变更历史有记录 → 新建草稿 → 首页文案写入且首页真的变了 → 改写 → 批量补 Alt/FAQ → 未知动作被拒 → 设置恢复」，全程不花真钱
- `tests/real-ai-check.mjs`（手动跑，会花一点额度）：用你已配置的 `http://cpa.ueeshop.com/v1` + `deepseek-V4-flash` 实测：
  改写 5 秒返回 `<p>We sell light bulbs. Good ones. Take a look.</p>`；
  按「只补 meta」生成 7 秒返回合规 JSON，meta 标题/描述都符合长度要求

### 当前诊断出来的真实问题（可以现在就点修复）
- 5 个页面正文不到 300 字
- AI 可见性得分 73（`/admin/seo/visibility` 有明细）
- 12 个失效网址（`/admin/seo/audit` 可以一键建 301）
