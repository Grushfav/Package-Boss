import { describe, expect, it } from 'vitest'
import { getOverview } from '../../src/services/adminStatsService.js'

describe('admin overview stats', () => {
  it('loads dashboard counts that filter packages by date', async () => {
    const overview = await getOverview()
    expect(overview).toEqual(
      expect.objectContaining({
        packages_today: expect.any(Number),
        packages_7d: expect.any(Number),
        packages_30d: expect.any(Number),
        revenue_30d_jmd: expect.any(Number),
      }),
    )
  })
})
