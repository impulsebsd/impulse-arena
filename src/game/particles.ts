import * as THREE from 'three'
import type { AABB } from './types'
import { rgbOf } from './util'

const VERT = /* glsl */ `
attribute float aSize;
attribute float aLife;
attribute vec3 aColor;
varying float vLife;
varying vec3 vColor;
void main() {
  vLife = aLife;
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * (220.0 / max(1.0, -mv.z));
  gl_Position = projectionMatrix * mv;
}
`

const FRAG = /* glsl */ `
precision mediump float;
varying float vLife;
varying vec3 vColor;
void main() {
  float d = length(gl_PointCoord - vec2(0.5));
  if (d > 0.5 || vLife <= 0.0) discard;
  float alpha = smoothstep(0.5, 0.15, d) * vLife;
  gl_FragColor = vec4(vColor, alpha);
}
`

interface Spec {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  life: number
  max: number
  size: number
  r: number
  g: number
  b: number
  gravity: number
  ash: boolean
}

export class Particles {
  private readonly max: number
  private readonly parts: Spec[]
  private readonly positions: Float32Array
  private readonly colors: Float32Array
  private readonly sizes: Float32Array
  private readonly lives: Float32Array
  private readonly geo: THREE.BufferGeometry
  readonly points: THREE.Points
  private cursor = 0
  private bounds: AABB | null = null
  private readonly ashCount: number

  constructor(max: number) {
    this.max = max
    this.ashCount = Math.min(28, Math.floor(max * 0.08))
    this.parts = []
    this.positions = new Float32Array(max * 3)
    this.colors = new Float32Array(max * 3)
    this.sizes = new Float32Array(max)
    this.lives = new Float32Array(max)
    for (let i = 0; i < max; i++) {
      this.parts.push({
        x: 0, y: -40, z: 0, vx: 0, vy: 0, vz: 0,
        life: 0, max: 1, size: 0, r: 1, g: 1, b: 1, gravity: 0, ash: i < this.ashCount,
      })
      this.positions[i * 3 + 1] = -40
    }
    this.geo = new THREE.BufferGeometry()
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3))
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3))
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1))
    this.geo.setAttribute('aLife', new THREE.BufferAttribute(this.lives, 1))
    const material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    this.points = new THREE.Points(this.geo, material)
    this.points.frustumCulled = false
  }

  setCap(max: number) {
    // The buffer stays allocated. Spawns simply stop past the live cap by wrapping inside it.
    this.cursor = Math.min(this.cursor, max - 1)
  }

  setBounds(bounds: AABB) {
    this.bounds = bounds
    for (let i = 0; i < this.ashCount; i++) this.seedAsh(this.parts[i])
  }

  burst(x: number, y: number, z: number, hex: number, count: number, speed: number, life: number, size: number) {
    const [r, g, b] = rgbOf(hex)
    for (let i = 0; i < count; i++) {
      const part = this.alloc()
      const theta = Math.random() * Math.PI * 2
      const phi = Math.acos(2 * Math.random() - 1)
      const mag = speed * (0.35 + Math.random() * 0.65)
      part.x = x
      part.y = y
      part.z = z
      part.vx = Math.sin(phi) * Math.cos(theta) * mag
      part.vy = Math.cos(phi) * mag
      part.vz = Math.sin(phi) * Math.sin(theta) * mag
      part.life = life * (0.6 + Math.random() * 0.5)
      part.max = part.life
      part.size = size * (0.6 + Math.random() * 0.8)
      part.r = r
      part.g = g
      part.b = b
      part.gravity = 9
      part.ash = false
    }
  }

  trail(x: number, y: number, z: number, hex: number, size: number) {
    const [r, g, b] = rgbOf(hex)
    const part = this.alloc()
    part.x = x
    part.y = y
    part.z = z
    part.vx = (Math.random() - 0.5) * 0.3
    part.vy = (Math.random() - 0.5) * 0.3
    part.vz = (Math.random() - 0.5) * 0.3
    part.life = 0.18
    part.max = 0.18
    part.size = size
    part.r = r
    part.g = g
    part.b = b
    part.gravity = 0
    part.ash = false
  }

  update(dt: number) {
    const bounds = this.bounds
    for (let i = 0; i < this.max; i++) {
      const part = this.parts[i]
      if (part.ash) {
        if (part.life <= 0) this.seedAsh(part)
        part.life -= dt
        part.x += part.vx * dt
        part.y += part.vy * dt
        part.z += part.vz * dt
      } else if (part.life > 0) {
        part.life -= dt
        part.vy -= part.gravity * dt
        part.x += part.vx * dt
        part.y += part.vy * dt
        part.z += part.vz * dt
      }
      const alive = part.life > 0
      this.positions[i * 3] = alive ? part.x : 0
      this.positions[i * 3 + 1] = alive ? part.y : -50
      this.positions[i * 3 + 2] = alive ? part.z : 0
      this.colors[i * 3] = part.r
      this.colors[i * 3 + 1] = part.g
      this.colors[i * 3 + 2] = part.b
      this.sizes[i] = alive ? part.size : 0
      this.lives[i] = alive ? Math.max(0, part.life / part.max) : 0
      if (part.ash && bounds && (part.y > 6 || part.x < bounds.minX || part.x > bounds.maxX)) part.life = 0
    }
    const attributes = this.geo.attributes
    attributes.position.needsUpdate = true
    attributes.aColor.needsUpdate = true
    attributes.aSize.needsUpdate = true
    attributes.aLife.needsUpdate = true
  }

  private alloc(): Spec {
    for (let n = 0; n < this.max; n++) {
      this.cursor = (this.cursor + 1) % this.max
      if (this.cursor < this.ashCount) continue
      const part = this.parts[this.cursor]
      if (part.life <= 0) return part
    }
    this.cursor = this.ashCount + Math.floor(Math.random() * (this.max - this.ashCount))
    return this.parts[this.cursor]
  }

  private seedAsh(part: Spec) {
    const bounds = this.bounds
    const x0 = bounds ? bounds.minX : -12
    const x1 = bounds ? bounds.maxX : 12
    const z0 = bounds ? bounds.minZ : -12
    const z1 = bounds ? bounds.maxZ : 12
    part.x = x0 + Math.random() * (x1 - x0)
    part.z = z0 + Math.random() * (z1 - z0)
    part.y = Math.random() * 4.5
    part.vx = (Math.random() - 0.5) * 0.25
    part.vy = 0.15 + Math.random() * 0.35
    part.vz = (Math.random() - 0.5) * 0.25
    part.life = 2 + Math.random() * 3
    part.max = part.life
    part.size = 0.05 + Math.random() * 0.06
    part.r = 1
    part.g = 0.42 + Math.random() * 0.2
    part.b = 0.18
    part.gravity = 0
    part.ash = true
  }
}

const _streakDir = new THREE.Vector3()
const _streakForward = new THREE.Vector3(0, 0, 1)

export class Streaks {
  private readonly pool: { mesh: THREE.Mesh; life: number }[]
  private cursor = 0

  constructor(scene: THREE.Scene, count = 24) {
    const geo = new THREE.CylinderGeometry(0.018, 0.004, 1, 5, 1)
    geo.translate(0, 0.5, 0)
    geo.rotateX(Math.PI / 2)
    this.pool = []
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({
          color: 0xffe6d0,
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      )
      mesh.visible = false
      mesh.frustumCulled = false
      scene.add(mesh)
      this.pool.push({ mesh, life: 0 })
    }
  }

  spawn(ax: number, ay: number, az: number, bx: number, by: number, bz: number, color: number) {
    const item = this.pool[this.cursor]
    this.cursor = (this.cursor + 1) % this.pool.length
    const mesh = item.mesh
    const dx = bx - ax
    const dy = by - ay
    const dz = bz - az
    const len = Math.hypot(dx, dy, dz) || 0.001
    mesh.position.set(ax, ay, az)
    mesh.scale.set(1, 1, len)
    _streakDir.set(dx / len, dy / len, dz / len)
    mesh.quaternion.setFromUnitVectors(_streakForward, _streakDir)
    mesh.visible = true
    const material = mesh.material as THREE.MeshBasicMaterial
    material.color.setHex(color)
    material.opacity = 0.9
    item.life = 0.045
  }

  update(dt: number) {
    for (const item of this.pool) {
      if (item.life <= 0) continue
      item.life -= dt
      const material = item.mesh.material as THREE.MeshBasicMaterial
      material.opacity = Math.max(0, item.life / 0.045)
      if (item.life <= 0) item.mesh.visible = false
    }
  }
}
