import { api } from './client'
import type {
  AdminOverview,
  AuditLogEntry,
  BankTransferProofSubmissionStats,
  ClerkPermission,
  CustomerSignupStats,
  RecentCustomerSignup,
  DeliveryRequestSubmissionStats,
  LogisticsJob,
  MonthlyGrowthStats,
  PaymentCheckout,
  User,
} from '../types'

export interface AdminInvoice extends PaymentCheckout {
  customer_name?: string | null
  shipping_id?: string | null
  packages_jmd: number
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

export async function fetchAdminLogisticsJobs(
  status = 'active',
): Promise<LogisticsJob[]> {
  const { data } = await api.get<{ logistics_jobs: LogisticsJob[] }>('/admin/logistics-jobs', {
    params: { status },
  })
  return data.logistics_jobs ?? []
}

export async function assignAdminLogisticsClerk(
  jobId: string,
  clerkId: string,
): Promise<LogisticsJob> {
  const { data } = await api.post<{ logistics_job: LogisticsJob }>(
    `/admin/logistics-jobs/${jobId}/assign-clerk`,
    { clerk_id: clerkId },
  )
  return data.logistics_job
}

export async function rejectAdminLogisticsJob(
  jobId: string,
  reason?: string,
): Promise<LogisticsJob> {
  const { data } = await api.post<{ logistics_job: LogisticsJob }>(
    `/admin/logistics-jobs/${jobId}/reject`,
    { reason: reason?.trim() || undefined },
  )
  return data.logistics_job
}