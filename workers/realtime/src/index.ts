export interface Env {
  DELIVERY_ROOM: DurableObjectNamespace
  DISPATCH_ROOM: DurableObjectNamespace
  HMAC_SECRET: string
  EXPRESS_CAPTURE_URL: string
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

async function hmacHex(secret: string, payload: string) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload))
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export class DeliveryRoom {
  sessions: Map<WebSocket, { role: string }>
  lastGps: Record<string, unknown> | null = null

  constructor(private ctx: DurableObjectState, private env: Env) {
    this.sessions = new Map()
    this.ctx.getWebSockets().forEach((ws) => {
      const attachment = ws.deserializeAttachment() as { role: string } | null
      if (attachment) this.sessions.set(ws, attachment)
    })
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  async fetch(request: Request) {
    const url = new URL(request.url)
    if (url.pathname.endsWith('/publish') && request.method === 'POST') {
      const payload = (await request.json()) as Record<string, unknown>
      if (payload.type === 'gps') this.lastGps = payload
      this.broadcast(payload)
      return json({ ok: true })
    }
    if (url.pathname.endsWith('/capture') && request.method === 'POST') {
      const body = await request.text()
      const signature = await hmacHex(this.env.HMAC_SECRET, body)
      const response = await fetch(this.env.EXPRESS_CAPTURE_URL, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-delivery-signature': signature,
        },
        body,
      })
      return new Response(await response.text(), { status: response.status })
    }
    if (request.headers.get('Upgrade') !== 'websocket') {
      return json({ last_gps: this.lastGps })
    }
    const pair = new WebSocketPair()
    const [client, server] = Object.values(pair)
    this.ctx.acceptWebSocket(server)
    const role = url.searchParams.get('role') || 'viewer'
    server.serializeAttachment({ role })
    this.sessions.set(server, { role })
    if (this.lastGps) server.send(JSON.stringify(this.lastGps))
    return new Response(null, { status: 101, webSocket: client })
  }

  async webSocketMessage(ws: WebSocket, message: ArrayBuffer | string) {
    const session = this.sessions.get(ws)
    if (session?.role !== 'bearer') return
    const payload = typeof message === 'string' ? JSON.parse(message) : null
    if (!payload || payload.type !== 'gps') return
    this.lastGps = payload
    this.broadcast(payload)
  }

  async webSocketClose(ws: WebSocket) {
    this.sessions.delete(ws)
  }

  broadcast(payload: Record<string, unknown>) {
    const encoded = JSON.stringify(payload)
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(encoded)
      } catch {
        this.sessions.delete(ws)
      }
    }
  }
}

export class DispatchRoom {
  constructor(private ctx: DurableObjectState) {
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  async fetch(request: Request) {
    if (request.method === 'POST') {
      const payload = await request.text()
      for (const ws of this.ctx.getWebSockets()) ws.send(payload)
      return json({ ok: true })
    }
    if (request.headers.get('Upgrade') !== 'websocket') return json({ ok: true })
    const pair = new WebSocketPair()
    const [client, server] = Object.values(pair)
    this.ctx.acceptWebSocket(server)
    return new Response(null, { status: 101, webSocket: client })
  }

  async webSocketMessage() {}
  async webSocketClose() {}
}

export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url)
    const deliveryMatch = url.pathname.match(/^\/deliveries\/([^/]+)/)
    if (deliveryMatch) {
      const stub = env.DELIVERY_ROOM.get(env.DELIVERY_ROOM.idFromName(deliveryMatch[1]!))
      return stub.fetch(request)
    }
    if (url.pathname.startsWith('/dispatch')) {
      const stub = env.DISPATCH_ROOM.get(env.DISPATCH_ROOM.idFromName('jamaica'))
      return stub.fetch(request)
    }
    return json({ service: 'package-boss-realtime' })
  },
}
