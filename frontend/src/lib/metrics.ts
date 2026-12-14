export interface ShareInput {
  key: string
  label: string
  count: number
}

export interface ShareRow extends ShareInput {
  /** Percentage of the total, 0–100. */
  share: number
  /** Percentage of the largest row, 0–100; used for bar widths. */
  relative: number
}

export function toShareRows(items: ShareInput[]): { rows: ShareRow[]; total: number } {
  const total = items.reduce((sum, item) => sum + item.count, 0)
  const max = items.reduce((m, item) => Math.max(m, item.count), 0)
  return {
    total,
    rows: items.map((item) => ({
      ...item,
      share: total > 0 ? (item.count / total) * 100 : 0,
      relative: max > 0 ? (item.count / max) * 100 : 0,
    })),
  }
}

export type DeltaDirection = 'up' | 'down' | 'flat'

export function momDelta(
  current: number,
  previous: number,
): { pct: number | null; direction: DeltaDirection; isNew: boolean } {
  if (previous === 0) {
    if (current === 0) return { pct: 0, direction: 'flat', isNew: false }
    return { pct: null, direction: 'up', isNew: true }
  }
  const pct = ((current - previous) / previous) * 100
  if (Math.abs(pct) < 0.05) return { pct: 0, direction: 'flat', isNew: false }
  return { pct, direction: pct > 0 ? 'up' : 'down', isNew: false }
}
