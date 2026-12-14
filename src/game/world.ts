import * as THREE from 'three'
import type { AABB, MapId, PickupKind } from './types'
import { HEX, yawTo } from './util'
import { brickMaterial, darkMetalMaterial, floorMaterial, grateMaterial, metalMaterial } from './textures'

export interface SpawnPoint {
  x: number
  z: number
}

export interface World {
  group: THREE.Group
  boxes: AABB[]
  pits: { minX: number; maxX: number; minZ: number; maxZ: number; y: number }[]
  spawns: SpawnPoint[]
  player: { x: number; z: number; yaw: number }
  pickups: { kind: PickupKind; x: number; z: number }[]
  orbit: number
  orbitHeight: number
  fog: number
  inner: AABB
  forges: THREE.MeshStandardMaterial[]
}

const geos = new Map<string, THREE.BufferGeometry>()
const mats = new Map<string, THREE.Material>()

function boxGeo(w: number, h: number, d: number) {
  const key = `b${w}x${h}x${d}`
  let geo = geos.get(key)
  if (!geo) {
    geo = new THREE.BoxGeometry(w, h, d)
    geos.set(key, geo)
  }
  return geo
}

function standard(key: string, color: number, roughness: number, metalness: number, emissive = 0x000000, emissiveIntensity = 0) {
  let material = mats.get(key) as THREE.MeshStandardMaterial | undefined
  if (!material) {
    material = new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive, emissiveIntensity })
    mats.set(key, material)
  }
  return material
}

function wallMat() {
  const cached = mats.get('wall') as THREE.MeshStandardMaterial | undefined
  if (cached) return cached
  const material = brickMaterial()
  mats.set('wall', material)
  return material
}

function ironMat() {
  const cached = mats.get('iron') as THREE.MeshStandardMaterial | undefined
  if (cached) return cached
  const material = darkMetalMaterial()
  mats.set('iron', material)
  return material
}

function coverMat() {
  const cached = mats.get('cover') as THREE.MeshStandardMaterial | undefined
  if (cached) return cached
  const material = metalMaterial()
  mats.set('cover', material)
  return material
}

export function buildWorld(id: MapId): World {
  const group = new THREE.Group()
  const boxes: AABB[] = []
  const pits: World['pits'] = []
  const forges: THREE.MeshStandardMaterial[] = []
  const walls = wallMat()
  const trim = standard('trim', HEX.bone, 0.4, 0.28, HEX.bone, 0.22)
  const iron = ironMat()
  const slag = walls
  const nickel = coverMat()

  const add = (x: number, y: number, z: number, w: number, h: number, d: number, material: THREE.Material, collide = true) => {
    const mesh = new THREE.Mesh(boxGeo(w, h, d), material)
    mesh.position.set(x, y, z)
    mesh.castShadow = true
    mesh.receiveShadow = true
    group.add(mesh)
    if (collide) {
      boxes.push({
        minX: x - w / 2,
        maxX: x + w / 2,
        minY: y - h / 2,
        maxY: y + h / 2,
        minZ: z - d / 2,
        maxZ: z + d / 2,
      })
    }
  }

  const perimeter = (halfX: number, halfZ: number, height: number) => {
    const t = 1.15
    const y = height / 2
    const lenX = halfX * 2 + t
    const lenZ = halfZ * 2 + t
    add(0, y, -halfZ - t / 2, lenX, height, t, walls)
    add(0, y, halfZ + t / 2, lenX, height, t, walls)
    add(-halfX - t / 2, y, 0, t, height, lenZ, walls)
    add(halfX + t / 2, y, 0, t, height, lenZ, walls)
    const ty = height + 0.07
    add(0, ty, -halfZ - t / 2, lenX, 0.14, t, trim, false)
    add(0, ty, halfZ + t / 2, lenX, 0.14, t, trim, false)
    add(-halfX - t / 2, ty, 0, t, 0.14, lenZ, trim, false)
    add(halfX + t / 2, ty, 0, t, 0.14, lenZ, trim, false)
    const floor = new THREE.Mesh(
      boxGeo((halfX + t) * 2, 0.5, (halfZ + t) * 2),
      floorMaterial((halfX + t) / 4.2, (halfZ + t) / 4.2),
    )
    floor.position.y = -0.25
    floor.receiveShadow = true
    group.add(floor)
    furnish(group, halfX, halfZ, height)
  }

  const forgeMat = standard('forge', HEX.carmine, 0.45, 0.08, HEX.carmine, 0.65)
  forges.push(forgeMat)

  const forge = (x: number, z: number, radius = 1.35) => {
    const lip = new THREE.Mesh(new THREE.CylinderGeometry(radius + 0.18, radius + 0.28, 0.22, 20), iron)
    lip.position.set(x, 0.1, z)
    lip.castShadow = true
    lip.receiveShadow = true
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.82, radius * 0.9, 0.06, 24), forgeMat)
    mesh.position.set(x, 0.16, z)
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius + 0.05, 0.035, 8, 28), trim)
    ring.rotation.x = Math.PI / 2
    ring.position.set(x, 0.2, z)
    group.add(lip, mesh, ring)
    const light = new THREE.PointLight(0xff5a40, 22, 14, 2)
    light.position.set(x, 1.35, z)
    group.add(light)
  }

  const lamp = (x: number, y: number, z: number, color: number, intensity: number) => {
    const light = new THREE.PointLight(color, intensity, 16, 2)
    light.position.set(x, y, z)
    group.add(light)
  }
  const arch = (x: number, z: number) => {
    add(x - 2.2, 1.35, z, 0.7, 2.7, 0.7, walls)
    add(x + 2.2, 0.85, z, 0.55, 1.7, 0.55, slag)
    add(x, 2.55, z, 4.6, 0.32, 0.5, nickel)
  }
  const deckTop = 3.42
  const deck = (x: number, z: number, gap: 'n' | 's' | 'e' | 'w', bridge?: 'e' | 'w') => {
    add(x, deckTop - 0.12, z, 6.4, 0.24, 5.6, nickel)
    const rail = (rx: number, rz: number, sx: number, sy: number, sz: number) => add(rx, deckTop + 0.42, rz, sx, 0.84, sz, slag)
    if (gap !== 'n') rail(x, z - 2.6, 6.2, 0.84, 0.16)
    else {
      rail(x - 2.2, z - 2.6, 1.8, 0.84, 0.16)
      rail(x + 2.2, z - 2.6, 1.8, 0.84, 0.16)
    }
    if (gap !== 's') rail(x, z + 2.6, 6.2, 0.84, 0.16)
    else {
      rail(x - 2.2, z + 2.6, 1.8, 0.84, 0.16)
      rail(x + 2.2, z + 2.6, 1.8, 0.84, 0.16)
    }
    const side = (which: 'e' | 'w', cx: number) => {
      if (gap === which) return
      if (bridge === which) {
        rail(cx, z - 1.9, 0.16, 0.84, 1.4)
        rail(cx, z + 1.9, 0.16, 0.84, 1.4)
        return
      }
      rail(cx, z, 0.16, 0.84, 5.2)
    }
    side('w', x - 3.1)
    side('e', x + 3.1)
  }
  const furnace = (x: number, z: number) => {
    add(x, 2.5, z, 7.2, 5, 5.4, walls)
    add(x, 5.8, z - 0.6, 1.1, 2.4, 1.1, slag)
    add(x + 1.6, 5.4, z + 0.8, 0.8, 1.6, 0.8, slag)
    const mouth = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 1.7, 0.2),
      new THREE.MeshStandardMaterial({ color: 0xff6a3c, emissive: 0xff4a1a, emissiveIntensity: 1.4, roughness: 0.3 }),
    )
    mouth.position.set(x, 1.7, z + 2.8)
    group.add(mouth)
    lamp(x, 2.2, z + 3.2, 0xff6a3c, 22)
  }
  const gate = (x: number, z: number) => {
    add(x, 3.3, z - 2.4, 1.2, 6.6, 1.2, slag)
    add(x, 3.1, z + 2.4, 1.1, 6.2, 1.1, slag)
    add(x, 6.1, z - 0.4, 1.5, 0.7, 4.2, nickel)
    add(x + 1.4, 1.1, z + 2.8, 1.6, 0.7, 1.2, slag)
  }
  const chimneys = (x: number, z: number) => {
    const heights = [6.4, 8.2, 5.2, 7.1]
    const spots: [number, number][] = [[0, 0], [1.5, 0.8], [-1.2, 1.1], [0.4, -1.3]]
    heights.forEach((h, i) => {
      const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.5, h, 8), slag)
      stack.position.set(x + spots[i][0], h / 2, z + spots[i][1])
      stack.castShadow = true
      group.add(stack)
      boxes.push({ minX: x + spots[i][0] - 0.5, maxX: x + spots[i][0] + 0.5, minY: 0, maxY: h, minZ: z + spots[i][1] - 0.5, maxZ: z + spots[i][1] + 0.5 })
    })
  }
  const trench = (x: number, z: number, len: number) => {
    const floorY = -1.7
    pits.push({ minX: x - 2.4, maxX: x + 2.4, minZ: z - len / 2, maxZ: z + len / 2, y: floorY })
    const slab = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.16, len), iron)
    slab.position.set(x, floorY - 0.08, z)
    slab.receiveShadow = true
    group.add(slab)
    add(x - 2.7, -0.55, z, 0.4, 2.3, len, walls)
    add(x + 2.7, -0.55, z, 0.4, 2.3, len, walls)
    const steps = 8
    const rise = -floorY / steps
    const tread = 0.95
    for (let i = 0; i < steps; i++) {
      const top = floorY + rise * (i + 1)
      const sz = z - len / 2 + tread * (steps - i)
      add(x, (floorY + top) / 2, sz, 2.2, top - floorY, tread, nickel)
    }
    lamp(x, -0.4, z, 0xff6a3c, 8)
  }

  const stair = (x: number, z: number, yaw: number, count: number, width: number, rise = 0.38, tread = 0.9) => {
    const fx = Math.sin(yaw)
    const fz = Math.cos(yaw)
    for (let i = 0; i < count; i++) {
      const h = rise * (i + 1)
      const alongX = Math.abs(fx) > Math.abs(fz)
      add(x + fx * tread * i, h / 2, z + fz * tread * i, alongX ? tread : width, h, alongX ? width : tread, nickel)
    }
  }

  if (id === 'crucible') {
    const half = 27
    perimeter(half, half, 4.2)
    const corner = 8
    const c = 21
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) add(sx * c, 2.1, sz * c, corner, 4.2, corner, slag)
    }
    add(0, 2.1, 0, 3.2, 4.2, 3.2, walls)
    add(-5.2, 1.6, -10, 3.4, 3.2, 7, walls)
    add(5.2, 1.6, -10, 3.4, 3.2, 7, walls)
    stair(-10, -20.7, 0, 14, 2.4, 3.42 / 14, 1.05)
    stair(10, -20.7, 0, 14, 2.4, 3.42 / 14, 1.05)
    deck(-10, -4, 'n', 'e')
    deck(10, -4, 'n', 'w')
    add(0, deckTop - 0.12, -4, 14, 0.24, 2.2, nickel)
    add(0, deckTop + 0.42, -5, 13.4, 0.84, 0.14, slag)
    add(0, deckTop + 0.42, -3, 13.4, 0.84, 0.14, slag)
    add(0, 1.55, -4, 0.5, 3.1, 0.5, slag)
    furnace(0, -20)
    gate(18, 8)
    chimneys(-18, 12)
    trench(0, 12, 14)
    add(-7, 0.45, 8, 4.8, 0.9, 0.4, walls)
    add(8, 1.7, 16, 0.45, 3.4, 2.4, slag)
    add(-16, 0.7, 8, 1.5, 1.4, 1.5, nickel)
    add(-16, 1.75, 8, 0.8, 0.7, 0.8, nickel)
    placeProp(-10, 0.45, 8, 2.2, 0.9, 2.2, 'crate', boxes, group)
    placeProp(10, 0.5, 9, 2.4, 1, 1.8, 'slag', boxes, group)
    placeProp(-4, 0.42, 14, 2.6, 0.84, 1.6, 'crate', boxes, group)
    placeProp(5, 0.48, -16, 2.2, 0.96, 2.4, 'slag', boxes, group)
    placeProp(14, 1.2, 2, 1.5, 2.4, 1.5, 'kiln', boxes, group)
    placeProp(-15, 1.2, -3, 1.5, 2.4, 1.5, 'kiln', boxes, group)
    placeProp(2, 1.15, 18, 1.6, 2.3, 1.4, 'kiln', boxes, group)
    rockCluster(group, boxes, -18, 12, 1.6)
    rockCluster(group, boxes, 18, -14, 1.8)
    rockCluster(group, boxes, 0, 16, 1.3)
    rockCluster(group, boxes, -16, -16, 1.5)
    seal(group, 0, 6, 2.4)
    add(0, 1.04, 4, 12, 0.18, 2.2, nickel)
    add(-4.5, 0.52, 4, 0.4, 1.04, 0.4, walls)
    add(4.5, 0.52, 4, 0.4, 1.04, 0.4, walls)
    add(18, 0.42, 0, 0.4, 0.84, 12, walls)
    add(21, 0.42, 0, 0.4, 0.84, 12, walls)
    lamp(19.5, 0.7, 0, 0xff2e24, 14)
    for (let x = -21; x <= 21; x += 7) {
      for (let z = -21; z <= 21; z += 7) {
        if (Math.abs(x) < 4) continue
        if (Math.abs(x) > 16 && Math.abs(z) > 16) continue
        const n = Math.abs(x * 3 + z)
        if (n % 14 < 3) arch(x, z)
        else if (n % 2 === 0) add(x, 1.15, z, 3.4, 2.3, 0.85, walls)
        else add(x, 0.75, z, 2.4, 1.5, 2.6, nickel)
      }
    }
    forge(-18, 4)
    forge(18, -6)
    forge(0, -20, 1.6)
    const player = { x: 0, z: 22, yaw: yawTo(0, 22, 0, 0) }
    pad(group, trim, player.x, player.z)
    return {
      group,
      boxes,
      pits,
      player,
      spawns: [
        { x: 0, z: -22 },
        { x: -22, z: 0 },
        { x: 22, z: 0 },
        { x: -16, z: -16 },
        { x: 16, z: -16 },
        { x: -16, z: 14 },
        { x: 16, z: 14 },
        { x: 0, z: 10 },
        { x: -8, z: -4 },
        { x: 8, z: 4 },
        { x: 20, z: -20 },
        { x: -20, z: 18 },
      ],
      pickups: [
        { kind: 'health', x: -6, z: 16 },
        { kind: 'ammo', x: 6, z: 16 },
      ],
      orbit: 22,
      orbitHeight: 16,
      fog: 0.02,
      inner: { minX: -26, maxX: 26, minY: 0, maxY: 5, minZ: -26, maxZ: 26 },
      forges,
    }
  }

  if (id === 'flue') {
    const halfX = 40
    const halfZ = 15
    perimeter(halfX, halfZ, 4.6)
    for (const x of [-30, -18, -6, 6, 18, 30]) {
      add(x, 2.3, 11.2, 1.2, 4.6, 1.2, iron)
      add(x, 2.3, -11.2, 1.2, 4.6, 1.2, iron)
    }
    add(-4.2, 1.7, 0, 2.4, 3.4, 7, iron)
    add(4.2, 1.7, 0, 2.4, 3.4, 7, iron)
    stair(-22, 6, 0, 3, 4)
    stair(16, -8, Math.PI, 3, 3.2)
    placeProp(-12, 0.45, 2, 2.2, 0.9, 1.6, 'crate', boxes, group)
    placeProp(12, 0.5, -2.2, 2.4, 1, 1.4, 'slag', boxes, group)
    placeProp(24, 1.15, 3, 1.5, 2.3, 1.4, 'kiln', boxes, group)
    placeProp(-26, 1.15, -3, 1.5, 2.3, 1.4, 'kiln', boxes, group)
    rockCluster(group, boxes, -8, 8, 1.4)
    rockCluster(group, boxes, 10, -7, 1.5)
    rockCluster(group, boxes, 28, 6, 1.3)
    seal(group, 0, 0, 2.1)
    stair(-25.2, -1, Math.PI / 2, 14, 2.2, 3.42 / 14, 1.05)
    deck(-8, -1, 'w')
    furnace(16, 0)
    gate(-28, 8)
    add(0, 1.04, 0, 2.4, 0.18, 8, nickel)
    for (let x = -30; x <= 30; x += 10) {
      arch(x, x % 20 === 0 ? 7 : -7)
      if (Math.abs(x) > 4) add(x, 0.55, 0, 2.2, 1.1, 0.5, nickel)
    }
    add(-24, 0.4, 8, 10, 0.8, 0.4, walls)
    add(-24, 0.4, 11, 10, 0.8, 0.4, walls)
    lamp(-24, 0.7, 9.5, 0xff2e24, 12)
    lamp(24, 2.2, 0, 0xd6f25c, 8)
    add(0, 5.2, 0, 80, 0.28, 30, standard('ceiling', 0x241c1a, 0.9, 0.05), false)
    forge(34, 0, 1.6)
    forge(-34, 0, 1.6)
    const player = { x: -32, z: 0, yaw: yawTo(-32, 0, 0, 0) }
    pad(group, trim, player.x, player.z)
    return {
      group,
      boxes,
      pits,
      player,
      spawns: [
        { x: 32, z: 0 },
        { x: 32, z: 8 },
        { x: 32, z: -8 },
        { x: 14, z: -10 },
        { x: 14, z: 10 },
        { x: -6, z: 10 },
        { x: -6, z: -10 },
        { x: 22, z: 0 },
        { x: 0, z: 8 },
        { x: -18, z: -8 },
        { x: -18, z: 8 },
      ],
      pickups: [
        { kind: 'health', x: -24, z: 6 },
        { kind: 'ammo', x: -24, z: -6 },
      ],
      orbit: 28,
      orbitHeight: 10,
      fog: 0.02,
      inner: { minX: -39, maxX: 39, minY: 0, maxY: 4.4, minZ: -14, maxZ: 14 },
      forges,
    }
  }

  const half = 32
  perimeter(half, half, 3.6)
  const props: [number, number, number, number, number][] = [
    [-12, 0.5, -8, 2.6, 1.8],
    [11, 0.42, 8, 3, 2.6],
    [-3, 0.52, 16, 3.6, 1.4],
    [20, 1.15, -14, 1.8, 1.8],
    [-22, 0.4, 10, 2.4, 2.8],
    [4, 0.75, -12, 1.6, 3.4],
    [-10, 0.45, -22, 4.2, 1.4],
    [22, 1.05, 16, 2.1, 2.1],
    [-24, 0.6, -12, 1.6, 1.6],
    [8, 1.2, 4, 1.5, 1.5],
    [-16, 1.15, 18, 1.6, 1.5],
    [0, 0.5, -6, 2.2, 1.4],
  ]
  props.forEach((prop, index) => {
    const [x, y, z, w, d] = prop
    const h = y * 2
    const kind = h > 1.6 ? 'kiln' : index % 2 === 0 ? 'crate' : 'slag'
    placeProp(x, y, z, w, h, d, kind, boxes, group)
  })
  stair(6, 18, Math.PI, 4, 3.6)
  stair(-18, -4, Math.PI / 2, 3, 2.8)
  add(-6, 1.5, 6, 8, 3, 1.3, walls)
  add(14, 1.5, -4, 1.3, 3, 9, walls)
  rockCluster(group, boxes, 24, -22, 1.7)
  rockCluster(group, boxes, -26, 20, 1.6)
  rockCluster(group, boxes, 6, -24, 1.4)
  rockCluster(group, boxes, -8, 24, 1.3)
  seal(group, -4, -2, 2.2)
  stair(8, -13.7, 0, 14, 2.2, 3.42 / 14, 1.05)
  deck(8, 3, 'n')
  furnace(-16, 10)
  chimneys(16, -16)
  add(8, 1.04, -4, 8, 0.18, 2.2, nickel)
  add(0, 0.42, -20, 16, 0.8, 0.4, walls)
  add(0, 0.42, -23, 16, 0.8, 0.4, walls)
  lamp(0, 0.7, -21.5, 0xff2e24, 14)
  for (let x = -22; x <= 22; x += 11) {
    for (let z = -18; z <= 18; z += 12) {
      if (Math.abs(x) < 6 && Math.abs(z) < 6) continue
      if ((x + z) % 22 === 0) arch(x, z)
      else add(x, 0.6, z, 2.2, 1.2, 0.5, nickel)
    }
  }
  forge(0, 0, 1.7)
  const player = { x: -24, z: -24, yaw: yawTo(-24, -24, 0, 0) }
  pad(group, trim, player.x, player.z)
  return {
    group,
    boxes,
    pits,
    player,
    spawns: [
      { x: 0, z: 26 },
      { x: 0, z: -26 },
      { x: 26, z: 0 },
      { x: -26, z: 4 },
      { x: 22, z: 22 },
      { x: -22, z: 22 },
      { x: 22, z: -22 },
      { x: -16, z: -16 },
      { x: 10, z: 12 },
      { x: -10, z: 8 },
      { x: 16, z: -8 },
    ],
    pickups: [
      { kind: 'health', x: 8, z: -22 },
      { kind: 'ammo', x: -14, z: 20 },
    ],
    orbit: 26,
    orbitHeight: 14,
    fog: 0.02,
    inner: { minX: -31, maxX: 31, minY: 0, maxY: 4.2, minZ: -31, maxZ: 31 },
    forges,
  }
}

function placeProp(
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  kind: 'kiln' | 'crate' | 'slag',
  boxes: AABB[],
  group: THREE.Group,
) {
  boxes.push({
    minX: x - w / 2,
    maxX: x + w / 2,
    minY: y - h / 2,
    maxY: y + h / 2,
    minZ: z - d / 2,
    maxZ: z + d / 2,
  })
  const root = new THREE.Group()
  root.position.set(x, y - h / 2, z)
  if (kind === 'kiln') buildKiln(root, w, h, d)
  else if (kind === 'crate') buildCrate(root, w, h, d)
  else buildSlag(root, w, h, d)
  group.add(root)
}

function buildKiln(root: THREE.Group, w: number, h: number, d: number) {
  const body = new THREE.Mesh(new THREE.BoxGeometry(w * 0.92, h * 0.78, d * 0.9), brickMaterial())
  body.position.y = h * 0.42
  body.castShadow = true
  body.receiveShadow = true
  const mouth = new THREE.Mesh(
    new THREE.BoxGeometry(w * 0.42, h * 0.28, 0.08),
    new THREE.MeshStandardMaterial({ color: 0xff6a3c, emissive: 0xe23b32, emissiveIntensity: 0.55, roughness: 0.4 }),
  )
  mouth.position.set(0, h * 0.36, -d * 0.46)
  const lip = new THREE.Mesh(new THREE.BoxGeometry(w * 0.55, h * 0.08, 0.1), new THREE.MeshStandardMaterial({ color: 0xc8beb4, roughness: 0.4, metalness: 0.4 }))
  lip.position.set(0, h * 0.52, -d * 0.46)
  const chimney = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.08, w * 0.12, Math.max(0.25, h * 0.28), 6), brickMaterial())
  chimney.position.set(w * 0.18, h * 0.9, 0)
  root.add(body, mouth, lip, chimney)
}

function buildCrate(root: THREE.Group, w: number, h: number, d: number) {
  const iron = new THREE.MeshStandardMaterial({ color: 0x8a7568, roughness: 0.45, metalness: 0.55 })
  const band = new THREE.MeshStandardMaterial({ color: 0xd7cbb8, roughness: 0.35, metalness: 0.45 })
  const box = new THREE.Mesh(new THREE.BoxGeometry(w * 0.86, h * 0.72, d * 0.86), iron)
  box.position.y = h * 0.4
  box.castShadow = true
  box.receiveShadow = true
  const strap = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, h * 0.08, d * 0.9), band)
  strap.position.y = h * 0.55
  root.add(box, strap)
  const rivet = new THREE.SphereGeometry(Math.min(w, d) * 0.06, 6, 5)
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const dot = new THREE.Mesh(rivet, band)
      dot.position.set(sx * w * 0.32, h * 0.55, sz * d * 0.32)
      root.add(dot)
    }
  }
}

function buildSlag(root: THREE.Group, w: number, h: number, d: number) {
  const tones = [0x4a342c, 0x3a2822, 0x5c4036, 0x2e201c]
  const lumps: [number, number, number, number][] = [
    [0, 0.35, 0, 0.42],
    [-0.28, 0.22, 0.12, 0.28],
    [0.22, 0.2, -0.16, 0.3],
    [0.05, 0.48, 0.18, 0.18],
  ]
  lumps.forEach((lump, index) => {
    const [lx, ly, lz, s] = lump
    const rock = new THREE.Mesh(
      new THREE.DodecahedronGeometry(Math.min(w, d) * s, 0),
      new THREE.MeshStandardMaterial({ color: tones[index % tones.length], roughness: 0.9, metalness: 0.05 }),
    )
    rock.position.set(lx * w, ly * h, lz * d)
    rock.rotation.set(index, index * 0.7, 0.4)
    rock.castShadow = true
    root.add(rock)
  })
  const ember = new THREE.Mesh(
    new THREE.SphereGeometry(0.08, 8, 6),
    new THREE.MeshStandardMaterial({ color: 0xff6a3c, emissive: 0xe23b32, emissiveIntensity: 0.4, roughness: 0.4 }),
  )
  ember.position.set(0, h * 0.55, 0)
  root.add(ember)
}

function furnish(group: THREE.Group, halfX: number, halfZ: number, height: number) {
  const pipeMat = ironMat()
  const grate = grateMaterial()
  const span = Math.max(4, halfX * 1.5)
  for (const z of [-halfZ + 0.45, halfZ - 0.45]) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, span, 8), pipeMat)
    pipe.rotation.z = Math.PI / 2
    pipe.position.set(0, height - 0.55, z)
    pipe.castShadow = true
    group.add(pipe)
  }
  const chainMat = metalMaterial()
  for (const x of [-halfX * 0.55, halfX * 0.4]) {
    const chain = new THREE.Group()
    for (let i = 0; i < 5; i++) {
      const link = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.02, 6, 10), chainMat)
      link.position.y = -i * 0.16
      link.rotation.y = i % 2 === 0 ? 0 : Math.PI / 2
      chain.add(link)
    }
    chain.position.set(x, height - 0.2, -halfZ + 0.7)
    group.add(chain)
  }
  const vent = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.55, 0.08), grate)
  vent.position.set(halfX - 0.2, height * 0.55, 0)
  group.add(vent)
  const vent2 = vent.clone()
  vent2.position.set(-halfX + 0.2, height * 0.55, 0)
  group.add(vent2)
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 0.22, 8), metalMaterial())
  bowl.position.set(-halfX + 0.7, 0.2, halfZ * 0.3)
  const coals = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 8, 6),
    new THREE.MeshStandardMaterial({ color: 0xff6a3c, emissive: 0xe23b32, emissiveIntensity: 0.5, roughness: 0.45 }),
  )
  coals.scale.y = 0.45
  coals.position.set(-halfX + 0.7, 0.28, halfZ * 0.3)
  group.add(bowl, coals)
}

function seal(group: THREE.Group, x: number, z: number, radius: number) {
  const bone = standard('seal', HEX.bone, 0.42, 0.2, HEX.bone, 0.08)
  const ring = new THREE.Mesh(new THREE.RingGeometry(radius * 0.72, radius, 8), bone)
  ring.rotation.x = -Math.PI / 2
  ring.position.set(x, 0.03, z)
  const spoke = new THREE.Mesh(new THREE.BoxGeometry(radius * 1.7, 0.02, 0.06), bone)
  spoke.position.set(x, 0.035, z)
  const spoke2 = spoke.clone()
  spoke2.rotation.y = Math.PI / 4
  const spoke3 = spoke.clone()
  spoke3.rotation.y = Math.PI / 2
  const spoke4 = spoke.clone()
  spoke4.rotation.y = Math.PI / 4 + Math.PI / 2
  group.add(ring, spoke, spoke2, spoke3, spoke4)
}

function rockCluster(group: THREE.Group, boxes: AABB[], x: number, z: number, scale: number) {
  const mat = standard('outcrop', 0x3a2822, 0.94, 0.04)
  const geo = geos.get('rock') ?? new THREE.DodecahedronGeometry(1, 0)
  geos.set('rock', geo)
  const count = 5
  const mesh = new THREE.InstancedMesh(geo, mat, count)
  mesh.castShadow = false
  mesh.receiveShadow = true
  const dummy = new THREE.Object3D()
  const offsets: [number, number, number][] = [
    [0, 0.55, 0],
    [-0.7, 0.32, 0.25],
    [0.62, 0.28, -0.3],
    [0.15, 0.85, 0.2],
    [-0.2, 0.4, -0.55],
  ]
  offsets.forEach((offset, index) => {
    dummy.position.set(x + offset[0] * scale, offset[1] * scale, z + offset[2] * scale)
    dummy.scale.setScalar(scale * (0.35 + (index % 3) * 0.12))
    dummy.rotation.set(index * 0.6, index * 0.4, 0.2)
    dummy.updateMatrix()
    mesh.setMatrixAt(index, dummy.matrix)
  })
  group.add(mesh)
  boxes.push({
    minX: x - scale * 0.7,
    maxX: x + scale * 0.7,
    minY: 0,
    maxY: scale * 0.9,
    minZ: z - scale * 0.7,
    maxZ: z + scale * 0.7,
  })
}

function pad(group: THREE.Group, material: THREE.Material, x: number, z: number) {
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.028, 6, 28), material)
  ring.rotation.x = Math.PI / 2
  ring.position.set(x, 0.045, z)
  group.add(ring)
}

export function tickForges(forges: THREE.MeshStandardMaterial[], time: number) {
  const pulse = 0.55 + Math.sin(time * 2.1) * 0.12
  for (const material of forges) material.emissiveIntensity = pulse
}
