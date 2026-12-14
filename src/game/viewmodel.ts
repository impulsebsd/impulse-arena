import * as THREE from 'three'
import type { WeaponId } from './types'
import { HEX } from './util'

export class Viewmodel {
  readonly rig = new THREE.Group()
  private readonly models = new Map<WeaponId, THREE.Group>()
  private readonly muzzles = new Map<WeaponId, THREE.Object3D>()
  private current: WeaponId = 'rivet'
  private kick = 0
  private flash = 0
  private readonly flashMesh: THREE.Mesh
  private shown = false

  constructor() {
    this.models.set('rivet', this.buildRivet())
    this.models.set('cinder', this.buildCinder())
    this.models.set('lance', this.buildLance())
    for (const [id, model] of this.models) {
      model.visible = id === 'rivet'
      this.rig.add(model)
      const muzzle = new THREE.Object3D()
      if (id === 'rivet') muzzle.position.set(0, 0.03, -0.78)
      else if (id === 'cinder') muzzle.position.set(0, 0.02, -0.42)
      else muzzle.position.set(0, 0.04, -0.62)
      model.add(muzzle)
      this.muzzles.set(id, muzzle)
    }
    const flashGeo = new THREE.PlaneGeometry(0.18, 0.18)
    this.flashMesh = new THREE.Mesh(
      flashGeo,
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
    this.flashMesh.position.set(0, 0.03, -0.82)
    this.rig.add(this.flashMesh)
    this.rig.scale.setScalar(0.78)
    this.rig.position.set(0.34, -0.22, -0.62)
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
      this.kick = Math.min(1, this.kick + 0.35)
    }
  }

  pulse() {
    this.kick = Math.min(1.2, this.kick + 1)
    this.flash = 0.045
    this.flashMesh.visible = true
    const muzzle = this.muzzles.get(this.current)!
    this.flashMesh.position.copy(muzzle.position)
    this.flashMesh.position.z -= 0.04
  }

  muzzleWorld(out: THREE.Vector3): THREE.Vector3 {
    const muzzle = this.muzzles.get(this.current)!
    muzzle.getWorldPosition(out)
    return out
  }

  update(dt: number, time: number, moving: number, reduce: boolean) {
    if (!this.shown) return
    this.kick += (0 - this.kick) * (1 - Math.exp(-12 * dt))
    this.flash -= dt
    this.flashMesh.visible = this.flash > 0
    const bob = reduce ? 0 : moving
    const sway = reduce ? 0 : 1
    this.rig.position.x = 0.34 + Math.sin(time * 1.4) * 0.004 * sway + Math.cos(time * 9) * 0.01 * bob
    this.rig.position.y = -0.22 + Math.sin(time * 8) * 0.012 * bob
    this.rig.position.z = -0.62 - this.kick * 0.1
    this.rig.rotation.x = this.kick * 0.09 - bob * 0.02
    this.rig.rotation.y = Math.sin(time * 1.2) * 0.01 * sway
  }

  private buildRivet() {
    const group = new THREE.Group()
    const bone = new THREE.MeshBasicMaterial({ color: HEX.bone })
    const iron = new THREE.MeshBasicMaterial({ color: HEX.iron })
    const hot = new THREE.MeshBasicMaterial({ color: HEX.carmine })
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.08, 0.46), iron)
    body.position.set(0, 0, -0.16)
    const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 0.42), bone)
    barrel.position.set(0, 0.03, -0.48)
    const sight = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.05, 0.02), hot)
    sight.position.set(0, 0.08, -0.22)
    group.add(body, barrel, sight)
    return group
  }

  private buildCinder() {
    const group = new THREE.Group()
    const iron = new THREE.MeshBasicMaterial({ color: 0x8d7568 })
    const hot = new THREE.MeshBasicMaterial({ color: HEX.ember })
    const bone = new THREE.MeshBasicMaterial({ color: HEX.bone })
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.28), iron)
    body.position.set(0, 0, -0.08)
    const left = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.26), hot)
    left.position.set(-0.05, 0.02, -0.28)
    const right = left.clone()
    right.position.x = 0.05
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 0.06), bone)
    grip.position.set(0, -0.08, 0.02)
    group.add(body, left, right, grip)
    return group
  }

  private buildLance() {
    const group = new THREE.Group()
    const bone = new THREE.MeshBasicMaterial({ color: HEX.bone })
    const core = new THREE.MeshBasicMaterial({ color: HEX.chartreuse })
    const left = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.5), bone)
    left.position.set(-0.06, 0.02, -0.3)
    left.rotation.y = 0.08
    const right = left.clone()
    right.position.x = 0.06
    right.rotation.y = -0.08
    const spine = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.025, 0.36), core)
    spine.position.set(0, 0.02, -0.22)
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.16), new THREE.MeshBasicMaterial({ color: HEX.iron }))
    stock.position.set(0, -0.01, 0.02)
    group.add(left, right, spine, stock)
    return group
  }
}
