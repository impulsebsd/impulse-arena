import * as THREE from 'three'
import type { AABB, EnemyKind } from './types'
import { circleBlocked, distPointSeg, raySphere, resolveCircle } from './collision'
import { HEX, yawTo } from './util'
import { buildFigure, paintDetail, type Figure, type GlowMat } from './figures'

export interface Brain {
  dt: number
  time: number
  px: number
  py: number
  pz: number
  pvx: number
  pvz: number
  boxes: AABB[]
  alive: number
  hurt: (amount: number, fromX: number, fromZ: number) => void
  shot: (x: number, y: number, z: number, dx: number, dy: number, dz: number, speed: number, damage: number) => void
}

export class Enemy {
  active = false
  kind: EnemyKind = 'skitter'
  x = 0
  y = 0
  z = 0
  vx = 0
  vz = 0
  yaw = 0
  hp = 1
  maxHp = 1
  radius = 0.6
  height = 1
  centerY = 0.6
  state = 'idle'
  timer = 0
  cooldown = 0
  spawnT = 0
  hitFlash = 0
  contact = 0
  didHit = false
  wave = 1
  dmgScale = 1
  pattern = 'approach'
  lockX = 0
  lockZ = 0
  readonly group = new THREE.Group()
  ring: THREE.Mesh
  ringMat: THREE.MeshBasicMaterial
  beam: THREE.Mesh | null = null
  beamMat: THREE.MeshBasicMaterial | null = null
  glow: GlowMat | null = null
  eye = new THREE.Vector3()
  deathT = 0
  limbs: THREE.Object3D[] = []
  hover = 0
  rig: Figure | null = null
  readonly bar: THREE.Group
  private readonly barFill: THREE.Mesh

  constructor(scene: THREE.Scene) {
    this.ringMat = new THREE.MeshBasicMaterial({
      color: HEX.bone,
      transparent: true,
      opacity: 0.7,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.955, 1, 48), this.ringMat)
    this.ring.rotation.x = -Math.PI / 2
    this.ring.position.y = 0.05
    this.ring.visible = false
    this.group.add(this.ring)
    this.bar = new THREE.Group()
    const bg = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 0.09),
      new THREE.MeshBasicMaterial({ color: 0x1a1210, transparent: true, opacity: 0.8, depthWrite: false }),
    )
    this.barFill = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 0.055),
      new THREE.MeshBasicMaterial({ color: HEX.carmine, depthWrite: false }),
    )
    this.barFill.position.z = 0.01
    this.bar.add(bg, this.barFill)
    this.bar.visible = false
    this.group.add(this.bar)
    this.group.visible = false
    scene.add(this.group)
  }

  get peaceful() {
    return this.kind === 'dummy'
  }

  eyeWorld(out: THREE.Vector3) {
    out.copy(this.eye)
    out.applyAxisAngle(Y_AXIS, this.yaw)
    out.x += this.x
    out.z += this.z
    return out
  }

  poseAttack() {
    this.spawnT = 0
    this.group.scale.setScalar(1)
    this.state = 'windup'
    this.timer = 8
    this.ring.visible = true
    this.ringMat.opacity = 0.32
    if (this.kind === 'skitter') {
      this.ringMat.color.setHex(HEX.chartreuse)
      this.ring.scale.setScalar(1.25)
    } else if (this.kind === 'caster') {
      this.ringMat.color.setHex(HEX.carmine)
      this.ring.scale.setScalar(1.1)
      if (this.glow) this.glow.emissiveIntensity = 1.15
    } else if (this.kind === 'bulwark') {
      this.ringMat.color.setHex(HEX.ember)
      this.ring.scale.setScalar(3.6)
    } else if (this.kind === 'boss') {
      this.pattern = 'slam'
      this.ringMat.color.setHex(HEX.carmine)
      this.ring.scale.setScalar(6.8)
      if (this.beam) this.beam.visible = false
    }
    this.syncBar()
  }

  shatter() {
    if (this.state === 'dead') return
    this.state = 'dead'
    this.deathT = 0.36
    this.vx = 0
    this.vz = 0
    this.ring.visible = false
    this.bar.visible = false
    if (this.beam) this.beam.visible = false
    if (this.rig) {
      this.rig.visual.visible = false
      this.rig.shards.visible = true
      this.rig.molten.visible = false
      for (const piece of this.rig.shards.children) piece.position.set(0, this.centerY, 0)
    }
  }

  syncBar() {
    if (!this.active || this.kind === 'dummy' || this.kind === 'boss' || this.hp >= this.maxHp - 0.5) {
      this.bar.visible = false
      return
    }
    this.bar.visible = true
    this.bar.position.y = this.height + 0.35
    const ratio = Math.max(0.05, this.hp / this.maxHp)
    this.barFill.scale.x = ratio
    this.barFill.position.x = (ratio - 1) * 0.5
  }
}

const Y_AXIS = new THREE.Vector3(0, 1, 0)
const _eye = new THREE.Vector3()

const BASE_HP: Record<EnemyKind, number> = {
  skitter: 30,
  caster: 44,
  bulwark: 140,
  boss: 820,
  dummy: 40,
}

export class Horde {
  private readonly pool: Enemy[] = []
  private readonly byKind: Record<EnemyKind, Enemy[]> = {
    skitter: [],
    caster: [],
    bulwark: [],
    boss: [],
    dummy: [],
  }

  private readonly painted: THREE.MeshStandardMaterial[] = []

  constructor(scene: THREE.Scene, simple = false) {
    const counts: [EnemyKind, number][] = [
      ['skitter', 12],
      ['caster', 6],
      ['bulwark', 4],
      ['boss', 1],
      ['dummy', 1],
    ]
    for (const [kind, count] of counts) {
      for (let i = 0; i < count; i++) {
        const enemy = new Enemy(scene)
        dress(enemy, kind, simple)
        if (enemy.rig) this.painted.push(...enemy.rig.painted)
        this.pool.push(enemy)
        this.byKind[kind].push(enemy)
      }
    }
  }

  spawn(kind: EnemyKind, x: number, z: number, wave: number): Enemy | null {
    const enemy = this.byKind[kind].find((item) => !item.active)
    if (!enemy) return null
    const scale = 1 + Math.max(0, wave - 1) * 0.13
    enemy.active = true
    enemy.kind = kind
    enemy.x = x
    enemy.y = 0
    enemy.z = z
    enemy.vx = 0
    enemy.vz = 0
    enemy.yaw = 0
    enemy.wave = wave
    enemy.dmgScale = 1 + Math.max(0, wave - 1) * 0.055
    enemy.maxHp = Math.round(BASE_HP[kind] * (kind === 'dummy' ? 1 : scale))
    enemy.hp = enemy.maxHp
    enemy.state = 'spawn'
    enemy.spawnT = 0.48
    enemy.timer = kind === 'boss' ? 1.4 : 0
    enemy.cooldown = 0.4
    enemy.deathT = 0
    enemy.hover = 0
    enemy.hitFlash = 0
    enemy.contact = 0
    enemy.didHit = false
    enemy.pattern = 'approach'
    enemy.group.visible = true
    enemy.group.position.set(x, 0, z)
    enemy.group.scale.setScalar(1)
    if (enemy.rig) {
      enemy.rig.visual.visible = true
      enemy.rig.visual.position.set(0, -1.05, 0)
      enemy.rig.shards.visible = false
      enemy.rig.molten.visible = true
      enemy.rig.moltenMat.opacity = 0.75
    }
    enemy.ring.visible = true
    enemy.ringMat.color.setHex(HEX.bone)
    enemy.ringMat.opacity = 0.8
    enemy.ring.scale.setScalar(0.4)
    if (enemy.beam) enemy.beam.visible = false
    if (enemy.glow) enemy.glow.emissiveIntensity = enemy.glow.userData.baseI
    enemy.bar.visible = false
    return enemy
  }

  clear() {
    for (const enemy of this.pool) this.retire(enemy)
  }

  removeKind(kind: EnemyKind) {
    for (const enemy of this.byKind[kind]) this.retire(enemy)
  }

  retire(enemy: Enemy) {
    enemy.active = false
    enemy.group.visible = false
    enemy.ring.visible = false
    if (enemy.beam) enemy.beam.visible = false
    enemy.bar.visible = false
  }

  active(): Enemy[] {
    return this.pool.filter((enemy) => enemy.active)
  }

  setDetail(on: boolean) {
    paintDetail(this.painted, on)
  }

  present(dt: number, time: number, px: number, py: number, pz: number) {
    const brain: Brain = {
      dt,
      time,
      px,
      py,
      pz,
      pvx: 0,
      pvz: 0,
      boxes: [],
      alive: 1,
      hurt: () => {},
      shot: () => {},
    }
    for (const enemy of this.pool) {
      if (!enemy.active || enemy.state === 'dead') continue
      this.finishVisual(enemy, brain)
    }
  }

  aliveCombat(): number {
    let count = 0
    for (const enemy of this.pool) {
      if (enemy.active && enemy.kind !== 'dummy' && enemy.state !== 'dead') count += 1
    }
    return count
  }

  boss(): Enemy | null {
    const boss = this.byKind.boss[0]
    return boss?.active ? boss : null
  }

  nearest(x: number, z: number): Enemy | null {
    let best: Enemy | null = null
    let bestD = Infinity
    for (const enemy of this.pool) {
      if (!enemy.active) continue
      const d = (enemy.x - x) ** 2 + (enemy.z - z) ** 2
      if (d < bestD) {
        bestD = d
        best = enemy
      }
    }
    return best
  }

  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number) {
    let best: { enemy: Enemy; t: number; weak: boolean; blocked: boolean } | null = null
    for (const enemy of this.pool) {
      if (!enemy.active || enemy.spawnT > 0 || enemy.state === 'dead') continue
      const body = raySphere(ox, oy, oz, dx, dy, dz, enemy.x, enemy.centerY, enemy.z, enemy.radius)
      if (body > maxT) continue
      let weak = false
      if (enemy.kind === 'boss' || enemy.kind === 'caster') {
        enemy.eyeWorld(_eye)
        const eyeR = enemy.kind === 'boss' ? 0.55 : 0.34
        const eyeT = raySphere(ox, oy, oz, dx, dy, dz, _eye.x, _eye.y, _eye.z, eyeR)
        if (eyeT < body && eyeT <= maxT) weak = true
      }
      const fx = -Math.sin(enemy.yaw)
      const fz = -Math.cos(enemy.yaw)
      const blocked = enemy.kind === 'bulwark' && !weak && fx * dx + fz * dz < -0.42
      const t = weak ? Math.min(body, maxT) : body
      if (!best || t < best.t) best = { enemy, t, weak, blocked }
    }
    return best
  }

  update(brain: Brain) {
    const list = this.pool.filter((enemy) => enemy.active)
    for (const enemy of list) this.step(enemy, brain)
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) separate(list[i], list[j])
    }
    for (const enemy of list) {
      const resolved = resolveCircle(enemy.x, enemy.z, enemy.radius * 0.85, brain.boxes)
      enemy.x = resolved.x
      enemy.z = resolved.z
      enemy.group.position.set(enemy.x, enemy.hover, enemy.z)
      enemy.group.rotation.y = enemy.yaw
      this.finishVisual(enemy, brain)
    }
  }

  private step(enemy: Enemy, brain: Brain) {
    const { dt } = brain
    if (enemy.state === 'dead') {
      enemy.deathT -= dt
      const u = 1 - Math.max(0, enemy.deathT) / 0.36
      enemy.hover *= 0.9
      if (enemy.rig) {
        for (const piece of enemy.rig.shards.children) {
          const dir = piece.userData.dir as THREE.Vector3
          piece.position.set(dir.x * u * 1.5, enemy.centerY + dir.y * u * 1.3, dir.z * u * 1.5)
          piece.rotation.x += dt * 5
          piece.rotation.y += dt * 3.5
        }
      }
      if (enemy.deathT <= 0) this.retire(enemy)
      return
    }
    if (enemy.spawnT > 0) {
      enemy.spawnT -= dt
      const k = 1 - Math.max(0, enemy.spawnT) / 0.48
      enemy.group.scale.setScalar(1)
      enemy.ring.scale.setScalar(0.4 + k * 1.5)
      enemy.ringMat.opacity = Math.max(0, enemy.spawnT) * 0.55
      if (enemy.rig) {
        enemy.rig.visual.position.y = (1 - k) * -1.05
        enemy.rig.molten.visible = true
        enemy.rig.moltenMat.opacity = (1 - k) * 0.8
        enemy.rig.molten.scale.setScalar(0.45 + k * 1.15)
      }
      if (enemy.spawnT <= 0) {
        enemy.ring.visible = false
        enemy.state = 'chase'
        enemy.spawnT = 0
        if (enemy.rig) {
          enemy.rig.visual.position.y = 0
          enemy.rig.molten.visible = false
        }
      }
      return
    }
    if (enemy.kind === 'dummy') return
    enemy.cooldown -= dt
    enemy.contact -= dt
    if (enemy.kind === 'skitter') this.skitter(enemy, brain)
    else if (enemy.kind === 'caster') this.caster(enemy, brain)
    else if (enemy.kind === 'bulwark') this.bulwark(enemy, brain)
    else this.stepBoss(enemy, brain)
    enemy.x += enemy.vx * dt
    enemy.z += enemy.vz * dt
  }

  private skitter(enemy: Enemy, brain: Brain) {
    const dx = brain.px - enemy.x
    const dz = brain.pz - enemy.z
    const dist = Math.hypot(dx, dz) || 1
    face(enemy, brain.px, brain.pz, enemy.state === 'lunge' ? 0 : 7, brain.dt)
    if (enemy.state === 'chase') {
      const dir = steer(enemy, brain.px, brain.pz, brain.boxes)
      const speed = 4.7
      enemy.vx = dir.x * speed
      enemy.vz = dir.z * speed
      enemy.ring.visible = false
      if (dist < 6.4 && enemy.cooldown <= 0) {
        enemy.state = 'windup'
        enemy.timer = 0.46
        enemy.vx = 0
        enemy.vz = 0
      }
    } else if (enemy.state === 'windup') {
      enemy.vx = 0
      enemy.vz = 0
      showRing(enemy, HEX.chartreuse, 1.2, 0.55 + Math.sin(brain.time * 22) * 0.35)
      enemy.timer -= brain.dt
      if (enemy.timer <= 0) {
        const lx = dx / dist
        const lz = dz / dist
        enemy.vx = lx * 15
        enemy.vz = lz * 15
        enemy.state = 'lunge'
        enemy.timer = 0.22
        enemy.didHit = false
        enemy.ring.visible = false
      }
    } else if (enemy.state === 'lunge') {
      if (!enemy.didHit && dist < enemy.radius + 0.55) {
        brain.hurt(14 * enemy.dmgScale, enemy.x, enemy.z)
        enemy.didHit = true
      }
      enemy.timer -= brain.dt
      if (enemy.timer <= 0) {
        enemy.state = 'recover'
        enemy.timer = 0.36
        enemy.vx = 0
        enemy.vz = 0
        enemy.cooldown = 1.05
      }
    } else {
      enemy.vx = 0
      enemy.vz = 0
      enemy.timer -= brain.dt
      if (enemy.timer <= 0) enemy.state = 'chase'
    }
  }

  private caster(enemy: Enemy, brain: Brain) {
    const dx = brain.px - enemy.x
    const dz = brain.pz - enemy.z
    const dist = Math.hypot(dx, dz) || 1
    face(enemy, brain.px, brain.pz, 2.4, brain.dt)
    if (enemy.state === 'windup') {
      enemy.vx *= 0.9
      enemy.vz *= 0.9
      showRing(enemy, HEX.carmine, 1.05, 0.45 + Math.sin(brain.time * 26) * 0.4)
      if (enemy.glow) enemy.glow.emissiveIntensity = 1.4 + Math.sin(brain.time * 28) * 1.6
      enemy.timer -= brain.dt
      if (enemy.timer <= 0) {
        const lead = dist / 17
        const tx = brain.px + brain.pvx * lead * 0.45
        const tz = brain.pz + brain.pvz * lead * 0.45
        const sx = tx - enemy.x
        const sz = tz - enemy.z
        const sl = Math.hypot(sx, sz) || 1
        const ox = enemy.x + (sx / sl) * 0.6
        const oz = enemy.z + (sz / sl) * 0.6
        brain.shot(ox, 1.55, oz, sx / sl, 0, sz / sl, 17, 12 * enemy.dmgScale)
        enemy.state = 'recover'
        enemy.timer = 0.38
        enemy.cooldown = 1.25
        enemy.ring.visible = false
        if (enemy.glow) enemy.glow.emissiveIntensity = enemy.glow.userData.baseI
      }
      return
    }
    if (enemy.state === 'recover') {
      enemy.vx = 0
      enemy.vz = 0
      enemy.timer -= brain.dt
      if (enemy.timer <= 0) enemy.state = 'chase'
      return
    }
    let tx = brain.px
    let tz = brain.pz
    if (dist < 8) {
      tx = enemy.x - (dx / dist) * 4
      tz = enemy.z - (dz / dist) * 4
    } else if (dist < 15) {
      tx = enemy.x + -dz / dist * 3
      tz = enemy.z + dx / dist * 3
    }
    const dir = steer(enemy, tx, tz, brain.boxes)
    enemy.vx = dir.x * 2.5
    enemy.vz = dir.z * 2.5
    enemy.ring.visible = false
    if (enemy.cooldown <= 0 && dist < 24) {
      enemy.state = 'windup'
      enemy.timer = 0.56
    }
  }

  private bulwark(enemy: Enemy, brain: Brain) {
    const dx = brain.px - enemy.x
    const dz = brain.pz - enemy.z
    const dist = Math.hypot(dx, dz) || 1
    const turning = enemy.state === 'windup' ? 0.35 : 1.35
    face(enemy, brain.px, brain.pz, turning, brain.dt)
    if (enemy.contact <= 0 && dist < enemy.radius + 0.45) {
      brain.hurt(8 * enemy.dmgScale, enemy.x, enemy.z)
      enemy.contact = 0.8
    }
    if (enemy.state === 'windup') {
      enemy.vx = 0
      enemy.vz = 0
      showRing(enemy, HEX.ember, 3.6, 0.4 + Math.sin(brain.time * 16) * 0.25)
      enemy.timer -= brain.dt
      if (enemy.timer <= 0) {
        enemy.state = 'slam'
        enemy.timer = 0.16
        enemy.didHit = false
      }
      return
    }
    if (enemy.state === 'slam') {
      enemy.vx = 0
      enemy.vz = 0
      showRing(enemy, HEX.carmine, 3.6, 0.95)
      if (!enemy.didHit && dist < 3.6) {
        brain.hurt(26 * enemy.dmgScale, enemy.x, enemy.z)
        enemy.didHit = true
      }
      enemy.timer -= brain.dt
      if (enemy.timer <= 0) {
        enemy.state = 'recover'
        enemy.timer = 0.55
        enemy.cooldown = 1.7
        enemy.ring.visible = false
      }
      return
    }
    if (enemy.state === 'recover') {
      enemy.vx = 0
      enemy.vz = 0
      enemy.timer -= brain.dt
      if (enemy.timer <= 0) enemy.state = 'chase'
      return
    }
    const dir = steer(enemy, brain.px, brain.pz, brain.boxes)
    enemy.vx = dir.x * 2.15
    enemy.vz = dir.z * 2.15
    if (dist < 5 && enemy.cooldown <= 0) {
      enemy.state = 'windup'
      enemy.timer = 0.74
      enemy.vx = 0
      enemy.vz = 0
    }
  }

  private stepBoss(enemy: Enemy, brain: Brain) {
    const dx = brain.px - enemy.x
    const dz = brain.pz - enemy.z
    const dist = Math.hypot(dx, dz) || 1
    const phase = enemy.hp / enemy.maxHp
    face(enemy, brain.px, brain.pz, enemy.state === 'windup' ? 0.35 : 0.75, brain.dt)
    if (enemy.contact <= 0 && dist < enemy.radius + 0.4) {
      brain.hurt(12 * enemy.dmgScale, enemy.x, enemy.z)
      enemy.contact = 0.7
    }
    if (enemy.beam) enemy.beam.visible = false
    if (enemy.state === 'chase' || enemy.state === 'approach') {
      const desired = dist > 11 ? 1 : dist < 7.5 ? -1 : 0
      const dir = steer(enemy, brain.px, brain.pz, brain.boxes)
      enemy.vx = dir.x * 2.3 * desired
      enemy.vz = dir.z * 2.3 * desired
      if (desired < 0) {
        enemy.vx = -dx / dist * 2.3
        enemy.vz = -dz / dist * 2.3
      }
      enemy.ring.visible = false
      enemy.timer -= brain.dt
      if (enemy.timer <= 0) {
        enemy.pattern = pickPattern(phase, brain.alive)
        enemy.state = 'windup'
        const wind = enemy.pattern === 'beam' ? 0.9 : enemy.pattern === 'slam' ? 0.84 : enemy.pattern === 'summon' ? 0.4 : 0.64
        enemy.timer = wind * (phase < 0.34 ? 0.72 : 1)
        enemy.lockX = brain.px
        enemy.lockZ = brain.pz
        enemy.didHit = false
      }
      return
    }
    enemy.vx = 0
    enemy.vz = 0
    if (enemy.state === 'windup') {
      if (enemy.pattern === 'slam') showRing(enemy, HEX.carmine, 6.8, 0.45 + Math.sin(brain.time * 14) * 0.2)
      else if (enemy.pattern === 'beam') this.placeBeam(enemy, enemy.lockX, enemy.lockZ, false)
      else if (enemy.pattern === 'volley') {
        enemy.ring.visible = false
        if (enemy.glow) enemy.glow.emissiveIntensity = 2 + Math.sin(brain.time * 30) * 1.5
      } else enemy.ring.visible = false
      enemy.timer -= brain.dt
      if (enemy.timer <= 0) this.releaseBoss(enemy, brain)
      return
    }
    if (enemy.state === 'fire') {
      if (enemy.pattern === 'slam') {
        showRing(enemy, HEX.ember, 6.8, 0.95)
        if (!enemy.didHit && dist < 6.8) {
          brain.hurt(30 * enemy.dmgScale, enemy.x, enemy.z)
          enemy.didHit = true
        }
      } else if (enemy.pattern === 'beam') {
        this.placeBeam(enemy, enemy.lockX, enemy.lockZ, true)
        const gap = distPointSeg(brain.px, brain.pz, enemy.x, enemy.z, enemy.lockX, enemy.lockZ)
        if (!enemy.didHit && gap < 1.15) {
          brain.hurt(24 * enemy.dmgScale, enemy.x, enemy.z)
          enemy.didHit = true
        }
      }
      enemy.timer -= brain.dt
      if (enemy.timer <= 0) {
        enemy.state = 'recover'
        enemy.timer = phase < 0.34 ? 0.45 : 0.7
        enemy.ring.visible = false
        if (enemy.beam) enemy.beam.visible = false
        if (enemy.glow) enemy.glow.emissiveIntensity = enemy.glow.userData.baseI
      }
      return
    }
    enemy.timer -= brain.dt
    enemy.ring.visible = false
    if (enemy.timer <= 0) {
      enemy.state = 'approach'
      enemy.timer = phase < 0.34 ? 0.55 : 1.05
    }
  }

  private releaseBoss(enemy: Enemy, brain: Brain) {
    if (enemy.pattern === 'volley') {
      const gap = Math.random() * Math.PI * 2
      const count = 10
      for (let i = 2; i < count; i++) {
        const angle = gap + (i / count) * Math.PI * 2
        const dx = Math.cos(angle)
        const dz = Math.sin(angle)
        brain.shot(enemy.x + dx * 2.5, 2.15, enemy.z + dz * 2.5, dx, 0, dz, 12.5, 11 * enemy.dmgScale)
      }
      enemy.state = 'recover'
      enemy.timer = 0.75
      enemy.ring.visible = false
      if (enemy.glow) enemy.glow.emissiveIntensity = enemy.glow.userData.baseI
      return
    }
    if (enemy.pattern === 'summon') {
      this.spawn('skitter', enemy.x + 2.4, enemy.z + 1.2, enemy.wave)
      this.spawn('skitter', enemy.x - 2.4, enemy.z - 1.1, enemy.wave)
      enemy.state = 'recover'
      enemy.timer = 0.5
      return
    }
    enemy.state = 'fire'
    enemy.timer = enemy.pattern === 'beam' ? 0.34 : 0.16
    enemy.didHit = false
  }

  private placeBeam(enemy: Enemy, tx: number, tz: number, hot: boolean) {
    if (!enemy.beam || !enemy.beamMat) return
    const dx = tx - enemy.x
    const dz = tz - enemy.z
    const len = Math.hypot(dx, dz) || 0.001
    enemy.beam.visible = true
    enemy.beam.position.set(enemy.x, 0.08, enemy.z)
    enemy.beam.scale.set(1, 1, len)
    _eye.set(dx / len, 0, dz / len)
    enemy.beam.quaternion.setFromUnitVectors(BEAM_FWD, _eye)
    enemy.beamMat.color.setHex(hot ? HEX.carmine : HEX.bone)
    enemy.beamMat.opacity = hot ? 0.95 : 0.55
  }

  private finishVisual(enemy: Enemy, brain: Brain) {
    const flashing = enemy.hitFlash > 0
    if (flashing) enemy.hitFlash -= brain.dt
    const rig = enemy.rig
    if (enemy.glow) {
      if (flashing) enemy.glow.emissive.setHex(0xfff6ea)
      else if (enemy.hitFlash <= 0) {
        enemy.glow.emissive.copy(enemy.glow.userData.base)
        enemy.glow.emissiveIntensity = enemy.glow.userData.baseI
      }
    }
    if (rig) {
      for (const material of rig.shells) {
        material.emissive.setHex(flashing ? 0xfff1e0 : 0x000000)
        material.emissiveIntensity = flashing ? 0.55 : 0
      }
      if (enemy.spawnT <= 0 && enemy.state !== 'dead') {
        rig.visual.position.y = 0
        rig.visual.position.z = enemy.hitFlash * 0.28
        rig.visual.rotation.x = -enemy.hitFlash * 0.6
      }
    }
    if (enemy.kind === 'skitter' && enemy.state === 'windup' && enemy.glow && !flashing) {
      enemy.glow.emissiveIntensity = 1.5 + Math.sin(brain.time * 24) * 1.2
    }
    if (enemy.kind === 'caster' && enemy.state === 'windup' && enemy.glow && !flashing) {
      enemy.glow.emissiveIntensity = 1.5 + Math.sin(brain.time * 28) * 0.7
    }
    const dx = brain.px - enemy.x
    const dz = brain.pz - enemy.z
    enemy.bar.rotation.y = Math.atan2(dx, dz) - enemy.yaw
    enemy.syncBar()
    const moving = enemy.state === 'chase' || enemy.state === 'lunge'
    const rate = enemy.state === 'lunge' ? 14 : moving ? 8 : 2.2
    for (const limb of enemy.limbs) {
      if (limb.userData.arm) {
        const side = limb.userData.arm as number
        limb.rotation.z = side * (0.25 + Math.sin(brain.time * 0.8) * 0.14)
        limb.rotation.x = Math.sin(brain.time * 0.9 + side) * 0.12
        continue
      }
      const phase = (limb.userData.gait as number) ?? 0
      const lift = Math.sin(brain.time * rate + phase)
      const amp = enemy.kind === 'bulwark' ? 0.28 : 0.5
      limb.rotation.x = ((limb.userData.baseX as number) ?? 0) + lift * amp
      const knee = limb.children.find((child) => child.userData.knee)
      if (knee) knee.rotation.x = Math.max(0, -lift) * 0.95
    }
    if (enemy.kind === 'caster') enemy.hover = Math.sin(brain.time * 2.1 + enemy.x) * 0.07
    else if (enemy.kind === 'boss') enemy.hover = Math.sin(brain.time * 1.3) * 0.05
    else enemy.hover = 0
    if (rig?.robe && enemy.spawnT <= 0) {
      const { attr, base } = rig.robe
      const pos = attr.array as Float32Array
      for (let i = 0; i < base.length; i += 3) {
        const y = base[i + 1]
        pos[i] = base[i] + Math.sin(brain.time * 2.1 + y * 3.2) * 0.028
        pos[i + 1] = y
        pos[i + 2] = base[i + 2] + Math.sin(brain.time * 1.6 + y * 2.4 + 1.2) * 0.02
      }
      attr.needsUpdate = true
    }
    if (rig?.wear) {
      const worn = 1 - enemy.hp / Math.max(1, enemy.maxHp)
      rig.wear.opacity = worn * 0.9
      rig.wear.emissiveIntensity = 0.15 + worn
    }
    enemy.group.traverse((child) => {
      if (child.userData.orbit) child.rotation.y = brain.time * 0.45
      if (child.userData.spin) child.rotation.y = brain.time * 0.7
      if (child.userData.hand) {
        const hand = child.userData.hand as number
        child.position.y = 1.15 + Math.sin(brain.time * 2.4 + hand) * 0.06
      }
      if (child.userData.mote != null) {
        const shift = (brain.time * 0.32 + (child.userData.mote as number)) % 1
        child.position.y = (child.userData.baseY as number) + shift * 0.85
      }
    })
    if (enemy.kind === 'boss' && enemy.glow && enemy.hitFlash <= 0) {
      const phase = enemy.hp / Math.max(1, enemy.maxHp)
      const hot = phase < 0.5
      enemy.glow.emissiveIntensity = hot ? 1.45 : 0.45
      if (rig?.cracks) rig.cracks.visible = hot
    }
  }
}

const BEAM_FWD = new THREE.Vector3(0, 0, 1)

function face(enemy: Enemy, tx: number, tz: number, rate: number, dt: number) {
  if (rate <= 0) return
  const target = yawTo(enemy.x, enemy.z, tx, tz)
  let diff = target - enemy.yaw
  diff = Math.atan2(Math.sin(diff), Math.cos(diff))
  const max = rate * dt
  if (diff > max) diff = max
  else if (diff < -max) diff = -max
  enemy.yaw += diff
}

function steer(enemy: Enemy, tx: number, tz: number, boxes: AABB[]) {
  let dx = tx - enemy.x
  let dz = tz - enemy.z
  const len = Math.hypot(dx, dz) || 1
  dx /= len
  dz /= len
  const radius = enemy.radius
  if (!circleBlocked(enemy.x + dx * 1.35, enemy.z + dz * 1.35, radius, boxes)) return { x: dx, z: dz }
  const lx = -dz
  const lz = dx
  if (!circleBlocked(enemy.x + lx * 1.35, enemy.z + lz * 1.35, radius, boxes)) return { x: lx, z: lz }
  return { x: dz, z: -dx }
}

function separate(a: Enemy, b: Enemy) {
  const dx = a.x - b.x
  const dz = a.z - b.z
  const min = (a.radius + b.radius) * 0.85
  const d2 = dx * dx + dz * dz
  if (d2 >= min * min || d2 < 1e-6) return
  const d = Math.sqrt(d2)
  const push = (min - d) / d * 0.5
  a.x += dx * push
  a.z += dz * push
  b.x -= dx * push
  b.z -= dz * push
}

function showRing(enemy: Enemy, color: number, radius: number, opacity: number) {
  enemy.ring.visible = true
  enemy.ringMat.color.setHex(color)
  enemy.ringMat.opacity = Math.min(0.38, opacity * 0.42)
  enemy.ring.scale.setScalar(radius)
}

function pickPattern(phase: number, alive: number) {
  const options = phase > 0.62
    ? ['volley', 'slam', 'volley']
    : phase > 0.32
      ? ['volley', 'beam', 'slam', 'summon']
      : ['beam', 'volley', 'slam', 'beam']
  let pattern = options[Math.floor(Math.random() * options.length)]
  if (pattern === 'summon' && alive > 8) pattern = 'volley'
  return pattern
}

function dress(enemy: Enemy, kind: EnemyKind, simple: boolean) {
  enemy.kind = kind
  const figure = buildFigure(kind, simple)
  enemy.rig = figure
  enemy.glow = figure.glow
  enemy.limbs = figure.limbs
  enemy.group.add(figure.visual, figure.shards, figure.molten)
  if (kind === 'skitter') {
    enemy.radius = 0.78
    enemy.height = 0.72
    enemy.centerY = 0.34
    enemy.eye.set(0, 0.38, -0.5)
  } else if (kind === 'caster') {
    enemy.radius = 0.48
    enemy.height = 2.25
    enemy.centerY = 1.2
    enemy.eye.set(0, 1.72, -0.22)
  } else if (kind === 'bulwark') {
    enemy.radius = 0.95
    enemy.height = 1.85
    enemy.centerY = 1
    enemy.eye.set(0, 1.42, -0.1)
  } else if (kind === 'boss') {
    enemy.radius = 1.9
    enemy.height = 4.8
    enemy.centerY = 2.3
    enemy.eye.set(0, 2.55, -0.7)
    enemy.beamMat = new THREE.MeshBasicMaterial({
      color: HEX.carmine,
      transparent: true,
      opacity: 0.4,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const beamGeo = new THREE.BoxGeometry(0.22, 0.04, 1)
    beamGeo.translate(0, 0, 0.5)
    enemy.beam = new THREE.Mesh(beamGeo, enemy.beamMat)
    enemy.beam.visible = false
    enemy.group.parent?.add(enemy.beam)
  } else {
    enemy.radius = 0.5
    enemy.height = 1.7
    enemy.centerY = 1
    enemy.eye.set(0, 1.2, -0.16)
  }
}

