import request from 'supertest'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp } from '../../src/app.js'

const WORKER_ORIGIN = 'https://package-boss-frontend-staging.example.workers.dev'

describe('CORS for the staging frontend origin', () => {
  const previous = {
    CORS_ORIGINS: process.env.CORS_ORIGINS,
    FRONTEND_URL: process.env.FRONTEND_URL,
  }

  afterEach(() => {
    restore('CORS_ORIGINS', previous.CORS_ORIGINS)
    restore('FRONTEND_URL', previous.FRONTEND_URL)
  })

  it('allows the origin listed in CORS_ORIGINS', async () => {
    process.env.FRONTEND_URL = 'http://localhost:5173'
    process.env.CORS_ORIGINS = WORKER_ORIGIN
    const res = await request(createApp()).get('/api/health').set('Origin', WORKER_ORIGIN)

    expect(res.status).toBe(200)
    expect(res.headers['access-control-allow-origin']).toBe(WORKER_ORIGIN)
    expect(res.headers['access-control-allow-credentials']).toBe('true')
  })

  it('allows FRONTEND_URL and ignores a trailing slash', async () => {
    process.env.FRONTEND_URL = `${WORKER_ORIGIN}/`
    process.env.CORS_ORIGINS = 'https://other.example'
    const res = await request(createApp()).get('/api/health').set('Origin', WORKER_ORIGIN)

    expect(res.headers['access-control-allow-origin']).toBe(WORKER_ORIGIN)
  })

  it('does not reflect an origin that was not configured', async () => {
    process.env.FRONTEND_URL = 'http://localhost:5173'
    process.env.CORS_ORIGINS = 'http://localhost:5173'
    const res = await request(createApp()).get('/api/health').set('Origin', 'https://evil.example')

    expect(res.status).toBe(200)
    expect(res.headers['access-control-allow-origin']).toBeUndefined()
  })
})

function restore(key: 'CORS_ORIGINS' | 'FRONTEND_URL', value: string | undefined) {
  if (value === undefined) delete process.env[key]
  else process.env[key] = value
}
