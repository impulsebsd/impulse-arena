import * as THREE from 'three'
import type { AABB, MapId, PickupKind } from './types'
import { HEX, yawTo } from './util'
import { brickMaterial, darkMetalMaterial, floorMaterial, grateMaterial, metalMaterial, skyMaterial } from './textures'

export interface SpawnPoint {
  x: number
  z: number
}

export interface World {
  group: THREE.Group
  boxes: AABB[]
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

  if (id === 'crucible') {
    const half = 14.5
    perimeter(half, half, 3.7)
    const corner = 6.5
    const c = 11.15
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) add(sx * c, 1.85, sz * c, corner, 3.7, corner, slag)
    }
    add(0, 1.65, 0, 2.5, 3.3, 2.5, walls)
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) add(sx * 5.5, 0.42, sz * 5.2, 1.9, 0.84, 1.9, nickel)
    }
    add(7.4, 1.15, -1.1, 1.35, 2.3, 1.35, iron)
    add(-7.3, 1.15, 1.5, 1.35, 2.3, 1.35, iron)
    forge(-9.2, 2.6)
    forge(9.2, -2.6)
    const player = { x: 0, z: 12.4, yaw: yawTo(0, 12.4, 0, 0) }
    pad(group, trim, player.x, player.z)
    return {
      group,
      boxes,
      player,
      spawns: [
        { x: 0, z: -11.1 },
        { x: -11.1, z: 0 },
        { x: 11.1, z: 0 },
        { x: -6.4, z: -6.4 },
        { x: 6.4, z: -6.4 },
        { x: -6.4, z: 6.2 },
        { x: 6.4, z: 6.2 },
      ],
      pickups: [
        { kind: 'health', x: -3.4, z: 2.2 },
        { kind: 'ammo', x: 3.4, z: 2.2 },
      ],
      orbit: 9,
      orbitHeight: 11,
      fog: 0.016,
      inner: { minX: -13.6, maxX: 13.6, minY: 0, maxY: 4, minZ: -13.6, maxZ: 13.6 },
      forges,
    }
  }

  if (id === 'flue') {
    const halfX = 21
    const halfZ = 8.2
    perimeter(halfX, halfZ, 4.4)
    for (const x of [-14, -6, 2, 10]) {
      add(x, 2.2, 5.25, 1.15, 4.4, 1.15, iron)
      add(x, 2.2, -5.25, 1.15, 4.4, 1.15, iron)
    }
    add(-2, 0.4, 0, 1.7, 0.8, 1.7, nickel)
    add(8.2, 0.45, 1.1, 2.1, 0.9, 1.25, slag)
    add(-9.2, 0.4, -1.1, 1.5, 0.8, 2.3, nickel)
    add(0, 5.05, 0, 42, 0.3, 16.2, standard('ceiling', 0x241c1a, 0.9, 0.05), false)
    forge(18.4, 0, 1.5)
    forge(-18.4, 0, 1.5)
    const player = { x: -17.2, z: 0, yaw: yawTo(-17.2, 0, 0, 0) }
    pad(group, trim, player.x, player.z)
    return {
      group,
      boxes,
      player,
      spawns: [
        { x: 16.2, z: 0 },
        { x: 16.2, z: 4.2 },
        { x: 16.2, z: -4.2 },
        { x: 6.5, z: -6.3 },
        { x: 6.5, z: 6.3 },
        { x: -1, z: 6.3 },
        { x: -1, z: -6.3 },
        { x: 12.5, z: 0 },
      ],
      pickups: [
        { kind: 'health', x: -13.5, z: 3.1 },
        { kind: 'ammo', x: -13.5, z: -3.1 },
      ],
      orbit: 14,
      orbitHeight: 8,
      fog: 0.015,
      inner: { minX: -20, maxX: 20, minY: 0, maxY: 4.2, minZ: -7.2, maxZ: 7.2 },
      forges,
    }
  }

  const half = 17.5
  perimeter(half, half, 3.2)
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
  props.forEach((prop, index) => {
    const [x, y, z, w, d] = prop
    const h = y * 2
    add(x, y, z, w, h, d, index % 2 === 0 ? slag : iron)
  })
  forge(0, 0, 1.55)
  const player = { x: -13.4, z: -12.4, yaw: yawTo(-13.4, -12.4, 0, 0) }
  pad(group, trim, player.x, player.z)
  return {
    group,
    boxes,
    player,
    spawns: [
      { x: 0, z: 14 },
      { x: 0, z: -14.2 },
      { x: 14, z: 0 },
      { x: -14, z: 2 },
      { x: 12, z: 12.2 },
      { x: -12, z: 12 },
      { x: 12.2, z: -12 },
      { x: -8, z: -8 },
    ],
    pickups: [
      { kind: 'health', x: 4.2, z: -12.2 },
      { kind: 'ammo', x: -8.2, z: 11.4 },
    ],
    orbit: 13,
    orbitHeight: 9,
    fog: 0.014,
    inner: { minX: -16.4, maxX: 16.4, minY: 0, maxY: 4, minZ: -16.4, maxZ: 16.4 },
    forges,
  }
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
  const sky = new THREE.Mesh(new THREE.SphereGeometry(80, 28, 18), skyMaterial())
  sky.frustumCulled = false
  sky.renderOrder = -1
  group.add(sky)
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
