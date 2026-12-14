import express from 'express'

/**
 * Express 4 does not forward rejected promises from async handlers to error middleware.
 * Wrap route and middleware functions once, before routers register their handlers.
 */
const proto = express.Router.prototype as unknown as Record<string, (...args: unknown[]) => unknown>
const methods = ['get', 'post', 'put', 'patch', 'delete', 'all', 'use'] as const

function wrapHandler(handler: unknown): unknown {
  if (typeof handler !== 'function') return handler
  if (handler.length >= 4) return handler
  return function wrapped(this: unknown, req: unknown, res: unknown, next: (err?: unknown) => void) {
    try {
      const result = handler.call(this, req, res, next)
      if (result && typeof (result as Promise<unknown>).catch === 'function') {
        void (result as Promise<unknown>).catch(next)
      }
      return result
    } catch (err) {
      next(err)
    }
  }
}

for (const method of methods) {
  const original = proto[method]
  if (typeof original !== 'function' || (original as { __asyncPatched?: boolean }).__asyncPatched) continue
  const patched = function (this: unknown, ...args: unknown[]) {
    return original.apply(this, args.map(wrapHandler))
  }
  ;(patched as { __asyncPatched?: boolean }).__asyncPatched = true
  proto[method] = patched
}
