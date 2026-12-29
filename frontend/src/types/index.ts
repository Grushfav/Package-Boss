export type ClerkPermission =
  | 'receive'
  | 'activity'
  | 'pre_alerts'
  | 'directory'
  | 'status_transit'
  | 'status_customs'
  | 'status_pickup'
  | 'billing'
  | 'invoice_request'

export type AccountType = 'personal' | 'business'

export interface User {
  id: string
  email: string
  first_name: string
  last_name: string
  full_name: string
  contact_number: string
  parish: string
  shipping_id: string
  role?: 'customer' | 'clerk' | 'admin'
  account_type?: AccountType
  company_name?: string | null
  permissions?: ClerkPermission[]
  clerk_permissions?: ClerkPermission[]
  must_set_password?: boolean
  is_active?: boolean
  trn?: string
  whatsapp_opt_in?: boolean
  created_at: string
}

export interface DeliveryAddress {
  id: string
  label: string
  recipient_name?: string | null
  line1: string
  line2?: string | null
  community?: string | null
  parish: string
  contact_number: string
  delivery_notes?: string | null
  is_default: boolean
  sort_order: number
  formatted: string
  delivery_fee_jmd?: number
  delivery_fee_area?: string
  created_at: string
  updated_at: string
}

export interface AuthorizedPickupPerson {
  id: string
  full_name: string
  contact_number: string
  id_type: string
  id_type_label: string
  notes?: string | null
  sort_order: number
  created_at: string
  updated_at: string
}

export interface PickupOption {
  value: string
  label: string
}

export interface ShippingAddress {
  line1: string
  line2: string
  city: string
  state: string
  zip: string
  country: string
  formatted: string
}

export interface AuthResponse {
  access_token: string
  user: User
  shipping_address?: ShippingAddress
}

export interface RegisterPayload {
  first_name: string
  last_name: string
  email: string
  password: string
  contact_number: string
  trn?: string
  parish: string
  account_type?: AccountType
  company_name?: string
  accept_terms: boolean
}

export interface PackageEvent {
  id: string
  status: string
  status_label: string
  note?: string
  created_at: string
  is_current?: boolean
}

export interface PackagePhoto {
  id: string
  object_key: string
  url: string | null
  created_at: string
}

export interface PackageReceiveBatchInfo {
  id: string
  batch_code: string
  reference: string
  receive_date: string
  status: 'open' | 'closed'
}

export interface PackageShipmentInfo {
  id: string
  reference: string
  departure_date: string
  status: 'open' | 'departed'
}

export interface Shipper {
  code: string
  label: string
}

export interface Package {
  id: string
  tracking_number: string
  status: string
  status_label: string
  carrier_tracking?: string | null
  item_description?: string | null
  label_name?: string | null
  label_boss_id?: string | null
  is_unidentified?: boolean
  shipper?: string | null
  shipper_label?: string | null
  customer?: StaffCustomer
  actual_weight_lbs?: number | null
  billable_weight_lbs?: number | null
  estimated_freight_jmd?: number | null
  duties_jmd?: number | null
  handling_jmd?: number | null
  other_fees_jmd?: number | null
  total_due_jmd?: number | null
  currency?: 'JMD'
  billing_status?: 'pending' | 'ready' | 'paid'
  billing_status_label?: string
  invoice_status?: 'not_required' | 'pending' | 'requested' | 'received'
  invoice_status_label?: string
  invoice_url?: string | null
  invoice_request_note?: string | null
  declared_value_usd?: number | null
  delivery_address_id?: string | null
  delivery_address?: DeliveryAddress | null
  pending_delivery_request?: PendingDeliveryRequest | null
  rate_tier_label?: string | null
  label_printed_at?: string | null
  received_at?: string | null
  receive_batch_id?: string | null
  receive_batch?: PackageReceiveBatchInfo | null
  shipment_id?: string | null
  shipment?: PackageShipmentInfo | null
  created_at: string
  events?: PackageEvent[]
  photos?: PackagePhoto[]
  timeline?: PackageEvent[]
  origin?: string
  destination?: string
  payment?: PackagePaymentSummary | null
}

export type FulfillmentType = 'delivery' | 'pickup'

export interface PendingDeliveryRequest {
  id: string
  status: 'pending' | 'in_progress' | 'completed' | 'cancelled'
  status_label: string
  fulfillment_type?: FulfillmentType
  fulfillment_type_label?: string
  pickup_location?: string | null
  delivery_fee_jmd: number
  requested_at?: string | null
}

export interface DeliveryRequestPackage {
  id: string
  delivery_request_id: string
  package_id: string
  tracking_number?: string
  total_due_jmd?: number | null
  billing_status?: string
  status?: string
  status_label?: string
}

export interface DeliveryRequest {
  id: string
  customer_id: string
  delivery_address_id?: string | null
  fulfillment_type?: FulfillmentType
  fulfillment_type_label?: string
  pickup_location?: string | null
  status: 'pending' | 'in_progress' | 'completed' | 'cancelled'
  status_label: string
  delivery_fee_jmd: number
  notes?: string | null
  requested_at: string
  completed_at?: string | null
  completed_by_name?: string | null
  in_progress_at?: string | null
  in_progress_by_name?: string | null
  cancelled_at?: string | null
  package_count?: number
  customer_name?: string
  shipping_id?: string
  delivery_address?: DeliveryAddress
  packages?: DeliveryRequestPackage[]
}

export interface LogisticsJob {
  id: string
  reference: string
  customer_id: string
  pickup_address_id: string
  dropoff_address_id: string
  item_description: string
  vehicle_type?: 'bike' | 'car' | 'truck' | null
  vehicle_type_label?: string | null
  vehicle_weight_label?: string | null
  delivery_speed?: 'immediate' | 'next_day' | null
  delivery_speed_label?: string | null
  payment_method?: 'cash' | 'online' | null
  payment_method_label?: string | null
  weight_lbs?: number | null
  notes?: string | null
  driver_name?: string | null
  driver_contact_number?: string | null
  driver_confirmed_at?: string | null
  assigned_clerk_id?: string | null
  assigned_clerk_name?: string | null
  assigned_at?: string | null
  assigned_by_name?: string | null
  rejected_at?: string | null
  rejected_by_name?: string | null
  rejection_reason?: string | null
  status: 'pending' | 'picked_up' | 'in_transit' | 'completed' | 'cancelled' | 'rejected'
  status_label: string
  quoted_fee_jmd?: number | null
  fee_pending_quote: boolean
  requested_at: string
  picked_up_at?: string | null
  picked_up_by_name?: string | null
  in_transit_at?: string | null
  in_transit_by_name?: string | null
  in_progress_at?: string | null
  in_progress_by_name?: string | null
  completed_at?: string | null
  completed_by_name?: string | null
  customer_receipt_confirmed_at?: string | null
  cancelled_at?: string | null
  customer_name?: string | null
  shipping_id?: string | null
  pickup_address?: DeliveryAddress
  dropoff_address?: DeliveryAddress
}

export interface PaymentTotalSummary {
  packages_total_jmd: number
  delivery_fee_jmd: number
  processing_fee_jmd: number
  delivery_request_id?: string | null
  total_jmd: number
  currency: 'JMD'
}

export interface PackagePaymentSummary {
  checkout_id: string
  invoice_number: string
  amount_jmd: number
  method: 'cash' | 'card' | 'bank_transfer'
  method_label?: string
  reference?: string | null
  notes?: string | null
  recorded_by_name?: string | null
  recorded_at?: string
}

export interface PaymentCheckoutItem {
  id: string
  checkout_id: string
  package_id: string
  amount_jmd: number
  tracking_number?: string
}

export interface PaymentCheckout {
  id: string
  customer_id: string
  invoice_number: string
  total_jmd: number
  method: 'cash' | 'card' | 'bank_transfer'
  method_label: string
  reference?: string | null
  notes?: string | null
  recorded_by_name?: string | null
  recorded_at: string
  delivery_request_id?: string | null
  delivery_fee_jmd?: number | null
  processing_fee_jmd?: number | null
  package_count: number
  items?: PaymentCheckoutItem[]
}

export interface CustomerAccountSummary {
  /** Bills plus the multi-package handling fee when 2+ bills are payable. */
  total_due_jmd: number
  /** Included in total_due_jmd; 0 when there is no fee. */
  handling_fee_jmd?: number
  ready_count: number
  paid_count: number
  package_count: number
  currency: 'JMD'
}

export interface CustomerAccount {
  customer: StaffCustomer
  packages: Package[]
  /** Present when the actor has billing permission. */
  checkouts?: PaymentCheckout[]
  /** Present when the actor has billing permission. */
  summary?: CustomerAccountSummary
  delivery_addresses?: DeliveryAddress[]
  pending_transfer_proofs?: BankTransferProof[]
  pending_delivery_requests?: DeliveryRequest[]
}

export interface BankTransferProofPackage {
  id: string
  proof_id: string
  package_id: string
  tracking_number?: string
  total_due_jmd?: number | null
}

export interface BankTransferProof {
  id: string
  customer_id: string
  customer_name?: string
  shipping_id?: string
  proof_object_key: string
  proof_url?: string | null
  transfer_reference?: string | null
  sender_bank?: string | null
  sender_bank_label?: string | null
  amount_jmd?: number | null
  include_delivery_fee?: boolean
  includes_delivery?: boolean
  notes?: string | null
  status: 'pending' | 'in_progress' | 'confirmed' | 'rejected'
  status_label: string
  submitted_at: string
  reviewed_at?: string | null
  reviewed_by_name?: string | null
  package_count?: number
  packages?: BankTransferProofPackage[]
}

/** @deprecated use PackagePaymentSummary */
export interface PackagePayment {
  id: string
  package_id: string
  customer_id: string
  invoice_number: string
  amount_usd: number
  method: 'cash' | 'card' | 'bank_transfer'
  method_label: string
  reference?: string | null
  notes?: string | null
  recorded_by_id?: string | null
  recorded_by_name?: string | null
  recorded_at: string
  tracking_number?: string
}

export interface StaffCustomer {
  id: string
  full_name: string
  email: string
  contact_number: string
  parish: string
  shipping_id: string
  account_type?: AccountType
  company_name?: string | null
  active_package_count?: number
  /** Present only when the directory is filtered by package status. */
  status_package_count?: number
  /** Active (non-delivered) package counts keyed by status, e.g. { received: 2, in_transit: 5 }. */
  status_breakdown?: Record<string, number>
}

export interface PresignResponse {
  upload_url: string
  upload_headers?: Record<string, string>
  object_key: string
  public_url: string | null
  shipping_id?: string
}

export interface InvoicePresignResponse {
  upload_url: string
  upload_headers?: Record<string, string>
  object_key: string
  public_url: string | null
}

export interface AuditLogEntry {
  id: string
  actor_id?: string | null
  actor_name: string
  actor_role: string
  action: string
  entity_type: string
  entity_id?: string | null
  summary: string
  metadata: Record<string, unknown>
  created_at: string
}

export interface AdminOverview {
  packages_today: number
  packages_7d: number
  packages_30d: number
  packages_total: number
  pending_pre_alerts: number
  in_transit: number
  ready_for_pickup_count: number
  ready_for_pickup_due_jmd: number
  delivered_count: number
  customers_today: number
  customers_7d: number
  customers_total: number
  delivery_requests_active: number
  delivery_requests_today: number
  delivery_requests_total: number
  logistics_jobs_active: number
  logistics_jobs_today: number
  logistics_jobs_total: number
  bank_transfer_proofs_active: number
  bank_transfer_proofs_today: number
  bank_transfer_proofs_total: number
  active_clerks: number
  revenue_30d_jmd: number
}

export interface CustomerSignupStats {
  customers_today: number
  customers_7d: number
  customers_total: number
}

export interface RecentCustomerSignup {
  id: string
  full_name: string
  contact_number: string
  email: string
  created_at: string | null
}

export interface DeliveryRequestSubmissionStats {
  delivery_requests_active: number
  delivery_requests_today: number
  delivery_requests_7d: number
  delivery_requests_total: number
}

export interface BankTransferProofSubmissionStats {
  bank_transfer_proofs_active: number
  bank_transfer_proofs_today: number
  bank_transfer_proofs_7d: number
  bank_transfer_proofs_total: number
}

export interface MonthlyGrowthPoint {
  month: string
  label: string
  active_customers: number
  revenue_jmd: number
  weight_lbs: number
}

export interface MonthlyGrowthStats {
  months: number
  series: MonthlyGrowthPoint[]
}

export interface PreAlert {
  id: string
  carrier_tracking: string
  merchant?: string | null
  merchant_label?: string | null
  description?: string | null
  declared_value_usd?: number | null
  invoice_object_key?: string | null
  invoice_url?: string | null
  status: 'pending' | 'matched' | 'received' | 'cancelled'
  status_label: string
  package_id?: string | null
  created_at: string
  updated_at: string
  customer?: Pick<StaffCustomer, 'id' | 'full_name' | 'shipping_id' | 'parish' | 'email' | 'contact_number'>
}
