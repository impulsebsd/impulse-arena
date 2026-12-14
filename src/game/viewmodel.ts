import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { WeaponId } from './types'
import { HEX } from './util'

const _up = new THREE.Vector3(0, 1, 0)

function metal(color: number, roughness = 0.38, metalness = 0.72) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness })
}

function glow(color: number, intensity = 1.1) {
  return new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: intensity,
    roughness: 0.35,
    metalness: 0.2,
  })
}

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) {
  const item = new THREE.Mesh(geo, mat)
  item.position.set(x, y, z)
  item.castShadow = false
  item.receiveShadow = false
  return item
}

function barrel(radius: number, length: number, mat: THREE.Material, x: number, y: number, z: number) {
  const geo = new THREE.CylinderGeometry(radius, radius, length, 10)
  geo.rotateX(Math.PI / 2)
  const item = mesh(geo, mat, x, y, z)
  return item
}

export class Viewmodel {
  readonly rig = new THREE.Group()
  private readonly models = new Map<WeaponId, THREE.Group>()
  private readonly muzzles = new Map<WeaponId, THREE.Object3D>()
  private readonly vents: THREE.MeshStandardMaterial[] = []
  private readonly lanceGlow: THREE.MeshBasicMaterial[] = []
  private readonly lanceColor = new THREE.Color(0x9db84a)
  private current: WeaponId = 'rivet'
  private kick = 0
  private flash = 0
  private action: 'idle' | 'reload' | 'swap' = 'idle'
  private actionT = 0
  private readonly flashMesh: THREE.Mesh
  private shown = false

  constructor() {
    this.models.set('rivet', this.buildRivet())
    this.models.set('cinder', this.buildCinder())
    this.models.set('lance', this.buildLance())
    for (const [id, model] of this.models) {
      model.visible = id === 'rivet'
      this.rig.add(model)
    }
    this.flashMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.16, 0.16),
      new THREE.MeshBasicMaterial({
        color: 0xfff1d6,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    )
    this.flashMesh.visible = false
    this.rig.add(this.flashMesh)
    const lamp = new THREE.PointLight(0xffe6d2, 1.4, 2.2, 2)
    lamp.position.set(0, 0.05, -0.2)
    this.rig.add(lamp)
    this.rig.position.set(0.32, -0.2, -0.55)
  }

  mount(camera: THREE.Camera) {
    camera.add(this.rig)
  }

  hide() {
    this.rig.visible = false
    this.shown = false
  }

  show(id: WeaponId) {
    this.rig.visible = true
    this.shown = true
    if (id !== this.current) {
      this.models.get(this.current)!.visible = false
      this.models.get(id)!.visible = true
      this.current = id
      this.playSwap()
    }
  }

  playReload() {
    this.action = 'reload'
    this.actionT = 0
  }

  playSwap() {
    this.action = 'swap'
    this.actionT = 0
  }

  pulse() {
    this.kick = Math.min(1.2, this.kick + 1)
    this.flash = 0.05
    this.flashMesh.visible = true
    const muzzle = this.muzzles.get(this.current)!
    this.flashMesh.position.copy(muzzle.position)
    this.flashMesh.position.z -= 0.05
  }

  muzzleWorld(out: THREE.Vector3): THREE.Vector3 {
    this.muzzles.get(this.current)!.getWorldPosition(out)
    return out
  }

  update(dt: number, time: number, moving: number, reduce: boolean) {
    if (!this.shown) return
    this.kick += (0 - this.kick) * (1 - Math.exp(-12 * dt))
    this.flash -= dt
    this.flashMesh.visible = this.flash > 0
    const bob = reduce ? 0 : moving
    const sway = reduce ? 0 : 1
    let dip = 0
    let pull = 0
    let yaw = 0
    if (this.action === 'reload') {
      this.actionT += dt
      const u = this.actionT / 0.72
      pull = u < 0.42 ? u / 0.42 : u < 1 ? 1 - (u - 0.42) / 0.58 : 0
      dip = pull
      if (u >= 1) this.action = 'idle'
    } else if (this.action === 'swap') {
      this.actionT += dt
      const u = Math.min(1, this.actionT / 0.26)
      dip = Math.sin(u * Math.PI)
      yaw = dip * 0.35
      if (this.actionT >= 0.26) this.action = 'idle'
    }
    const cycle = time * (bob > 0.2 ? 9 : 1.6)
    this.rig.position.x = 0.32 + Math.sin(time * 1.3) * 0.006 * sway + Math.cos(cycle) * 0.012 * bob
    this.rig.position.y = -0.2 + Math.sin(cycle) * 0.014 * bob - dip * 0.08 + Math.sin(time * 1.7) * 0.004 * sway
    this.rig.position.z = -0.55 - this.kick * 0.09 + pull * 0.1
    this.rig.rotation.x = this.kick * 0.11 + dip * 0.42 - bob * 0.04
    this.rig.rotation.y = Math.sin(time * 1.1) * 0.02 * sway - yaw
    this.rig.rotation.z = Math.sin(cycle * 0.5) * 0.02 * bob - dip * 0.18
    const pulse = 0.42 + Math.sin(time * 7) * 0.08
    for (const vent of this.vents) vent.emissiveIntensity = pulse
    const lance = 0.86 + Math.sin(time * 5) * 0.08
    for (const coil of this.lanceGlow) coil.color.copy(this.lanceColor).multiplyScalar(lance)
  }

  private track(model: THREE.Group, id: WeaponId, x: number, y: number, z: number) {
    const muzzle = new THREE.Object3D()
    muzzle.position.set(x, y, z)
    model.add(muzzle)
    this.muzzles.set(id, muzzle)
  }

  private vent(geo: THREE.BufferGeometry, color: number, x: number, y: number, z: number) {
    const mat = glow(color, 1)
    this.vents.push(mat)
    return mesh(geo, mat, x, y, z)
  }

  private buildRivet() {
    const group = new THREE.Group()
    const bodyMat = metal(0x8d8278)
    const dark = metal(0x3e3834, 0.5, 0.55)
    const bone = metal(HEX.bone, 0.32, 0.4)
    const receiver = mesh(new RoundedBoxGeometry(0.078, 0.09, 0.3, 2, 0.012), bodyMat, 0, 0.02, -0.02)
    const dust = mesh(new RoundedBoxGeometry(0.084, 0.018, 0.22, 1, 0.004), bone, 0, 0.07, -0.04)
    const barrelMesh = barrel(0.016, 0.52, bone, 0, 0.045, -0.4)
    const shroud = barrel(0.026, 0.28, dark, 0, 0.045, -0.28)
    const brake = barrel(0.022, 0.05, bodyMat, 0, 0.045, -0.66)
    const grip = mesh(new RoundedBoxGeometry(0.04, 0.12, 0.05, 2, 0.01), dark, 0, -0.06, 0.1)
    grip.rotation.x = 0.35
    const mag = mesh(new RoundedBoxGeometry(0.034, 0.1, 0.05, 1, 0.006), dark, 0, -0.06, -0.02)
    mag.rotation.x = 0.12
    const sight = mesh(new THREE.BoxGeometry(0.012, 0.035, 0.012), glow(HEX.carmine, 0.8), 0, 0.09, -0.12)
    group.add(receiver, dust, barrelMesh, shroud, brake, grip, mag, sight)
    const slit = new THREE.BoxGeometry(0.01, 0.012, 0.04)
    for (const z of [-0.22, -0.3, -0.38]) {
      group.add(this.vent(slit, HEX.carmine, 0.03, 0.045, z))
      group.add(this.vent(slit, HEX.carmine, -0.03, 0.045, z))
    }
    this.track(group, 'rivet', 0, 0.045, -0.7)
    return group
  }

  private buildCinder() {
    const group = new THREE.Group()
    const bodyMat = metal(0x6e584c)
    const dark = metal(0x2e2824, 0.55, 0.4)
    const hot = metal(HEX.ember, 0.4, 0.3)
    const receiver = mesh(new RoundedBoxGeometry(0.16, 0.09, 0.22, 2, 0.014), bodyMat, 0, 0.01, -0.02)
    const left = barrel(0.02, 0.28, hot, -0.045, 0.03, -0.24)
    const right = barrel(0.02, 0.28, hot, 0.045, 0.03, -0.24)
    const guard = mesh(new RoundedBoxGeometry(0.13, 0.012, 0.16, 1, 0.004), dark, 0, 0.055, -0.2)
    const grip = mesh(new RoundedBoxGeometry(0.045, 0.11, 0.05, 2, 0.01), dark, 0, -0.07, 0.06)
    grip.rotation.x = 0.4
    const stock = mesh(new RoundedBoxGeometry(0.05, 0.06, 0.1, 1, 0.01), bodyMat, 0, 0.01, 0.12)
    group.add(receiver, left, right, guard, grip, stock)
    group.add(this.vent(new THREE.BoxGeometry(0.03, 0.012, 0.08), HEX.ember, 0, 0.03, -0.16))
    this.track(group, 'cinder', 0, 0.03, -0.4)
    return group
  }

  private buildLance() {
    const group = new THREE.Group()
    const bone = metal(HEX.bone, 0.3, 0.45)
    const dark = metal(0x3a332e, 0.5, 0.5)
    const body = mesh(new RoundedBoxGeometry(0.07, 0.07, 0.22, 2, 0.012), dark, 0, 0, 0.02)
    const coilMat = new THREE.MeshBasicMaterial({ color: 0x9db84a })
    this.lanceGlow.push(coilMat)
    const spine = barrel(0.012, 0.42, coilMat, 0, 0.02, -0.22)
    const left = barrel(0.012, 0.46, bone, -0.045, 0.02, -0.24)
    const right = barrel(0.012, 0.46, bone, 0.045, 0.02, -0.24)
    left.rotateOnAxis(_up, 0.06)
    right.rotateOnAxis(_up, -0.06)
    const grip = mesh(new RoundedBoxGeometry(0.04, 0.1, 0.045, 2, 0.008), dark, 0, -0.07, 0.08)
    grip.rotation.x = 0.3
    group.add(body, spine, left, right, grip)
    const coil = new THREE.TorusGeometry(0.03, 0.006, 6, 12)
    for (const z of [-0.08, -0.16, -0.24]) {
      const ring = mesh(coil, coilMat, 0, 0.02, z)
      ring.rotation.y = Math.PI / 2
      group.add(ring)
    }
    this.track(group, 'lance', 0, 0.02, -0.5)
    return group
  }
}
