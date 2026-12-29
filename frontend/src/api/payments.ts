import { api } from './client'
import type { PaymentTotalSummary } from '../types'

export interface DimePublicConfig {
  enabled: boolean
  test: boolean
  client_key: string | null
  currency: 'JMD'
  sandbox_verification_hint: number | null
}

export interface SavedCard {
  id: string
  brand: string | null
  last_four: string | null
  expiry: string | null
  created_at: string | null
}

export interface PaymentAttempt {
  id: string
  origin_id: string
  package_ids: string[]
  amount_jmd: number
  currency: string
  status: string
  checkout_id: string | null
  error_code: string | null
  created_at: string | null
  paid_at: string | null
}

export interface CheckoutSession {
  paid: boolean
  attempt: PaymentAttempt
  quote?: PaymentTotalSummary
  sdk?: {
    client_id: string
    order_id: string
    data: string
    total: number
    currency: string
    test: boolean
  }
}

export interface CardSetupStart {
  request_id: string
  card_request_token: string
  client_id: string
  test: boolean
  status: string
}

export async function fetchPaymentConfig(): Promise<DimePublicConfig> {
  const { data } = await api.get<DimePublicConfig>('/me/payments/config')
  return data
}

export async function createCheckoutSession(packageIds: string[]): Promise<CheckoutSession> {
  const { data } = await api.post<CheckoutSession>('/me/payments/checkout-session', {
    package_ids: packageIds,
  })
  return data
}

export async function fetchPaymentAttempt(attemptId: string): Promise<PaymentAttempt> {
  const { data } = await api.get<{ attempt: PaymentAttempt }>(`/me/payments/attempts/${attemptId}`)
  return data.attempt
}

export async function confirmPaymentAttempt(attemptId: string): Promise<PaymentAttempt> {
  const { data } = await api.post<{ attempt: PaymentAttempt }>(
    `/me/payments/attempts/${attemptId}/confirm`,
  )
  return data.attempt
}

export async function chargeSavedCard(packageIds: string[], cardId: string): Promise<CheckoutSession> {
  const { data } = await api.post<CheckoutSession>('/me/payments/saved-card', {
    package_ids: packageIds,
    card_id: cardId,
  })
  return data
}

export async function fetchSavedCards(): Promise<SavedCard[]> {
  const { data } = await api.get<{ cards: SavedCard[] }>('/me/cards')
  return data.cards ?? []
}

export async function startCardSetup(): Promise<CardSetupStart> {
  const { data } = await api.post<CardSetupStart>('/me/cards/setup', { consent: true })
  return data
}

export async function completeCardSetup(requestId: string): Promise<{
  status: string
  card?: SavedCard
  last_four?: string | null
  brand?: string | null
  sandbox_verification_hint?: number | null
}> {
  const { data } = await api.post(`/me/cards/setup/${requestId}/complete`)
  return data
}

export async function verifyCardSetup(requestId: string, value: number) {
  const { data } = await api.post<{ status: string; card: SavedCard }>(
    `/me/cards/setup/${requestId}/verify`,
    { value },
  )
  return data
}

export async function deleteSavedCard(cardId: string): Promise<void> {
  await api.delete(`/me/cards/${cardId}`)
}
