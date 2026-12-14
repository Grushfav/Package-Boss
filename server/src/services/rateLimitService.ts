import type { Request } from 'express'

const buckets = new Map<string, { count: number; expires: number }>()

export class RateLimitExceeded extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RateLimitExceeded'
  }
}

export function getClientIp(req: Request): string {
  const cf = req.headers['cf-connecting-ip']
  if (typeof cf === 'string' && cf.trim()) return cf.trim()
  // Render (and any other reverse proxy) puts the client in X-Forwarded-For.
  // `trust proxy` is set on the app, so req.ip is that client address.
  if (req.ip?.trim()) return req.ip.trim()
  return req.socket?.remoteAddress || 'unknown'
}

function memoryCount(key: string): number {
  const now = Date.now() / 1000
  const entry = buckets.get(key)
  if (!entry || now > entry.expires) return 0
  return entry.count
}

function memoryIncrement(key: string, windowSeconds: number): number {
  const now = Date.now() / 1000
  let entry = buckets.get(key)
  if (!entry || now > entry.expires) {
    entry = { count: 0, expires: now + windowSeconds }
  }
  entry.count += 1
  buckets.set(key, entry)
  return entry.count
}

/**
 * In-process window used when the RATE_LIMITER Durable Object binding is absent
 * (plain Node, Vitest, and the Render Docker image).
 *
 * The Workers entry can have that binding, but a Durable Object call and a
 * Hyperdrive query cannot share one request — the second never resumes — so
 * Workers keep the same in-process counters. RateLimiterDO stays deployed.
 */
async function enforce(
  key: string,
  opts: { maxAttempts: number; windowSeconds: number; message: string; increment: boolean },
): Promise<void> {
  const count = opts.increment ? memoryIncrement(key, opts.windowSeconds) : memoryCount(key)
  if (count > opts.maxAttempts || (!opts.increment && count >= opts.maxAttempts)) {
    throw new RateLimitExceeded(opts.message)
  }
}

const LOGIN_FAIL_WINDOW = 15 * 60
const LOGIN_FAIL_MAX = 8
const LOGIN_FAIL_MESSAGE = 'Too many failed login attempts. Try again in 15 minutes.'

const REGISTER_WINDOW = 3600
const REGISTER_MAX = 5
const REGISTER_MESSAGE = 'Too many registration attempts from this network. Try again later.'

const FORGOT_PASSWORD_WINDOW = 3600
const FORGOT_PASSWORD_MAX = 3
const FORGOT_PASSWORD_MESSAGE = 'Too many reset attempts. Try again later.'

const RESET_PASSWORD_WINDOW = 3600
const RESET_PASSWORD_MAX = 5
const RESET_PASSWORD_MESSAGE = 'Too many password reset attempts. Try again later.'

const RATES_ESTIMATE_WINDOW = 60
const RATES_ESTIMATE_MAX = 20
const RATES_ESTIMATE_MESSAGE = 'Too many rate estimates. Please wait a moment and try again.'

const UPLOAD_PRESIGN_WINDOW = 3600
const UPLOAD_PRESIGN_MAX = 20
const UPLOAD_PRESIGN_MESSAGE = 'Upload limit reached. Try again later.'

const CLERK_INVITE_WINDOW = 3600
const CLERK_INVITE_MAX = 3
const CLERK_INVITE_MESSAGE = 'Too many invite emails sent. Try again later.'

function loginKeys(email: string, ip: string): string[] {
  return [`login:email:${email}`, `login:ip:${ip}`]
}

export async function assertLoginAllowed(email: string, ip: string): Promise<void> {
  for (const key of loginKeys(email, ip)) {
    await enforce(key, {
      maxAttempts: LOGIN_FAIL_MAX,
      windowSeconds: LOGIN_FAIL_WINDOW,
      message: LOGIN_FAIL_MESSAGE,
      increment: false,
    })
  }
}

export async function recordLoginFailure(email: string, ip: string): Promise<void> {
  for (const key of loginKeys(email, ip)) {
    await enforce(key, {
      maxAttempts: LOGIN_FAIL_MAX,
      windowSeconds: LOGIN_FAIL_WINDOW,
      message: LOGIN_FAIL_MESSAGE,
      increment: true,
    })
  }
}

export async function assertRegisterAllowed(ip: string): Promise<void> {
  await enforce(`register:ip:${ip}`, {
    maxAttempts: REGISTER_MAX,
    windowSeconds: REGISTER_WINDOW,
    message: REGISTER_MESSAGE,
    increment: true,
  })
}

export async function assertForgotPasswordAllowed(email: string, ip: string): Promise<void> {
  for (const key of [`forgot:email:${email}`, `forgot:ip:${ip}`]) {
    await enforce(key, {
      maxAttempts: FORGOT_PASSWORD_MAX,
      windowSeconds: FORGOT_PASSWORD_WINDOW,
      message: FORGOT_PASSWORD_MESSAGE,
      increment: true,
    })
  }
}

export async function assertResetPasswordAllowed(ip: string): Promise<void> {
  await enforce(`reset:ip:${ip}`, {
    maxAttempts: RESET_PASSWORD_MAX,
    windowSeconds: RESET_PASSWORD_WINDOW,
    message: RESET_PASSWORD_MESSAGE,
    increment: true,
  })
}

export async function assertRatesEstimateAllowed(ip: string): Promise<void> {
  await enforce(`rates:ip:${ip}`, {
    maxAttempts: RATES_ESTIMATE_MAX,
    windowSeconds: RATES_ESTIMATE_WINDOW,
    message: RATES_ESTIMATE_MESSAGE,
    increment: true,
  })
}

export async function assertUploadPresignAllowed(userId: string): Promise<void> {
  await enforce(`upload:user:${userId}`, {
    maxAttempts: UPLOAD_PRESIGN_MAX,
    windowSeconds: UPLOAD_PRESIGN_WINDOW,
    message: UPLOAD_PRESIGN_MESSAGE,
    increment: true,
  })
}

export async function assertClerkInviteResendAllowed(adminUserId: string): Promise<void> {
  await enforce(`clerk-invite:admin:${adminUserId}`, {
    maxAttempts: CLERK_INVITE_MAX,
    windowSeconds: CLERK_INVITE_WINDOW,
    message: CLERK_INVITE_MESSAGE,
    increment: true,
  })
}
