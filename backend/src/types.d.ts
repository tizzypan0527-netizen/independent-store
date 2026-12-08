// Cloudflare Workers + nodejs_compat 支持 node:async_hooks 运行时，
// 但 @cloudflare/workers-types 目前不包含这个模块的类型声明。
// 这里手写最小声明，只用到了 AsyncLocalStorage。
declare module 'node:async_hooks' {
  export class AsyncLocalStorage<T> {
    run<R, TArgs extends unknown[]>(store: T, callback: (...args: TArgs) => R, ...args: TArgs): R
    getStore(): T | undefined
  }
}
