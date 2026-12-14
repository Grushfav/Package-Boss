import './patchAsyncHandlers.js'
import cors from 'cors'
import express from 'express'
import { config, validateProductionConfig } from './config.js'
import { beginRequestDatabase, runWithDatabase } from './db/index.js'
import { apiRouter } from './routes/index.js'

export function createApp() {
  const app = express()
  let productionConfigChecked = false

  app.set('trust proxy', 1)

  app.use((req, res, next) => {
    if (!productionConfigChecked) {
      try {
        validateProductionConfig()
        productionConfigChecked = true
      } catch (err) {
        next(err)
        return
      }
    }

    const scope = beginRequestDatabase()
    let closed = false
    const close = () => {
      if (closed) return
      closed = true
      void scope.close()
    }
    res.on('finish', close)
    res.on('close', close)
    runWithDatabase(scope, () => next())
  })

  app.use(
    cors({
      origin(origin, callback) {
        const allowed = config.corsOrigins
        if (!origin || allowed.includes(origin)) {
          callback(null, true)
          return
        }
        callback(null, false)
      },
      credentials: true,
    }),
  )

  app.use(express.json({ limit: '1mb' }))
  // Meta data-deletion callbacks POST application/x-www-form-urlencoded
  app.use(express.urlencoded({ extended: false }))

  app.use('/api', apiRouter)

  app.use((_req, res) => {
    res.status(404).json({ error: 'We couldn’t find that.' })
  })

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error(err)
    if (res.headersSent) return
    const status =
      typeof err === 'object' &&
      err !== null &&
      'status' in err &&
      typeof (err as { status?: unknown }).status === 'number'
        ? (err as { status: number }).status
        : typeof err === 'object' &&
            err !== null &&
            'statusCode' in err &&
            typeof (err as { statusCode?: unknown }).statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : 500
    if (status === 404) {
      return res.status(404).json({ error: 'We couldn’t find that.' })
    }
    if (status === 429) {
      return res.status(429).json({ error: 'Too many attempts. Please wait a moment and try again.' })
    }
    if (status >= 400 && status < 500) {
      const message =
        err instanceof Error && err.message && err.message.length <= 280
          ? err.message
          : 'Please check your details and try again.'
      return res.status(status).json({ error: message })
    }
    return res.status(500).json({ error: 'Something went wrong. Please try again.' })
  })

  return app
}
