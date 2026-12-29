import { sql } from 'drizzle-orm'
import { db } from '../db/index.js'

function errorCode(err: unknown): string {
  if (!err || typeof err !== 'object') return ''
  const direct = 'code' in err ? String((err as { code?: unknown }).code ?? '') : ''
  if (direct) return direct
  const cause = 'cause' in err ? (err as { cause?: unknown }).cause : null
  if (cause && typeof cause === 'object' && 'code' in cause) {
    return String((cause as { code?: unknown }).code ?? '')
  }
  return ''
}

async function exec(statement: string) {
  try {
    await db.execute(sql.raw(statement))
  } catch (err) {
    const code = errorCode(err)
    if (code === '42P07' || code === '42710' || code === '42701' || code === '23505') return
    throw err
  }
}

export async function ensureDeliverySchema(): Promise<void> {
  await exec(`ALTER TABLE users ALTER COLUMN role TYPE varchar(30)`)

  await exec(`
    CREATE TABLE IF NOT EXISTS wallet_ledger (
      id uuid PRIMARY KEY,
      customer_id uuid NOT NULL REFERENCES users(id),
      amount_jmd numeric(12, 2) NOT NULL,
      kind varchar(30) NOT NULL,
      memo varchar(200) NOT NULL,
      local_delivery_id uuid,
      created_at timestamp NOT NULL DEFAULT now()
    )
  `)
  await exec(`CREATE INDEX IF NOT EXISTS wallet_ledger_customer_id_idx ON wallet_ledger (customer_id)`)

  await exec(`
    CREATE TABLE IF NOT EXISTS point_ledger (
      id uuid PRIMARY KEY,
      customer_id uuid NOT NULL REFERENCES users(id),
      points integer NOT NULL,
      kind varchar(30) NOT NULL,
      memo varchar(200) NOT NULL,
      local_delivery_id uuid,
      created_at timestamp NOT NULL DEFAULT now()
    )
  `)
  await exec(`CREATE INDEX IF NOT EXISTS point_ledger_customer_id_idx ON point_ledger (customer_id)`)

  await exec(`
    CREATE TABLE IF NOT EXISTS customer_notifications (
      id uuid PRIMARY KEY,
      customer_id uuid NOT NULL REFERENCES users(id),
      title varchar(120) NOT NULL,
      body varchar(300) NOT NULL,
      kind varchar(40) NOT NULL,
      read_at timestamp,
      created_at timestamp NOT NULL DEFAULT now()
    )
  `)
  await exec(
    `CREATE INDEX IF NOT EXISTS customer_notifications_customer_id_idx ON customer_notifications (customer_id)`,
  )

  await exec(`
    CREATE TABLE IF NOT EXISTS otp_challenges (
      id uuid PRIMARY KEY,
      channel varchar(20) NOT NULL,
      destination varchar(255) NOT NULL,
      purpose varchar(40) NOT NULL,
      code_hash varchar(128) NOT NULL,
      attempts integer NOT NULL DEFAULT 0,
      expires_at timestamp NOT NULL,
      consumed_at timestamp,
      created_at timestamp NOT NULL DEFAULT now()
    )
  `)

  await exec(`
    CREATE TABLE IF NOT EXISTS courier_orgs (
      id uuid PRIMARY KEY,
      owner_user_id uuid NOT NULL REFERENCES users(id),
      org_type varchar(20) NOT NULL DEFAULT 'external',
      business_name varchar(160) NOT NULL,
      trn varchar(20),
      registration_number varchar(40),
      contact_email varchar(255),
      contact_phone varchar(20),
      parishes json NOT NULL DEFAULT '[]',
      payout_bank_name varchar(80),
      payout_account_name varchar(160),
      payout_account_number varchar(40),
      accepted_tiers json NOT NULL DEFAULT '[]',
      vehicle_types json NOT NULL DEFAULT '[]',
      service_hours json,
      status varchar(30) NOT NULL DEFAULT 'pending_review',
      review_reason varchar(500),
      reviewed_at timestamp,
      reviewed_by_id uuid REFERENCES users(id),
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )
  `)
  await exec(`CREATE INDEX IF NOT EXISTS courier_orgs_status_idx ON courier_orgs (status)`)

  await exec(`
    CREATE TABLE IF NOT EXISTS courier_org_documents (
      id uuid PRIMARY KEY,
      org_id uuid NOT NULL REFERENCES courier_orgs(id) ON DELETE CASCADE,
      doc_type varchar(40) NOT NULL,
      object_key varchar(500) NOT NULL,
      status varchar(20) NOT NULL DEFAULT 'pending',
      review_reason varchar(500),
      expires_at timestamp,
      created_at timestamp NOT NULL DEFAULT now()
    )
  `)

  await exec(`
    CREATE TABLE IF NOT EXISTS courier_vehicles (
      id uuid PRIMARY KEY,
      org_id uuid NOT NULL REFERENCES courier_orgs(id) ON DELETE CASCADE,
      vehicle_type varchar(20) NOT NULL,
      make varchar(80),
      color varchar(40),
      plate_number varchar(20) NOT NULL,
      shared boolean NOT NULL DEFAULT false,
      created_at timestamp NOT NULL DEFAULT now()
    )
  `)

  await exec(`
    CREATE TABLE IF NOT EXISTS bearers (
      id uuid PRIMARY KEY,
      user_id uuid NOT NULL UNIQUE REFERENCES users(id),
      org_id uuid NOT NULL REFERENCES courier_orgs(id),
      display_name varchar(160) NOT NULL,
      phone varchar(20),
      vehicle_type varchar(20) NOT NULL DEFAULT 'bike',
      vehicle_make varchar(80),
      vehicle_color varchar(40),
      plate_number varchar(20),
      status varchar(20) NOT NULL DEFAULT 'pending_kyc',
      kyc_status varchar(20) NOT NULL DEFAULT 'pending',
      online boolean NOT NULL DEFAULT false,
      employee_id varchar(40),
      compensation_model varchar(20) NOT NULL DEFAULT 'org_settled',
      active_vehicle_id uuid,
      rating_avg numeric(3, 2) NOT NULL DEFAULT 5.00,
      completed_count integer NOT NULL DEFAULT 0,
      last_lat numeric(10, 7),
      last_lng numeric(10, 7),
      last_parish varchar(50),
      last_seen_at timestamp,
      photo_object_key varchar(500),
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )
  `)

  await exec(`
    CREATE TABLE IF NOT EXISTS bearer_documents (
      id uuid PRIMARY KEY,
      bearer_id uuid NOT NULL REFERENCES bearers(id) ON DELETE CASCADE,
      doc_type varchar(40) NOT NULL,
      object_key varchar(500) NOT NULL,
      status varchar(20) NOT NULL DEFAULT 'pending',
      review_reason varchar(500),
      expires_at timestamp,
      created_at timestamp NOT NULL DEFAULT now()
    )
  `)

  await exec(`
    CREATE TABLE IF NOT EXISTS bearer_invites (
      id uuid PRIMARY KEY,
      org_id uuid NOT NULL REFERENCES courier_orgs(id) ON DELETE CASCADE,
      invited_by_id uuid NOT NULL REFERENCES users(id),
      name varchar(160) NOT NULL,
      email varchar(255) NOT NULL,
      phone varchar(20) NOT NULL,
      vehicle_type varchar(20) NOT NULL,
      vehicle_make varchar(80),
      vehicle_color varchar(40),
      plate_number varchar(20),
      employee_id varchar(40),
      token_hash varchar(128) NOT NULL UNIQUE,
      expires_at timestamp NOT NULL,
      accepted_at timestamp,
      created_at timestamp NOT NULL DEFAULT now()
    )
  `)

  await exec(`
    CREATE TABLE IF NOT EXISTS delivery_fee_rules (
      id uuid PRIMARY KEY,
      vehicle_tier varchar(20) NOT NULL UNIQUE,
      base_fee_cents integer NOT NULL,
      per_km_cents integer NOT NULL,
      bulky_surcharge_cents integer NOT NULL DEFAULT 0,
      immediate_multiplier_bps integer NOT NULL DEFAULT 10000,
      same_day_multiplier_bps integer NOT NULL DEFAULT 10000,
      scheduled_multiplier_bps integer NOT NULL DEFAULT 10000,
      auth_buffer_cents integer NOT NULL DEFAULT 0,
      platform_fee_bps integer NOT NULL DEFAULT 1500,
      updated_at timestamp NOT NULL DEFAULT now(),
      updated_by_id uuid REFERENCES users(id)
    )
  `)

  await exec(`
    CREATE TABLE IF NOT EXISTS deliveries (
      id uuid PRIMARY KEY,
      reference varchar(20) NOT NULL UNIQUE,
      customer_id uuid NOT NULL REFERENCES users(id),
      source_type varchar(30) NOT NULL DEFAULT 'standalone',
      freight_package_id uuid,
      freight_package_ids json,
      package_count integer NOT NULL DEFAULT 1,
      item_type varchar(40) NOT NULL DEFAULT 'other',
      item_description varchar(500),
      is_bulky boolean NOT NULL DEFAULT false,
      recommended_vehicle varchar(20) NOT NULL DEFAULT 'bike',
      package_photo_r2_key varchar(500),
      needs_photo_review boolean NOT NULL DEFAULT false,
      delivery_speed varchar(20) NOT NULL DEFAULT 'immediate',
      scheduled_for timestamp,
      pickup_notes varchar(500),
      dropoff_notes varchar(500),
      recipient_user_id uuid REFERENCES users(id),
      pickup_label varchar(80) NOT NULL,
      pickup_line varchar(255) NOT NULL,
      pickup_parish varchar(50),
      pickup_lat numeric(10, 7) NOT NULL,
      pickup_lng numeric(10, 7) NOT NULL,
      dropoff_label varchar(80) NOT NULL,
      dropoff_line varchar(255) NOT NULL,
      dropoff_parish varchar(50),
      dropoff_lat numeric(10, 7) NOT NULL,
      dropoff_lng numeric(10, 7) NOT NULL,
      distance_meters integer,
      duration_seconds integer,
      pod_code_hash varchar(128),
      pod_code_encrypted text,
      pod_verified_at timestamp,
      estimated_delivery_start timestamp,
      estimated_delivery_end timestamp,
      estimated_amount_cents integer NOT NULL DEFAULT 0,
      authorized_amount_cents integer NOT NULL DEFAULT 0,
      final_amount_cents integer,
      admin_adjusted_by uuid REFERENCES users(id),
      admin_adjustment_reason varchar(500),
      adjusted_at timestamp,
      dispatch_scope varchar(30) NOT NULL DEFAULT 'open_pool',
      external_release_at timestamp,
      status varchar(40) NOT NULL DEFAULT 'pending_payment',
      assigned_org_id uuid REFERENCES courier_orgs(id),
      assigned_bearer_id uuid REFERENCES bearers(id),
      assigned_at timestamp,
      picked_up_at timestamp,
      completed_at timestamp,
      cancelled_at timestamp,
      exception_reason varchar(500),
      last_bearer_lat numeric(10, 7),
      last_bearer_lng numeric(10, 7),
      last_gps_at timestamp,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )
  `)
  await exec(`CREATE INDEX IF NOT EXISTS deliveries_status_idx ON deliveries (status)`)
  await exec(`CREATE INDEX IF NOT EXISTS deliveries_customer_id_idx ON deliveries (customer_id)`)

  await exec(`
    CREATE TABLE IF NOT EXISTS delivery_stops (
      id uuid PRIMARY KEY,
      delivery_id uuid NOT NULL REFERENCES deliveries(id) ON DELETE CASCADE,
      kind varchar(20) NOT NULL,
      lat numeric(10, 7) NOT NULL,
      lng numeric(10, 7) NOT NULL,
      parish varchar(50),
      label varchar(80) NOT NULL,
      notes varchar(500),
      address_id uuid REFERENCES delivery_addresses(id),
      sort_order integer NOT NULL DEFAULT 0
    )
  `)
  await exec(`ALTER TABLE delivery_stops ADD COLUMN IF NOT EXISTS address_id uuid REFERENCES delivery_addresses(id)`)
  await exec(`CREATE INDEX IF NOT EXISTS delivery_stops_delivery_id_idx ON delivery_stops (delivery_id)`)

  await exec(`
    CREATE TABLE IF NOT EXISTS delivery_events (
      id uuid PRIMARY KEY,
      delivery_id uuid NOT NULL REFERENCES deliveries(id) ON DELETE CASCADE,
      actor_id uuid REFERENCES users(id),
      actor_role varchar(30),
      event_type varchar(40) NOT NULL,
      from_status varchar(40),
      to_status varchar(40),
      note varchar(500),
      payload json,
      created_at timestamp NOT NULL DEFAULT now()
    )
  `)

  await exec(`
    CREATE TABLE IF NOT EXISTS delivery_payment_attempts (
      id uuid PRIMARY KEY,
      delivery_id uuid NOT NULL REFERENCES deliveries(id) ON DELETE CASCADE,
      customer_id uuid NOT NULL REFERENCES users(id),
      origin_id varchar(64) NOT NULL UNIQUE,
      amount_cents integer NOT NULL,
      captured_cents integer,
      currency varchar(8) NOT NULL DEFAULT 'JMD',
      status varchar(30) NOT NULL DEFAULT 'created',
      provider_order_token varchar(80),
      provider_transaction_token varchar(80),
      saved_card_id uuid,
      error_code varchar(80),
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now(),
      authorized_at timestamp,
      captured_at timestamp
    )
  `)

  await exec(`
    CREATE TABLE IF NOT EXISTS courier_payout_ledger (
      id uuid PRIMARY KEY,
      org_id uuid NOT NULL REFERENCES courier_orgs(id),
      delivery_id uuid NOT NULL UNIQUE REFERENCES deliveries(id),
      gross_cents integer NOT NULL,
      platform_fee_cents integer NOT NULL,
      net_cents integer NOT NULL,
      status varchar(20) NOT NULL DEFAULT 'pending',
      settled_at timestamp,
      created_at timestamp NOT NULL DEFAULT now()
    )
  `)

  await exec(`
    CREATE TABLE IF NOT EXISTS delivery_uploads (
      id uuid PRIMARY KEY,
      owner_user_id uuid NOT NULL REFERENCES users(id),
      purpose varchar(40) NOT NULL,
      object_key varchar(500) NOT NULL UNIQUE,
      content_type varchar(80) NOT NULL,
      completed_at timestamp,
      created_at timestamp NOT NULL DEFAULT now()
    )
  `)
}
