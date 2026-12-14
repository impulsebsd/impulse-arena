import type { AABB, MapId, PickupKind } from '../src/game/types'
import { yawTo } from '../src/game/util'

export interface Spawn {
  x: number
  z: number
  yaw: number
}

export interface Layout {
  id: MapId
  boxes: AABB[]
  spawns: Spawn[]
  pickups: { kind: PickupKind; x: number; z: number }[]
  inner: AABB
}

function box(x: number, y: number, z: number, w: number, h: number, d: number): AABB {
  return {
    minX: x - w / 2,
    maxX: x + w / 2,
    minY: y - h / 2,
    maxY: y + h / 2,
    minZ: z - d / 2,
    maxZ: z + d / 2,
  }
}

function perimeter(halfX: number, halfZ: number, height: number): AABB[] {
  const t = 1.15
  const y = height / 2
  const lenX = halfX * 2 + t
  const lenZ = halfZ * 2 + t
  return [
    box(0, y, -halfZ - t / 2, lenX, height, t),
    box(0, y, halfZ + t / 2, lenX, height, t),
    box(-halfX - t / 2, y, 0, t, height, lenZ),
    box(halfX + t / 2, y, 0, t, height, lenZ),
  ]
}

function face(x: number, z: number): Spawn {
  return { x, z, yaw: yawTo(x, z, 0, 0) }
}

/**
 * Collision volumes for the arenas in src/game/world.ts.
 * The server and the predicted client both move against this.
 * A browser check compares it with the rendered world and logs if they drift.
 */
export function layoutOf(id: MapId): Layout {
  if (id === 'crucible') {
    const boxes = [
      ...perimeter(14.5, 14.5, 3.7),
      box(-11.15, 1.85, -11.15, 6.5, 3.7, 6.5),
      box(-11.15, 1.85, 11.15, 6.5, 3.7, 6.5),
      box(11.15, 1.85, -11.15, 6.5, 3.7, 6.5),
      box(11.15, 1.85, 11.15, 6.5, 3.7, 6.5),
      box(0, 1.65, 0, 2.5, 3.3, 2.5),
      box(-5.5, 0.42, -5.2, 1.9, 0.84, 1.9),
      box(-5.5, 0.42, 5.2, 1.9, 0.84, 1.9),
      box(5.5, 0.42, -5.2, 1.9, 0.84, 1.9),
      box(5.5, 0.42, 5.2, 1.9, 0.84, 1.9),
      box(7.4, 1.15, -1.1, 1.35, 2.3, 1.35),
      box(-7.3, 1.15, 1.5, 1.35, 2.3, 1.35),
    ]
    return {
      id,
      boxes,
      spawns: [
        face(0, -11.1),
        face(-11.1, 0),
        face(11.1, 0),
        face(-6.4, -6.4),
        face(6.4, -6.4),
        face(-6.4, 6.2),
        face(6.4, 6.2),
      ],
      pickups: [
        { kind: 'health', x: -3.4, z: 2.2 },
        { kind: 'ammo', x: 3.4, z: 2.2 },
      ],
      inner: { minX: -13.6, maxX: 13.6, minY: 0, maxY: 4, minZ: -13.6, maxZ: 13.6 },
    }
  }

  if (id === 'flue') {
    const boxes = [...perimeter(21, 8.2, 4.4)]
    for (const x of [-14, -6, 2, 10]) {
      boxes.push(box(x, 2.2, 5.25, 1.15, 4.4, 1.15))
      boxes.push(box(x, 2.2, -5.25, 1.15, 4.4, 1.15))
    }
    boxes.push(box(-2, 0.4, 0, 1.7, 0.8, 1.7))
    boxes.push(box(8.2, 0.45, 1.1, 2.1, 0.9, 1.25))
    boxes.push(box(-9.2, 0.4, -1.1, 1.5, 0.8, 2.3))
    return {
      id,
      boxes,
      spawns: [
        face(16.2, 0),
        face(16.2, 4.2),
        face(16.2, -4.2),
        face(6.5, -6.3),
        face(6.5, 6.3),
        face(-1, 6.3),
        face(-1, -6.3),
        face(12.5, 0),
      ],
      pickups: [
        { kind: 'health', x: -13.5, z: 3.1 },
        { kind: 'ammo', x: -13.5, z: -3.1 },
      ],
      inner: { minX: -20, maxX: 20, minY: 0, maxY: 4.2, minZ: -7.2, maxZ: 7.2 },
    }
  }

  const props: [number, number, number, number, number][] = [
    [-6, 0.5, -4, 2.4, 1.6],
    [5.5, 0.42, 4.2, 2.8, 2.4],
    [-1.5, 0.52, 8, 3.4, 1.3],
    [11, 1.15, -7, 1.7, 1.7],
    [-11, 0.4, 5, 2.2, 2.6],
    [2.2, 0.75, -5.5, 1.5, 3.2],
    [-5, 0.45, -11, 4, 1.2],
    [12, 1.05, 9, 2, 2],
    [-13, 0.6, -6, 1.4, 1.4],
    [0.2, 0.67, -3.5, 0.55, 2.4],
    [0.2, 0.67, 3.6, 0.55, 2.4],
  ]
  const boxes = [...perimeter(17.5, 17.5, 3.2)]
  for (const [x, y, z, w, d] of props) boxes.push(box(x, y, z, w, y * 2, d))
  return {
    id: 'yard',
    boxes,
    spawns: [
      face(0, 14),
      face(0, -14.2),
      face(14, 0),
      face(-14, 2),
      face(12, 12.2),
      face(-12, 12),
      face(12.2, -12),
      face(-8, -8),
    ],
    pickups: [
      { kind: 'health', x: 4.2, z: -12.2 },
      { kind: 'ammo', x: -8.2, z: 11.4 },
    ],
    inner: { minX: -16.4, maxX: 16.4, minY: 0, maxY: 4, minZ: -16.4, maxZ: 16.4 },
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
