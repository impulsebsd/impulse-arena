import * as THREE from 'three'
import type { PickupKind } from './types'
import { HEX } from './util'

interface Item {
  kind: PickupKind
  x: number
  z: number
  mesh: THREE.Group
  phase: number
  age: number
}

const GLOW = makeGlow()

function makeGlow() {
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 64
  const ctx = canvas.getContext('2d')!
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 32)
  grad.addColorStop(0, 'rgba(255,255,255,0.95)')
  grad.addColorStop(0.35, 'rgba(255,255,255,0.28)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 64, 64)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

export class Pickups {
  private readonly items: Item[] = []

  constructor(private readonly scene: THREE.Scene) {}

  spawn(kind: PickupKind, x: number, z: number) {
    const mesh = buildMesh(kind)
    mesh.position.set(x, 0.55, z)
    this.scene.add(mesh)
    this.items.push({ kind, x, z, mesh, phase: Math.random() * Math.PI * 2, age: 0 })
  }

  update(dt: number, time: number, px: number, pz: number, take: (kind: PickupKind) => void) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i]
      item.age += dt
      item.mesh.position.y = 0.55 + Math.sin(time * 2.2 + item.phase) * 0.08
      item.mesh.rotation.y += dt * 1.4
      const dx = item.x - px
      const dz = item.z - pz
      if (dx * dx + dz * dz < 1.35 * 1.35) {
        this.scene.remove(item.mesh)
        this.items.splice(i, 1)
        take(item.kind)
      }
    }
  }

  clear() {
    for (const item of this.items) this.scene.remove(item.mesh)
    this.items.length = 0
  }
}

function buildMesh(kind: PickupKind): THREE.Group {
  const group = new THREE.Group()
  if (kind === 'health') {
    const mat = new THREE.MeshBasicMaterial({ color: HEX.carmine })
    const a = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.1), mat)
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.34, 0.1), mat)
    group.add(a, b)
    addGlow(group, HEX.carmine)
  } else if (kind === 'ammo') {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.28), new THREE.MeshBasicMaterial({ color: HEX.chartreuse }))
    group.add(mesh)
    addGlow(group, HEX.chartreuse)
  } else if (kind === 'overcharge') {
    const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), new THREE.MeshBasicMaterial({ color: HEX.ember }))
    group.add(mesh)
    addGlow(group, HEX.ember)
  } else if (kind === 'haste') {
    const mesh = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.045, 8, 16), new THREE.MeshBasicMaterial({ color: HEX.nickel }))
    mesh.rotation.x = Math.PI / 2
    group.add(mesh)
    addGlow(group, HEX.bone)
  } else {
    const mesh = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.04, 8, 18), new THREE.MeshBasicMaterial({ color: HEX.bone }))
    group.add(mesh)
    addGlow(group, HEX.bone)
  }
  return group
}

function addGlow(group: THREE.Group, color: number) {
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: GLOW,
      color,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  )
  sprite.scale.set(1.15, 1.15, 1)
  group.add(sprite)
}
