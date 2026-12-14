import { env, waitUntil } from 'cloudflare:workers'
import { httpServerHandler } from 'cloudflare:node'
import { registerWaitUntil, setWorkerEnv } from './cloudflareEnv.js'
import { createApp } from './app.js'

export { RateLimiterDO } from './durableObjects/rateLimiter.js'
export { BroadcastRunnerDO } from './durableObjects/broadcastRunner.js'

setWorkerEnv(env)
registerWaitUntil(waitUntil)

const app = createApp()
app.listen(3000)

export default httpServerHandler({ port: 3000 })
