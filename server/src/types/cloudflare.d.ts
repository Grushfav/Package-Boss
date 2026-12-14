declare module 'cloudflare:workers' {
  export const env: import('../cloudflareEnv.js').WorkerBindings
  export function waitUntil(promise: Promise<unknown>): void
  export class DurableObject<E = unknown> {
    ctx: {
      storage: {
        sql: {
          exec(query: string, ...params: unknown[]): Iterable<Record<string, unknown>>
        }
        get<T>(key: string): Promise<T | undefined>
        put(key: string, value: unknown): Promise<void>
        setAlarm(scheduledTime: number): Promise<void>
      }
      blockConcurrencyWhile<T>(callback: () => Promise<T>): Promise<T>
    }
    env: E
    constructor(ctx: DurableObject['ctx'], env: E)
  }
}

declare module 'cloudflare:node' {
  export function httpServerHandler(opts: { port: number }): unknown
}
