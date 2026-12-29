import { sql } from 'drizzle-orm'
import { db } from '../db/index.js'

export async function ensureDimeSchema(): Promise<void> {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS dime_payment_attempts (
      id uuid PRIMARY KEY,
      customer_id uuid NOT NULL REFERENCES users(id),
      origin_id varchar(64) NOT NULL UNIQUE,
      package_ids json NOT NULL,
      amount_jmd numeric(12, 2) NOT NULL,
      currency varchar(8) NOT NULL DEFAULT 'JMD',
      status varchar(20) NOT NULL DEFAULT 'created',
      provider_order_token varchar(80),
      provider_transaction_token varchar(80),
      checkout_id uuid REFERENCES payment_checkouts(id),
      saved_card_id uuid,
      error_code varchar(80),
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now(),
      paid_at timestamp
    )
  `)
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS dime_payment_attempts_customer_id_idx
      ON dime_payment_attempts (customer_id)
  `)
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS dime_payment_attempts_status_idx
      ON dime_payment_attempts (status)
  `)
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS dime_saved_cards (
      id uuid PRIMARY KEY,
      customer_id uuid NOT NULL REFERENCES users(id),
      card_request_token varchar(80) NOT NULL,
      card_token_encrypted text NOT NULL,
      brand varchar(40),
      last_four varchar(4),
      expiry varchar(8),
      consent_at timestamp NOT NULL DEFAULT now(),
      disabled_at timestamp,
      created_at timestamp NOT NULL DEFAULT now()
    )
  `)
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS dime_saved_cards_customer_id_idx
      ON dime_saved_cards (customer_id)
  `)
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS dime_card_requests (
      id uuid PRIMARY KEY,
      customer_id uuid NOT NULL REFERENCES users(id),
      reference_id varchar(64) NOT NULL UNIQUE,
      request_token varchar(80) NOT NULL,
      status varchar(30) NOT NULL DEFAULT 'STARTED',
      saved_card_id uuid,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )
  `)
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS dime_card_requests_customer_id_idx
      ON dime_card_requests (customer_id)
  `)
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS dime_webhook_events (
      event_id varchar(80) PRIMARY KEY,
      event_type varchar(80) NOT NULL,
      received_at timestamp NOT NULL DEFAULT now(),
      processed_at timestamp
    )
  `)
  await db.execute(sql`
    ALTER TABLE dime_webhook_events
      ADD COLUMN IF NOT EXISTS resource_id varchar(80)
  `)
  await db.execute(sql`
    ALTER TABLE dime_webhook_events
      ADD COLUMN IF NOT EXISTS last_error varchar(500)
  `)
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS dime_refunds (
      id uuid PRIMARY KEY,
      attempt_id uuid NOT NULL REFERENCES dime_payment_attempts(id),
      amount_jmd numeric(12, 2) NOT NULL,
      reason varchar(500) NOT NULL,
      status varchar(20) NOT NULL DEFAULT 'pending',
      provider_refund_token varchar(80),
      actor_id uuid REFERENCES users(id),
      error_code varchar(80),
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now(),
      completed_at timestamp
    )
  `)
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS dime_refunds_attempt_id_idx
      ON dime_refunds (attempt_id)
  `)
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS dime_refunds_status_idx
      ON dime_refunds (status)
  `)
}
