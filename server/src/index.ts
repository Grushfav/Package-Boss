import { config } from './config.js'
import { createApp } from './app.js'
import { withDatabase } from './db/index.js'
import { runStartupHooks } from './startup.js'

const host = '0.0.0.0'
const app = createApp()

app.listen(config.port, host, () => {
  console.log(`Package Boss API listening on ${host}:${config.port}`)
  // Seeds and role promotion need a normal Postgres DATABASE_URL. They must
  // not block /api/health when the database is still coming up.
  void withDatabase(() => runStartupHooks()).catch((err) => {
    console.warn('Startup hooks skipped or failed:', err instanceof Error ? err.message : err)
  })
})
