import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { config } from '../config.js'

export function hashToken(value: string): string {
  return createHash('sha256').update(`${config.jwtSecretKey}:${value}`).digest('hex')
}

export function generateOtpCode(): string {
  return String(Math.floor(100000 + Math.random() * 900000))
}

export function generatePodCode(): string {
  return String(Math.floor(100000 + Math.random() * 900000))
}

export function generateInviteToken(): string {
  return randomBytes(24).toString('base64url')
}

export function hmacSign(payload: string): string {
  return createHmac('sha256', config.realtimeHmacSecret).update(payload).digest('hex')
}

export function hmacValid(payload: string, signature: string | undefined): boolean {
  if (!signature) return false
  const expected = hmacSign(payload)
  const left = Buffer.from(expected)
  const right = Buffer.from(signature)
  return left.length === right.length && timingSafeEqual(left, right)
}

export function maskName(firstName: string, lastName: string): string {
  const last = lastName.trim()
  const initial = last ? `${last[0]!.toUpperCase()}.` : ''
  return `${firstName.trim()} ${initial}`.trim()
}

export function maskPhone(phone: string | null | undefined): string | null {
  if (!phone) return null
  const digits = phone.replace(/\D/g, '')
  if (digits.length < 4) return '****'
  return `***-***-${digits.slice(-4)}`
}
