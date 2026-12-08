# 收款配置（Stripe + PayPal）

代码已经写好了，你要做的是**填密钥**。位置：后台 → `设置 → 在线支付`。

没填密钥时，结账页只会显示「银行转账」和「货到付款」，不会出现卡片/PayPal 选项（服务端只认「开关 + 密钥都在」）。

---

## 一、Stripe（信用卡）

### 1. 拿密钥

登录 [dashboard.stripe.com](https://dashboard.stripe.com) → 右上角 `开发者` → `API 密钥`

| 后台字段 | 填什么 |
|---|---|
| Stripe Secret Key | `sk_test_...`（测试）或 `sk_live_...`（正式） |
| Stripe Publishable Key | `pk_test_...` / `pk_live_...`（当前流程用不到，留空也行） |
| Stripe Webhook 签名密钥 | `whsec_...`，见下一步 |
| 启用信用卡支付（Stripe） | 勾上 |

### 2. 配 webhook（**关键，不配就无法自动确认付款**）

Stripe → `开发者` → `Webhook` → `添加端点`

- **端点 URL**：`https://你的域名/api/public/payments/stripe/webhook`
- **要监听的事件**：只勾 `checkout.session.completed`（可选再加 `checkout.session.async_payment_succeeded`）
- 保存后点开这个端点，复制 **签名密钥**（`whsec_...`）填到后台

> 后台的「测试 Stripe 密钥」按钮会调一次余额接口，能通过说明 Secret Key 有效；
> 它**不验证 webhook 密钥**，那个只能靠真实支付验证。

### 3. 测试一次

1. 后台打开 Stripe 开关并保存
2. 前台加购 → 结账 → 选「Credit / debit card」→ 提交
3. 会跳到 Stripe 的托管支付页，用测试卡：
   - 成功：`4242 4242 4242 4242`，任意未来日期，CVC 任意三位
   - 被拒：`4000 0000 0000 0002`
   - 需要 3D 验证：`4000 0025 0000 3155`
4. 付完会跳回 `/orders/订单号?token=...`，页面显示已付款；后台订单状态变成「已付款」

如果回到页面还显示「待付款」，等几秒刷新——`/orders/...` 页面本身会主动向 Stripe 查一次状态（`webhook` 有时延迟几十秒）。

### 4. 切正式环境

- 把 `sk_test_` 换成 `sk_live_`
- 重新建一个 webhook 端点（正式模式有自己的 `whsec_`）
- 用真实小额订单验证一次，然后退款

---

## 二、PayPal

### 1. 拿密钥

[developer.paypal.com](https://developer.paypal.com) → `Apps & Credentials`

- 先用 **Sandbox** 建一个 App，拿到 `Client ID` 和 `Secret`
- 后台字段：`PayPal Client ID`、`PayPal Secret`、`PayPal 环境` 选 **沙箱**

### 2. 测试

- 后台勾选「启用 PayPal」并保存
- 前台结账选 PayPal → 跳到 PayPal 登录页
- 用 PayPal 的 **Sandbox 买家账号**登录付款（在 developer 后台 `Testing Tools → Sandbox Accounts` 里能看到）
- 付完回跳，订单自动变成已付款

### 3. 切正式

- 建一个 **Live** App，拿正式 `Client ID` / `Secret`
- 后台 `PayPal 环境` 改成 **正式环境**

> PayPal 不需要单独配 webhook：本项目用的是「买家回跳时服务端主动 capture」，
> 回跳地址由后端自动拼成 `https://你的域名/api/public/payments/paypal/return`，
> 前提是 `设置 → 网站正式域名` 填对了。

---

## 三、它是怎么工作的（出问题时看这里）

### 下单流程

```
顾客点「提交订单」
   → 后端先建订单（扣库存、算好金额、生成订单号 + 查单 token）
   → 如果选了 Stripe/PayPal，再去网关创建支付会话，拿到跳转地址
   → 前端 window.location 跳到网关托管页
   → 顾客付完款，网关跳回 /orders/订单号?token=...&paid=1
   → webhook（或回跳时主动查单）把订单改成「已付款」
```

**关键设计**：先建订单再跳转，所以库存是准的；如果网关拒绝创建会话，后端会**删掉刚才的订单并回滚库存**，不会留下占库存的死单。

### 安全点

| 风险 | 处理 |
|---|---|
| 伪造「已付款」回调 | Stripe webhook 用 `HMAC-SHA256(whsec, "时间戳.原始请求体")` 验签，5 分钟时间窗，常量时间比较 |
| 重复回调把订单记两次账 | `markOrderPaid()` 幂等：已付款直接返回，不重复写事件、不重复算业绩 |
| 顾客改前端金额 | 价格、运费、折扣全部服务端按数据库重算；网关拿到的也是服务端算的金额 |
| 重复点「支付」建两个会话 | 给 Stripe 带 `Idempotency-Key: order-<订单ID>` |
| 订单已取消却收到付款 | 不改状态，只记一条「需人工核对退款」的事件 |
| 100% 折扣的 0 元订单 | 不调网关，直接标记已付款 |

### 金额换算

- Stripe 要「最小货币单位」的整数：`$99.72 → 9972`；日元这类零小数货币 `¥1000 → 1000`（代码里内置了零小数货币表）
- PayPal 要字符串：`"99.72"`，避免浮点误差

---

## 四、排错

| 现象 | 原因 |
|---|---|
| 结账页看不到信用卡选项 | 后台开关没开，或 Secret Key 没填（两个都要有） |
| 点了提交报 `Payment could not be started` | 密钥错、被 Stripe 拒绝、或服务器访问不了 `api.stripe.com`（看后端日志里的 `Stripe 返回错误`） |
| 付款成功但订单还是「待付款」 | webhook 没配 / 地址错 / 签名密钥填错。先刷新订单页（会主动查一次），再查 Stripe 后台 Webhook 的投递记录 |
| webhook 返回 400 `Invalid signature` | `whsec_` 填错，或请求体被中间层改写了（Nginx 不要加 `sub_filter`，`/api/` 直接反代到 4000） |
| PayPal 回跳后显示失败 | `网站正式域名` 填错导致 `return_url` 不对；或沙箱用了正式密钥（环境选错） |
| PayPal 报 `ORDER_ALREADY_CAPTURED` | 正常，代码按成功处理（重复回跳） |

后端日志里搜这几个关键词能定位：`Stripe 会话创建失败`、`Stripe 返回错误`、`PayPal 取 token 失败`、`PayPal 建单失败`、`PayPal 扣款失败`、`PayPal 回跳处理失败`。

---

## 五、要不要接别的支付？

代码结构是「一个 `payments.ts` + 一个统一入口 `markOrderPaid()`」，加新网关大概需要：

1. 在 `payments.ts` 里加 `startXxx()`（创建支付）和回调处理
2. 在 `orders.ts` 的 `PAYMENT_METHODS` 里加一个 id
3. 后台设置加开关和密钥字段
4. 结账页不用改（付款方式是从 `/api/public/checkout-config` 动态读的）

**微信支付 / 支付宝** 走的是另一套（需要商户号、证书、小程序/APP 绑定），要做的话是独立一块工作。
