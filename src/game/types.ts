export type MapId = 'crucible' | 'flue' | 'yard'
export type WeaponId = 'rivet' | 'cinder' | 'lance'
export type EnemyKind = 'skitter' | 'caster' | 'bulwark' | 'boss' | 'dummy'
export type PickupKind = 'health' | 'ammo' | 'overcharge' | 'haste' | 'aegis'
export type QualityName = 'auto' | 'low' | 'medium' | 'high'
export type ResolvedQuality = 'low' | 'medium' | 'high'
export type Mode = 'title' | 'playing' | 'paused' | 'gameover'

export interface AABB {
  minX: number
  minY: number
  minZ: number
  maxX: number
  maxY: number
  maxZ: number
}

export interface Settings {
  sensitivity: number
  invertY: boolean
  quality: QualityName
  volume: number
  music: number
  autoFire: boolean
  autoFireTouched: boolean
  map: MapId
  tutorialDone: boolean
}

export interface ScoreRow {
  score: number
  wave: number
  combo: number
  map: MapId
  at: number
}

export interface Snapshot {
  mode: Mode
  map: MapId
  wave: number
  phase: string
  hp: number
  shield: number
  enemies: number
  score: number
  combo: number
  frame: number
  tutorial: boolean
  quality: ResolvedQuality
  ammo: number
  reserve: number
  weapon: WeaponId
  x: number
  y: number
  z: number
  yaw: number
  ready: boolean
}

export interface Command {
  moveX?: number
  moveZ?: number
  fire?: boolean
  yawRate?: number
  seconds?: number
}

export interface ArenaApi {
  snapshot: () => Snapshot
  command: (partial: Command) => void
  pose: (kind: 'wave' | 'boss') => void
  lookAtNearest: () => void
  net?: {
    code: () => string
    phase: () => string
    players: () => number
    enemies: () => number
    score: () => number
    aim: (yaw: number, pitch: number) => void
    foes?: () => { x: number; y: number; z: number }[]
    self?: () => number
    bodies?: () => { id: number; x: number; y: number; z: number; yaw: number; hp: number }[]
    pin?: (id: number, clip: string | null, time?: number) => boolean
    connected?: () => boolean
    drop?: () => boolean
    hold?: (on: boolean) => void
  }
  bare?: (on: boolean) => void
  zoom?: (fov: number) => void
  layouts?: () => Record<string, unknown>
}

export interface MapInfo {
  id: MapId
  name: string
  blurb: string
}

export const MAP_LIST: MapInfo[] = [
  { id: 'crucible', name: 'Crucible', blurb: 'Closed kiln' },
  { id: 'flue', name: 'Flue', blurb: 'Columned hall' },
  { id: 'yard', name: 'Cooling Yard', blurb: 'Open slag' },
]

export function mapName(id: MapId): string {
  return MAP_LIST.find((m) => m.id === id)?.name ?? id
}
