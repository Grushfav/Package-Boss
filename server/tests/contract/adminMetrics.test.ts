import { describe, expect, it } from 'vitest'

import { momDelta, toShareRows } from '../../../frontend/src/lib/metrics'

describe('toShareRows', () => {
  it('computes share of total and bar width relative to the largest row', () => {
    const { rows, total } = toShareRows([
      { key: 'a', label: 'A', count: 3 },
      { key: 'b', label: 'B', count: 1 },
    ])

    expect(total).toBe(4)
    expect(rows[0]).toMatchObject({ key: 'a', share: 75, relative: 100 })
    expect(rows[1].share).toBe(25)
    expect(rows[1].relative).toBeCloseTo(33.33, 1)
  })

  it('returns zero shares when every count is zero', () => {
    const { rows, total } = toShareRows([{ key: 'a', label: 'A', count: 0 }])

    expect(total).toBe(0)
    expect(rows[0]).toMatchObject({ share: 0, relative: 0 })
  })
})

describe('momDelta', () => {
  it('reports percentage growth against the previous month', () => {
    expect(momDelta(12, 10)).toEqual({ pct: 20, direction: 'up', isNew: false })
  })

  it('reports a decline as a negative percentage', () => {
    expect(momDelta(5, 10)).toEqual({ pct: -50, direction: 'down', isNew: false })
  })

  it('treats activity after an empty month as new', () => {
    expect(momDelta(5, 0)).toEqual({ pct: null, direction: 'up', isNew: true })
  })

  it('is flat when both months are empty', () => {
    expect(momDelta(0, 0)).toEqual({ pct: 0, direction: 'flat', isNew: false })
  })
})
