import { AsyncLocalStorage } from 'node:async_hooks'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { hyperdriveConnectionString, readEnv } from '../cloudflareEnv.js'
import '../config.js'
import * as schema from './schema/index.js'

type Sql = ReturnType<typeof postgres>
type Database = ReturnType<typeof drizzle<typeof schema>>

interface DatabaseScope {
  database: Database
  suspend: () => Promise<void>
  close: () => Promise<void>
}

const storage = new AsyncLocalStorage<DatabaseScope>()

function createScope(eager: boolean): DatabaseScope {
  let opened: { database: Database; close: () => Promise<void> } | null = null
  const ensure = () => {
    if (!opened) opened = openDatabase()
    return opened
  }
  if (eager) ensure()

  const database = new Proxy({} as Database, {
    get(_target, prop) {
      const current = ensure()
      const value = Reflect.get(current.database, prop, current.database)
      return typeof value === 'function' ? value.bind(current.database) : value
    },
  })

  return {
    database,
    async suspend() {
      const current = opened
      opened = null
      if (current) await current.close()
    },
    async close() {
      const current = opened
      opened = null
      if (current) await current.close()
    },
  }
}

export function connectionString(): string {
  const hyperdrive = hyperdriveConnectionString()
  if (hyperdrive) return hyperdrive
  const url = readEnv('DATABASE_URL')
  if (!url || url.toLowerCase().startsWith('sqlite')) {
    throw new Error('DATABASE_URL must be a PostgreSQL connection string for the Express server')
  }
  return url
}

export function openDatabase(): { database: Database; close: () => Promise<void> } {
  const sql: Sql = postgres(connectionString(), { prepare: false, max: 5, fetch_types: false })
  const database = drizzle(sql, { schema })
  return {
    database,
    close: async () => {
      await sql.end({ timeout: 5 })
    },
  }
}

function currentDatabase(): Database {
  const scope = storage.getStore()
  if (!scope) {
    throw new Error('Database client used outside a request or withDatabase() context')
  }
  return scope.database
}

/** Drop the request's Postgres socket before a Durable Object call. The next query opens a new one. */
export async function suspendDatabase(): Promise<void> {
  const scope = storage.getStore()
  if (scope) await scope.suspend()
}

/** Services keep importing `db`. The client behind it is the one for the current request or CLI call. */
export const db = new Proxy({} as Database, {
  get(_target, prop) {
    const database = currentDatabase()
    const value = Reflect.get(database, prop, database)
    return typeof value === 'function' ? value.bind(database) : value
  },
})

export async function withDatabase<T>(fn: () => Promise<T>): Promise<T> {
  const scope = createScope(true)
  try {
    return await storage.run(scope, fn)
  } finally {
    await scope.close()
  }
}

export function beginRequestDatabase(): DatabaseScope {
  return createScope(false)
}

export function runWithDatabase<T>(scope: DatabaseScope, fn: () => T): T {
  return storage.run(scope, fn)
}

export type Db = Database
