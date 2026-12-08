// 业务错误：在路由里直接 throw，由全局错误处理器转换成 JSON 响应
export class HttpError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
