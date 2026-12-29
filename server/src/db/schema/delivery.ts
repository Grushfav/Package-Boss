import {
  boolean,
  index,
  integer,
  json,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core'

export const walletLedger = pgTable(
  'wallet_ledger',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    customerId: uuid('customer_id').notNull(),
    amountJmd: numeric('amount_jmd', { precision: 12, scale: 2 }).notNull(),
    kind: varchar('kind', { length: 30 }).notNull(),
    memo: varchar('memo', { length: 200 }).notNull(),
    localDeliveryId: uuid('local_delivery_id'),
    createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
  },
  (t) => [index('wallet_ledger_customer_id_idx').on(t.customerId)],
)

export const pointLedger = pgTable(
  'point_ledger',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    customerId: uuid('customer_id').notNull(),
    points: integer('points').notNull(),
    kind: varchar('kind', { length: 30 }).notNull(),
    memo: varchar('memo', { length: 200 }).notNull(),
    localDeliveryId: uuid('local_delivery_id'),
    createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
  },
  (t) => [index('point_ledger_customer_id_idx').on(t.customerId)],
)

export const customerNotifications = pgTable(
  'customer_notifications',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    customerId: uuid('customer_id').notNull(),
    title: varchar('title', { length: 120 }).notNull(),
    body: varchar('body', { length: 300 }).notNull(),
    kind: varchar('kind', { length: 40 }).notNull(),
    readAt: timestamp('read_at'),
    createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
  },
  (t) => [
    index('customer_notifications_customer_id_idx').on(t.customerId),
    index('customer_notifications_created_at_idx').on(t.createdAt),
  ],
)

export const otpChallenges = pgTable(
  'otp_challenges',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    channel: varchar('channel', { length: 20 }).notNull(),
    destination: varchar('destination', { length: 255 }).notNull(),
    purpose: varchar('purpose', { length: 40 }).notNull(),
    codeHash: varchar('code_hash', { length: 128 }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    expiresAt: timestamp('expires_at').notNull(),
    consumedAt: timestamp('consumed_at'),
    createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
  },
  (t) => [index('otp_challenges_destination_idx').on(t.destination)],
)

export const courierOrgs = pgTable(
  'courier_orgs',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    ownerUserId: uuid('owner_user_id').notNull(),
    orgType: varchar('org_type', { length: 20 }).notNull().default('external'),
    businessName: varchar('business_name', { length: 160 }).notNull(),
    trn: varchar('trn', { length: 20 }),
    registrationNumber: varchar('registration_number', { length: 40 }),
    contactEmail: varchar('contact_email', { length: 255 }),
    contactPhone: varchar('contact_phone', { length: 20 }),
    parishes: json('parishes').$type<string[]>().notNull().default([]),
    payoutBankName: varchar('payout_bank_name', { length: 80 }),
    payoutAccountName: varchar('payout_account_name', { length: 160 }),
    payoutAccountNumber: varchar('payout_account_number', { length: 40 }),
    acceptedTiers: json('accepted_tiers').$type<string[]>().notNull().default([]),
    vehicleTypes: json('vehicle_types').$type<string[]>().notNull().default([]),
    serviceHours: json('service_hours').$type<Record<string, unknown> | null>(),
    status: varchar('status', { length: 30 }).notNull().default('pending_review'),
    reviewReason: varchar('review_reason', { length: 500 }),
    reviewedAt: timestamp('reviewed_at'),
    reviewedById: uuid('reviewed_by_id'),
    createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
    updatedAt: timestamp('updated_at').notNull().$defaultFn(() => new Date()),
  },
  (t) => [
    index('courier_orgs_owner_user_id_idx').on(t.ownerUserId),
    index('courier_orgs_status_idx').on(t.status),
    index('courier_orgs_org_type_idx').on(t.orgType),
  ],
)

export const courierOrgDocuments = pgTable(
  'courier_org_documents',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    orgId: uuid('org_id')
      .notNull()
      .references(() => courierOrgs.id, { onDelete: 'cascade' }),
    docType: varchar('doc_type', { length: 40 }).notNull(),
    objectKey: varchar('object_key', { length: 500 }).notNull(),
    status: varchar('status', { length: 20 }).notNull().default('pending'),
    reviewReason: varchar('review_reason', { length: 500 }),
    expiresAt: timestamp('expires_at'),
    createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
  },
  (t) => [index('courier_org_documents_org_id_idx').on(t.orgId)],
)

export const courierVehicles = pgTable(
  'courier_vehicles',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    orgId: uuid('org_id')
      .notNull()
      .references(() => courierOrgs.id, { onDelete: 'cascade' }),
    vehicleType: varchar('vehicle_type', { length: 20 }).notNull(),
    make: varchar('make', { length: 80 }),
    color: varchar('color', { length: 40 }),
    plateNumber: varchar('plate_number', { length: 20 }).notNull(),
    shared: boolean('shared').notNull().default(false),
    createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
  },
  (t) => [index('courier_vehicles_org_id_idx').on(t.orgId)],
)

export const bearers = pgTable(
  'bearers',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    userId: uuid('user_id').notNull().unique(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => courierOrgs.id),
    displayName: varchar('display_name', { length: 160 }).notNull(),
    phone: varchar('phone', { length: 20 }),
    vehicleType: varchar('vehicle_type', { length: 20 }).notNull().default('bike'),
    vehicleMake: varchar('vehicle_make', { length: 80 }),
    vehicleColor: varchar('vehicle_color', { length: 40 }),
    plateNumber: varchar('plate_number', { length: 20 }),
    status: varchar('status', { length: 20 }).notNull().default('pending_kyc'),
    kycStatus: varchar('kyc_status', { length: 20 }).notNull().default('pending'),
    online: boolean('online').notNull().default(false),
    employeeId: varchar('employee_id', { length: 40 }),
    compensationModel: varchar('compensation_model', { length: 20 }).notNull().default('org_settled'),
    activeVehicleId: uuid('active_vehicle_id').references(() => courierVehicles.id),
    ratingAvg: numeric('rating_avg', { precision: 3, scale: 2 }).notNull().default('5.00'),
    completedCount: integer('completed_count').notNull().default(0),
    lastLat: numeric('last_lat', { precision: 10, scale: 7 }),
    lastLng: numeric('last_lng', { precision: 10, scale: 7 }),
    lastParish: varchar('last_parish', { length: 50 }),
    lastSeenAt: timestamp('last_seen_at'),
    photoObjectKey: varchar('photo_object_key', { length: 500 }),
    createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
    updatedAt: timestamp('updated_at').notNull().$defaultFn(() => new Date()),
  },
  (t) => [
    index('bearers_org_id_idx').on(t.orgId),
    index('bearers_status_idx').on(t.status),
    index('bearers_online_idx').on(t.online),
  ],
)

export const bearerDocuments = pgTable(
  'bearer_documents',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    bearerId: uuid('bearer_id')
      .notNull()
      .references(() => bearers.id, { onDelete: 'cascade' }),
    docType: varchar('doc_type', { length: 40 }).notNull(),
    objectKey: varchar('object_key', { length: 500 }).notNull(),
    status: varchar('status', { length: 20 }).notNull().default('pending'),
    reviewReason: varchar('review_reason', { length: 500 }),
    expiresAt: timestamp('expires_at'),
    createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
  },
  (t) => [index('bearer_documents_bearer_id_idx').on(t.bearerId)],
)

export const bearerInvites = pgTable(
  'bearer_invites',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    orgId: uuid('org_id')
      .notNull()
      .references(() => courierOrgs.id, { onDelete: 'cascade' }),
    invitedById: uuid('invited_by_id').notNull(),
    name: varchar('name', { length: 160 }).notNull(),
    email: varchar('email', { length: 255 }).notNull(),
    phone: varchar('phone', { length: 20 }).notNull(),
    vehicleType: varchar('vehicle_type', { length: 20 }).notNull(),
    vehicleMake: varchar('vehicle_make', { length: 80 }),
    vehicleColor: varchar('vehicle_color', { length: 40 }),
    plateNumber: varchar('plate_number', { length: 20 }),
    employeeId: varchar('employee_id', { length: 40 }),
    tokenHash: varchar('token_hash', { length: 128 }).notNull().unique(),
    expiresAt: timestamp('expires_at').notNull(),
    acceptedAt: timestamp('accepted_at'),
    createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
  },
  (t) => [index('bearer_invites_org_id_idx').on(t.orgId)],
)

export const deliveryFeeRules = pgTable('delivery_fee_rules', {
  id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  vehicleTier: varchar('vehicle_tier', { length: 20 }).notNull().unique(),
  baseFeeCents: integer('base_fee_cents').notNull(),
  perKmCents: integer('per_km_cents').notNull(),
  bulkySurchargeCents: integer('bulky_surcharge_cents').notNull().default(0),
  immediateMultiplierBps: integer('immediate_multiplier_bps').notNull().default(10000),
  sameDayMultiplierBps: integer('same_day_multiplier_bps').notNull().default(10000),
  scheduledMultiplierBps: integer('scheduled_multiplier_bps').notNull().default(10000),
  authBufferCents: integer('auth_buffer_cents').notNull().default(0),
  platformFeeBps: integer('platform_fee_bps').notNull().default(1500),
  updatedAt: timestamp('updated_at').notNull().$defaultFn(() => new Date()),
    updatedById: uuid('updated_by_id'),
})

export const deliveries = pgTable(
  'deliveries',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    reference: varchar('reference', { length: 20 }).notNull().unique(),
    customerId: uuid('customer_id').notNull(),
    sourceType: varchar('source_type', { length: 30 }).notNull().default('standalone'),
    freightPackageId: uuid('freight_package_id'),
    freightPackageIds: json('freight_package_ids').$type<string[] | null>(),
    packageCount: integer('package_count').notNull().default(1),
    itemType: varchar('item_type', { length: 40 }).notNull().default('other'),
    itemDescription: varchar('item_description', { length: 500 }),
    isBulky: boolean('is_bulky').notNull().default(false),
    recommendedVehicle: varchar('recommended_vehicle', { length: 20 }).notNull().default('bike'),
    packagePhotoR2Key: varchar('package_photo_r2_key', { length: 500 }),
    needsPhotoReview: boolean('needs_photo_review').notNull().default(false),
    deliverySpeed: varchar('delivery_speed', { length: 20 }).notNull().default('immediate'),
    scheduledFor: timestamp('scheduled_for'),
    pickupNotes: varchar('pickup_notes', { length: 500 }),
    dropoffNotes: varchar('dropoff_notes', { length: 500 }),
    recipientUserId: uuid('recipient_user_id'),
    pickupLabel: varchar('pickup_label', { length: 80 }).notNull(),
    pickupLine: varchar('pickup_line', { length: 255 }).notNull(),
    pickupParish: varchar('pickup_parish', { length: 50 }),
    pickupLat: numeric('pickup_lat', { precision: 10, scale: 7 }).notNull(),
    pickupLng: numeric('pickup_lng', { precision: 10, scale: 7 }).notNull(),
    dropoffLabel: varchar('dropoff_label', { length: 80 }).notNull(),
    dropoffLine: varchar('dropoff_line', { length: 255 }).notNull(),
    dropoffParish: varchar('dropoff_parish', { length: 50 }),
    dropoffLat: numeric('dropoff_lat', { precision: 10, scale: 7 }).notNull(),
    dropoffLng: numeric('dropoff_lng', { precision: 10, scale: 7 }).notNull(),
    distanceMeters: integer('distance_meters'),
    durationSeconds: integer('duration_seconds'),
    podCodeHash: varchar('pod_code_hash', { length: 128 }),
    podCodeEncrypted: text('pod_code_encrypted'),
    podVerifiedAt: timestamp('pod_verified_at'),
    estimatedDeliveryStart: timestamp('estimated_delivery_start'),
    estimatedDeliveryEnd: timestamp('estimated_delivery_end'),
    estimatedAmountCents: integer('estimated_amount_cents').notNull().default(0),
    authorizedAmountCents: integer('authorized_amount_cents').notNull().default(0),
    finalAmountCents: integer('final_amount_cents'),
    adminAdjustedBy: uuid('admin_adjusted_by'),
    adminAdjustmentReason: varchar('admin_adjustment_reason', { length: 500 }),
    adjustedAt: timestamp('adjusted_at'),
    dispatchScope: varchar('dispatch_scope', { length: 30 }).notNull().default('open_pool'),
    externalReleaseAt: timestamp('external_release_at'),
    status: varchar('status', { length: 40 }).notNull().default('pending_payment'),
    assignedOrgId: uuid('assigned_org_id').references(() => courierOrgs.id),
    assignedBearerId: uuid('assigned_bearer_id').references(() => bearers.id),
    assignedAt: timestamp('assigned_at'),
    pickedUpAt: timestamp('picked_up_at'),
    completedAt: timestamp('completed_at'),
    cancelledAt: timestamp('cancelled_at'),
    exceptionReason: varchar('exception_reason', { length: 500 }),
    lastBearerLat: numeric('last_bearer_lat', { precision: 10, scale: 7 }),
    lastBearerLng: numeric('last_bearer_lng', { precision: 10, scale: 7 }),
    lastGpsAt: timestamp('last_gps_at'),
    createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
    updatedAt: timestamp('updated_at').notNull().$defaultFn(() => new Date()),
  },
  (t) => [
    index('deliveries_customer_id_idx').on(t.customerId),
    index('deliveries_status_idx').on(t.status),
    index('deliveries_assigned_bearer_id_idx').on(t.assignedBearerId),
    index('deliveries_assigned_org_id_idx').on(t.assignedOrgId),
    index('deliveries_dispatch_scope_idx').on(t.dispatchScope),
  ],
)

export const deliveryStops = pgTable(
  'delivery_stops',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    deliveryId: uuid('delivery_id')
      .notNull()
      .references(() => deliveries.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 20 }).notNull(),
    lat: numeric('lat', { precision: 10, scale: 7 }).notNull(),
    lng: numeric('lng', { precision: 10, scale: 7 }).notNull(),
    parish: varchar('parish', { length: 50 }),
    label: varchar('label', { length: 80 }).notNull(),
    notes: varchar('notes', { length: 500 }),
    addressId: uuid('address_id'),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [index('delivery_stops_delivery_id_idx').on(t.deliveryId)],
)

export const deliveryEvents = pgTable(
  'delivery_events',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    deliveryId: uuid('delivery_id')
      .notNull()
      .references(() => deliveries.id, { onDelete: 'cascade' }),
    actorId: uuid('actor_id'),
    actorRole: varchar('actor_role', { length: 30 }),
    eventType: varchar('event_type', { length: 40 }).notNull(),
    fromStatus: varchar('from_status', { length: 40 }),
    toStatus: varchar('to_status', { length: 40 }),
    note: varchar('note', { length: 500 }),
    payload: json('payload').$type<Record<string, unknown> | null>(),
    createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
  },
  (t) => [index('delivery_events_delivery_id_idx').on(t.deliveryId)],
)

export const deliveryPaymentAttempts = pgTable(
  'delivery_payment_attempts',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    deliveryId: uuid('delivery_id')
      .notNull()
      .references(() => deliveries.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id').notNull(),
    originId: varchar('origin_id', { length: 64 }).notNull().unique(),
    amountCents: integer('amount_cents').notNull(),
    capturedCents: integer('captured_cents'),
    currency: varchar('currency', { length: 8 }).notNull().default('JMD'),
    status: varchar('status', { length: 30 }).notNull().default('created'),
    providerOrderToken: varchar('provider_order_token', { length: 80 }),
    providerTransactionToken: varchar('provider_transaction_token', { length: 80 }),
    savedCardId: uuid('saved_card_id'),
    errorCode: varchar('error_code', { length: 80 }),
    createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
    updatedAt: timestamp('updated_at').notNull().$defaultFn(() => new Date()),
    authorizedAt: timestamp('authorized_at'),
    capturedAt: timestamp('captured_at'),
  },
  (t) => [
    index('delivery_payment_attempts_delivery_id_idx').on(t.deliveryId),
    index('delivery_payment_attempts_status_idx').on(t.status),
  ],
)

export const courierPayoutLedger = pgTable(
  'courier_payout_ledger',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    orgId: uuid('org_id')
      .notNull()
      .references(() => courierOrgs.id),
    deliveryId: uuid('delivery_id')
      .notNull()
      .references(() => deliveries.id),
    grossCents: integer('gross_cents').notNull(),
    platformFeeCents: integer('platform_fee_cents').notNull(),
    netCents: integer('net_cents').notNull(),
    status: varchar('status', { length: 20 }).notNull().default('pending'),
    settledAt: timestamp('settled_at'),
    createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
  },
  (t) => [
    index('courier_payout_ledger_org_id_idx').on(t.orgId),
    unique('courier_payout_ledger_delivery_id_uidx').on(t.deliveryId),
  ],
)

export const deliveryUploads = pgTable(
  'delivery_uploads',
  {
    id: uuid('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    ownerUserId: uuid('owner_user_id').notNull(),
    purpose: varchar('purpose', { length: 40 }).notNull(),
    objectKey: varchar('object_key', { length: 500 }).notNull().unique(),
    contentType: varchar('content_type', { length: 80 }).notNull(),
    completedAt: timestamp('completed_at'),
    createdAt: timestamp('created_at').notNull().$defaultFn(() => new Date()),
  },
  (t) => [index('delivery_uploads_owner_user_id_idx').on(t.ownerUserId)],
)
