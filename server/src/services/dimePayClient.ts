import { createHmac, timingSafeEqual } from 'node:crypto'
import jwt from 'jsonwebtoken'
import { config, dimePaymentsConfigured } from '../config.js'
import { AppError } from '../lib/errors.js'

export class DimePayError extends AppError {
  constructor(
    message: string,
    status = 502,
    readonly providerStatus?: number,
    readonly providerCode?: string,
  ) {
    super(message, status)
    this.name = 'DimePayError'
  }
}

function requireConfigured() {
  if (!dimePaymentsConfigured()) {
    throw new AppError('Online card payments are not configured.', 503)
  }
}

function dimeHeaders(): Record<string, string> {
  return {
    'X-Dime-Client': config.dimeClientKey,
    Authorization: `Bearer ${config.dimeSecretKey}`,
    Accept: 'application/json',
    'Content-Type': 'application/json',
  }
}

export function signDimePayload(claims: Record<string, unknown>): string {
  requireConfigured()
  return jwt.sign(claims, config.dimeSecretKey, { algorithm: 'HS256' })
}

export function verifyDimeWebhookSignature(rawBody: Buffer, signatureHeader: unknown): boolean {
  const secret = config.dimeWebhookSecret
  if (!secret) return false
  if (typeof signatureHeader !== 'string' || !/^v1=[0-9a-f]{64}$/.test(signatureHeader)) {
    return false
  }
  const expected = `v1=${createHmac('sha256', secret).update(rawBody).digest('hex')}`
  const left = Buffer.from(signatureHeader)
  const right = Buffer.from(expected)
  return left.length === right.length && timingSafeEqual(left, right)
}

async function parseBody(response: Response): Promise<unknown> {
  const text = await response.text()
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return { raw: text.slice(0, 200) }
  }
}

function providerError(status: number, body: unknown): DimePayError {
  const error =
    body && typeof body === 'object' && 'error' in body
      ? (body as { error?: { message?: string; code?: string; type?: string; param?: string } }).error
      : undefined
  const code = error?.code
  if (error?.param || error?.message) {
    console.warn('Dime Pay request failed', {
      status,
      code,
      param: error.param,
      message: error.message,
    })
  }
  if (status === 402) {
    return new DimePayError(error?.message || 'The card was declined.', 402, status, code)
  }
  if (status === 401 || status === 403) {
    return new DimePayError('Payment provider authentication failed.', 502, status, code)
  }
  if (status === 404) {
    return new DimePayError('Payment record was not found.', 404, status, code)
  }
  if (status === 429) {
    return new DimePayError('Too many payment attempts. Please wait and try again.', 429, status, code)
  }
  if (status >= 500) {
    return new DimePayError('Payment result is uncertain. Please wait while we confirm it.', 502, status, code)
  }
  return new DimePayError(error?.message || 'The payment request could not be completed.', 400, status, code)
}

export async function dimeRequest<T>(
  path: string,
  opts: { method?: string; body?: unknown } = {},
): Promise<T> {
  requireConfigured()
  const method = opts.method ?? 'GET'
  let response: Response
  try {
    response = await fetch(`${config.dimeApiBase}${path}`, {
      method,
      headers: dimeHeaders(),
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
    })
  } catch {
    throw new DimePayError('Payment result is uncertain. Please wait while we confirm it.', 502)
  }

  const body = await parseBody(response)
  if (!response.ok) throw providerError(response.status, body)
  return body as T
}

export interface DimeList<T> {
  object?: string
  data: T[]
  has_more?: boolean
}

export interface DimeOrder {
  token?: string
  status?: string
  currency?: string
  total?: number
  origin_id?: string
}

export interface DimeTransaction {
  token?: string
  status?: string
  amount?: number
  currency?: string
  last_four_digits?: string
  card_scheme?: string
  origin_id?: string
  refunded?: boolean
  reference_transaction_id?: string | null
  order?: { token?: string; status?: string; total?: number; currency?: string; origin_id?: string }
}

export interface DimeCardRequest {
  token: string
  status: string
  last_four_digits?: string | null
  card_scheme?: string | null
  card_expiry?: string | null
  card_url?: string
}

export interface DimeCard {
  token: string
  card_request_token?: string
  last_four_digits?: string
  card_scheme?: string
  card_expiry?: string
}
