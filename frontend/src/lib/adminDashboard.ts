interface AdminAttentionSummary {
  print_queue_pending: number
  unidentified_count: number
  pending_pre_alerts: number
  pending_transfer_proofs?: number
}

interface AdminOverviewSummary {
  delivery_requests_active: number
}

export interface AdminAttentionItem {
  id: 'unidentified' | 'print' | 'deliveries' | 'pre-alerts'
  label: string
  count: number
  to: string
  urgent: boolean
}

export function buildAdminAttentionItems(
  warehouse: AdminAttentionSummary,
  overview: AdminOverviewSummary,
): AdminAttentionItem[] {
  const items: AdminAttentionItem[] = [
    {
      id: 'unidentified',
      label: 'Unidentified packages',
      count: warehouse.unidentified_count,
      to: '/warehouse/unidentified',
      urgent: true,
    },
    {
      id: 'print',
      label: 'Labels waiting to print',
      count: warehouse.print_queue_pending,
      to: '/warehouse/print-queue',
      urgent: false,
    },
    {
      id: 'deliveries',
      label: 'Active delivery requests',
      count: overview.delivery_requests_active,
      to: '/warehouse/requests',
      urgent: false,
    },
    {
      id: 'pre-alerts',
      label: 'Pre-alerts waiting to match',
      count: warehouse.pending_pre_alerts,
      to: '/warehouse/pre-alerts',
      urgent: false,
    },
  ]

  return items.filter((item) => item.count > 0)
}
