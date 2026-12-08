import express, { type NextFunction, type Request, type Response } from 'express'
import compression from 'compression'
import cookieParser from 'cookie-parser'
import helmet from 'helmet'
import multer from 'multer'
import { config, UPLOAD_DIR } from './config'
import './db'
import { ensureOwner } from './seed'
import { HttpError } from './http'
import { adminRouter } from './routes/admin'
import { publicRouter } from './routes/public'
import { startAlertScheduler } from './alerts'
import { startBackupScheduler } from './backup'
import { startReminderScheduler } from './reminders'

ensureOwner()

const app = express()
app.disable('x-powered-by')
// 部署在 Nginx 后面时，让限流拿到真实 IP
app.set('trust proxy', 'loopback')

// 后端只被 Next.js 代理访问（同源），不需要开放 CORS
app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }))
app.use(compression())
// Stripe 的签名是对「原始请求体」算的，必须先于 json 解析把原始字节留下
app.use('/api/public/payments/stripe/webhook', express.raw({ type: 'application/json', limit: '1mb' }))
app.use(express.json({ limit: '2mb' }))
app.use(cookieParser())

app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '30d', immutable: true, fallthrough: false }))

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() })
})
app.use('/api/public', publicRouter)
app.use('/api/admin', adminRouter)

app.use('/api', (_req, res) => {
  res.status(404).json({ error: '接口不存在' })
})

// 统一错误处理：业务错误返回原因，未知错误只记日志
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message })
    return
  }
  if (err instanceof multer.MulterError) {
    const message = err.code === 'LIMIT_FILE_SIZE' ? '文件太大（单个最大 100MB）' : `上传失败：${err.message}`
    res.status(400).json({ error: message })
    return
  }
  const status = (err as { status?: number })?.status
  if (status === 400 || status === 404) {
    res.status(status).json({ error: status === 404 ? '文件不存在' : '请求格式不正确' })
    return
  }
  console.error(err)
  res.status(500).json({ error: '服务器内部错误' })
})

app.listen(config.port, config.host, () => {
  console.log(`后端已启动：http://${config.host}:${config.port}`)
  // 定时检查失效网址告警、按时发周报（没配邮件时只写后台日志，不报错）
  startAlertScheduler()
  // 自动备份（距上次超过 20 小时才真的备份，只保留最近 20 份）
  startBackupScheduler()
  // 未付款订单提醒（每小时检查一次，每单只提醒一次）
  startReminderScheduler()
})
