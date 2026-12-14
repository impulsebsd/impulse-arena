import { writeFileSync } from 'node:fs'
import { buildWorld } from '../src/game/world'
import type { MapId } from '../src/game/types'

const ids: MapId[] = ['crucible', 'flue', 'yard']
const maps = Object.fromEntries(ids.map((id) => {
  const world = buildWorld(id)
  return [id, {
    boxes: world.boxes,
    pits: world.pits,
    spawns: world.spawns,
    pickups: world.pickups,
    inner: world.inner,
  }]
}))

const body = `import type { AABB, MapId, PickupKind } from '../src/game/types'
import type { Pit } from '../src/game/collision'
import { yawTo } from '../src/game/util'

export interface Spawn {
  x: number
  z: number
  yaw: number
}

export interface Layout {
  id: MapId
  boxes: AABB[]
  pits: Pit[]
  spawns: Spawn[]
  pickups: { kind: PickupKind; x: number; z: number }[]
  inner: AABB
}

interface RawLayout {
  boxes: AABB[]
  pits: Pit[]
  spawns: { x: number; z: number }[]
  pickups: { kind: PickupKind; x: number; z: number }[]
  inner: AABB
}

const RAW = ${JSON.stringify(maps)} as Record<MapId, RawLayout>

/**
 * Collision copied from buildWorld in src/game/world.ts.
 * The server and the predicted client both move against this.
 * A browser check compares it with the rendered world and logs if they drift.
 */
export function layoutOf(id: MapId): Layout {
  const raw = RAW[id]
  return {
    id,
    boxes: raw.boxes,
    pits: raw.pits,
    spawns: raw.spawns.map((spot) => ({ x: spot.x, z: spot.z, yaw: yawTo(spot.x, spot.z, 0, 0) })),
    pickups: raw.pickups,
    inner: raw.inner,
  }
}

export function sameBoxes(a: AABB[], b: AABB[]): boolean {
  if (a.length !== b.length) return false
  const key = (box: AABB) =>
    [box.minX, box.minY, box.minZ, box.maxX, box.maxY, box.maxZ].map((n) => n.toFixed(3)).join(',')
  const left = a.map(key).sort()
  const right = b.map(key).sort()
  return left.every((value, index) => value === right[index])
}

const MAPS: MapId[] = ['crucible', 'flue', 'yard']

export function mapIndex(id: MapId): number {
  const index = MAPS.indexOf(id)
  return index < 0 ? 0 : index
}

export function mapFromIndex(index: number): MapId {
  return MAPS[index] ?? 'crucible'
}
`

writeFileSync('/agent/repos/impulse-arena/shared/maps.ts', body)
const crucible = maps.crucible
console.log('boxes', ids.map((id) => `${id}:${maps[id].boxes.length}`).join(' '))
console.log('pits', ids.map((id) => `${id}:${maps[id].pits.length}`).join(' '))
console.log('crucible spawn0', crucible.spawns[0], 'inner', crucible.inner)
