import { DurableObject } from 'cloudflare:workers'

function firstRow(cursor: Iterable<Record<string, unknown>>): Record<string, unknown> | undefined {
  for (const row of cursor) return row
  return undefined
}

export class RateLimiterDO extends DurableObject {
  constructor(ctx: DurableObject['ctx'], env: unknown) {
    super(ctx, env)
    void ctx.blockConcurrencyWhile(async () => {
      ctx.storage.sql.exec(
        `CREATE TABLE IF NOT EXISTS hits (
          id TEXT PRIMARY KEY,
          count INTEGER NOT NULL,
          expires INTEGER NOT NULL
        )`,
      )
    })
  }

  async checkAndIncrement(opts: {
    maxAttempts: number
    windowSeconds: number
    increment: boolean
  }): Promise<{ count: number; limited: boolean }> {
    const now = Math.floor(Date.now() / 1000)
    const current = firstRow(this.ctx.storage.sql.exec(`SELECT count, expires FROM hits WHERE id = 'current'`))
    let count = 0
    let expires = now + opts.windowSeconds
    if (current && Number(current.expires) > now) {
      count = Number(current.count)
      expires = Number(current.expires)
    }
    if (opts.increment) count += 1
    this.ctx.storage.sql.exec(`DELETE FROM hits WHERE id = 'current'`)
    this.ctx.storage.sql.exec(`INSERT INTO hits (id, count, expires) VALUES ('current', ?, ?)`, count, expires)
    const alarmAt = expires * 1000
    await this.ctx.storage.setAlarm(alarmAt)
    const limited = opts.increment ? count > opts.maxAttempts : count >= opts.maxAttempts
    return { count, limited }
  }

  async alarm(): Promise<void> {
    const now = Math.floor(Date.now() / 1000)
    this.ctx.storage.sql.exec(`DELETE FROM hits WHERE expires <= ?`, now)
  }
}
