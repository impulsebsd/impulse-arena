import assert from 'node:assert/strict'
import { blockers, circleBlocked, floorHeight, rayBoxes } from '../src/game/collision'
import type { MapId } from '../src/game/types'
import { layoutOf } from '../shared/maps'
import { decodeServer, encodeInput, encodeStart, type InputFrame, type ServerMsg } from '../shared/protocol'

const workerPath = new URL('./worker.mjs', import.meta.url).pathname

const { Miniflare, convertV4MiniflareOptions } = await import('miniflare')

const mf = new Miniflare(
  convertV4MiniflareOptions({
    modules: true,
    scriptPath: workerPath,
    compatibilityDate: '2026-12-14',
    logRequests: false,
    durableObjects: {
      ROOM: { className: 'Room', useSQLite: true },
      DIRECTORY: { className: 'Directory', useSQLite: true },
    },
  }),
)

interface Client {
  ws: WebSocket
  inbox: ServerMsg[]
  send(bytes: Uint8Array): void
}

function bytesOf(data: unknown): Uint8Array {
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  throw new Error(`unexpected socket payload ${typeof data}`)
}

async function open(code: string, name: string): Promise<Client> {
  const response = await mf.dispatchFetch(`http://arena.local/ws/${code}?name=${encodeURIComponent(name)}`, {
    headers: { Upgrade: 'websocket' },
  })
  const ws = response.webSocket
  if (!ws) throw new Error(`no socket for ${name}: ${response.status}`)
  ws.accept()
  const client: Client = {
    ws,
    inbox: [],
    send(bytes) {
      ws.send(bytes)
    },
  }
  ws.addEventListener('message', (event) => {
    const msg = decodeServer(bytesOf(event.data))
    if (msg) client.inbox.push(msg)
  })
  return client
}

function latest<T extends ServerMsg['type']>(client: Client, type: T) {
  for (let i = client.inbox.length - 1; i >= 0; i--) {
    const msg = client.inbox[i]
    if (msg.type === type) return msg as Extract<ServerMsg, { type: T }>
  }
  return null
}

async function until<T>(label: string, read: () => T | null | undefined, ms = 8000): Promise<T> {
  const start = Date.now()
  while (Date.now() - start < ms) {
    const value = read()
    if (value) return value
    await new Promise((resolve) => setTimeout(resolve, 40))
  }
  throw new Error(`timed out waiting for ${label}`)
}

function yawToward(x: number, z: number, tx: number, tz: number) {
  return Math.atan2(-(tx - x), -(tz - z))
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function moveToward(seq: number, x: number, z: number, tx: number, tz: number, tick: number): InputFrame {
  const dist = Math.hypot(tx - x, tz - z)
  return {
    seq,
    aimTick: tick,
    moveX: 0,
    moveZ: dist > 0.7 ? 1 : 0,
    yaw: yawToward(x, z, tx, tz),
    pitch: 0,
    jump: false,
    dash: false,
    fire: false,
    reload: false,
    weapon: 0,
    aimX: 0,
    aimY: 0,
    aimZ: -1,
  }
}

function route(map: MapId, x: number, z: number, tx: number, tz: number) {
  const layout = layoutOf(map)
  const step = 2
  const key = (cx: number, cz: number) => `${cx},${cz}`
  const free = (cx: number, cz: number) => {
    const y = floorHeight(cx, cz, layout.boxes, layout.pits)
    return !circleBlocked(cx, cz, 0.7, blockers(layout.boxes, y))
  }
  const open = (ax: number, az: number, bx: number, bz: number) => {
    if (!free(bx, bz)) return false
    for (let i = 1; i <= 4; i++) {
      if (!free(ax + ((bx - ax) * i) / 4, az + ((bz - az) * i) / 4)) return false
    }
    return true
  }
  const snap = (cx: number, cz: number) => {
    for (let r = 0; r <= 6; r += step) {
      for (let dx = -r; dx <= r; dx += step) {
        for (let dz = -r; dz <= r; dz += step) {
          if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue
          if (free(cx + dx, cz + dz)) return { x: cx + dx, z: cz + dz }
        }
      }
    }
    return { x: cx, z: cz }
  }
  const start = snap(Math.round(x / step) * step, Math.round(z / step) * step)
  const goal = snap(Math.round(tx / step) * step, Math.round(tz / step) * step)
  const queue = [start]
  const prev = new Map<string, string | null>([[key(start.x, start.z), null]])
  while (queue.length) {
    const cell = queue.shift()!
    if (cell.x === goal.x && cell.z === goal.z) break
    for (const [dx, dz] of [[step, 0], [-step, 0], [0, step], [0, -step]] as const) {
      const nx = cell.x + dx
      const nz = cell.z + dz
      if (Math.abs(nx) > 38 || Math.abs(nz) > 36) continue
      const id = key(nx, nz)
      if (prev.has(id) || !open(cell.x, cell.z, nx, nz)) continue
      prev.set(id, key(cell.x, cell.z))
      queue.push({ x: nx, z: nz })
    }
  }
  const path: { x: number; z: number }[] = []
  let cursor: string | null | undefined = key(goal.x, goal.z)
  if (!prev.has(cursor)) return [{ x: tx, z: tz }]
  while (cursor) {
    const [px, pz] = cursor.split(',').map(Number)
    path.push({ x: px, z: pz })
    cursor = prev.get(cursor) ?? null
  }
  path.reverse()
  return path
}

function follow(map: MapId, tx: number, tz: number) {
  let path: { x: number; z: number }[] | null = null
  let waypoint = 0
  return (seq: number, x: number, z: number, tick: number) => {
    if (!path) path = route(map, x, z, tx, tz)
    while (waypoint < path.length && Math.hypot(path[waypoint].x - x, path[waypoint].z - z) < 1.15) waypoint += 1
    const target = path[waypoint] ?? { x: tx, z: tz }
    return moveToward(seq, x, z, target.x, target.z, tick)
  }
}

function sees(map: MapId, x: number, y: number, z: number, tx: number, tz: number, ty: number) {
  const eye = y + 1.5
  const dx = tx - x
  const dy = ty - eye
  const dz = tz - z
  const len = Math.hypot(dx, dy, dz) || 1
  const wall = rayBoxes(x, eye, z, dx / len, dy / len, dz / len, layoutOf(map).boxes, len + 0.2)
  return wall >= len - 0.25
}

function shot(seq: number, x: number, z: number, tx: number, tz: number, ty: number, tick: number, eyeY = 1.5): InputFrame {
  const dx = tx - x
  const dy = ty - eyeY
  const dz = tz - z
  const len = Math.hypot(dx, dy, dz) || 1
  return {
    seq,
    aimTick: tick,
    moveX: 0,
    moveZ: 0,
    yaw: yawToward(x, z, tx, tz),
    pitch: Math.atan2(dy, Math.hypot(dx, dz)),
    jump: false,
    dash: false,
    fire: true,
    reload: false,
    weapon: 0,
    aimX: dx / len,
    aimY: dy / len,
    aimZ: dz / len,
  }
}

try {
  const health = await mf.dispatchFetch('http://arena.local/health')
  assert.equal(health.status, 200)

  const quickA = await mf.dispatchFetch('http://arena.local/api/quick', {
    method: 'POST',
    body: JSON.stringify({ mode: 'dm', map: 'yard' }),
  })
  const quickB = await mf.dispatchFetch('http://arena.local/api/quick', {
    method: 'POST',
    body: JSON.stringify({ mode: 'dm', map: 'yard' }),
  })
  const codeA = ((await quickA.json()) as { code: string }).code
  const codeB = ((await quickB.json()) as { code: string }).code
  assert.equal(codeA, codeB, 'quick match should fill one lobby')

  const created = await mf.dispatchFetch('http://arena.local/api/room', {
    method: 'POST',
    body: JSON.stringify({ mode: 'coop', map: 'crucible' }),
  })
  assert.equal(created.status, 200)
  const { code } = (await created.json()) as { code: string }
  assert.match(code, /^[A-Z0-9]{5}$/)

  const ada = await open(code, 'Ada')
  const bo = await open(code, 'Bo')
  const welcome = await until('welcome', () => latest(ada, 'welcome'))
  assert.equal(welcome.code, code)
  const roster = await until('roster of 2', () => {
    const msg = latest(bo, 'roster')
    return msg && msg.players.length >= 2 ? msg : null
  })
  assert.equal(roster.players.length, 2)

  ada.send(encodeStart())
  const playing = await until('match start', () => {
    const msg = latest(ada, 'world')
    return msg && msg.phase === 'play' ? msg : null
  })
  assert.equal(playing.mode, 'coop')

  const origin = latest(ada, 'you')
  assert.ok(origin)
  let seq = 1
  const meet = { x: 8, z: 8 }
  for (let i = 0; i < 160; i++) {
    const you = latest(ada, 'you')
    if (you && Math.hypot(you.x - meet.x, you.z - meet.z) < 1.2) break
    const from = you ?? origin
    ada.send(encodeInput(moveToward(seq++, from.x, from.z, meet.x, meet.z, latest(ada, 'world')?.tick ?? 0)))
    await sleep(45)
  }
  const moved = await until('movement sync', () => {
    const self = latest(ada, 'you')
    const world = latest(bo, 'world')
    const remote = world?.players.find((player) => player.id === welcome.selfId)
    if (!self || !remote) return null
    if (Math.abs(self.z - origin.z) < 0.4 && Math.abs(self.x - origin.x) < 0.4) return null
    if (Math.abs(remote.z - self.z) > 0.75 || Math.abs(remote.x - self.x) > 0.75) return null
    return { self, remote }
  })
  assert.ok(Math.hypot(moved.self.x - origin.x, moved.self.z - origin.z) > 0.4)

  const wave = await until('wave spawn', () => {
    const world = latest(ada, 'world')
    const count = world?.enemies.filter((enemy) => enemy.hp > 0).length ?? 0
    return count > 0 ? world : null
  }, 6000)
  assert.ok((wave?.enemies.length ?? 0) > 0)

  let damaged = false
  let lastSpot = ''
  for (let i = 0; i < 200 && !damaged; i++) {
    const world = latest(ada, 'world')
    const you = latest(ada, 'you')
    const foes = (world?.enemies ?? []).filter((foe) => foe.hp > 0)
    const visible = you ? foes.find((foe) => sees('crucible', you.x, you.y, you.z, foe.x, foe.z, foe.y + 0.7)) : undefined
    const watched = visible ?? foes[0]
    if (you && watched) {
      lastSpot = `${you.x.toFixed(1)},${you.y.toFixed(1)},${you.z.toFixed(1)} hp${you.hp} f${you.flags} -> ${watched.x.toFixed(1)},${watched.y.toFixed(1)},${watched.z.toFixed(1)}`
      if (visible) ada.send(encodeInput(shot(seq++, you.x, you.z, visible.x, visible.z, visible.y + 0.7, 0, you.y + 1.5)))
      else if (Math.hypot(you.x - meet.x, you.z - meet.z) > 1.2) ada.send(encodeInput(moveToward(seq++, you.x, you.z, meet.x, meet.z, world?.tick ?? 0)))
    }
    await sleep(45)
    const next = latest(ada, 'world')
    const hp = watched ? next?.enemies.find((foe) => foe.id === watched.id)?.hp : undefined
    if ((next?.score ?? 0) > 0 || (watched && hp !== undefined && hp < watched.hp)) damaged = true
  }
  assert.equal(damaged, true, `shooting should damage a spawned enemy or score the kill (${lastSpot})`)

  const dm = await mf.dispatchFetch('http://arena.local/api/room', {
    method: 'POST',
    body: JSON.stringify({ mode: 'dm', map: 'flue' }),
  })
  const dmCode = ((await dm.json()) as { code: string }).code
  const left = await open(dmCode, 'Ada')
  const right = await open(dmCode, 'Bo')
  await until('dm roster', () => {
    const msg = latest(right, 'roster')
    return msg && msg.players.length >= 2 ? msg : null
  })
  left.send(encodeStart())
  await until('dm start', () => {
    const msg = latest(left, 'world')
    return msg?.phase === 'play' ? msg : null
  })
  let seqLeft = 1
  let seqRight = 1
  const adaWalk = follow('flue', 0, 6)
  const boWalk = follow('flue', 4, 6)
  let hurt = false
  let shots = 0
  let note = ''
  for (let i = 0; i < 280 && !hurt; i++) {
    const you = latest(left, 'you')
    const boYou = latest(right, 'you')
    const world = latest(left, 'world')
    const tick = world?.tick ?? 0
    const foe = world?.players.find((player) => player.id !== latest(left, 'welcome')?.selfId)
    if (you && foe) {
      const open = sees('flue', you.x, you.y, you.z, foe.x, foe.z, foe.y + 0.95)
      const near = Math.hypot(you.x - foe.x, you.z - foe.z) < 8
      note = `${you.x.toFixed(1)},${you.y.toFixed(1)},${you.z.toFixed(1)} -> ${foe.x.toFixed(1)},${foe.y.toFixed(1)},${foe.z.toFixed(1)} f${foe.flags} open${open}`
      if (open && near && (foe.flags & 4) === 0) {
        shots += 1
        left.send(encodeInput(shot(seqLeft++, you.x, you.z, foe.x, foe.z, foe.y + 0.95, 0, you.y + 1.5)))
      } else {
        left.send(encodeInput(adaWalk(seqLeft++, you.x, you.z, tick)))
      }
    }
    if (boYou) right.send(encodeInput(boWalk(seqRight++, boYou.x, boYou.z, tick)))
    await sleep(45)
    const hp = latest(right, 'you')?.hp ?? 100
    if (hp < 100) hurt = true
  }
  assert.equal(hurt, true, `a deathmatch shot should lower the other runner’s health (${shots} shots, ${note})`)

  console.log('wire test passed')
} finally {
  await mf.dispose()
}
