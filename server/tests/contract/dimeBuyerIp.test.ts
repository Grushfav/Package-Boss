import { describe, expect, it } from 'vitest'
import { buyerIpAddress } from '../../src/services/dimePaymentService.js'

describe('Dime buyer IP', () => {
  it('unwraps IPv4-mapped addresses that Dime rejects', () => {
    expect(buyerIpAddress('::ffff:127.0.0.1')).toBe('127.0.0.1')
    expect(buyerIpAddress('::ffff:192.168.1.20')).toBe('192.168.1.20')
  })

  it('keeps plain IPv4 and IPv6 addresses', () => {
    expect(buyerIpAddress('127.0.0.1')).toBe('127.0.0.1')
    expect(buyerIpAddress('::1')).toBe('::1')
  })

  it('falls back when the address is missing', () => {
    expect(buyerIpAddress('')).toBe('127.0.0.1')
    expect(buyerIpAddress(undefined)).toBe('127.0.0.1')
  })
})
