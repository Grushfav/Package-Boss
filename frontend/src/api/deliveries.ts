import { api } from './client'

export interface DeliveryDriver {
  first_name: string
  photo_url: string | null
  org_name: string | null
  vehicle_type: string
  vehicle_make: string | null
  vehicle_color: string | null
  plate_number: string | null
  rating_avg: number
  completed_count: number
  phone_masked: string | null
}

export interface DeliveryJob {
  id: string
  reference: string
  source_type: string
  freight_package_id: string | null
  package_count: number
  item_type: string
  item_description: string | null
  is_bulky: boolean
  recommended_vehicle: string
  package_photo_url: string | null
  needs_photo_review: boolean
  delivery_speed: string
  scheduled_for: string | null
  pickup_notes: string | null
  dropoff_notes: string | null
  pickup_label: string
  pickup_line: string
  pickup_parish: string | null
  pickup_lat: number
  pickup_lng: number
  dropoff_label: string
  dropoff_line: string
  dropoff_parish: string | null
  dropoff_lat: number
  dropoff_lng: number
  distance_meters: number | null
  duration_seconds: number | null
  estimated_delivery_start: string | null
  estimated_delivery_end: string | null
  estimated_amount_cents: number
  authorized_amount_cents: number
  final_amount_cents: number | null
  fee_jmd: number
  dispatch_scope: string
  status: string
  assigned_org_id: string | null
  assigned_bearer_id: string | null
  last_bearer_lat: number | null
  last_bearer_lng: number | null
  last_gps_at: string | null
  driver: DeliveryDriver | null
  created_at: string | null
  assigned_at: string | null
  picked_up_at: string | null
  completed_at: string | null
  admin_adjustment_reason: string | null
  pod_code?: string
}

export interface DeliveryQuote {
  vehicle_tier: string
  estimated_amount_cents: number
  authorized_amount_cents: number
  buffer_cents: number
  fee_jmd: number
  authorized_jmd: number
  distance_meters: number
  duration_seconds: number
  recommended_vehicle: string
}

export interface CourierOrg {
  id: string
  org_type: string
  business_name: string
  trn: string | null
  registration_number: string | null
  contact_email: string | null
  contact_phone: string | null
  parishes: string[]
  payout_bank_name: string | null
  payout_account_name: string | null
  payout_account_number: string | null
  accepted_tiers: string[]
  vehicle_types: string[]
  service_hours: Record<string, unknown> | null
  status: string
  review_reason: string | null
  documents: Array<{
    id: string
    doc_type: string
    object_key: string
    url: string | null
    status: string
    review_reason: string | null
    expires_at: string | null
  }>
}

export interface CourierVehicle {
  id: string
  vehicle_type: string
  make: string | null
  color: string | null
  plate_number: string
  shared: boolean
}

export interface BearerProfile {
  id: string
  user_id: string
  org_id: string
  display_name: string
  phone: string | null
  vehicle_type: string
  vehicle_make: string | null
  vehicle_color: string | null
  plate_number: string | null
  status: string
  kyc_status: string
  online: boolean
  employee_id: string | null
  completed_count: number
  rating_avg: number
  last_lat: number | null
  last_lng: number | null
  last_parish: string | null
  documents?: Array<{ id: string; doc_type: string; url: string | null; status: string }>
}

export interface FeeRule {
  id: string
  vehicle_tier: string
  base_fee_cents: number
  per_km_cents: number
  bulky_surcharge_cents: number
  immediate_multiplier_bps: number
  same_day_multiplier_bps: number
  scheduled_multiplier_bps: number
  auth_buffer_cents: number
  platform_fee_bps: number
}

export async function requestOtp(payload: { email?: string; phone?: string; purpose: string }) {
  const { data } = await api.post<{ challenge_id: string; debug_code?: string }>('/auth/otp/request', payload)
  return data
}

export async function registerCourier(payload: Record<string, unknown>) {
  const { data } = await api.post<{ access_token: string; user: import('../types').User; org: CourierOrg }>(
    '/auth/courier/register',
    payload,
  )
  return data
}

export async function quoteDelivery(payload: Record<string, unknown>): Promise<DeliveryQuote> {
  const { data } = await api.post<DeliveryQuote>('/me/deliveries/quote', payload)
  return data
}

export async function createDelivery(payload: Record<string, unknown>): Promise<DeliveryJob> {
  const { data } = await api.post<{ delivery: DeliveryJob }>('/me/deliveries', payload)
  return data.delivery
}

export async function createFreightHandoff(payload: Record<string, unknown>): Promise<DeliveryJob> {
  const { data } = await api.post<{ delivery: DeliveryJob }>('/me/deliveries/freight-handoff', payload)
  return data.delivery
}

export async function fetchMyDeliveries(): Promise<DeliveryJob[]> {
  const { data } = await api.get<{ deliveries: DeliveryJob[] }>('/me/deliveries')
  return data.deliveries
}

export async function fetchDelivery(id: string): Promise<DeliveryJob> {
  const { data } = await api.get<{ delivery: DeliveryJob }>(`/me/deliveries/${id}`)
  return data.delivery
}

export async function cancelDelivery(id: string): Promise<void> {
  await api.post(`/me/deliveries/${id}/cancel`)
}

export async function lookupBossId(bossId: string) {
  const { data } = await api.get<{
    user_id: string
    display_name: string
    parish: string | null
    zone: string | null
  }>(`/me/boss-lookup/${encodeURIComponent(bossId)}`)
  return data
}

export async function uploadDeliveryFile(file: File, purpose: string): Promise<string> {
  const { data: presign } = await api.post<{
    upload_id: string
    object_key: string
    upload_url: string
    method: string
    headers: Record<string, string>
    local: boolean
  }>('/uploads/delivery/presign', { purpose, content_type: file.type || 'image/jpeg' })

  if (presign.local) {
    await api.put(`/uploads/delivery/${presign.upload_id}`, file, {
      headers: { 'Content-Type': file.type || 'image/jpeg' },
      transformRequest: [(data) => data],
    })
  } else {
    await fetch(presign.upload_url, {
      method: 'PUT',
      headers: presign.headers,
      body: file,
    })
    await api.post(`/uploads/delivery/${presign.upload_id}/complete`)
  }
  return presign.object_key
}

export async function fetchCourierProfile() {
  const { data } = await api.get<{ org: CourierOrg; vehicles: CourierVehicle[] }>('/courier/me')
  return data
}

export async function updateCourierProfile(payload: Record<string, unknown>) {
  const { data } = await api.patch<{ org: CourierOrg; vehicles: CourierVehicle[] }>('/courier/me', payload)
  return data
}

export async function addCourierDocument(docType: string, objectKey: string) {
  const { data } = await api.post<{ org: CourierOrg; vehicles: CourierVehicle[] }>('/courier/documents', {
    doc_type: docType,
    object_key: objectKey,
  })
  return data
}

export async function addCourierVehicle(payload: Record<string, unknown>) {
  const { data } = await api.post<{ org: CourierOrg; vehicles: CourierVehicle[] }>('/courier/vehicles', payload)
  return data
}

export async function fetchCourierBearers(): Promise<BearerProfile[]> {
  const { data } = await api.get<{ bearers: BearerProfile[] }>('/courier/bearers')
  return data.bearers
}

export async function inviteCourierBearer(payload: Record<string, unknown>) {
  const { data } = await api.post<{ invite_id: string; invite_url?: string }>('/courier/bearers/invites', payload)
  return data
}

export async function setCourierBearerStatus(bearerId: string, status: string) {
  const { data } = await api.patch<BearerProfile>(`/courier/bearers/${bearerId}`, { status })
  return data
}

export async function fetchCourierJobs(): Promise<DeliveryJob[]> {
  const { data } = await api.get<{ deliveries: DeliveryJob[] }>('/courier/jobs')
  return data.deliveries
}

export async function fetchCourierOpenJobs(): Promise<DeliveryJob[]> {
  const { data } = await api.get<{ deliveries: DeliveryJob[] }>('/courier/jobs/open')
  return data.deliveries
}

export async function downloadCourierEarningsCsv() {
  const { data } = await api.get<Blob>('/courier/earnings.csv', { responseType: 'blob' })
  const url = URL.createObjectURL(data)
  const link = document.createElement('a')
  link.href = url
  link.download = 'courier-earnings.csv'
  link.click()
  URL.revokeObjectURL(url)
}

export async function assignCourierJob(deliveryId: string, bearerId: string) {
  const { data } = await api.post<DeliveryJob>(`/courier/jobs/${deliveryId}/assign`, { bearer_id: bearerId })
  return data
}

export async function fetchCourierEarnings() {
  const { data } = await api.get<{
    payouts: Array<{
      id: string
      delivery_id: string
      gross_cents: number
      platform_fee_cents: number
      net_cents: number
      status: string
    }>
  }>('/courier/earnings')
  return data.payouts
}

export async function previewBearerInvite(token: string) {
  const { data } = await api.get<{
    name: string
    email: string
    phone: string
    vehicle_type: string
    org_name: string
    internal: boolean
  }>('/bearer/invites/preview', { params: { token } })
  return data
}

export async function acceptBearerInvite(payload: { token: string; password: string }) {
  const { data } = await api.post<{ access_token: string; user: import('../types').User; bearer: BearerProfile }>(
    '/bearer/invites/accept',
    payload,
  )
  return data
}

export async function fetchBearerMe(): Promise<BearerProfile | null> {
  const { data } = await api.get<{ bearer: BearerProfile | null }>('/bearer/me')
  return data.bearer
}

export async function addBearerDocument(docType: string, objectKey: string) {
  const { data } = await api.post<{ documents: BearerProfile['documents'] }>('/bearer/documents', {
    doc_type: docType,
    object_key: objectKey,
  })
  return data.documents
}

export async function setBearerOnline(payload: Record<string, unknown>) {
  const { data } = await api.post<{ bearer: BearerProfile }>('/bearer/online', payload)
  return data.bearer
}

export async function fetchBearerJobs(): Promise<DeliveryJob[]> {
  const { data } = await api.get<{ deliveries: DeliveryJob[] }>('/bearer/jobs')
  return data.deliveries
}

export async function fetchOpenBearerJobs(): Promise<DeliveryJob[]> {
  const { data } = await api.get<{ deliveries: DeliveryJob[] }>('/bearer/jobs/open')
  return data.deliveries
}

export async function claimBearerJob(id: string) {
  const { data } = await api.post<DeliveryJob>(`/bearer/jobs/${id}/claim`)
  return data
}

export async function advanceBearerJob(id: string, status?: string) {
  const { data } = await api.post<DeliveryJob>(`/bearer/jobs/${id}/status`, { status })
  return data
}

export async function scanBearerPickup(id: string, code: string) {
  const { data } = await api.post<DeliveryJob>(`/bearer/jobs/${id}/scan`, { code })
  return data
}

export async function submitBearerPod(id: string, code: string) {
  const { data } = await api.post<DeliveryJob>(`/bearer/jobs/${id}/pod`, { code })
  return data
}

export async function postBearerGps(id: string, lat: number, lng: number) {
  await api.post(`/bearer/jobs/${id}/gps`, { lat, lng })
}

export async function fetchBearerVehicles(): Promise<CourierVehicle[]> {
  const { data } = await api.get<{ vehicles: CourierVehicle[] }>('/bearer/vehicles')
  return data.vehicles
}

export async function fetchAdminFees(): Promise<FeeRule[]> {
  const { data } = await api.get<{ rules: FeeRule[] }>('/admin/delivery-fees')
  return data.rules
}

export async function updateAdminFee(tier: string, payload: Record<string, number>) {
  const { data } = await api.patch<{ rule: FeeRule }>(`/admin/delivery-fees/${tier}`, payload)
  return data.rule
}

export async function fetchAdminCourierOrgs(status?: string): Promise<CourierOrg[]> {
  const { data } = await api.get<{ orgs: CourierOrg[] }>('/admin/courier-orgs', { params: status ? { status } : {} })
  return data.orgs
}

export async function reviewAdminCourierOrg(orgId: string, action: string, reason?: string) {
  const { data } = await api.post<{ org: CourierOrg }>(`/admin/courier-orgs/${orgId}/review`, { action, reason })
  return data.org
}

export async function fetchAdminKyc(): Promise<BearerProfile[]> {
  const { data } = await api.get<{ bearers: BearerProfile[] }>('/admin/kyc')
  return data.bearers
}

export async function reviewAdminKyc(bearerId: string, action: string, reason?: string) {
  const { data } = await api.post<{ bearer: BearerProfile }>(`/admin/bearers/${bearerId}/kyc`, { action, reason })
  return data.bearer
}

export async function fetchAdminDeliveries(params: Record<string, string> = {}): Promise<DeliveryJob[]> {
  const { data } = await api.get<{ deliveries: DeliveryJob[] }>('/admin/deliveries', { params })
  return data.deliveries
}

export async function assignAdminDelivery(deliveryId: string, bearerId: string) {
  const { data } = await api.post<DeliveryJob>(`/admin/deliveries/${deliveryId}/assign`, { bearer_id: bearerId })
  return data
}

export async function adjustAdminDelivery(deliveryId: string, amountCents: number, reason: string) {
  const { data } = await api.post<{ delivery: DeliveryJob }>(`/admin/deliveries/${deliveryId}/adjust`, {
    amount_cents: amountCents,
    reason,
  })
  return data.delivery
}

export async function setAdminDispatchScope(deliveryId: string, dispatchScope: string) {
  const { data } = await api.post<{ delivery: DeliveryJob }>(`/admin/deliveries/${deliveryId}/scope`, {
    dispatch_scope: dispatchScope,
  })
  return data.delivery
}

export async function bulkAdminDispatchScope(deliveryIds: string[], dispatchScope: string) {
  const { data } = await api.post<{ deliveries: DeliveryJob[] }>('/admin/deliveries/scope-bulk', {
    delivery_ids: deliveryIds,
    dispatch_scope: dispatchScope,
  })
  return data.deliveries
}

export async function reviewAdminPhoto(deliveryId: string, approved: boolean) {
  const { data } = await api.post<{ delivery: DeliveryJob }>(`/admin/deliveries/${deliveryId}/photo-review`, {
    approved,
  })
  return data.delivery
}

export async function fetchAdminFleet(): Promise<BearerProfile[]> {
  const { data } = await api.get<{ bearers: BearerProfile[] }>('/admin/fleet')
  return data.bearers
}

export async function fetchAdminInternalDrivers(): Promise<BearerProfile[]> {
  const { data } = await api.get<{ bearers: BearerProfile[] }>('/admin/internal-drivers')
  return data.bearers
}

export async function inviteInternalDriver(payload: Record<string, unknown>) {
  const { data } = await api.post<{ invite_id: string; invite_url?: string }>('/admin/internal-drivers/invites', payload)
  return data
}

export async function fetchAdminPayouts() {
  const { data } = await api.get<{ payouts: Array<Record<string, unknown>> }>('/admin/payouts')
  return data.payouts
}

export async function settleAdminPayout(id: string) {
  await api.post(`/admin/payouts/${id}/settle`)
}

export async function fetchAdminDeliveryMetrics() {
  const { data } = await api.get<{
    open_jobs: number
    pending_dispatch: number
    exceptions: number
    photo_review: number
    sla_alerts: number
    completed: number
  }>('/admin/metrics')
  return data
}

export function subscribeDeliveryStream(deliveryId: string, onEvent: (payload: Record<string, unknown>) => void) {
  const token = localStorage.getItem('access_token')
  const controller = new AbortController()
  void fetch(`/api/deliveries/${deliveryId}/stream`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    signal: controller.signal,
  }).then(async (response) => {
    const reader = response.body?.getReader()
    if (!reader) return
    const decoder = new TextDecoder()
    let buffer = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const parts = buffer.split('\n\n')
      buffer = parts.pop() ?? ''
      for (const part of parts) {
        const line = part.split('\n').find((item) => item.startsWith('data: '))
        if (!line) continue
        try {
          onEvent(JSON.parse(line.slice(6)) as Record<string, unknown>)
        } catch {
          // ignore malformed frames
        }
      }
    }
  }).catch(() => {})
  return () => controller.abort()
}

export function subscribeDispatchStream(onEvent: (payload: Record<string, unknown>) => void) {
  const token = localStorage.getItem('access_token')
  const controller = new AbortController()
  void fetch('/api/dispatch/stream', {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    signal: controller.signal,
  }).then(async (response) => {
    const reader = response.body?.getReader()
    if (!reader) return
    const decoder = new TextDecoder()
    let buffer = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const parts = buffer.split('\n\n')
      buffer = parts.pop() ?? ''
      for (const part of parts) {
        const line = part.split('\n').find((item) => item.startsWith('data: '))
        if (!line) continue
        try {
          onEvent(JSON.parse(line.slice(6)) as Record<string, unknown>)
        } catch {
          // ignore
        }
      }
    }
  }).catch(() => {})
  return () => controller.abort()
}
