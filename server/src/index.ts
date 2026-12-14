import type { MapId } from '../../src/game/types'
import type { MatchMode } from '../../shared/protocol'
import { Directory, makeCode } from './directory'
import type { Env } from './env'
import { Room } from './room'

export { Directory, Room }

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: CORS })
}

function readMode(value: unknown): MatchMode {
  return value === 'dm' ? 'dm' : 'coop'
}

function readMap(value: unknown): MapId {
  return value === 'flue' || value === 'yard' ? value : 'crucible'
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
    const url = new URL(request.url)
    if (url.pathname === '/health') return json({ ok: true })
    if (url.pathname === '/api/room' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as { mode?: string; map?: string }
      const mode = readMode(body.mode)
      const map = readMap(body.map)
      const code = makeCode()
      const room = env.ROOM.getByName(code)
      const created = await room.fetch(new Request('https://room/create', { method: 'POST', body: JSON.stringify({ code, mode, map }) }))
      if (!created.ok) return new Response(await created.text(), { status: created.status, headers: CORS })
      const directory = env.DIRECTORY.getByName('index')
      await directory.fetch(
        new Request('https://directory/touch', {
          method: 'POST',
          body: JSON.stringify({ code, mode, map, players: 0, max: mode === 'dm' ? 8 : 4, phase: 'lobby', at: Date.now() }),
        }),
      )
      return json({ code, mode, map })
    }
    if (url.pathname === '/api/quick' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as { mode?: string; map?: string }
      const mode = readMode(body.mode)
      const map = readMap(body.map)
      const directory = env.DIRECTORY.getByName('index')
      const found = await directory.fetch(
        new Request('https://directory/quick', { method: 'POST', body: JSON.stringify({ mode, map }) }),
      )
      if (!found.ok) return new Response(await found.text(), { status: found.status, headers: CORS })
      const payload = (await found.json()) as { code: string }
      return json({ code: payload.code, mode, map })
    }
    const status = url.pathname.match(/^\/api\/room\/([A-Za-z0-9]{5})$/)
    if (status && request.method === 'GET') {
      const code = status[1].toUpperCase()
      const room = await env.ROOM.getByName(code).fetch(new Request('https://room/status'))
      const text = await room.text()
      return new Response(text, { status: room.status, headers: { ...CORS, 'Content-Type': 'application/json' } })
    }
    const socket = url.pathname.match(/^\/ws\/([A-Za-z0-9]{5})$/)
    if (socket) {
      const code = socket[1].toUpperCase()
      const room = env.ROOM.getByName(code)
      return room.fetch(request)
    }
    return json({ error: 'not found' }, 404)
  },
} satisfies ExportedHandler<Env>
