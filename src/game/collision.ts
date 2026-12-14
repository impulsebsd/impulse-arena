import type { AABB } from './types'
import { clamp } from './util'

export function moveBody(
  x: number,
  y: number,
  z: number,
  vx: number,
  vy: number,
  vz: number,
  radius: number,
  height: number,
  boxes: AABB[],
  dt: number,
  pits: Pit[] = [],
): { x: number; y: number; z: number; vy: number; grounded: boolean } {
  let nx = x + vx * dt
  let ny = y + vy * dt
  let nz = z + vz * dt
  let grounded = false
  const step = 0.46

  for (let iter = 0; iter < 4; iter++) {
    let touched = false
    for (const b of boxes) {
      const minX = b.minX - radius
      const maxX = b.maxX + radius
      const minZ = b.minZ - radius
      const maxZ = b.maxZ + radius
      if (nx <= minX || nx >= maxX || nz <= minZ || nz >= maxZ) continue
      if (ny + height <= b.minY || ny >= b.maxY) continue

      if (vy <= 0.02 && b.maxY - ny <= step && b.maxY >= ny && ny < b.maxY) {
        ny = b.maxY
        vy = 0
        grounded = true
        continue
      }

      const left = nx - minX
      const right = maxX - nx
      const back = nz - minZ
      const front = maxZ - nz
      const ceiling = ny + height - b.minY
      const floor = b.maxY - ny
      let min = left
      let axis: 'l' | 'r' | 'b' | 'f' | 'c' | 'u' = 'l'
      if (right < min) {
        min = right
        axis = 'r'
      }
      if (back < min) {
        min = back
        axis = 'b'
      }
      if (front < min) {
        min = front
        axis = 'f'
      }
      if (ceiling < min) {
        min = ceiling
        axis = 'c'
      }
      if (floor < min) {
        min = floor
        axis = 'u'
      }

      if (axis === 'l') nx = minX
      else if (axis === 'r') nx = maxX
      else if (axis === 'b') nz = minZ
      else if (axis === 'f') nz = maxZ
      else if (axis === 'c') {
        ny = b.minY - height
        if (vy > 0) vy = 0
      } else {
        ny = b.maxY
        if (vy < 0) vy = 0
        grounded = true
      }
      touched = true
    }
    if (!touched) break
  }

  const ground = groundLevel(nx, nz, pits)
  if (ny <= ground) {
    ny = ground
    if (vy < 0) vy = 0
    grounded = true
  }
  return { x: nx, y: ny, z: nz, vy, grounded }
}

export function resolveCircle(x: number, z: number, radius: number, boxes: AABB[]): { x: number; z: number } {
  let nx = x
  let nz = z
  for (let n = 0; n < 3; n++) {
    for (const b of boxes) {
      const cx = clamp(nx, b.minX, b.maxX)
      const cz = clamp(nz, b.minZ, b.maxZ)
      let dx = nx - cx
      let dz = nz - cz
      const d2 = dx * dx + dz * dz
      if (d2 >= radius * radius) continue
      if (d2 < 1e-6) {
        const left = nx - b.minX
        const right = b.maxX - nx
        const back = nz - b.minZ
        const front = b.maxZ - nz
        const m = Math.min(left, right, back, front)
        if (m === left) nx = b.minX - radius
        else if (m === right) nx = b.maxX + radius
        else if (m === back) nz = b.minZ - radius
        else nz = b.maxZ + radius
      } else {
        const d = Math.sqrt(d2)
        const push = (radius - d) / d
        nx += dx * push
        nz += dz * push
      }
    }
  }
  return { x: nx, z: nz }
}

export interface Pit {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
  y: number
}

export function groundLevel(x: number, z: number, pits: Pit[]): number {
  for (const pit of pits) {
    if (x > pit.minX && x < pit.maxX && z > pit.minZ && z < pit.maxZ) return pit.y
  }
  return 0
}

export function floorHeight(x: number, z: number, boxes: AABB[], pits: Pit[] = []): number {
  let y = groundLevel(x, z, pits)
  for (const box of boxes) {
    if (x < box.minX || x > box.maxX || z < box.minZ || z > box.maxZ) continue
    const thick = box.maxY - box.minY
    if (box.maxY > y && box.maxY <= 4.8 && (box.minY <= 0.08 || thick < 0.7)) y = box.maxY
  }
  return y
}

export function blockers(boxes: AABB[], floorY: number): AABB[] {
  return boxes.filter((box) => box.maxY > floorY + 0.5 && box.minY < floorY + 1.5)
}

export function circleBlocked(x: number, z: number, radius: number, boxes: AABB[]): boolean {
  for (const b of boxes) {
    const cx = clamp(x, b.minX, b.maxX)
    const cz = clamp(z, b.minZ, b.maxZ)
    const dx = x - cx
    const dz = z - cz
    if (dx * dx + dz * dz < radius * radius) return true
  }
  return false
}

export function rayAABB(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  box: AABB,
  maxT: number,
): number {
  let tmin = 0
  let tmax = maxT
  const o = [ox, oy, oz]
  const d = [dx, dy, dz]
  const mn = [box.minX, box.minY, box.minZ]
  const mx = [box.maxX, box.maxY, box.maxZ]
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-8) {
      if (o[i] < mn[i] || o[i] > mx[i]) return Infinity
      continue
    }
    let t1 = (mn[i] - o[i]) / d[i]
    let t2 = (mx[i] - o[i]) / d[i]
    if (t1 > t2) {
      const s = t1
      t1 = t2
      t2 = s
    }
    if (t1 > tmin) tmin = t1
    if (t2 < tmax) tmax = t2
    if (tmin > tmax) return Infinity
  }
  if (tmin < 0) return tmax >= 0 ? 0 : Infinity
  return tmin
}

export function rayBoxes(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  boxes: AABB[],
  maxT: number,
): number {
  let best = Infinity
  for (const box of boxes) {
    const t = rayAABB(ox, oy, oz, dx, dy, dz, box, maxT)
    if (t < best) best = t
  }
  return best
}

export function raySphere(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
): number {
  const lx = cx - ox
  const ly = cy - oy
  const lz = cz - oz
  const tca = lx * dx + ly * dy + lz * dz
  const d2 = lx * lx + ly * ly + lz * lz - tca * tca
  const r2 = radius * radius
  if (d2 > r2) return Infinity
  const thc = Math.sqrt(r2 - d2)
  const t0 = tca - thc
  if (t0 >= 0) return t0
  const t1 = tca + thc
  return t1 >= 0 ? t1 : Infinity
}

export function distPointSeg(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const abx = bx - ax
  const abz = bz - az
  const ab2 = abx * abx + abz * abz || 1
  const t = clamp(((px - ax) * abx + (pz - az) * abz) / ab2, 0, 1)
  const dx = px - (ax + abx * t)
  const dz = pz - (az + abz * t)
  return Math.hypot(dx, dz)
}
