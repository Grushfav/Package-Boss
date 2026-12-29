import { config } from '../config.js'
import { hmacSign } from '../lib/deliveryCrypto.js'

type Listener = (payload: Record<string, unknown>) => void

const rooms = new Map<string, Set<Listener>>()
const lastGps = new Map<string, Record<string, unknown>>()

export function subscribeRoom(room: string, listener: Listener): () => void {
  const set = rooms.get(room) ?? new Set<Listener>()
  set.add(listener)
  rooms.set(room, set)
  return () => {
    set.delete(listener)
    if (set.size === 0) rooms.delete(room)
  }
}

async function forwardToWorker(path: string, payload: Record<string, unknown>) {
  if (!config.realtimeWorkerUrl) return
  try {
    await fetch(`${config.realtimeWorkerUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(4000),
    })
  } catch {
    // Local SSE remains the fallback when the Durable Object worker is unreachable.
  }
}

export function publishRoom(room: string, payload: Record<string, unknown>) {
  lastGps.set(room, payload)
  const set = rooms.get(room)
  if (set) {
    for (const listener of set) listener(payload)
  }
  if (room.startsWith('delivery:')) {
    const deliveryId = room.slice('delivery:'.length)
    void forwardToWorker(`/deliveries/${deliveryId}/publish`, payload)
  } else if (room.startsWith('dispatch:')) {
    void forwardToWorker('/dispatch', payload)
  }
}

export function lastRoomPayload(room: string) {
  return lastGps.get(room) ?? null
}

export function deliveryRoom(deliveryId: string) {
  return `delivery:${deliveryId}`
}

export function dispatchRoom() {
  return 'dispatch:all'
}

export async function requestEdgeCapture(deliveryId: string) {
  if (!config.realtimeWorkerUrl) return false
  const body = JSON.stringify({ delivery_id: deliveryId })
  try {
    const response = await fetch(`${config.realtimeWorkerUrl}/deliveries/${deliveryId}/capture`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-delivery-signature': hmacSign(body),
      },
      body,
      signal: AbortSignal.timeout(15000),
    })
    return response.ok
  } catch {
    return false
  }
}
