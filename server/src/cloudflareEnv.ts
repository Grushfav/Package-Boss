/**
 * Worker bindings are registered from worker.ts.
 * Node, Vitest, and CLI scripts leave this empty and use process.env.
 */

export interface HyperdriveBinding {
  connectionString: string
}

export interface RateLimiterStub {
  checkAndIncrement(opts: {
    maxAttempts: number
    windowSeconds: number
    increment: boolean
  }): Promise<{ count: number; limited: boolean }>
}

export interface BroadcastRunnerStub {
  start(jobId: string, announcementId: string): Promise<void>
}

export interface DurableObjectNamespaceLike<T> {
  idFromName(name: string): unknown
  get(id: unknown): T
}

export interface WorkerBindings {
  HYPERDRIVE?: HyperdriveBinding
  RATE_LIMITER?: DurableObjectNamespaceLike<RateLimiterStub>
  BROADCAST_RUNNER?: DurableObjectNamespaceLike<BroadcastRunnerStub>
  [key: string]: unknown
}

let bindings: WorkerBindings | null = null
let waitUntilImpl: ((promise: Promise<unknown>) => void) | null = null

export function setWorkerEnv(env: WorkerBindings): void {
  bindings = env
}

export function registerWaitUntil(fn: (promise: Promise<unknown>) => void): void {
  waitUntilImpl = fn
}

export function readEnv(key: string, fallback = ''): string {
  const fromProcess = process.env[key]
  if (fromProcess != null && String(fromProcess).trim() !== '') return String(fromProcess).trim()
  const fromBinding = bindings?.[key]
  if (typeof fromBinding === 'string' && fromBinding.trim() !== '') return fromBinding.trim()
  return fallback
}

export function hyperdriveConnectionString(): string | undefined {
  const value = bindings?.HYPERDRIVE?.connectionString
  return value && value.trim() ? value.trim() : undefined
}

export function getRateLimiter(): DurableObjectNamespaceLike<RateLimiterStub> | null {
  return bindings?.RATE_LIMITER ?? null
}

export function getBroadcastRunner(): DurableObjectNamespaceLike<BroadcastRunnerStub> | null {
  return bindings?.BROADCAST_RUNNER ?? null
}

/** Keep a promise alive on Workers. Outside Workers the promise still runs. */
export function defer(work: Promise<unknown> | (() => Promise<unknown>)): void {
  const promise = typeof work === 'function' ? work() : work
  const tracked = promise.catch((err) => {
    console.error('Background work failed:', err)
  })
  if (waitUntilImpl) waitUntilImpl(tracked)
}
