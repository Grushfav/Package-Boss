import { api } from './client'

export interface CommerceNotification {
  id: string
  title: string
  body: string
  kind: string
  read: boolean
  created_at: string | null
}

export interface LocalDeliverySize {
  id: 'small' | 'medium' | 'large' | string
  label: string
  detail: string
  fee_jmd: number
  points: number
}

export interface LocalDeliveryJob {
  id: string
  reference: string
  pickup_label: string
  pickup_line: string
  dropoff_label: string
  dropoff_line: string
  size: string
  notes: string
  fee_jmd: number
  points_earned: number
  status: 'confirmed' | 'picked_up' | 'en_route' | 'delivered' | 'cancelled' | string
  created_at: string | null
  picked_up_at: string | null
  en_route_at: string | null
  delivered_at: string | null
}

export interface WalletActivity {
  id: string
  amount_jmd: number
  kind: string
  memo: string
  created_at: string | null
}

export interface CommerceSummary {
  local_delivery_enabled: boolean
  wallet_balance_jmd: number
  points_balance: number
  points_percent: number
  unread_notifications: number
  notifications: CommerceNotification[]
  sizes: LocalDeliverySize[]
  active_delivery: LocalDeliveryJob | null
  recent_deliveries: LocalDeliveryJob[]
  wallet_activity: WalletActivity[]
}

export async function fetchCommerce(): Promise<CommerceSummary> {
  const { data } = await api.get<CommerceSummary>('/me/commerce')
  return data
}

export async function addWalletFunds(amountJmd: number): Promise<CommerceSummary> {
  const { data } = await api.post<CommerceSummary>('/me/wallet/top-ups', { amount_jmd: amountJmd })
  return data
}

export async function fetchNotifications(): Promise<CommerceNotification[]> {
  const { data } = await api.get<{ notifications: CommerceNotification[] }>('/me/notifications')
  return data.notifications
}

export async function markNotificationsRead(): Promise<void> {
  await api.post('/me/notifications/read')
}

export async function createLocalDelivery(payload: {
  pickup_label: string
  pickup_line: string
  dropoff_label: string
  dropoff_line: string
  size: string
  notes?: string
}): Promise<{ delivery: LocalDeliveryJob; wallet_balance_jmd: number }> {
  const { data } = await api.post('/me/local-deliveries', payload)
  return data
}
