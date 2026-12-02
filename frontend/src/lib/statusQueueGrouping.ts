import type { ShipmentSummary, WarehouseSummary } from '../api/staff'
import type { Package } from '../types'

export const NO_DEPARTURE_FILTER = 'none'

export interface PackageDepartureGroup {
  key: string
  shipmentId: string | null
  label: string
  sublabel?: string
  packages: Package[]
}

/**
 * Group a mixed package page by departure so overlapping flights stay distinct
 * without reordering across different departures unnecessarily.
 * Groups keep the order in which each departure first appears on the page,
 * with unassigned packages placed last.
 */
export function groupPackagesByDeparture(packages: Package[]): PackageDepartureGroup[] {
  const groups = new Map<string, PackageDepartureGroup>()

  for (const pkg of packages) {
    if (pkg.shipment) {
      const key = pkg.shipment.id
      let group = groups.get(key)
      if (!group) {
        group = {
          key,
          shipmentId: pkg.shipment.id,
          label: pkg.shipment.reference,
          sublabel: pkg.shipment.departure_date,
          packages: [],
        }
        groups.set(key, group)
      }
      group.packages.push(pkg)
    } else {
      let group = groups.get(NO_DEPARTURE_FILTER)
      if (!group) {
        group = {
          key: NO_DEPARTURE_FILTER,
          shipmentId: null,
          label: 'No departure assigned',
          packages: [],
        }
        groups.set(NO_DEPARTURE_FILTER, group)
      }
      group.packages.push(pkg)
    }
  }

  const ordered = [...groups.values()]
  const unassignedIndex = ordered.findIndex((g) => g.key === NO_DEPARTURE_FILTER)
  if (unassignedIndex !== -1 && unassignedIndex !== ordered.length - 1) {
    const [unassigned] = ordered.splice(unassignedIndex, 1)
    ordered.push(unassigned)
  }
  return ordered
}

/**
 * Compute the badge count for a status queue chip given the active departure filter.
 */
export function resolveQueuePresetCount(opts: {
  presetId: string
  presetStatus?: string
  shipmentFilter: string
  counts: WarehouseSummary | null
  shipments: ShipmentSummary[]
}): number | null {
  const { presetId, presetStatus, shipmentFilter, counts, shipments } = opts

  if (!shipmentFilter) {
    if (!counts) return null
    if (presetId === 'today') return counts.packages_today
    if (presetStatus && counts.status_counts) return counts.status_counts[presetStatus] ?? 0
    return null
  }

  if (shipmentFilter === NO_DEPARTURE_FILTER) {
    if (!counts) return null
    if (presetId === 'today') return counts.no_shipment_packages_today ?? null
    if (presetStatus && counts.no_shipment_status_counts) {
      return counts.no_shipment_status_counts[presetStatus] ?? 0
    }
    return null
  }

  const selected = shipments.find((s) => s.id === shipmentFilter)
  if (!selected) return null
  if (presetId === 'today') return null
  if (presetStatus && selected.status_counts) {
    return selected.status_counts[presetStatus] ?? 0
  }
  return null
}
