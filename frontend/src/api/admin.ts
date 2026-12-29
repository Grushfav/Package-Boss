import { api } from './client'
import type {
  AdminOverview,
  AuditLogEntry,
  BankTransferProofSubmissionStats,
  ClerkPermission,
  CustomerSignupStats,
  RecentCustomerSignup,
  DeliveryRequestSubmissionStats,
  MonthlyGrowthStats,
  PaymentCheckout,
  User,
} from '../types'

export interface AdminInvoice extends PaymentCheckout {
  customer_name?: string | null
  shipping_id?: string | null
  packages_jmd: number
  dime_attempt_id?: string | null
}

export interface AdminInvoiceSummary {
  count: number
  total_jmd: number
  packages_jmd: number
  delivery_fee_jmd: number
  processing_fee_jmd: number
}

export interface ClerkPermissionOption {
  code: ClerkPermission
  label: string
}

export async function fetchClerkPermissionOptions(): Promise<ClerkPermissionOption[]> {
  const { data } = await api.get<{ permissions: ClerkPermissionOption[] }>(
    '/admin/clerk-permissions',
  )
  return data.permissions
}

export async function fetchClerks(): Promise<User[]> {
  const { data } = await api.get<{ clerks: User[] }>('/admin/clerks')
  return data.clerks
}

export async function createClerk(payload: {
  email: string
  first_name: string
  last_name: string
  contact_number?: string
  parish?: string
  permissions?: ClerkPermission[]
}): Promise<User> {
  const { data } = await api.post<{ user: User }>('/admin/clerks', payload)
  return data.user
}

export async function updateClerk(
  userId: string,
  payload: {
    permissions?: ClerkPermission[]
    first_name?: string
    last_name?: string
    contact_number?: string
    parish?: string
  },
): Promise<User> {
  const { data } = await api.patch<{ user: User }>(`/admin/clerks/${userId}`, payload)
  return data.user
}

export async function resendClerkInvite(userId: string): Promise<void> {
  await api.post(`/admin/clerks/${userId}/resend-invite`)
}

export async function deactivateClerk(userId: string): Promise<User> {
  const { data } = await api.delete<{ user: User }>(`/admin/clerks/${userId}`)
  return data.user
}

export async function suspendClerk(userId: string): Promise<User> {
  return deactivateClerk(userId)
}

export async function reactivateClerk(userId: string): Promise<User> {
  const { data } = await api.post<{ user: User }>(`/admin/clerks/${userId}/reactivate`)
  return data.user
}

export async function fetchAdminOverview(): Promise<AdminOverview> {
  const { data } = await api.get<AdminOverview>('/admin/stats/overview')
  return {
    ...data,
    customers_today: data.customers_today ?? 0,
    customers_7d: data.customers_7d ?? 0,
    customers_total: data.customers_total ?? 0,
    ready_for_pickup_count: data.ready_for_pickup_count ?? 0,
    ready_for_pickup_due_jmd: data.ready_for_pickup_due_jmd ?? 0,
    delivered_count: data.delivered_count ?? 0,
    delivery_requests_active: data.delivery_requests_active ?? 0,
    delivery_requests_today: data.delivery_requests_today ?? 0,
    delivery_requests_total: data.delivery_requests_total ?? 0,
    bank_transfer_proofs_active: data.bank_transfer_proofs_active ?? 0,
    bank_transfer_proofs_today: data.bank_transfer_proofs_today ?? 0,
    bank_transfer_proofs_total: data.bank_transfer_proofs_total ?? 0,
    active_clerks: data.active_clerks ?? 0,
    revenue_30d_jmd: data.revenue_30d_jmd ?? 0,
  }
}

export async function fetchRecentCustomerSignups(
  days = 7,
  limit = 5,
  offset = 0,
): Promise<{ customers: RecentCustomerSignup[]; total: number; limit: number; offset: number }> {
  const { data } = await api.get<{
    customers: RecentCustomerSignup[]
    total: number
    limit: number
    offset: number
  }>('/admin/stats/recent-signups', { params: { days, limit, offset } })
  return {
    customers: data.customers ?? [],
    total: data.total ?? 0,
    limit: data.limit ?? limit,
    offset: data.offset ?? offset,
  }
}

export async function fetchCustomerSignupStats(): Promise<CustomerSignupStats> {
  const { data } = await api.get<CustomerSignupStats>('/admin/stats/customer-signups')
  return {
    customers_today: data.customers_today ?? 0,
    customers_7d: data.customers_7d ?? 0,
    customers_total: data.customers_total ?? 0,
  }
}

export async function fetchDeliveryRequestSubmissionStats(): Promise<DeliveryRequestSubmissionStats> {
  const { data } = await api.get<DeliveryRequestSubmissionStats>('/admin/stats/delivery-requests')
  return {
    delivery_requests_active: data.delivery_requests_active ?? 0,
    delivery_requests_today: data.delivery_requests_today ?? 0,
    delivery_requests_7d: data.delivery_requests_7d ?? 0,
    delivery_requests_total: data.delivery_requests_total ?? 0,
  }
}

export async function fetchBankTransferProofSubmissionStats(): Promise<BankTransferProofSubmissionStats> {
  const { data } = await api.get<BankTransferProofSubmissionStats>('/admin/stats/bank-transfer-proofs')
  return {
    bank_transfer_proofs_active: data.bank_transfer_proofs_active ?? 0,
    bank_transfer_proofs_today: data.bank_transfer_proofs_today ?? 0,
    bank_transfer_proofs_7d: data.bank_transfer_proofs_7d ?? 0,
    bank_transfer_proofs_total: data.bank_transfer_proofs_total ?? 0,
  }
}

export async function fetchPackagesTimeline(days = 30): Promise<{ date: string; count: number }[]> {
  const { data } = await api.get<{ timeline: { date: string; count: number }[] }>(
    '/admin/stats/packages-timeline',
    { params: { days } },
  )
  return data.timeline
}

export async function fetchPackagesByStatus(): Promise<
  { status: string; label: string; count: number }[]
> {
  const { data } = await api.get<{
    statuses: { status: string; label: string; count: number }[]
  }>('/admin/stats/by-status')
  return data.statuses
}

export async function fetchWeightDistribution(): Promise<{ label: string; count: number }[]> {
  const { data } = await api.get<{ distribution: { label: string; count: number }[] }>(
    '/admin/stats/weight-distribution',
  )
  return data.distribution
}

export async function fetchPreAlertsVsReceives(
  days = 30,
): Promise<{ date: string; pre_alerts: number; received: number }[]> {
  const { data } = await api.get<{
    series: { date: string; pre_alerts: number; received: number }[]
  }>('/admin/stats/pre-alerts-vs-receives', { params: { days } })
  return data.series
}

export async function fetchMonthlyGrowth(months = 12): Promise<MonthlyGrowthStats> {
  const { data } = await api.get<MonthlyGrowthStats>('/admin/stats/monthly-growth', {
    params: { months },
  })
  return {
    months: data.months ?? months,
    series: (data.series ?? []).map((point) => ({
      month: point.month,
      label: point.label,
      active_customers: point.active_customers ?? 0,
      revenue_jmd: point.revenue_jmd ?? 0,
      weight_lbs: point.weight_lbs ?? 0,
    })),
  }
}

export async function fetchActivityLog(
  limit = 50,
  offset = 0,
  action?: string,
): Promise<{ activity: AuditLogEntry[]; total: number }> {
  const { data } = await api.get<{ activity: AuditLogEntry[]; total: number }>(
    '/admin/activity',
    { params: { limit, offset, action: action || undefined } },
  )
  return data
}

export interface CustomerEmailNotificationSettings {
  customer_email_notifications_enabled: boolean
  updated_at: string | null
  updated_by_id: string | null
}

export async function fetchCustomerEmailNotificationSettings(): Promise<CustomerEmailNotificationSettings> {
  const { data } = await api.get<CustomerEmailNotificationSettings>(
    '/admin/settings/customer-email-notifications',
  )
  return data
}

export async function fetchAdminInvoices(params: {
  from?: string
  to?: string
  method?: string
  q?: string
  limit?: number
  offset?: number
}): Promise<{
  invoices: AdminInvoice[]
  summary: AdminInvoiceSummary
  total: number
  limit: number
  offset: number
}> {
  const { data } = await api.get<{
    invoices: AdminInvoice[]
    summary: AdminInvoiceSummary
    total: number
    limit: number
    offset: number
  }>('/admin/invoices', {
    params: {
      from: params.from || undefined,
      to: params.to || undefined,
      method: params.method || undefined,
      q: params.q || undefined,
      limit: params.limit,
      offset: params.offset,
    },
  })
  return data
}

export async function updateCustomerEmailNotificationSettings(
  enabled: boolean,
): Promise<CustomerEmailNotificationSettings> {
  const { data } = await api.patch<CustomerEmailNotificationSettings>(
    '/admin/settings/customer-email-notifications',
    { enabled },
  )
  return data
}

export interface LocalDeliverySettings {
  local_delivery_enabled: boolean
  updated_at: string | null
}

export async function fetchLocalDeliverySettings(): Promise<LocalDeliverySettings> {
  const { data } = await api.get<LocalDeliverySettings>('/admin/settings/local-delivery')
  return data
}

export async function updateLocalDeliverySettings(enabled: boolean): Promise<LocalDeliverySettings> {
  const { data } = await api.patch<LocalDeliverySettings>('/admin/settings/local-delivery', {
    enabled,
  })
  return data
}


export interface DimeAdminSummary {
  paid_today: number
  failed_today: number
  open_attempts: number
  unprocessed_webhooks: number
  open_refunds: number
}

export interface DimeAdminRefund {
  id: string
  attempt_id: string
  amount_jmd: number
  reason: string
  status: string
  provider_refund_token: string | null
  error_code: string | null
  created_at: string | null
  completed_at: string | null
}

export interface DimeAdminAttempt {
  id: string
  customer_id: string
  customer_name: string | null
  shipping_id: string | null
  customer_email: string | null
  origin_id: string
  package_ids: string[]
  packages: Array<{
    id: string
    tracking_number: string | null
    status: string | null
    billing_status: string | null
  }>
  amount_jmd: number
  currency: string
  status: string
  provider_order_token: string | null
  provider_transaction_token: string | null
  checkout_id: string | null
  invoice_number: string | null
  saved_card: {
    id: string
    brand: string | null
    last_four: string | null
    expiry: string | null
  } | null
  error_code: string | null
  refunded_jmd: number
  remaining_refundable_jmd: number
  refunds: DimeAdminRefund[]
  created_at: string | null
  updated_at: string | null
  paid_at: string | null
}

export interface DimeAdminCard {
  id: string
  customer_id: string
  customer_name: string | null
  shipping_id: string | null
  brand: string | null
  last_four: string | null
  expiry: string | null
  consent_at: string | null
  disabled_at: string | null
  created_at: string | null
  active: boolean
}

export interface DimeAdminCardRequest {
  id: string
  customer_id: string
  customer_name: string | null
  shipping_id: string | null
  reference_id: string
  status: string
  saved_card_id: string | null
  last_four: string | null
  brand: string | null
  created_at: string | null
  updated_at: string | null
}

export interface DimeAdminWebhook {
  event_id: string
  event_type: string
  resource_id: string | null
  last_error: string | null
  received_at: string | null
  processed_at: string | null
}

export async function fetchDimeAdminSummary(): Promise<DimeAdminSummary> {
  const { data } = await api.get<DimeAdminSummary>('/admin/dime/summary')
  return data
}

export async function fetchDimeAdminAttempts(params: {
  from?: string
  to?: string
  status?: string
  q?: string
  limit?: number
  offset?: number
}): Promise<{ attempts: DimeAdminAttempt[]; total: number; limit: number; offset: number }> {
  const { data } = await api.get<{
    attempts: DimeAdminAttempt[]
    total: number
    limit: number
    offset: number
  }>('/admin/dime/attempts', {
    params: {
      from: params.from || undefined,
      to: params.to || undefined,
      status: params.status || undefined,
      q: params.q || undefined,
      limit: params.limit,
      offset: params.offset,
    },
  })
  return data
}

export async function fetchDimeAdminAttempt(id: string): Promise<DimeAdminAttempt> {
  const { data } = await api.get<{ attempt: DimeAdminAttempt }>(`/admin/dime/attempts/${id}`)
  return data.attempt
}

export async function reconcileDimeAdminAttempt(id: string): Promise<DimeAdminAttempt> {
  const { data } = await api.post<{ attempt: DimeAdminAttempt }>(`/admin/dime/attempts/${id}/reconcile`)
  return data.attempt
}

export async function refundDimeAdminAttempt(
  id: string,
  payload: { amount?: number; reason: string },
): Promise<DimeAdminAttempt> {
  const { data } = await api.post<{ attempt: DimeAdminAttempt }>(
    `/admin/dime/attempts/${id}/refunds`,
    payload,
  )
  return data.attempt
}

export async function reconcileDimeAdminRefund(id: string): Promise<DimeAdminAttempt> {
  const { data } = await api.post<{ attempt: DimeAdminAttempt }>(`/admin/dime/refunds/${id}/reconcile`)
  return data.attempt
}

export async function fetchDimeAdminCards(params: {
  q?: string
  include_disabled?: boolean
  limit?: number
  offset?: number
}): Promise<{ cards: DimeAdminCard[]; total: number; limit: number; offset: number }> {
  const { data } = await api.get<{
    cards: DimeAdminCard[]
    total: number
    limit: number
    offset: number
  }>('/admin/dime/cards', {
    params: {
      q: params.q || undefined,
      include_disabled: params.include_disabled ? '1' : undefined,
      limit: params.limit,
      offset: params.offset,
    },
  })
  return data
}

export async function disableDimeAdminCard(id: string): Promise<DimeAdminCard> {
  const { data } = await api.post<{ card: DimeAdminCard }>(`/admin/dime/cards/${id}/disable`)
  return data.card
}

export async function fetchDimeAdminCardRequests(params: {
  status?: string
  q?: string
  limit?: number
  offset?: number
}): Promise<{ requests: DimeAdminCardRequest[]; total: number; limit: number; offset: number }> {
  const { data } = await api.get<{
    requests: DimeAdminCardRequest[]
    total: number
    limit: number
    offset: number
  }>('/admin/dime/card-requests', {
    params: {
      status: params.status || undefined,
      q: params.q || undefined,
      limit: params.limit,
      offset: params.offset,
    },
  })
  return data
}

export async function fetchDimeAdminWebhooks(params: {
  q?: string
  unprocessed?: boolean
  limit?: number
  offset?: number
}): Promise<{ events: DimeAdminWebhook[]; total: number; limit: number; offset: number }> {
  const { data } = await api.get<{
    events: DimeAdminWebhook[]
    total: number
    limit: number
    offset: number
  }>('/admin/dime/webhooks', {
    params: {
      q: params.q || undefined,
      unprocessed: params.unprocessed ? '1' : undefined,
      limit: params.limit,
      offset: params.offset,
    },
  })
  return data
}

export async function reprocessDimeAdminWebhook(eventId: string): Promise<DimeAdminWebhook> {
  const { data } = await api.post<{ event: DimeAdminWebhook }>(
    `/admin/dime/webhooks/${encodeURIComponent(eventId)}/reprocess`,
  )
  return data.event
}