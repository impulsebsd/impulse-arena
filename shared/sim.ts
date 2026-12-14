import type { AABB, EnemyKind, MapId, PickupKind } from '../src/game/types'
import { blockers, circleBlocked, floorHeight, rayBoxes, raySphere, resolveCircle } from '../src/game/collision'
import { planWave } from '../src/game/director'
import { clamp, yawTo } from '../src/game/util'
import { layoutOf, type Layout, type Spawn } from './maps'
import { TICK_DT, makePawn, stepPawn, type Pawn } from './physics'
import {
  PlayerFlags,
  type GameEvent,
  type InputFrame,
  type MatchMode,
  type Phase,
  type PlayerSnap,
  type RosterEntry,
  type Welcome,
  type WorldSnap,
  type YouSnap,
  cleanName,
} from './protocol'
import { AMMO_CAP, AMMO_GRANT, WEAPON_ORDER, WEAPONS, type WeaponId } from './weapons'

const BASE_HP: Record<EnemyKind, number> = { skitter: 30, caster: 44, bulwark: 140, boss: 820, dummy: 40 }
const RADIUS: Record<number, number> = { 0: 0.78, 1: 0.62, 2: 1.28, 3: 1.9 }
const CENTER_Y: Record<number, number> = { 0: 0.34, 1: 1.56, 2: 1.35, 3: 2.3 }
const POINTS: Record<number, number> = { 0: 110, 1: 170, 2: 280, 3: 2200 }
const KIND_NAME = ['skitter', 'caster', 'bulwark', 'boss'] as const
const CAP = [12, 6, 4, 1]

const KILL_LIMIT = 15
const MATCH_SECONDS = 8 * 60
const REVIVE_TIME = 3
const REVIVE_RANGE = 2.2
const RESPAWN_TIME = 2.4
const SPAWN_INVULN = 1.6
const REWIND = 8

export interface SimEnemy {
  id: number
  kind: number
  x: number
  y: number
  z: number
  vx: number
  vz: number
  yaw: number
  hp: number
  maxHp: number
  state: number
  timer: number
  cool: number
  spawnT: number
  deathT: number
  didHit: boolean
  dmgScale: number
  history: { tick: number; x: number; y: number; z: number }[]
}

interface SimPickup {
  id: number
  kind: PickupKind
  x: number
  z: number
  respawn: number
  taken: boolean
}

interface SimBolt {
  x: number
  y: number
  z: number
  dx: number
  dy: number
  dz: number
  speed: number
  damage: number
  splash: number
  life: number
  owner: number
  foe: boolean
}

export interface SimPlayer {
  id: number
  name: string
  color: number
  connected: boolean
  pawn: Pawn
  hp: number
  shield: number
  alive: boolean
  downed: boolean
  invuln: number
  weapon: number
  mag: number[]
  reserve: number[]
  cool: number
  reloadT: number
  kills: number
  deaths: number
  damage: number
  revives: number
  reviveT: number
  respawnT: number
  buffOver: number
  buffHaste: number
  ack: number
  queue: InputFrame[]
  last: InputFrame | null
  stale: number
  history: { tick: number; x: number; y: number; z: number }[]
}

export interface SavedRoom {
  code: string
  mode: MatchMode
  map: MapId
  tick: number
  phase: Phase
  hostId: number
  score: number
  wave: number
  wavePhase: 'warmup' | 'combat' | 'clear'
  timer: number
  queue: number[]
  announced: boolean
  bossWave: boolean
  crowd: number
  clock: number
  reason: number
  winner: number
  ended: boolean
  nextEnemy: number
  nextPickup: number
  rngState: number
  players: SimPlayer[]
  enemies: SimEnemy[]
  pickups: SimPickup[]
  bolts: SimBolt[]
}

const neutral = (yaw: number, pitch: number, weapon: number, seq: number): InputFrame => ({
  seq,
  aimTick: 0,
  moveX: 0,
  moveZ: 0,
  yaw,
  pitch,
  jump: false,
  dash: false,
  fire: false,
  reload: false,
  weapon,
  aimX: 0,
  aimY: 0,
  aimZ: 0,
})

function aimFrom(yaw: number, pitch: number) {
  const cp = Math.cos(pitch)
  return { x: -Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp }
}

function kindIndex(kind: EnemyKind): number {
  const index = KIND_NAME.indexOf(kind as (typeof KIND_NAME)[number])
  return index < 0 ? 0 : index
}

export class RoomSim {
  readonly code: string
  readonly mode: MatchMode
  readonly map: MapId
  readonly layout: Layout
  tick = 0
  phase: Phase = 'lobby'
  hostId = 0
  score = 0
  wave = 0
  wavePhase: 'warmup' | 'combat' | 'clear' = 'warmup'
  timer = 0
  queue: number[] = []
  announced = false
  bossWave = false
  crowd = 1
  clock = 0
  reason = 0
  winner = 0
  ended = false
  nextEnemy = 1
  nextPickup = 1
  players: SimPlayer[] = []
  enemies: SimEnemy[] = []
  pickups: SimPickup[] = []
  bolts: SimBolt[] = []
  private rngState: number

  constructor(code: string, mode: MatchMode, map: MapId) {
    this.code = code
    this.mode = mode
    this.map = map
    this.layout = layoutOf(map)
    this.rngState = hashCode(code)
  }

  get maxPlayers() {
    return this.mode === 'coop' ? 4 : 8
  }

  join(name: string): { id: number } | { error: string } {
    if (this.phase === 'end') return { error: 'closed' }
    const connected = this.players.filter((player) => player.connected)
    if (connected.length >= this.maxPlayers) return { error: 'full' }
    const id = this.allocId()
    if (!id) return { error: 'full' }
    const spawn = this.layout.spawns[(id - 1) % this.layout.spawns.length]
    const player = this.makePlayer(id, cleanName(name), spawn)
    if (this.phase === 'play') {
      const spot = this.farthestSpawn()
      player.pawn = makePawn(spot.x, spot.z, spot.yaw)
      player.invuln = SPAWN_INVULN
    }
    this.players.push(player)
    if (this.hostId === 0 || !this.players.some((entry) => entry.connected && entry.id === this.hostId)) this.hostId = id
    return { id }
  }

  leave(id: number) {
    const player = this.player(id)
    if (!player) return
    player.connected = false
    player.queue = []
    if (this.hostId === id) {
      const next = this.players.find((entry) => entry.connected)
      this.hostId = next?.id ?? 0
    }
    this.maybeEnd()
  }

  rename(id: number, name: string) {
    const player = this.player(id)
    if (!player || this.phase !== 'lobby') return
    player.name = cleanName(name)
  }

  push(id: number, input: InputFrame) {
    const player = this.player(id)
    if (!player?.connected) return
    if (input.seq <= player.ack) return
    if (player.queue.some((queued) => queued.seq === input.seq)) return
    player.queue.push(input)
    player.queue.sort((a, b) => a.seq - b.seq)
    if (player.queue.length > 12) player.queue.splice(0, player.queue.length - 12)
  }

  start(id: number): { ok: true } | { ok: false; error: string } {
    if (id !== this.hostId) return { ok: false, error: 'host' }
    if (this.phase !== 'lobby') return { ok: false, error: 'started' }
    const count = this.players.filter((player) => player.connected).length
    const min = 2
    if (count < min) return { ok: false, error: 'count' }
    this.phase = 'play'
    this.clock = 0
    this.score = 0
    this.wave = 0
    this.ended = false
    this.enemies = []
    this.bolts = []
    this.crowd = this.scalePlayers()
    const spots = this.spreadSpawns(this.players.filter((player) => player.connected).length)
    let cursor = 0
    for (const player of this.players) {
      if (!player.connected) continue
      const spot = spots[cursor++] ?? this.layout.spawns[0]
      player.pawn = makePawn(spot.x, spot.z, spot.yaw)
      player.hp = 100
      player.shield = 0
      player.alive = true
      player.downed = false
      player.invuln = 2.4
      player.kills = 0
      player.deaths = 0
      player.damage = 0
      player.revives = 0
      player.reviveT = 0
      player.respawnT = 0
      player.weapon = 0
      player.mag = WEAPON_ORDER.map((weapon) => WEAPONS[weapon].magSize)
      player.reserve = WEAPON_ORDER.map((weapon) => WEAPONS[weapon].reserveStart)
      player.cool = 0
      player.reloadT = 0
      player.buffOver = 0
      player.buffHaste = 0
      player.history = []
    }
    this.pickups = this.layout.pickups.map((pickup) => ({
      id: this.nextPickup++,
      kind: pickup.kind,
      x: pickup.x,
      z: pickup.z,
      respawn: 0,
      taken: false,
    }))
    if (this.mode === 'coop') {
      this.wavePhase = 'warmup'
      this.timer = 1.25
      this.announced = false
      this.queue = []
    }
    return { ok: true }
  }

  advance(): GameEvent[] {
    const events: GameEvent[] = []
    if (this.phase !== 'play') return events
    this.tick += 1
    const dt = TICK_DT
    this.clock += dt
    for (const player of this.players) {
      if (!player.connected) continue
      if (player.invuln > 0) player.invuln -= dt
      if (player.cool > 0) player.cool -= dt
      if (player.buffOver > 0) player.buffOver -= dt
      if (player.buffHaste > 0) player.buffHaste -= dt
      if (player.reloadT > 0) {
        player.reloadT -= dt
        if (player.reloadT <= 0) this.finishReload(player)
      }
      const input = this.takeInput(player)
      player.weapon = input.weapon <= 2 ? input.weapon : player.weapon
      if (!player.alive || player.downed) {
        player.pawn.yaw = input.yaw
        player.pawn.pitch = input.pitch
        player.pawn.vx = 0
        player.pawn.vz = 0
        if (!player.alive && this.mode === 'dm') {
          player.respawnT -= dt
          if (player.respawnT <= 0) this.respawn(player)
        }
      } else {
        const flags = stepPawn(
          player.pawn,
          {
            moveX: input.moveX,
            moveZ: input.moveZ,
            yaw: input.yaw,
            pitch: input.pitch,
            jump: input.jump,
            dash: input.dash,
            haste: player.buffHaste > 0,
          },
          this.layout.boxes,
          dt,
          this.layout.pits,
        )
        if (flags.dashed) player.invuln = Math.max(player.invuln, 0.16)
        this.clampPawn(player.pawn)
      }
      player.history.push({ tick: this.tick, x: player.pawn.x, y: player.pawn.y, z: player.pawn.z })
      if (player.history.length > 16) player.history.shift()
      if (player.alive && !player.downed) {
        if (input.reload) this.beginReload(player)
        this.shoot(player, input, events)
      }
    }
    if (this.mode === 'coop') this.stepWaves(dt, events)
    this.stepEnemies(dt, events)
    this.stepBolts(dt, events)
    this.stepPickups(events)
    this.stepRevive(events)
    this.maybeEnd(events)
    if (this.mode === 'dm' && !this.ended && this.clock >= MATCH_SECONDS) this.finish(2, this.leader(), events)
    return events
  }

  welcome(id: number): Welcome {
    const player = this.player(id)
    return {
      selfId: id,
      color: player?.color ?? 0,
      mode: this.mode,
      map: this.map,
      hostId: this.hostId,
      phase: this.phase,
      code: this.code,
    }
  }

  roster(): RosterEntry[] {
    return this.players
      .filter((player) => player.connected)
      .map((player) => ({ id: player.id, color: player.color, host: player.id === this.hostId, name: player.name }))
  }

  world(): WorldSnap {
    const players: PlayerSnap[] = this.players
      .filter((player) => player.connected)
      .map((player) => ({
        id: player.id,
        color: player.color,
        x: player.pawn.x,
        y: player.pawn.y,
        z: player.pawn.z,
        yaw: player.pawn.yaw,
        pitch: player.pawn.pitch,
        hp: player.hp,
        weapon: player.weapon,
        kills: player.kills,
        deaths: player.deaths,
        damage: player.damage,
        revives: player.revives,
        flags: flagsOf(player, player.id === this.hostId),
        revive: player.downed ? clamp(player.reviveT / REVIVE_TIME, 0, 1) : 0,
      }))
    return {
      tick: this.tick,
      phase: this.phase,
      mode: this.mode,
      map: this.map,
      wave: this.wave,
      clock: this.mode === 'dm' ? Math.max(0, Math.ceil(MATCH_SECONDS - this.clock)) : Math.floor(this.clock),
      score: Math.floor(this.score),
      players,
      enemies: this.enemies
        .filter((enemy) => enemy.deathT > 0 || enemy.hp > 0)
        .map((enemy) => ({
          id: enemy.id,
          kind: enemy.kind,
          state: enemy.spawnT > 0 ? 0 : enemy.state,
          x: enemy.x,
          y: enemy.y,
          z: enemy.z,
          yaw: enemy.yaw,
          hp: Math.max(0, enemy.hp),
          maxHp: enemy.maxHp,
        })),
      pickups: this.pickups
        .filter((pickup) => !pickup.taken)
        .map((pickup) => ({ id: pickup.id, kind: pickup.kind, x: pickup.x, z: pickup.z })),
      reason: this.reason,
      winner: this.winner,
    }
  }

  you(id: number): YouSnap {
    const player = this.player(id)
    if (!player) {
      return {
        tick: this.tick,
        ack: 0,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        hp: 0,
        shield: 0,
        mag: 0,
        reserve: 0,
        weapon: 0,
        kills: 0,
        deaths: 0,
        damage: 0,
        revives: 0,
        flags: PlayerFlags.dead,
        revive: 0,
      }
    }
    return {
      tick: this.tick,
      ack: player.ack,
      x: player.pawn.x,
      y: player.pawn.y,
      z: player.pawn.z,
      vx: player.pawn.vx,
      vy: player.pawn.vy,
      vz: player.pawn.vz,
      hp: player.hp,
      shield: player.shield,
      mag: player.mag[player.weapon] ?? 0,
      reserve: player.reserve[player.weapon] ?? 0,
      weapon: player.weapon,
      kills: player.kills,
      deaths: player.deaths,
      damage: Math.floor(player.damage),
      revives: player.revives,
      flags: flagsOf(player, player.id === this.hostId),
      revive: player.downed ? clamp(player.reviveT / REVIVE_TIME, 0, 1) : 0,
    }
  }

  toJSON(): SavedRoom {
    return {
      code: this.code,
      mode: this.mode,
      map: this.map,
      tick: this.tick,
      phase: this.phase,
      hostId: this.hostId,
      score: this.score,
      wave: this.wave,
      wavePhase: this.wavePhase,
      timer: this.timer,
      queue: this.queue,
      announced: this.announced,
      bossWave: this.bossWave,
      crowd: this.crowd,
      clock: this.clock,
      reason: this.reason,
      winner: this.winner,
      ended: this.ended,
      nextEnemy: this.nextEnemy,
      nextPickup: this.nextPickup,
      rngState: this.rngState,
      players: this.players.map((player) => ({ ...player, queue: [], last: null })),
      enemies: this.enemies.map((enemy) => ({ ...enemy })),
      pickups: this.pickups.map((pickup) => ({ ...pickup })),
      bolts: this.bolts.map((bolt) => ({ ...bolt })),
    }
  }

  static fromJSON(saved: SavedRoom): RoomSim {
    const sim = new RoomSim(saved.code, saved.mode, saved.map)
    sim.tick = saved.tick
    sim.phase = saved.phase
    sim.hostId = saved.hostId
    sim.score = saved.score
    sim.wave = saved.wave
    sim.wavePhase = saved.wavePhase
    sim.timer = saved.timer
    sim.queue = saved.queue
    sim.announced = saved.announced
    sim.bossWave = saved.bossWave
    sim.crowd = saved.crowd
    sim.clock = saved.clock
    sim.reason = saved.reason
    sim.winner = saved.winner
    sim.ended = saved.ended
    sim.nextEnemy = saved.nextEnemy
    sim.nextPickup = saved.nextPickup
    sim.rngState = saved.rngState
    sim.players = saved.players
    sim.enemies = saved.enemies
    sim.pickups = saved.pickups
    sim.bolts = saved.bolts
    return sim
  }

  private player(id: number) {
    return this.players.find((entry) => entry.id === id && entry.connected)
  }

  private allocId() {
    for (let id = 1; id <= this.maxPlayers; id++) {
      if (!this.players.some((player) => player.id === id && player.connected)) {
        this.players = this.players.filter((player) => player.id !== id)
        return id
      }
    }
    return 0
  }

  private makePlayer(id: number, name: string, spawn: Spawn): SimPlayer {
    return {
      id,
      name,
      color: (id - 1) % 8,
      connected: true,
      pawn: makePawn(spawn.x, spawn.z, spawn.yaw),
      hp: 100,
      shield: 0,
      alive: true,
      downed: false,
      invuln: 0,
      weapon: 0,
      mag: WEAPON_ORDER.map((weapon) => WEAPONS[weapon].magSize),
      reserve: WEAPON_ORDER.map((weapon) => WEAPONS[weapon].reserveStart),
      cool: 0,
      reloadT: 0,
      kills: 0,
      deaths: 0,
      damage: 0,
      revives: 0,
      reviveT: 0,
      respawnT: 0,
      buffOver: 0,
      buffHaste: 0,
      ack: 0,
      queue: [],
      last: null,
      stale: 0,
      history: [],
    }
  }

  private takeInput(player: SimPlayer): InputFrame {
    const next = player.queue.shift()
    if (next) {
      player.last = next
      player.ack = next.seq
      player.stale = 0
      return next
    }
    player.stale += 1
    if (player.last && player.stale <= 8) {
      return { ...player.last, fire: false, jump: false, dash: false, reload: false, seq: player.ack }
    }
    return neutral(player.pawn.yaw, player.pawn.pitch, player.weapon, player.ack)
  }

  private shoot(player: SimPlayer, input: InputFrame, events: GameEvent[]) {
    if (!input.fire || player.cool > 0 || player.reloadT > 0) return
    const weapon = WEAPONS[WEAPON_ORDER[player.weapon] ?? 'rivet']
    if (player.mag[player.weapon] <= 0) {
      this.beginReload(player)
      return
    }
    player.mag[player.weapon] -= 1
    player.cool = 1 / weapon.rate
    if (player.mag[player.weapon] <= 0) this.beginReload(player)
    const look = aimFrom(input.yaw, input.pitch)
    let dx = input.aimX
    let dy = input.aimY
    let dz = input.aimZ
    const len = Math.hypot(dx, dy, dz)
    if (len < 0.75 || len > 1.25) {
      dx = look.x
      dy = look.y
      dz = look.z
    } else {
      dx /= len
      dy /= len
      dz /= len
      if (dx * look.x + dy * look.y + dz * look.z < Math.cos(0.35)) {
        dx = look.x
        dy = look.y
        dz = look.z
      }
    }
    const aimTick = input.aimTick > 0 ? Math.min(this.tick, Math.max(this.tick - REWIND, input.aimTick)) : this.tick
    const origin = this.poseAt(player.history, aimTick, player.pawn)
    if (weapon.kind === 'bolt') {
      this.bolts.push({
        x: origin.x,
        y: origin.y + 1.5,
        z: origin.z,
        dx,
        dy,
        dz,
        speed: weapon.speed,
        damage: weapon.damage * (player.buffOver > 0 ? 1.75 : 1),
        splash: weapon.splash,
        life: weapon.range / weapon.speed,
        owner: player.id,
        foe: false,
      })
      return
    }
    const victimDamage = new Map<number, number>()
    for (let pellet = 0; pellet < weapon.pellets; pellet++) {
      const dir = pelletDir(dx, dy, dz, pellet, weapon.spread, this.tick)
      const struck = this.rayHit(origin.x, origin.y + 1.5, origin.z, dir.x, dir.y, dir.z, weapon.range, aimTick, player.id, false)
      if (!struck) continue
      let damage = weapon.damage * (player.buffOver > 0 ? 1.75 : 1)
      if (weapon.id === 'cinder') damage *= clamp(1 - Math.max(0, struck.t - 3.5) / 14, 0.28, 1)
      if (struck.blocked) damage *= 0.32
      if (struck.weak) damage *= struck.enemy && struck.enemy.kind === 3 ? 1.55 : 1.35
      if (struck.enemy) this.hurtEnemy(struck.enemy, damage, player, events)
      else if (struck.player) victimDamage.set(struck.player.id, (victimDamage.get(struck.player.id) ?? 0) + damage)
    }
    for (const [id, damage] of victimDamage) {
      const victim = this.players.find((entry) => entry.id === id)
      if (!victim) continue
      const outcome = this.hurtPlayer(victim, damage, player.id, events)
      player.damage += damage
      if (outcome === 'dead') {
        player.kills += 1
        events.push({ kind: 'kill', killer: player.id, victim: victim.id, weapon: player.weapon })
        if (player.kills >= KILL_LIMIT) this.finish(1, player.id, events)
      }
    }
  }

  private rayHit(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    range: number,
    aimTick: number,
    owner: number,
    foe: boolean,
  ) {
    const wall = rayBoxes(ox, oy, oz, dx, dy, dz, this.layout.boxes, range)
    let bestT = Math.min(wall, range)
    let enemy: SimEnemy | null = null
    let player: SimPlayer | null = null
    let weak = false
    let blocked = false
    if (!foe) {
      for (const target of this.enemies) {
        if (target.hp <= 0 || target.spawnT > 0 || target.state === 4) continue
        const pose = this.enemyPose(target, aimTick)
        const body = raySphere(ox, oy, oz, dx, dy, dz, pose.x, pose.y + (CENTER_Y[target.kind] ?? 1), pose.z, RADIUS[target.kind] ?? 0.6)
        if (body >= bestT) continue
        const fx = -Math.sin(target.yaw)
        const fz = -Math.cos(target.yaw)
        const front = target.kind === 2 && fx * dx + fz * dz < -0.42
        let eye = false
        if (target.kind === 1 || target.kind === 3) {
          const eyeY = pose.y + (target.kind === 3 ? 2.55 : 2.24)
          const eyeT = raySphere(ox, oy, oz, dx, dy, dz, pose.x, eyeY, pose.z - 0.2, target.kind === 3 ? 0.55 : 0.34)
          if (eyeT < body && eyeT < bestT) eye = true
        }
        bestT = eye ? Math.min(body, bestT) : body
        enemy = target
        player = null
        weak = eye
        blocked = front && !eye
      }
    }
    if (this.mode === 'dm' || foe) {
      for (const target of this.players) {
        if (!target.connected || !target.alive || target.downed || target.invuln > 0) continue
        if (!foe && target.id === owner) continue
        const pose = this.poseAt(target.history, aimTick, target.pawn)
        if (Math.hypot(pose.x - target.pawn.x, pose.z - target.pawn.z) > 6) continue
        const chest = raySphere(ox, oy, oz, dx, dy, dz, pose.x, pose.y + 0.95, pose.z, 0.48)
        const head = raySphere(ox, oy, oz, dx, dy, dz, pose.x, pose.y + 1.45, pose.z, 0.32)
        const hit = Math.min(chest, head)
        if (hit >= bestT) continue
        bestT = hit
        player = target
        enemy = null
        weak = false
        blocked = false
      }
    }
    if (!enemy && !player) return null
    return { t: bestT, enemy, player, weak, blocked }
  }

  private hurtEnemy(enemy: SimEnemy, amount: number, player: SimPlayer, events: GameEvent[]) {
    if (enemy.hp <= 0 || enemy.state === 4) return
    enemy.hp -= amount
    player.damage += amount
    events.push({ kind: 'hit', shooter: player.id, target: enemy.id, enemy: true, amount: Math.round(amount) })
    if (enemy.hp > 0) return
    enemy.hp = 0
    enemy.state = 4
    enemy.deathT = 0.45
    enemy.vx = 0
    enemy.vz = 0
    player.kills += 1
    this.score += POINTS[enemy.kind] ?? 100
    events.push({ kind: 'ko', killer: player.id, enemy: enemy.kind })
  }

  private hurtPlayer(player: SimPlayer, amount: number, by: number, events: GameEvent[]): 'none' | 'hit' | 'down' | 'dead' {
    if (!player.alive || player.downed || player.invuln > 0) return 'none'
    let rest = amount
    if (player.shield > 0) {
      const absorbed = Math.min(player.shield, rest)
      player.shield -= absorbed
      rest -= absorbed
      if (rest <= 0) {
        player.invuln = Math.max(player.invuln, 0.18)
        return 'hit'
      }
    }
    player.hp = Math.max(0, player.hp - rest)
    events.push({ kind: 'hit', shooter: by, target: player.id, enemy: false, amount: Math.round(amount) })
    if (player.hp > 0) {
      player.invuln = Math.max(player.invuln, 0.64)
      return 'hit'
    }
    player.hp = 0
    if (this.mode === 'coop') {
      player.downed = true
      player.reviveT = 0
      player.invuln = 0.4
      events.push({ kind: 'down', id: player.id, by })
      return 'down'
    }
    player.alive = false
    player.deaths += 1
    player.respawnT = RESPAWN_TIME
    player.invuln = 0
    return 'dead'
  }

  private stepWaves(dt: number, events: GameEvent[]) {
    if (this.wavePhase === 'warmup') {
      this.announced = true
      this.timer -= dt
      if (this.timer <= 0) this.beginWave(events)
      return
    }
    if (this.wavePhase === 'combat') {
      if (this.queue.length > 0) {
        this.timer -= dt
        if (this.timer <= 0) {
          const kind = this.queue.shift()!
          this.spawnEnemy(kind)
          this.timer = kind === 3 ? 0.45 : 0.28
        }
      } else if (this.enemies.every((enemy) => enemy.hp <= 0 || enemy.state === 4)) {
        this.wavePhase = 'clear'
        this.timer = 1.45
        this.score += 200 * this.wave
        this.dropReward()
      }
      return
    }
    this.timer -= dt
    if (this.timer <= 0) {
      this.wavePhase = 'warmup'
      this.timer = 1.3
      this.announced = false
    }
  }

  private beginWave(events: GameEvent[]) {
    this.wave += 1
    this.crowd = this.scalePlayers()
    const plan = planWave(this.wave)
    this.bossWave = plan.boss
    const mul = 1 + 0.5 * (this.crowd - 1)
    this.queue = []
    for (const entry of plan.entries) {
      const kind = kindIndex(entry.kind)
      const count = Math.min(CAP[kind] ?? 1, Math.max(1, Math.round(entry.count * mul)))
      for (let i = 0; i < count; i++) this.queue.push(kind)
    }
    this.timer = 0.15
    this.wavePhase = 'combat'
    events.push({ kind: 'wave', wave: this.wave, boss: plan.boss })
  }

  private spawnEnemy(kind: number) {
    const alive = this.enemies.filter((enemy) => enemy.kind === kind && enemy.state !== 4 && enemy.hp > 0).length
    if (alive >= (CAP[kind] ?? 1)) return
    const spot = this.enemySpot()
    const waveScale = 1 + Math.max(0, this.wave - 1) * 0.13
    const crowd = 1 + 0.35 * (this.crowd - 1)
    const name = KIND_NAME[kind] ?? 'skitter'
    const maxHp = Math.round(BASE_HP[name] * waveScale * crowd)
    this.enemies.push({
      id: this.nextEnemy++,
      kind,
      x: spot.x,
      y: floorHeight(spot.x, spot.z, this.layout.boxes, this.layout.pits),
      z: spot.z,
      vx: 0,
      vz: 0,
      yaw: spot.yaw,
      hp: maxHp,
      maxHp,
      state: 0,
      timer: 0,
      cool: 0.45,
      spawnT: 0.48,
      deathT: 0,
      didHit: false,
      dmgScale: 1 + Math.max(0, this.wave - 1) * 0.055,
      history: [],
    })
  }

  private stepEnemies(dt: number, events: GameEvent[]) {
    const targets = this.players.filter((player) => player.connected && player.alive && !player.downed)
    for (const enemy of this.enemies) {
      if (enemy.state === 4) {
        enemy.deathT -= dt
        continue
      }
      if (enemy.spawnT > 0) {
        enemy.spawnT -= dt
        if (enemy.spawnT <= 0) enemy.state = 1
        continue
      }
      enemy.cool -= dt
      const target = nearest(enemy.x, enemy.z, targets)
      if (!target) {
        enemy.vx = 0
        enemy.vz = 0
        enemy.state = 1
        continue
      }
      const dx = target.pawn.x - enemy.x
      const dz = target.pawn.z - enemy.z
      const dist = Math.hypot(dx, dz) || 1
      enemy.yaw = yawTo(enemy.x, enemy.z, target.pawn.x, target.pawn.z)
      if (enemy.kind === 0) this.skitter(enemy, target, dist, dx / dist, dz / dist, dt, events)
      else if (enemy.kind === 1) this.caster(enemy, target, dist, dx / dist, dz / dist, events)
      else if (enemy.kind === 2) this.bulwark(enemy, target, dist, events)
      else this.boss(enemy, target, dist, dx / dist, dz / dist, events)
      enemy.x += enemy.vx * dt
      enemy.z += enemy.vz * dt
      enemy.y = floorHeight(enemy.x, enemy.z, this.layout.boxes, this.layout.pits)
    }
    const live = this.enemies.filter((enemy) => enemy.state !== 4)
    for (let i = 0; i < live.length; i++) {
      for (let j = i + 1; j < live.length; j++) separate(live[i], live[j])
    }
    for (const enemy of live) {
      const resolved = resolveCircle(enemy.x, enemy.z, (RADIUS[enemy.kind] ?? 0.6) * 0.85, this.wallsAt(enemy.x, enemy.z))
      enemy.x = resolved.x
      enemy.z = resolved.z
    }
    this.enemies = this.enemies.filter((enemy) => enemy.state !== 4 || enemy.deathT > 0)
    for (const enemy of this.enemies) {
      enemy.history.push({ tick: this.tick, x: enemy.x, y: enemy.y, z: enemy.z })
      if (enemy.history.length > 16) enemy.history.shift()
    }
  }

  private skitter(enemy: SimEnemy, target: SimPlayer, dist: number, nx: number, nz: number, dt: number, events: GameEvent[]) {
    if (enemy.state === 2) {
      enemy.vx = 0
      enemy.vz = 0
      enemy.timer -= dt
      if (enemy.timer <= 0) {
        enemy.vx = nx * 15
        enemy.vz = nz * 15
        enemy.state = 3
        enemy.timer = 0.22
        enemy.didHit = false
      }
      return
    }
    if (enemy.state === 3) {
      if (!enemy.didHit && dist < (RADIUS[0] ?? 0.8) + 0.55 && Math.abs(target.pawn.y - enemy.y) < 1.5) {
        enemy.didHit = true
        this.hurtPlayer(target, 14 * enemy.dmgScale, 0, events)
      }
      enemy.timer -= dt
      if (enemy.timer <= 0) {
        enemy.state = 1
        enemy.cool = 0.85
      }
      return
    }
    const dir = steer(enemy.x, enemy.z, target.pawn.x, target.pawn.z, RADIUS[0] ?? 0.8, this.wallsAt(enemy.x, enemy.z))
    enemy.vx = dir.x * 4.7
    enemy.vz = dir.z * 4.7
    enemy.state = 1
    if (dist < 6.2 && enemy.cool <= 0) {
      enemy.state = 2
      enemy.timer = 0.46
      enemy.vx = 0
      enemy.vz = 0
    }
  }

  private caster(enemy: SimEnemy, target: SimPlayer, dist: number, nx: number, nz: number, events: GameEvent[]) {
    const dir = steer(enemy.x, enemy.z, target.pawn.x, target.pawn.z, RADIUS[1] ?? 0.6, this.wallsAt(enemy.x, enemy.z))
    const toward = dist > 9 ? 1 : dist < 6.5 ? -1 : 0
    enemy.vx = dir.x * 3.1 * toward
    enemy.vz = dir.z * 3.1 * toward
    enemy.state = toward === 0 ? 1 : 1
    if (enemy.cool <= 0 && dist < 22) {
      enemy.cool = 1.7
      enemy.state = 3
      enemy.timer = 0.2
      const speed = 18
      this.bolts.push({
        x: enemy.x,
        y: 1.5,
        z: enemy.z,
        dx: nx,
        dy: clamp((target.pawn.y + 1.1 - 1.5) / dist, -0.35, 0.35),
        dz: nz,
        speed,
        damage: 12 * enemy.dmgScale,
        splash: 0,
        life: 1.6,
        owner: 0,
        foe: true,
      })
      events.push({ kind: 'hit', shooter: 0, target: enemy.id, enemy: true, amount: 0 })
    }
  }

  private bulwark(enemy: SimEnemy, target: SimPlayer, dist: number, events: GameEvent[]) {
    if (enemy.state === 2) {
      enemy.vx = 0
      enemy.vz = 0
      enemy.timer -= TICK_DT
      if (enemy.timer <= 0) {
        enemy.state = 3
        enemy.timer = 0.28
        if (dist < 2.6 && Math.abs(target.pawn.y - enemy.y) < 1.6) this.hurtPlayer(target, 26 * enemy.dmgScale, 0, events)
      }
      return
    }
    if (enemy.state === 3) {
      enemy.timer -= TICK_DT
      enemy.vx = 0
      enemy.vz = 0
      if (enemy.timer <= 0) {
        enemy.state = 1
        enemy.cool = 1.3
      }
      return
    }
    const dir = steer(enemy.x, enemy.z, target.pawn.x, target.pawn.z, RADIUS[2] ?? 1.2, this.wallsAt(enemy.x, enemy.z))
    enemy.vx = dir.x * 2.6
    enemy.vz = dir.z * 2.6
    if (dist < 2.3 && enemy.cool <= 0) {
      enemy.state = 2
      enemy.timer = 0.55
      enemy.vx = 0
      enemy.vz = 0
    }
  }

  private boss(enemy: SimEnemy, target: SimPlayer, dist: number, nx: number, nz: number, events: GameEvent[]) {
    const dir = steer(enemy.x, enemy.z, target.pawn.x, target.pawn.z, RADIUS[3] ?? 1.9, this.wallsAt(enemy.x, enemy.z))
    enemy.vx = dir.x * 3.2
    enemy.vz = dir.z * 3.2
    enemy.state = 1
    if (enemy.cool <= 0) {
      enemy.cool = 2.6
      enemy.state = 3
      if (dist < 3.4) this.hurtPlayer(target, 18 * enemy.dmgScale, 0, events)
      else {
        this.bolts.push({
          x: enemy.x,
          y: 2.2,
          z: enemy.z,
          dx: nx,
          dy: 0,
          dz: nz,
          speed: 16,
          damage: 16 * enemy.dmgScale,
          splash: 1.4,
          life: 2,
          owner: 0,
          foe: true,
        })
      }
    }
  }

  private stepBolts(dt: number, events: GameEvent[]) {
    for (const bolt of this.bolts) {
      const step = bolt.speed * dt
      const norm = Math.hypot(bolt.dx, bolt.dy, bolt.dz) || 1
      const dx = bolt.dx / norm
      const dy = bolt.dy / norm
      const dz = bolt.dz / norm
      const hit = this.rayHit(bolt.x, bolt.y, bolt.z, dx, dy, dz, step, this.tick, bolt.owner, bolt.foe)
      if (hit) {
        if (hit.enemy && !bolt.foe) {
          const owner = this.players.find((player) => player.id === bolt.owner)
          if (owner) this.hurtEnemy(hit.enemy, bolt.damage, owner, events)
        } else if (hit.player) {
          const owner = this.players.find((player) => player.id === bolt.owner)
          const outcome = this.hurtPlayer(hit.player, bolt.damage, bolt.owner, events)
          if (outcome === 'dead' && owner) {
            owner.kills += 1
            events.push({ kind: 'kill', killer: owner.id, victim: hit.player.id, weapon: owner.weapon })
            if (owner.kills >= KILL_LIMIT) this.finish(1, owner.id, events)
          }
        }
        if (bolt.splash > 0) this.splash(bolt.x + dx * hit.t, bolt.y + dy * hit.t, bolt.z + dz * hit.t, bolt, events)
        bolt.life = 0
        continue
      }
      const wall = rayBoxes(bolt.x, bolt.y, bolt.z, dx, dy, dz, this.layout.boxes, step)
      if (wall <= step) {
        if (bolt.splash > 0) this.splash(bolt.x + dx * wall, bolt.y + dy * wall, bolt.z + dz * wall, bolt, events)
        bolt.life = 0
        continue
      }
      bolt.x += dx * step
      bolt.y += dy * step
      bolt.z += dz * step
      bolt.life -= dt
    }
    this.bolts = this.bolts.filter((bolt) => bolt.life > 0)
  }

  private splash(x: number, y: number, z: number, bolt: SimBolt, events: GameEvent[]) {
    const owner = this.players.find((player) => player.id === bolt.owner)
    for (const enemy of this.enemies) {
      if (enemy.hp <= 0 || enemy.state === 4) continue
      const dist = Math.hypot(enemy.x - x, (CENTER_Y[enemy.kind] ?? 1) - y, enemy.z - z)
      const reach = bolt.splash + (RADIUS[enemy.kind] ?? 0.5) * 0.4
      if (dist > reach || !owner) continue
      this.hurtEnemy(enemy, bolt.damage * (1 - dist / reach), owner, events)
    }
    if (!bolt.foe && this.mode !== 'dm') return
    for (const player of this.players) {
      if (!player.connected || player.id === bolt.owner || !player.alive || player.downed) continue
      const dist = Math.hypot(player.pawn.x - x, player.pawn.y + 0.9 - y, player.pawn.z - z)
      if (dist > bolt.splash) continue
      const outcome = this.hurtPlayer(player, bolt.damage * (1 - dist / bolt.splash) * 0.75, bolt.owner, events)
      if (outcome === 'dead' && owner) {
        owner.kills += 1
        events.push({ kind: 'kill', killer: owner.id, victim: player.id, weapon: owner.weapon })
        if (owner.kills >= KILL_LIMIT) this.finish(1, owner.id, events)
      }
    }
  }

  private stepPickups(events: GameEvent[]) {
    for (const pickup of this.pickups) {
      if (pickup.taken) {
        pickup.respawn -= TICK_DT
        if (pickup.respawn <= 0) pickup.taken = false
        continue
      }
      for (const player of this.players) {
        if (!player.connected || !player.alive || player.downed) continue
        const dx = player.pawn.x - pickup.x
        const dz = player.pawn.z - pickup.z
        if (dx * dx + dz * dz > 1.35 * 1.35) continue
        this.grant(player, pickup.kind)
        pickup.taken = true
        pickup.respawn = 14
        events.push({ kind: 'pickup', id: player.id, pickup: pickup.kind })
        break
      }
    }
    if (Math.floor(this.clock) > 0 && Math.floor(this.clock) % 18 === 0 && Math.abs(this.clock - Math.floor(this.clock)) < TICK_DT) {
      const live = this.pickups.filter((pickup) => !pickup.taken).length
      if (live < 4) {
        const spot = this.farthestSpawn()
        const kinds: PickupKind[] = ['overcharge', 'haste', 'aegis']
        this.pickups.push({
          id: this.nextPickup++,
          kind: kinds[Math.floor(this.rand() * kinds.length)] ?? 'haste',
          x: spot.x,
          z: spot.z,
          respawn: 0,
          taken: false,
        })
      }
    }
  }

  private grant(player: SimPlayer, kind: PickupKind) {
    if (kind === 'health') player.hp = Math.min(100, player.hp + 32)
    else if (kind === 'ammo') {
      WEAPON_ORDER.forEach((weapon, index) => {
        player.reserve[index] = Math.min(AMMO_CAP[weapon], player.reserve[index] + AMMO_GRANT[weapon])
      })
    } else if (kind === 'overcharge') player.buffOver = 8
    else if (kind === 'haste') player.buffHaste = 8
    else player.shield = 45
  }

  private stepRevive(events: GameEvent[]) {
    if (this.mode !== 'coop') return
    const medics = this.players.filter((player) => player.connected && player.alive && !player.downed)
    for (const player of this.players) {
      if (!player.connected || !player.downed) continue
      let medic: SimPlayer | null = null
      let best = REVIVE_RANGE
      for (const ally of medics) {
        const dist = Math.hypot(ally.pawn.x - player.pawn.x, ally.pawn.z - player.pawn.z)
        if (dist < best) {
          best = dist
          medic = ally
        }
      }
      if (!medic) {
        player.reviveT = Math.max(0, player.reviveT - TICK_DT)
        continue
      }
      player.reviveT += TICK_DT
      if (player.reviveT < REVIVE_TIME) continue
      player.downed = false
      player.hp = 45
      player.invuln = 0.8
      player.reviveT = 0
      medic.revives += 1
      events.push({ kind: 'revive', id: player.id, by: medic.id })
    }
  }

  private maybeEnd(events?: GameEvent[]) {
    if (this.phase !== 'play' || this.ended || this.mode !== 'coop') return
    const connected = this.players.filter((player) => player.connected)
    if (connected.length === 0) return
    if (connected.some((player) => player.alive && !player.downed)) return
    this.finish(3, 0, events)
  }

  private finish(reason: number, winner: number, events?: GameEvent[]) {
    if (this.ended) return
    this.ended = true
    this.phase = 'end'
    this.reason = reason
    this.winner = winner
    events?.push({ kind: 'end', reason, winner })
  }

  private leader() {
    const ranked = this.players.filter((player) => player.connected).sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)
    if (ranked.length < 2) return ranked[0]?.id ?? 0
    if (ranked[0].kills === ranked[1].kills) return 0
    return ranked[0].id
  }

  private respawn(player: SimPlayer) {
    const spot = this.farthestSpawn()
    player.pawn = makePawn(spot.x, spot.z, spot.yaw)
    player.hp = 100
    player.shield = 0
    player.alive = true
    player.downed = false
    player.invuln = SPAWN_INVULN
    player.history = []
    player.mag = WEAPON_ORDER.map((weapon) => WEAPONS[weapon].magSize)
  }

  private beginReload(player: SimPlayer) {
    if (player.reloadT > 0) return
    const weapon = WEAPONS[WEAPON_ORDER[player.weapon] ?? 'rivet']
    if (player.reserve[player.weapon] <= 0) return
    if (player.mag[player.weapon] >= weapon.magSize) return
    player.reloadT = weapon.reload
  }

  private finishReload(player: SimPlayer) {
    const weapon = WEAPONS[WEAPON_ORDER[player.weapon] ?? 'rivet']
    const need = weapon.magSize - player.mag[player.weapon]
    const take = Math.min(need, player.reserve[player.weapon])
    player.mag[player.weapon] += take
    player.reserve[player.weapon] -= take
    player.reloadT = 0
  }

  private dropReward() {
    const spot = this.farthestSpawn()
    this.pickups.push({ id: this.nextPickup++, kind: 'health', x: spot.x, z: spot.z, respawn: 0, taken: false })
    this.pickups.push({ id: this.nextPickup++, kind: 'ammo', x: spot.x + 1.2, z: spot.z, respawn: 0, taken: false })
  }

  private scalePlayers() {
    const count = this.players.filter((player) => player.connected).length
    return clamp(count, 1, 4)
  }

  private clampPawn(pawn: Pawn) {
    const inner = this.layout.inner
    pawn.x = clamp(pawn.x, inner.minX + 0.4, inner.maxX - 0.4)
    pawn.z = clamp(pawn.z, inner.minZ + 0.4, inner.maxZ - 0.4)
  }

  private spreadSpawns(count: number): Spawn[] {
    const spots = this.layout.spawns
    if (count <= 1) return [spots[0]]
    const used: Spawn[] = []
    const pool = [...spots]
    used.push(pool.shift()!)
    while (used.length < count && pool.length > 0) {
      let best = 0
      let bestD = -1
      for (let i = 0; i < pool.length; i++) {
        let near = Infinity
        for (const have of used) near = Math.min(near, (pool[i].x - have.x) ** 2 + (pool[i].z - have.z) ** 2)
        if (near > bestD) {
          bestD = near
          best = i
        }
      }
      used.push(pool.splice(best, 1)[0])
    }
    return used
  }

  private farthestSpawn(): Spawn {
    let best = this.layout.spawns[0]
    let bestD = -1
    for (const spot of this.layout.spawns) {
      let near = Infinity
      for (const player of this.players) {
        if (!player.connected || !player.alive) continue
        near = Math.min(near, (spot.x - player.pawn.x) ** 2 + (spot.z - player.pawn.z) ** 2)
      }
      if (near > bestD) {
        bestD = near
        best = spot
      }
    }
    return best
  }

  private enemySpot(): Spawn {
    let best = this.layout.spawns[0]
    let bestD = -1
    for (const spot of this.layout.spawns) {
      let near = Infinity
      for (const player of this.players) {
        if (!player.connected || !player.alive || player.downed) continue
        near = Math.min(near, (spot.x - player.pawn.x) ** 2 + (spot.z - player.pawn.z) ** 2)
      }
      if (near < 36) continue
      if (near > bestD) {
        bestD = near
        best = spot
      }
    }
    if (bestD < 0) return this.farthestSpawn()
    return best
  }

  private wallsAt(x: number, z: number) {
    return blockers(this.layout.boxes, floorHeight(x, z, this.layout.boxes, this.layout.pits))
  }

  private enemyPose(enemy: SimEnemy, tick: number) {
    let x = enemy.x
    let y = enemy.y
    let z = enemy.z
    for (const pose of enemy.history) {
      if (pose.tick <= tick) {
        x = pose.x
        y = pose.y
        z = pose.z
      }
    }
    return { x, y, z }
  }

  private poseAt(history: { tick: number; x: number; y: number; z: number }[], tick: number, fallback: Pawn) {
    let best = history[history.length - 1]
    for (const pose of history) {
      if (pose.tick <= tick) best = pose
    }
    if (!best) return fallback
    return best
  }

  private rand() {
    this.rngState = (Math.imul(this.rngState, 1664525) + 1013904223) >>> 0
    return this.rngState / 4294967296
  }
}

function flagsOf(player: SimPlayer, host: boolean) {
  let flags = 0
  if (player.downed) flags |= PlayerFlags.down
  if (!player.alive) flags |= PlayerFlags.dead
  if (player.invuln > 0) flags |= PlayerFlags.invuln
  if (host) flags |= PlayerFlags.host
  return flags
}

function nearest(x: number, z: number, players: SimPlayer[]) {
  let best: SimPlayer | null = null
  let bestD = Infinity
  for (const player of players) {
    const dist = (player.pawn.x - x) ** 2 + (player.pawn.z - z) ** 2
    if (dist < bestD) {
      bestD = dist
      best = player
    }
  }
  return best
}

function steer(x: number, z: number, tx: number, tz: number, radius: number, boxes: AABB[]) {
  let dx = tx - x
  let dz = tz - z
  const len = Math.hypot(dx, dz) || 1
  dx /= len
  dz /= len
  if (!circleBlocked(x + dx * 1.25, z + dz * 1.25, radius, boxes)) return { x: dx, z: dz }
  if (!circleBlocked(x - dz * 1.25, z + dx * 1.25, radius, boxes)) return { x: -dz, z: dx }
  return { x: dz, z: -dx }
}

function separate(a: SimEnemy, b: SimEnemy) {
  let dx = b.x - a.x
  let dz = b.z - a.z
  const dist = Math.hypot(dx, dz) || 0.0001
  const need = (RADIUS[a.kind] ?? 0.6) + (RADIUS[b.kind] ?? 0.6)
  if (dist >= need * 0.85) return
  const push = ((need * 0.85 - dist) / dist) * 0.5
  dx *= push
  dz *= push
  a.x -= dx
  a.z -= dz
  b.x += dx
  b.z += dz
}

function pelletDir(dx: number, dy: number, dz: number, index: number, spread: number, tick: number) {
  if (index === 0 || spread <= 0) return { x: dx, y: dy, z: dz }
  const yaw = Math.cos(index * 2.4 + tick * 0.17) * spread
  const pitch = Math.sin(index * 1.7 + tick * 0.11) * spread
  const rx = -dz
  const rz = dx
  const horiz = Math.hypot(rx, rz) || 1
  const sx = rx / horiz
  const sz = rz / horiz
  const ox = dx + sx * yaw + 0 * pitch
  const oy = dy + pitch
  const oz = dz + sz * yaw
  const len = Math.hypot(ox, oy, oz) || 1
  return { x: ox / len, y: oy / len, z: oz / len }
}

function hashCode(text: string) {
  let hash = 2166136261
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619)
  return hash >>> 0
}
