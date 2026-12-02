import { describe, expect, it } from 'vitest'

import { buildAdminAttentionItems } from '../../../frontend/src/lib/adminDashboard'

describe('admin dashboard attention queue', () => {
  it('returns only actionable items in priority order', () => {
    expect(
      buildAdminAttentionItems(
        {
          print_queue_pending: 3,
          unidentified_count: 2,
          pending_pre_alerts: 4,
          pending_transfer_proofs: 0,
        },
        {
          delivery_requests_active: 1,
        },
      ),
    ).toEqual([
      {
        id: 'unidentified',
        label: 'Unidentified packages',
        count: 2,
        to: '/warehouse/unidentified',
        urgent: true,
      },
      {
        id: 'print',
        label: 'Labels waiting to print',
        count: 3,
        to: '/warehouse/print-queue',
        urgent: false,
      },
      {
        id: 'deliveries',
        label: 'Active delivery requests',
        count: 1,
        to: '/warehouse/requests',
        urgent: false,
      },
      {
        id: 'pre-alerts',
        label: 'Pre-alerts waiting to match',
        count: 4,
        to: '/warehouse/pre-alerts',
        urgent: false,
      },
    ])
  })

  it('returns an empty list when operations are clear', () => {
    expect(
      buildAdminAttentionItems(
        {
          print_queue_pending: 0,
          unidentified_count: 0,
          pending_pre_alerts: 0,
          pending_transfer_proofs: 0,
        },
        { delivery_requests_active: 0 },
      ),
    ).toEqual([])
  })
})
