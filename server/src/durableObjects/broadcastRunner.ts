import { DurableObject } from 'cloudflare:workers'
import { withDatabase } from '../db/index.js'
import { processBroadcastBatch } from '../services/announcementService.js'

interface BroadcastState {
  jobId: string
  announcementId: string
  offset: number
}

export class BroadcastRunnerDO extends DurableObject {
  async start(jobId: string, announcementId: string): Promise<void> {
    const state: BroadcastState = { jobId, announcementId, offset: 0 }
    await this.ctx.storage.put('state', state)
    await this.ctx.storage.setAlarm(Date.now() + 50)
  }

  async alarm(): Promise<void> {
    const state = await this.ctx.storage.get<BroadcastState>('state')
    if (!state) return
    const result = await withDatabase(() =>
      processBroadcastBatch(state.jobId, state.announcementId, state.offset),
    )
    if (result.done) return
    state.offset = result.nextOffset
    await this.ctx.storage.put('state', state)
    await this.ctx.storage.setAlarm(Date.now() + 1000)
  }
}
