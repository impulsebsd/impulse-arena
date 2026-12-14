import { DurableObject } from 'cloudflare:workers'
import type { MapId } from '../../src/game/types'
import type { MatchMode } from '../../shared/protocol'
import type { Env } from './env'

export interface Listing {
  code: string
  mode: MatchMode
  map: MapId
  players: number
  max: number
  phase: 'lobby' | 'play' | 'end'
  at: number
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function makeCode(): string {
  const bytes = new Uint8Array(5)
  crypto.getRandomValues(bytes)
  let code = ''
  for (const byte of bytes) code += ALPHABET[byte % ALPHABET.length]
  return code
}

export class Directory extends DurableObject<Env> {
  private rooms: Listing[] = []

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    this.ctx.blockConcurrencyWhile(async () => {
      this.rooms = (await this.ctx.storage.get<Listing[]>('rooms')) ?? []
    })
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (request.method === 'POST' && url.pathname === '/quick') {
      const body = (await request.json()) as { mode?: MatchMode; map?: MapId }
      const mode: MatchMode = body.mode === 'dm' ? 'dm' : 'coop'
      const map: MapId = body.map === 'flue' || body.map === 'yard' ? body.map : 'crucible'
      const now = Date.now()
      this.rooms = this.rooms.filter((room) => now - room.at < 120_000 && room.phase !== 'end')
      const open = this.rooms.find((room) => room.mode === mode && room.phase === 'lobby' && room.players < room.max)
      if (open) return Response.json({ code: open.code })
      const code = makeCode()
      const created = await this.env.ROOM.getByName(code).fetch(
        new Request('https://room/create', {
          method: 'POST',
          body: JSON.stringify({ code, mode, map }),
        }),
      )
      if (!created.ok) return created
      const max = mode === 'dm' ? 8 : 4
      this.rooms.push({ code, mode, map, players: 0, max, phase: 'lobby', at: now })
      await this.save()
      return Response.json({ code })
    }
    if (request.method === 'POST' && url.pathname === '/touch') {
      const body = (await request.json()) as Listing
      const index = this.rooms.findIndex((room) => room.code === body.code)
      const drop = body.phase === 'end' || (body.players <= 0 && body.phase !== 'lobby')
      if (drop) {
        if (index >= 0) this.rooms.splice(index, 1)
      } else if (index >= 0) this.rooms[index] = body
      else this.rooms.push(body)
      await this.save()
      return Response.json({ ok: true })
    }
    return new Response('Not found', { status: 404 })
  }

  private async save() {
    await this.ctx.storage.put('rooms', this.rooms)
  }
}
