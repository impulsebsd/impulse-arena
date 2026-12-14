import assert from 'node:assert/strict'
import { RoomSim } from '../shared/sim'
import { decodeServer, encodeInput, encodeWorld, type InputFrame } from '../shared/protocol'
import { WEAPONS } from '../shared/weapons'

let passed = 0

function test(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`ok ${name}`)
}

function aim(x: number, z: number, yaw: number, tx: number, tz: number, ty = 0.9): InputFrame {
  const dx = tx - x
  const dy = ty - 1.5
  const dz = tz - z
  const len = Math.hypot(dx, dy, dz) || 1
  return {
    seq: 0,
    aimTick: 0,
    moveX: 0,
    moveZ: 0,
    yaw,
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

function yawTo(x: number, z: number, tx: number, tz: number) {
  return Math.atan2(-(tx - x), -(tz - z))
}

test('two runners join, move, and see each other', () => {
  const sim = new RoomSim('ABCDE', 'dm', 'crucible')
  const a = sim.join('Ada')
  const b = sim.join('Bo')
  assert.ok(!('error' in a) && !('error' in b))
  assert.equal(sim.start(a.id).ok, true)
  const startZ = sim.you(a.id).z
  for (let i = 1; i <= 20; i++) {
    const you = sim.you(a.id)
    sim.push(a.id, {
      ...aim(you.x, you.z, you.yaw ?? 0, you.x, you.z - 1),
      seq: i,
      fire: false,
      moveZ: 1,
      yaw: 0,
      pitch: 0,
    })
    sim.advance()
  }
  const moved = sim.you(a.id)
  assert.ok(Math.abs(moved.z - startZ) > 0.4, `expected movement, z ${startZ} -> ${moved.z}`)
  const seen = sim.world().players.find((player) => player.id === a.id)
  assert.ok(seen)
  assert.ok(Math.abs(seen.z - moved.z) < 0.05)
  assert.equal(sim.world().players.length, 2)
})

test('hitscan damages the other runner and rejects a shot facing away', () => {
  const sim = new RoomSim('DMHIT', 'dm', 'crucible')
  const a = sim.join('Ada')
  const b = sim.join('Bo')
  assert.ok(!('error' in a) && !('error' in b))
  assert.equal(sim.start(a.id).ok, true)
  const ada = sim.players.find((player) => player.id === a.id)!
  const bo = sim.players.find((player) => player.id === b.id)!
  ada.pawn.x = 8
  ada.pawn.z = 8
  ada.pawn.y = 0
  ada.invuln = 0
  bo.pawn.x = 12
  bo.pawn.z = 8
  bo.pawn.y = 0
  bo.invuln = 0
  const away = yawTo(8, 8, 0, -8)
  sim.push(a.id, { ...aim(8, 8, away, 0, -8), seq: 1, fire: true })
  sim.advance()
  assert.equal(sim.you(b.id).hp, 100)
  const toward = yawTo(8, 8, 12, 8)
  sim.push(a.id, { ...aim(8, 8, toward, 12, 8), seq: 2, aimTick: sim.tick, fire: true })
  for (let i = 0; i < 3; i++) sim.advance()
  sim.push(a.id, { ...aim(ada.pawn.x, ada.pawn.z, toward, bo.pawn.x, bo.pawn.z), seq: 3, aimTick: sim.tick, fire: true })
  sim.advance()
  assert.ok(sim.you(b.id).hp < 100, `expected damage, hp ${sim.you(b.id).hp}`)
  assert.ok(sim.you(a.id).damage > 0)
})

test('weapon cooldown allows one pellet volley per interval', () => {
  const sim = new RoomSim('RATE1', 'dm', 'crucible')
  const a = sim.join('Ada')
  const b = sim.join('Bo')
  assert.ok(!('error' in a) && !('error' in b))
  sim.start(a.id)
  const ada = sim.players.find((player) => player.id === a.id)!
  ada.invuln = 0
  const before = ada.mag[0]
  sim.push(a.id, { ...aim(ada.pawn.x, ada.pawn.z, 0, ada.pawn.x + 1, ada.pawn.z), seq: 1, fire: true })
  sim.advance()
  assert.equal(ada.mag[0], before - 1)
  sim.push(a.id, { ...aim(ada.pawn.x, ada.pawn.z, 0, ada.pawn.x + 1, ada.pawn.z), seq: 2, fire: true })
  sim.advance()
  assert.equal(ada.mag[0], before - 1)
  assert.equal(WEAPONS.rivet.rate, 10)
})

test('co-op spawns a scaled wave and scores a kill', () => {
  const small = new RoomSim('WAVE2', 'coop', 'crucible')
  const s1 = small.join('Ada')
  const s2 = small.join('Bo')
  assert.ok(!('error' in s1) && !('error' in s2))
  small.start(s1.id)
  for (let i = 0; i < 220; i++) small.advance()
  const smallCount = small.nextEnemy - 1
  assert.ok(smallCount >= 4, `expected a wave, saw ${smallCount}`)

  const big = new RoomSim('WAVE4', 'coop', 'crucible')
  const ids = ['Ada', 'Bo', 'Cy', 'Dee'].map((name) => big.join(name))
  assert.ok(ids.every((id) => !('error' in id)))
  big.start(ids[0].id)
  for (let i = 0; i < 260; i++) big.advance()
  assert.ok(big.nextEnemy - 1 > smallCount, `4 players should spawn more than 2 (${big.nextEnemy - 1} vs ${smallCount})`)

  const sim = small
  let guard = 0
  while (sim.score <= 0 && guard < 400) {
    guard += 1
    const shooter = sim.players.find((player) => player.connected && player.alive && !player.downed)
    const enemy = sim.enemies.find((foe) => foe.hp > 0 && foe.spawnT <= 0)
    if (!shooter || !enemy) {
      sim.advance()
      continue
    }
    shooter.pawn.x = 8
    shooter.pawn.y = 0
    shooter.pawn.z = 8
    shooter.invuln = 1
    enemy.x = 12
    enemy.y = 0
    enemy.z = 8
    enemy.history = []
    const yaw = yawTo(8, 8, 12, 8)
    sim.push(shooter.id, {
      ...aim(8, 8, yaw, 12, 8, 0.9),
      seq: guard,
      aimTick: 0,
      fire: true,
    })
    sim.advance()
  }
  assert.ok(sim.score > 0, 'a kill should raise the shared score')
})

test('a teammate revives a downed runner, and a wipe ends the run', () => {
  const sim = new RoomSim('REVIV', 'coop', 'crucible')
  const a = sim.join('Ada')
  const b = sim.join('Bo')
  assert.ok(!('error' in a) && !('error' in b))
  sim.start(a.id)
  const ada = sim.players.find((player) => player.id === a.id)!
  const bo = sim.players.find((player) => player.id === b.id)!
  ada.hp = 0
  ada.downed = true
  ada.pawn.x = bo.pawn.x
  ada.pawn.z = bo.pawn.z + 0.4
  for (let i = 0; i < 80; i++) sim.advance()
  assert.equal(ada.downed, false)
  assert.equal(ada.hp, 45)
  assert.equal(bo.revives, 1)
  ada.hp = 0
  ada.downed = true
  bo.hp = 0
  bo.downed = true
  sim.advance()
  assert.equal(sim.phase, 'end')
  assert.equal(sim.reason, 3)
})

test('deathmatch ends at 15 kills', () => {
  const sim = new RoomSim('FIFTN', 'dm', 'crucible')
  const a = sim.join('Ada')
  const b = sim.join('Bo')
  assert.ok(!('error' in a) && !('error' in b))
  sim.start(a.id)
  const ada = sim.players.find((player) => player.id === a.id)!
  const bo = sim.players.find((player) => player.id === b.id)!
  ada.pawn.x = 8
  ada.pawn.z = 8
  ada.pawn.y = 0
  ada.pawn.vx = 0
  ada.pawn.vz = 0
  ada.invuln = 0
  ada.history = []
  bo.pawn.x = 12
  bo.pawn.z = 8
  bo.pawn.y = 0
  bo.pawn.vx = 0
  bo.pawn.vz = 0
  bo.invuln = 0
  bo.history = []
  let seq = 1
  for (let n = 0; n < 2500 && sim.phase === 'play'; n++) {
    if (bo.alive && Math.hypot(bo.pawn.x - 12, bo.pawn.z - 8) > 1.5) {
      bo.pawn.x = 12
      bo.pawn.z = 8
      bo.pawn.y = 0
      bo.pawn.vx = 0
      bo.pawn.vz = 0
      bo.invuln = 0
      bo.history = []
      ada.history = []
    }
    const yaw = yawTo(ada.pawn.x, ada.pawn.z, bo.pawn.x, bo.pawn.z)
    sim.push(a.id, {
      ...aim(ada.pawn.x, ada.pawn.z, yaw, bo.pawn.x, bo.pawn.z),
      seq: seq++,
      aimTick: 0,
      fire: bo.alive && bo.invuln <= 0,
    })
    sim.advance()
  }
  assert.ok(bo.deaths >= 1)
  assert.equal(sim.phase, 'end')
  assert.equal(sim.reason, 1)
  assert.equal(sim.winner, a.id)
  assert.ok(sim.you(a.id).kills >= 15)
})

test('world snapshots round-trip through the binary codec', () => {
  const sim = new RoomSim('CODE1', 'coop', 'flue')
  sim.join('Ada')
  sim.join('Bo')
  const bytes = encodeWorld(sim.world())
  const decoded = decodeServer(bytes)
  assert.equal(decoded?.type, 'world')
  if (decoded?.type !== 'world') return
  assert.equal(decoded.players.length, 2)
  assert.equal(decoded.map, 'flue')
  assert.equal(decoded.mode, 'coop')
  const input = encodeInput(aim(1, 2, 0.4, 3, 4))
  const back = decodeServer(input)
  assert.equal(back, null)
})

console.log(`${passed} sim tests passed`)
