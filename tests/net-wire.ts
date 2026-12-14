import assert from 'node:assert/strict'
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

function shot(seq: number, x: number, z: number, tx: number, tz: number, ty: number, tick: number): InputFrame {
  const dx = tx - x
  const dy = ty - 1.5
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
  for (let i = 0; i < 25; i++) {
    ada.send(encodeInput({
      seq: seq++,
      aimTick: latest(ada, 'world')?.tick ?? 0,
      moveX: 0,
      moveZ: 1,
      yaw: 0,
      pitch: 0,
      jump: false,
      dash: false,
      fire: false,
      reload: false,
      weapon: 0,
      aimX: 0,
      aimY: 0,
      aimZ: 1,
    }))
    await new Promise((resolve) => setTimeout(resolve, 45))
  }
  const moved = await until('movement sync', () => {
    const self = latest(ada, 'you')
    const world = latest(bo, 'world')
    const remote = world?.players.find((player) => player.id === welcome.selfId)
    if (!self || !remote) return null
    if (Math.abs(self.z - origin.z) < 0.4) return null
    if (Math.abs(remote.z - self.z) > 0.75) return null
    return { self, remote }
  })
  assert.ok(Math.abs(moved.self.z - origin.z) > 0.4)

  const wave = await until('wave spawn', () => {
    const world = latest(ada, 'world')
    const count = world?.enemies.filter((enemy) => enemy.hp > 0).length ?? 0
    return count > 0 ? world : null
  }, 6000)
  assert.ok((wave?.enemies.length ?? 0) > 0)

  let damaged = false
  for (let i = 0; i < 80 && !damaged; i++) {
    const world = latest(ada, 'world')
    const you = latest(ada, 'you')
    const enemy = world?.enemies.find((foe) => foe.hp > 0)
    if (you && enemy) {
      ada.send(encodeInput(shot(seq++, you.x, you.z, enemy.x, enemy.z, 0.34, world?.tick ?? 0)))
    }
    await new Promise((resolve) => setTimeout(resolve, 45))
    const next = latest(ada, 'world')
    const score = next?.score ?? 0
    const hp = next?.enemies.find((foe) => foe.id === enemy?.id)?.hp
    if (score > 0 || (enemy && hp !== undefined && hp < enemy.hp)) damaged = true
  }
  assert.equal(damaged, true, 'shooting should damage a spawned enemy or score the kill')

  const dm = await mf.dispatchFetch('http://arena.local/api/room', {
    method: 'POST',
    body: JSON.stringify({ mode: 'dm', map: 'crucible' }),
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
  await new Promise((resolve) => setTimeout(resolve, 1400))
  let seqDm = 1
  let hurt = false
  for (let i = 0; i < 40 && !hurt; i++) {
    const you = latest(left, 'you')
    const world = latest(left, 'world')
    const foe = world?.players.find((player) => player.id !== latest(left, 'welcome')?.selfId)
    if (you && foe) left.send(encodeInput(shot(seqDm++, you.x, you.z, foe.x, foe.z, 0.95, world?.tick ?? 0)))
    await new Promise((resolve) => setTimeout(resolve, 50))
    const hp = latest(right, 'you')?.hp ?? 100
    if (hp < 100) hurt = true
  }
  assert.equal(hurt, true, 'a deathmatch shot should lower the other runner’s health')

  console.log('wire test passed')
} finally {
  await mf.dispose()
}
