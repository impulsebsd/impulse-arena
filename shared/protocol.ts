import type { MapId, PickupKind } from '../src/game/types'
import { mapFromIndex, mapIndex } from './maps'
import { WEAPON_ORDER, type WeaponId, weaponIndex } from './weapons'

export type MatchMode = 'coop' | 'dm'
export type Phase = 'lobby' | 'play' | 'end'

export interface InputFrame {
  seq: number
  aimTick: number
  moveX: number
  moveZ: number
  yaw: number
  pitch: number
  jump: boolean
  dash: boolean
  fire: boolean
  reload: boolean
  weapon: number
  aimX: number
  aimY: number
  aimZ: number
}

export interface Welcome {
  selfId: number
  color: number
  mode: MatchMode
  map: MapId
  hostId: number
  phase: Phase
  code: string
}

export interface RosterEntry {
  id: number
  color: number
  host: boolean
  name: string
}

export interface PlayerSnap {
  id: number
  color: number
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
  hp: number
  weapon: number
  kills: number
  deaths: number
  damage: number
  revives: number
  flags: number
  revive: number
}

export interface EnemySnap {
  id: number
  kind: number
  state: number
  x: number
  y: number
  z: number
  yaw: number
  hp: number
  maxHp: number
}

export interface PickupSnap {
  id: number
  kind: PickupKind
  x: number
  z: number
}

export interface WorldSnap {
  tick: number
  phase: Phase
  mode: MatchMode
  map: MapId
  wave: number
  clock: number
  score: number
  players: PlayerSnap[]
  enemies: EnemySnap[]
  pickups: PickupSnap[]
  reason: number
  winner: number
}

export interface YouSnap {
  tick: number
  ack: number
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  hp: number
  shield: number
  mag: number
  reserve: number
  weapon: number
  kills: number
  deaths: number
  damage: number
  revives: number
  flags: number
  revive: number
}

export type GameEvent =
  | { kind: 'hit'; shooter: number; target: number; enemy: boolean; amount: number }
  | { kind: 'down'; id: number; by: number }
  | { kind: 'kill'; killer: number; victim: number; weapon: number }
  | { kind: 'ko'; killer: number; enemy: number }
  | { kind: 'revive'; id: number; by: number }
  | { kind: 'wave'; wave: number; boss: boolean }
  | { kind: 'end'; reason: number; winner: number }
  | { kind: 'pickup'; id: number; pickup: PickupKind }

export type ServerMsg =
  | ({ type: 'welcome' } & Welcome)
  | ({ type: 'you' } & YouSnap)
  | ({ type: 'world' } & WorldSnap)
  | { type: 'roster'; players: RosterEntry[] }
  | { type: 'event'; event: GameEvent }
  | { type: 'reject'; reason: string }

const FLAG_DOWN = 1
const FLAG_DEAD = 2
const FLAG_INVULN = 4
const FLAG_HOST = 8

export const PlayerFlags = { down: FLAG_DOWN, dead: FLAG_DEAD, invuln: FLAG_INVULN, host: FLAG_HOST }

const PICKUPS: PickupKind[] = ['health', 'ammo', 'overcharge', 'haste', 'aegis']

class Writer {
  private buf = new Uint8Array(512)
  private n = 0

  private grow(extra: number) {
    if (this.n + extra <= this.buf.length) return
    const next = new Uint8Array(Math.max(this.buf.length * 2, this.n + extra))
    next.set(this.buf)
    this.buf = next
  }

  u8(value: number) {
    this.grow(1)
    this.buf[this.n++] = value & 255
  }

  u16(value: number) {
    this.grow(2)
    this.buf[this.n++] = value & 255
    this.buf[this.n++] = (value >> 8) & 255
  }

  i16(value: number) {
    this.u16(value < 0 ? value + 65536 : value)
  }

  u32(value: number) {
    this.u16(value & 65535)
    this.u16((value >>> 16) & 65535)
  }

  str(value: string) {
    const text = value.slice(0, 16)
    this.u8(text.length)
    for (let i = 0; i < text.length; i++) this.u8(text.charCodeAt(i) & 127)
  }

  bytes(): Uint8Array {
    return this.buf.slice(0, this.n)
  }
}

class Reader {
  private view: DataView
  private n = 0

  constructor(data: ArrayBuffer | ArrayBufferView) {
    const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }

  left() {
    return this.view.byteLength - this.n
  }

  u8() {
    const value = this.view.getUint8(this.n)
    this.n += 1
    return value
  }

  u16() {
    const value = this.view.getUint16(this.n, true)
    this.n += 2
    return value
  }

  i16() {
    const value = this.view.getInt16(this.n, true)
    this.n += 2
    return value
  }

  u32() {
    const value = this.view.getUint32(this.n, true)
    this.n += 4
    return value
  }

  str() {
    const len = this.u8()
    let out = ''
    for (let i = 0; i < len; i++) out += String.fromCharCode(this.u8())
    return out
  }
}

const qcm = (meters: number) => Math.max(-32767, Math.min(32767, Math.round(meters * 100)))
const ucm = (q: number) => q / 100
const qvel = (mps: number) => Math.max(-32767, Math.min(32767, Math.round(mps * 100)))

export function quantYaw(yaw: number): number {
  const turn = Math.PI * 2
  const wrapped = ((yaw % turn) + turn) % turn
  return Math.round((wrapped / turn) * 65535) & 65535
}

export function dequantYaw(q: number): number {
  return (q / 65535) * Math.PI * 2
}

const qpitch = (pitch: number) => Math.max(-32000, Math.min(32000, Math.round(pitch * 1000)))
const upitch = (q: number) => q / 1000

const qaim = (v: number) => Math.max(-32767, Math.min(32767, Math.round(v * 32767)))
const uaim = (q: number) => q / 32767

function modeByte(mode: MatchMode) {
  return mode === 'dm' ? 1 : 0
}

function phaseByte(phase: Phase) {
  if (phase === 'play') return 1
  if (phase === 'end') return 2
  return 0
}

function phaseFrom(byte: number): Phase {
  if (byte === 1) return 'play'
  if (byte === 2) return 'end'
  return 'lobby'
}

export function encodeInput(input: InputFrame): Uint8Array {
  const w = new Writer()
  w.u8(1)
  w.u16(input.seq)
  w.u16(input.aimTick)
  w.u8(Math.max(-127, Math.min(127, Math.round(input.moveX * 127))) & 255)
  w.u8(Math.max(-127, Math.min(127, Math.round(input.moveZ * 127))) & 255)
  w.u16(quantYaw(input.yaw))
  w.i16(qpitch(input.pitch))
  let buttons = 0
  if (input.jump) buttons |= 1
  if (input.dash) buttons |= 2
  if (input.fire) buttons |= 4
  if (input.reload) buttons |= 8
  buttons |= (input.weapon & 3) << 4
  w.u8(buttons)
  w.i16(qaim(input.aimX))
  w.i16(qaim(input.aimY))
  w.i16(qaim(input.aimZ))
  return w.bytes()
}

export function decodeInput(data: ArrayBuffer | ArrayBufferView): InputFrame | null {
  const r = new Reader(data)
  if (r.left() < 18 || r.u8() !== 1) return null
  const seq = r.u16()
  const aimTick = r.u16()
  const moveXRaw = r.u8()
  const moveZRaw = r.u8()
  const moveX = (moveXRaw > 127 ? moveXRaw - 256 : moveXRaw) / 127
  const moveZ = (moveZRaw > 127 ? moveZRaw - 256 : moveZRaw) / 127
  const yaw = dequantYaw(r.u16())
  const pitch = upitch(r.i16())
  const buttons = r.u8()
  return {
    seq,
    aimTick,
    moveX,
    moveZ,
    yaw,
    pitch,
    jump: (buttons & 1) !== 0,
    dash: (buttons & 2) !== 0,
    fire: (buttons & 4) !== 0,
    reload: (buttons & 8) !== 0,
    weapon: (buttons >> 4) & 3,
    aimX: uaim(r.i16()),
    aimY: uaim(r.i16()),
    aimZ: uaim(r.i16()),
  }
}

export function encodeStart(): Uint8Array {
  const w = new Writer()
  w.u8(2)
  return w.bytes()
}

export function encodeRename(name: string): Uint8Array {
  const w = new Writer()
  w.u8(3)
  w.str(name)
  return w.bytes()
}

export function encodeWelcome(msg: Welcome): Uint8Array {
  const w = new Writer()
  w.u8(1)
  w.u8(1)
  w.u8(msg.selfId)
  w.u8(msg.color)
  w.u8(modeByte(msg.mode))
  w.u8(mapIndex(msg.map))
  w.u8(msg.hostId)
  w.u8(phaseByte(msg.phase))
  w.str(msg.code)
  return w.bytes()
}

export function encodeYou(msg: YouSnap): Uint8Array {
  const w = new Writer()
  w.u8(2)
  w.u32(msg.tick)
  w.u16(msg.ack)
  w.i16(qcm(msg.x))
  w.i16(qcm(msg.y))
  w.i16(qcm(msg.z))
  w.i16(qvel(msg.vx))
  w.i16(qvel(msg.vy))
  w.i16(qvel(msg.vz))
  w.u16(Math.max(0, Math.round(msg.hp)))
  w.u8(Math.max(0, Math.min(255, Math.round(msg.shield))))
  w.u8(msg.mag)
  w.u16(msg.reserve)
  w.u8(msg.weapon)
  w.u16(msg.kills)
  w.u16(msg.deaths)
  w.u32(msg.damage)
  w.u16(msg.revives)
  w.u8(msg.flags)
  w.u8(Math.max(0, Math.min(255, Math.round(msg.revive * 255))))
  return w.bytes()
}

export function encodeWorld(msg: WorldSnap): Uint8Array {
  const w = new Writer()
  w.u8(3)
  w.u32(msg.tick)
  w.u8(phaseByte(msg.phase))
  w.u8(modeByte(msg.mode))
  w.u8(mapIndex(msg.map))
  w.u16(msg.wave)
  w.u16(Math.max(0, Math.min(65535, msg.clock)))
  w.u32(Math.max(0, msg.score))
  w.u8(msg.reason)
  w.u8(msg.winner)
  w.u8(msg.players.length)
  for (const player of msg.players) {
    w.u8(player.id)
    w.u8(player.color)
    w.i16(qcm(player.x))
    w.i16(qcm(player.y))
    w.i16(qcm(player.z))
    w.u16(quantYaw(player.yaw))
    w.i16(qpitch(player.pitch))
    w.u16(Math.max(0, Math.round(player.hp)))
    w.u8(player.weapon)
    w.u16(player.kills)
    w.u16(player.deaths)
    w.u32(player.damage)
    w.u16(player.revives)
    w.u8(player.flags)
    w.u8(Math.max(0, Math.min(255, Math.round(player.revive * 255))))
  }
  w.u8(msg.enemies.length)
  for (const enemy of msg.enemies) {
    w.u8(enemy.id)
    w.u8(enemy.kind)
    w.u8(enemy.state)
    w.i16(qcm(enemy.x))
    w.i16(qcm(enemy.y))
    w.i16(qcm(enemy.z))
    w.u16(quantYaw(enemy.yaw))
    w.u16(Math.max(0, Math.round(enemy.hp)))
    w.u16(Math.max(1, Math.round(enemy.maxHp)))
  }
  w.u8(msg.pickups.length)
  for (const pickup of msg.pickups) {
    w.u8(pickup.id)
    w.u8(PICKUPS.indexOf(pickup.kind) & 255)
    w.i16(qcm(pickup.x))
    w.i16(qcm(pickup.z))
  }
  return w.bytes()
}

export function encodeRoster(players: RosterEntry[]): Uint8Array {
  const w = new Writer()
  w.u8(5)
  w.u8(players.length)
  for (const player of players) {
    w.u8(player.id)
    w.u8(player.color)
    w.u8(player.host ? 1 : 0)
    w.str(player.name)
  }
  return w.bytes()
}

export function encodeEvent(event: GameEvent): Uint8Array {
  const w = new Writer()
  w.u8(4)
  if (event.kind === 'hit') {
    w.u8(1)
    w.u8(event.shooter)
    w.u8(event.enemy ? 1 : 0)
    w.u8(event.target)
    w.u16(Math.round(event.amount))
  } else if (event.kind === 'down') {
    w.u8(2)
    w.u8(event.id)
    w.u8(event.by)
  } else if (event.kind === 'kill') {
    w.u8(3)
    w.u8(event.killer)
    w.u8(event.victim)
    w.u8(event.weapon)
  } else if (event.kind === 'ko') {
    w.u8(4)
    w.u8(event.killer)
    w.u8(event.enemy)
  } else if (event.kind === 'revive') {
    w.u8(5)
    w.u8(event.id)
    w.u8(event.by)
  } else if (event.kind === 'wave') {
    w.u8(6)
    w.u16(event.wave)
    w.u8(event.boss ? 1 : 0)
  } else if (event.kind === 'end') {
    w.u8(7)
    w.u8(event.reason)
    w.u8(event.winner)
  } else {
    w.u8(8)
    w.u8(event.id)
    w.u8(PICKUPS.indexOf(event.pickup) & 255)
  }
  return w.bytes()
}

export function encodeReject(reason: string): Uint8Array {
  const w = new Writer()
  w.u8(6)
  w.str(reason)
  return w.bytes()
}

export function decodeServer(data: ArrayBuffer | ArrayBufferView): ServerMsg | null {
  const r = new Reader(data)
  if (r.left() < 1) return null
  const type = r.u8()
  if (type === 1) {
    if (r.u8() !== 1) return null
    return {
      type: 'welcome',
      selfId: r.u8(),
      color: r.u8(),
      mode: r.u8() === 1 ? 'dm' : 'coop',
      map: mapFromIndex(r.u8()),
      hostId: r.u8(),
      phase: phaseFrom(r.u8()),
      code: r.str(),
    }
  }
  if (type === 2) {
    return {
      type: 'you',
      tick: r.u32(),
      ack: r.u16(),
      x: ucm(r.i16()),
      y: ucm(r.i16()),
      z: ucm(r.i16()),
      vx: ucm(r.i16()),
      vy: ucm(r.i16()),
      vz: ucm(r.i16()),
      hp: r.u16(),
      shield: r.u8(),
      mag: r.u8(),
      reserve: r.u16(),
      weapon: r.u8(),
      kills: r.u16(),
      deaths: r.u16(),
      damage: r.u32(),
      revives: r.u16(),
      flags: r.u8(),
      revive: r.u8() / 255,
    }
  }
  if (type === 3) {
    const msg: WorldSnap = {
      tick: r.u32(),
      phase: phaseFrom(r.u8()),
      mode: r.u8() === 1 ? 'dm' : 'coop',
      map: mapFromIndex(r.u8()),
      wave: r.u16(),
      clock: r.u16(),
      score: r.u32(),
      reason: r.u8(),
      winner: r.u8(),
      players: [],
      enemies: [],
      pickups: [],
    }
    const players = r.u8()
    for (let i = 0; i < players; i++) {
      msg.players.push({
        id: r.u8(),
        color: r.u8(),
        x: ucm(r.i16()),
        y: ucm(r.i16()),
        z: ucm(r.i16()),
        yaw: dequantYaw(r.u16()),
        pitch: upitch(r.i16()),
        hp: r.u16(),
        weapon: r.u8(),
        kills: r.u16(),
        deaths: r.u16(),
        damage: r.u32(),
        revives: r.u16(),
        flags: r.u8(),
        revive: r.u8() / 255,
      })
    }
    const enemies = r.u8()
    for (let i = 0; i < enemies; i++) {
      msg.enemies.push({
        id: r.u8(),
        kind: r.u8(),
        state: r.u8(),
        x: ucm(r.i16()),
        y: ucm(r.i16()),
        z: ucm(r.i16()),
        yaw: dequantYaw(r.u16()),
        hp: r.u16(),
        maxHp: r.u16(),
      })
    }
    const pickups = r.u8()
    for (let i = 0; i < pickups; i++) {
      const id = r.u8()
      const kind = PICKUPS[r.u8()] ?? 'health'
      msg.pickups.push({ id, kind, x: ucm(r.i16()), z: ucm(r.i16()) })
    }
    return { type: 'world', ...msg }
  }
  if (type === 5) {
    const count = r.u8()
    const players: RosterEntry[] = []
    for (let i = 0; i < count; i++) {
      players.push({ id: r.u8(), color: r.u8(), host: r.u8() === 1, name: r.str() })
    }
    return { type: 'roster', players }
  }
  if (type === 4) {
    const kind = r.u8()
    if (kind === 1) {
      return { type: 'event', event: { kind: 'hit', shooter: r.u8(), enemy: r.u8() === 1, target: r.u8(), amount: r.u16() } }
    }
    if (kind === 2) return { type: 'event', event: { kind: 'down', id: r.u8(), by: r.u8() } }
    if (kind === 3) return { type: 'event', event: { kind: 'kill', killer: r.u8(), victim: r.u8(), weapon: r.u8() } }
    if (kind === 4) return { type: 'event', event: { kind: 'ko', killer: r.u8(), enemy: r.u8() } }
    if (kind === 5) return { type: 'event', event: { kind: 'revive', id: r.u8(), by: r.u8() } }
    if (kind === 6) return { type: 'event', event: { kind: 'wave', wave: r.u16(), boss: r.u8() === 1 } }
    if (kind === 7) return { type: 'event', event: { kind: 'end', reason: r.u8(), winner: r.u8() } }
    return { type: 'event', event: { kind: 'pickup', id: r.u8(), pickup: PICKUPS[r.u8()] ?? 'health' } }
  }
  if (type === 6) return { type: 'reject', reason: r.str() }
  return null
}

export function weaponIdOf(index: number): WeaponId {
  return WEAPON_ORDER[index] ?? 'rivet'
}

export function weaponByte(id: WeaponId): number {
  return weaponIndex(id)
}

export function cleanName(raw: string): string {
  const text = raw.replace(/[^\w .'-]/g, '').trim().slice(0, 16)
  return text.length > 0 ? text : 'Runner'
}
