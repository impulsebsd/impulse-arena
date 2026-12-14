import * as THREE from 'three'
import type { AABB, WeaponId } from './types'
import type { Enemy, Horde } from './enemies'
import { rayBoxes, raySphere } from './collision'
import { HEX } from './util'
import { AMMO_CAP, WEAPONS, type WeaponDef } from '../../shared/weapons'

export type { WeaponDef }
export { WEAPONS }

export class Arsenal {
  index = 0
  readonly order: WeaponId[] = ['rivet', 'cinder', 'lance']
  mag: number[] = []
  reserve: number[] = []
  cool = 0
  reloadT = 0
  reloading = false

  constructor() {
    this.reset()
  }

  get id(): WeaponId {
    return this.order[this.index]
  }

  get def(): WeaponDef {
    return WEAPONS[this.id]
  }

  reset() {
    this.index = 0
    this.mag = this.order.map((id) => WEAPONS[id].magSize)
    this.reserve = this.order.map((id) => WEAPONS[id].reserveStart)
    this.cool = 0
    this.reloadT = 0
    this.reloading = false
  }

  update(dt: number) {
    if (this.cool > 0) this.cool -= dt
    if (!this.reloading) return
    this.reloadT -= dt
    if (this.reloadT <= 0) this.finishReload()
  }

  canFire() {
    return this.cool <= 0 && !this.reloading && this.mag[this.index] > 0
  }

  pull(): boolean {
    if (!this.canFire()) {
      if (this.mag[this.index] <= 0 && !this.reloading) this.startReload()
      return false
    }
    this.mag[this.index] -= 1
    this.cool = 1 / this.def.rate
    if (this.mag[this.index] <= 0) this.startReload()
    return true
  }

  startReload() {
    if (this.reloading) return false
    if (this.reserve[this.index] <= 0) return false
    if (this.mag[this.index] >= this.def.magSize) return false
    this.reloading = true
    this.reloadT = this.def.reload
    return true
  }

  private finishReload() {
    const need = this.def.magSize - this.mag[this.index]
    const take = Math.min(need, this.reserve[this.index])
    this.mag[this.index] += take
    this.reserve[this.index] -= take
    this.reloading = false
    this.reloadT = 0
  }

  switchTo(index: number) {
    if (index === this.index || index < 0 || index >= this.order.length) return false
    this.index = index
    this.reloading = false
    this.reloadT = 0
    this.cool = Math.max(this.cool, 0.12)
    return true
  }

  cycle(direction: number) {
    const next = (this.index + direction + this.order.length) % this.order.length
    return this.switchTo(next)
  }

  grant(id: WeaponId, amount: number) {
    const index = this.order.indexOf(id)
    this.reserve[index] = Math.min(AMMO_CAP[id], this.reserve[index] + amount)
  }
}

interface Bolt {
  active: boolean
  foe: boolean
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
  mesh: THREE.Mesh
}

export interface BoltWorld {
  boxes: AABB[]
  horde: Horde
  px: number
  py: number
  pz: number
  radius: number
  height: number
}

export class Bolts {
  private readonly bolts: Bolt[] = []
  private cursor = 0

  constructor(scene: THREE.Scene, count = 36) {
    const foeGeo = new THREE.SphereGeometry(0.18, 10, 8)
    const allyGeo = new THREE.BoxGeometry(0.09, 0.09, 0.38)
    for (let i = 0; i < count; i++) {
      const foe = i < 16
      const mesh = new THREE.Mesh(
        foe ? foeGeo : allyGeo,
        new THREE.MeshBasicMaterial({ color: foe ? HEX.carmine : HEX.chartreuse }),
      )
      mesh.visible = false
      mesh.frustumCulled = false
      scene.add(mesh)
      this.bolts.push({
        active: false,
        foe,
        x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 1,
        speed: 1, damage: 1, splash: 0, life: 0, mesh,
      })
    }
  }

  spawn(
    foe: boolean,
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    speed: number,
    damage: number,
    splash: number,
  ) {
    const pool = foe ? this.bolts.filter((bolt) => bolt.foe) : this.bolts.filter((bolt) => !bolt.foe)
    if (pool.length === 0) return
    this.cursor = (this.cursor + 1) % pool.length
    let bolt = pool[this.cursor]
    if (bolt.active) bolt = pool.find((item) => !item.active) ?? bolt
    const len = Math.hypot(dx, dy, dz) || 1
    bolt.active = true
    bolt.x = x
    bolt.y = y
    bolt.z = z
    bolt.dx = dx / len
    bolt.dy = dy / len
    bolt.dz = dz / len
    bolt.speed = speed
    bolt.damage = damage
    bolt.splash = splash
    bolt.life = foe ? 2.4 : 1.5
    bolt.mesh.visible = true
    bolt.mesh.position.set(x, y, z)
    if (!foe) {
      _dir.set(bolt.dx, bolt.dy, bolt.dz)
      bolt.mesh.quaternion.setFromUnitVectors(_fwd, _dir)
    }
  }

  update(dt: number, world: BoltWorld, hooks: {
    impact: (x: number, y: number, z: number, foe: boolean) => void
    player: (damage: number, x: number, z: number) => void
    enemy: (enemy: Enemy, damage: number, weak: boolean, blocked: boolean, x: number, y: number, z: number) => void
    splash: (x: number, y: number, z: number, damage: number, radius: number, ignore: Enemy | null) => void
    trail: (x: number, y: number, z: number, foe: boolean) => void
  }) {
    for (const bolt of this.bolts) {
      if (!bolt.active) continue
      const step = bolt.speed * dt
      const nx = bolt.x + bolt.dx * step
      const ny = bolt.y + bolt.dy * step
      const nz = bolt.z + bolt.dz * step
      bolt.life -= dt
      const wall = rayBoxes(bolt.x, bolt.y, bolt.z, bolt.dx, bolt.dy, bolt.dz, world.boxes, step)
      if (!bolt.foe) {
        const hit = world.horde.raycast(bolt.x, bolt.y, bolt.z, bolt.dx, bolt.dy, bolt.dz, step)
        if (hit && hit.t <= wall) {
          const x = bolt.x + bolt.dx * hit.t
          const y = bolt.y + bolt.dy * hit.t
          const z = bolt.z + bolt.dz * hit.t
          hooks.enemy(hit.enemy, bolt.damage, hit.weak, hit.blocked, x, y, z)
          if (bolt.splash > 0) hooks.splash(x, y, z, bolt.damage * 0.55, bolt.splash, hit.enemy)
          hooks.impact(x, y, z, false)
          this.kill(bolt)
          continue
        }
      } else {
        const t = raySphere(
          bolt.x, bolt.y, bolt.z, bolt.dx, bolt.dy, bolt.dz,
          world.px, world.py + world.height * 0.55, world.pz, world.radius + 0.2,
        )
        if (t <= step && t <= wall) {
          hooks.player(bolt.damage, bolt.x, bolt.z)
          hooks.impact(world.px, world.py + 1.1, world.pz, true)
          this.kill(bolt)
          continue
        }
      }
      if (wall <= step) {
        const x = bolt.x + bolt.dx * wall
        const y = bolt.y + bolt.dy * wall
        const z = bolt.z + bolt.dz * wall
        if (!bolt.foe && bolt.splash > 0) hooks.splash(x, y, z, bolt.damage * 0.7, bolt.splash, null)
        hooks.impact(x, y, z, bolt.foe)
        this.kill(bolt)
        continue
      }
      if (bolt.life <= 0) {
        this.kill(bolt)
        continue
      }
      bolt.x = nx
      bolt.y = ny
      bolt.z = nz
      bolt.mesh.position.set(nx, ny, nz)
      hooks.trail(nx, ny, nz, bolt.foe)
    }
  }

  clear() {
    for (const bolt of this.bolts) this.kill(bolt)
  }

  private kill(bolt: Bolt) {
    bolt.active = false
    bolt.mesh.visible = false
  }
}

const _dir = new THREE.Vector3()
const _fwd = new THREE.Vector3(0, 0, 1)
