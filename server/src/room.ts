import { DurableObject } from 'cloudflare:workers'
import {
  encodeEvent,
  encodeReject,
  encodeRoster,
  encodeWelcome,
  encodeWorld,
  encodeYou,
  decodeInput,
  cleanName,
} from '../../shared/protocol'
import { RoomSim, type SavedRoom } from '../../shared/sim'
import type { Env } from './env'

const TICK_MS = 40

export class Room extends DurableObject<Env> {
  private sim: RoomSim | null = null
  private timer: ReturnType<typeof setInterval> | null = null
  private sockets = new Map<number, WebSocket>()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
    this.ctx.blockConcurrencyWhile(async () => {
      const saved = await this.ctx.storage.get<SavedRoom>('room')
      if (saved) this.sim = RoomSim.fromJSON(saved)
      for (const socket of this.ctx.getWebSockets()) {
        const attachment = socket.deserializeAttachment() as { id?: number } | null
        if (!attachment?.id || !this.sim) {
          socket.close(1011, 'room')
          continue
        }
        this.sockets.set(attachment.id, socket)
      }
      if (this.sim) {
        for (const player of this.sim.players) player.connected = this.sockets.has(player.id)
        if (this.sim.phase === 'play' && this.sockets.size > 0) this.ensureLoop()
      }
    })
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/create' && request.method === 'POST') {
      const body = (await request.json()) as { code?: string; mode?: string; map?: string }
      const code = (body.code ?? '').toUpperCase()
      const mode = body.mode === 'dm' ? 'dm' : 'coop'
      const map = body.map === 'flue' || body.map === 'yard' ? body.map : 'crucible'
      if (!this.sim) {
        if (!/^[A-Z0-9]{5}$/.test(code)) return new Response('bad code', { status: 400 })
        this.sim = new RoomSim(code, mode, map)
        await this.ctx.storage.put('room', this.sim.toJSON())
      }
      return Response.json({ code: this.sim.code, mode: this.sim.mode, map: this.sim.map, phase: this.sim.phase })
    }
    if (url.pathname === '/status') {
      if (!this.sim) return new Response('missing', { status: 404 })
      return Response.json({
        code: this.sim.code,
        mode: this.sim.mode,
        map: this.sim.map,
        phase: this.sim.phase,
        players: this.sim.roster(),
      })
    }
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 })
    if (!this.sim) return new Response('missing', { status: 404 })
    const name = cleanName(url.searchParams.get('name') ?? '')
    const joined = this.sim.join(name)
    if ('error' in joined) return new Response(joined.error, { status: 409 })
    const pair = new WebSocketPair()
    const [client, server] = Object.values(pair)
    this.ctx.acceptWebSocket(server)
    server.serializeAttachment({ id: joined.id })
    this.sockets.set(joined.id, server)
    server.send(encodeWelcome(this.sim.welcome(joined.id)))
    this.sendAll(encodeRoster(this.sim.roster()))
    this.sendState()
    await this.persist()
    this.ctx.waitUntil(this.publish())
    if (this.sim.phase === 'play') this.ensureLoop()
    return new Response(null, { status: 101, webSocket: client })
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (!this.sim) {
      ws.send(encodeReject('missing'))
      return
    }
    if (typeof message === 'string') return
    const bytes = new Uint8Array(message)
    const id = this.idOf(ws)
    if (!id) return
    const kind = bytes[0]
    if (kind === 1) {
      const input = decodeInput(bytes)
      if (input) this.sim.push(id, input)
      if (this.sim.phase === 'play') this.ensureLoop()
      return
    }
    if (kind === 2) {
      const result = this.sim.start(id)
      if (!result.ok) {
        ws.send(encodeReject(result.error))
        return
      }
      this.sendAll(encodeRoster(this.sim.roster()))
      this.sendState()
      await this.persist()
      this.ctx.waitUntil(this.publish())
      this.ensureLoop()
      return
    }
    if (kind === 3) {
      const len = bytes[1] ?? 0
      let name = ''
      for (let i = 0; i < len && 2 + i < bytes.length; i++) name += String.fromCharCode(bytes[2 + i] ?? 0)
      this.sim.rename(id, name)
      this.sendAll(encodeRoster(this.sim.roster()))
      await this.persist()
    }
  }

  async webSocketClose(ws: WebSocket) {
    const id = this.idOf(ws)
    if (id) this.sockets.delete(id)
    if (id && this.sim) this.sim.leave(id)
    this.sendAll(encodeRoster(this.sim?.roster() ?? []))
    if (this.sockets.size === 0) this.stopLoop()
    await this.persist()
    this.ctx.waitUntil(this.publish())
  }

  private idOf(ws: WebSocket) {
    const attachment = ws.deserializeAttachment() as { id?: number } | null
    return attachment?.id ?? 0
  }

  private ensureLoop() {
    if (this.timer !== null) return
    this.timer = setInterval(() => this.step(), TICK_MS)
  }

  private stopLoop() {
    if (this.timer === null) return
    clearInterval(this.timer)
    this.timer = null
  }

  private step() {
    if (!this.sim || this.sim.phase !== 'play') {
      this.stopLoop()
      return
    }
    const events = this.sim.advance()
    for (const event of events) this.sendAll(encodeEvent(event))
    this.sendState()
    if (this.sim.phase !== 'play') this.stopLoop()
    if (this.sim.tick % 25 === 0 || this.sim.phase !== 'play') this.ctx.waitUntil(this.persist())
  }

  private sendState() {
    if (!this.sim) return
    const world = encodeWorld(this.sim.world())
    for (const [id, socket] of this.sockets) {
      try {
        socket.send(world)
        socket.send(encodeYou(this.sim.you(id)))
      } catch {
        this.sockets.delete(id)
      }
    }
  }

  private sendAll(bytes: Uint8Array) {
    for (const [id, socket] of this.sockets) {
      try {
        socket.send(bytes)
      } catch {
        this.sockets.delete(id)
      }
    }
  }

  private async persist() {
    if (!this.sim) return
    await this.ctx.storage.put('room', this.sim.toJSON())
  }

  private async publish() {
    if (!this.sim) return
    const body = {
      code: this.sim.code,
      mode: this.sim.mode,
      map: this.sim.map,
      players: this.sim.roster().length,
      max: this.sim.maxPlayers,
      phase: this.sim.phase,
      at: Date.now(),
    }
    try {
      await this.env.DIRECTORY.getByName('index').fetch(
        new Request('https://directory/touch', { method: 'POST', body: JSON.stringify(body) }),
      )
    } catch (error) {
      console.error(JSON.stringify({ event: 'directory', error: error instanceof Error ? error.message : 'touch failed' }))
    }
  }
}
