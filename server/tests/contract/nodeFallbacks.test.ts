import type { Request } from 'express'
import { describe, expect, it } from 'vitest'
import { getRateLimiter } from '../../src/cloudflareEnv.js'
import {
  RateLimitExceeded,
  assertRegisterAllowed,
  getClientIp,
} from '../../src/services/rateLimitService.js'

describe('Node fallbacks without Cloudflare bindings', () => {
  it('has no Durable Object rate limiter outside Workers', () => {
    expect(getRateLimiter()).toBeNull()
  })

  it('rate limits in process when the binding is absent', async () => {
    const ip = `203.0.113.${Math.floor(Math.random() * 200) + 1}`
    for (let i = 0; i < 5; i += 1) {
      await assertRegisterAllowed(ip)
    }
    await expect(assertRegisterAllowed(ip)).rejects.toBeInstanceOf(RateLimitExceeded)
  })

  it('prefers cf-connecting-ip, then the proxy client address', () => {
    const fromCloudflare = {
      headers: { 'cf-connecting-ip': '203.0.113.8', 'x-forwarded-for': '1.1.1.1' },
      ip: '1.1.1.1',
      socket: { remoteAddress: '10.0.0.4' },
    } as unknown as Request
    expect(getClientIp(fromCloudflare)).toBe('203.0.113.8')

    const fromRender = {
      headers: { 'x-forwarded-for': '203.0.113.9, 10.0.0.1' },
      ip: '203.0.113.9',
      socket: { remoteAddress: '10.0.0.4' },
    } as unknown as Request
    expect(getClientIp(fromRender)).toBe('203.0.113.9')
  })
})
