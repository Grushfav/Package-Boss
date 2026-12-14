import { withDatabase } from '../db/index.js'
import { runStartupHooks } from '../startup.js'

await withDatabase(() => runStartupHooks())
console.log('Startup hooks finished')
