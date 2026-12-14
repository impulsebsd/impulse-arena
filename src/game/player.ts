import type { AABB } from './types'
import { moveBody } from './collision'
import { clamp, damp, forwardOf } from './util'

export interface StepFlags {
  jumped: boolean
  dashed: boolean
  landed: boolean
}

export class Player {
  x = 0
  y = 0
  z = 0
  vx = 0
  vy = 0
  vz = 0
  yaw = 0
  pitch = 0
  hp = 100
  shield = 0
  grounded = true
  alive = true
  dashT = 0
  dashCd = 0
  coyote = 0
  invulnUntil = 0
  bob = 0
  bobAmp = 0
  visualRecoil = 0
  trauma = 0
  fovKick = 0
  readonly radius = 0.36
  readonly height = 1.66
  readonly eye = 1.5

  reset(x: number, z: number, yaw: number) {
    this.x = x
    this.y = 0
    this.z = z
    this.vx = 0
    this.vy = 0
    this.vz = 0
    this.yaw = yaw
    this.pitch = 0
    this.hp = 100
    this.shield = 0
    this.grounded = true
    this.alive = true
    this.dashT = 0
    this.dashCd = 0
    this.coyote = 0
    this.invulnUntil = 0
    this.bob = 0
    this.bobAmp = 0
    this.visualRecoil = 0
    this.trauma = 0
    this.fovKick = 0
  }

  applyLook(dx: number, dy: number, sensitivity: number, invertY: boolean) {
    const sens = 0.00215 * sensitivity
    this.yaw -= dx * sens
    const ySign = invertY ? -1 : 1
    this.pitch -= dy * sens * ySign
    this.pitch = clamp(this.pitch, -1.25, 1.25)
  }

  kick(pitch: number, visual: number, shake: number, fov: number) {
    this.pitch = clamp(this.pitch - pitch, -1.25, 1.25)
    this.visualRecoil = Math.min(0.18, this.visualRecoil + visual)
    this.trauma = Math.min(1, this.trauma + shake)
    this.fovKick = Math.min(8, this.fovKick + fov)
  }

  update(
    dt: number,
    moveX: number,
    moveZ: number,
    jump: boolean,
    dash: boolean,
    boxes: AABB[],
    haste: boolean,
    pits: { minX: number; maxX: number; minZ: number; maxZ: number; y: number }[] = [],
  ): StepFlags {
    const flags: StepFlags = { jumped: false, dashed: false, landed: false }
    const forward = forwardOf(this.yaw)
    const rightX = Math.cos(this.yaw)
    const rightZ = -Math.sin(this.yaw)
    let wishX = forward.x * moveZ + rightX * moveX
    let wishZ = forward.z * moveZ + rightZ * moveX
    const wish = Math.hypot(wishX, wishZ)
    if (wish > 1) {
      wishX /= wish
      wishZ /= wish
    }
    const speed = (haste ? 10.1 : 7.6)
    if (dash && this.dashCd <= 0 && this.alive) {
      const dx = wish > 0.1 ? wishX : forward.x
      const dz = wish > 0.1 ? wishZ : forward.z
      const mag = Math.hypot(dx, dz) || 1
      this.vx = (dx / mag) * 17.5
      this.vz = (dz / mag) * 17.5
      this.dashT = 0.16
      this.dashCd = haste ? 0.7 : 1.12
      this.invulnUntil = performance.now() + 160
      flags.dashed = true
    }

    if (this.dashT > 0) {
      this.dashT -= dt
    } else {
      const rate = this.grounded ? 16 : 2.4
      this.vx = damp(this.vx, wishX * speed, rate, dt)
      this.vz = damp(this.vz, wishZ * speed, rate, dt)
    }
    if (this.dashCd > 0) this.dashCd -= dt

    if (this.grounded) this.coyote = 0.1
    else this.coyote -= dt
    if (jump && this.coyote > 0 && this.alive) {
      this.vy = 8.6
      this.grounded = false
      this.coyote = 0
      flags.jumped = true
    }

    const beforeVy = this.vy
    this.vy -= 28 * dt
    const wasGrounded = this.grounded
    const moved = moveBody(this.x, this.y, this.z, this.vx, this.vy, this.vz, this.radius, this.height, boxes, dt, pits)
    this.x = moved.x
    this.y = moved.y
    this.z = moved.z
    this.vy = moved.vy
    this.grounded = moved.grounded
    if (!wasGrounded && this.grounded && beforeVy < -7) flags.landed = true

    const planar = Math.hypot(this.vx, this.vz)
    if (this.grounded && planar > 0.8) this.bob += dt * planar * 1.55
    this.bobAmp = damp(this.bobAmp, this.grounded && planar > 0.8 ? 1 : 0, 8, dt)
    this.visualRecoil = damp(this.visualRecoil, 0, 10, dt)
    this.trauma = damp(this.trauma, 0, 4.2, dt)
    this.fovKick = damp(this.fovKick, 0, 7, dt)
    return flags
  }

  hurt(amount: number, now: number): 'dodge' | 'shield' | 'health' | 'dead' {
    if (!this.alive) return 'dead'
    if (now < this.invulnUntil) return 'dodge'
    let rest = amount
    if (this.shield > 0) {
      const absorbed = Math.min(this.shield, rest)
      this.shield -= absorbed
      rest -= absorbed
      if (rest <= 0) {
        this.invulnUntil = now + 180
        return 'shield'
      }
    }
    this.hp = Math.max(0, this.hp - rest)
    this.invulnUntil = now + 640
    this.trauma = Math.min(1, this.trauma + 0.45)
    if (this.hp <= 0) {
      this.alive = false
      this.hp = 0
      return 'dead'
    }
    return 'health'
  }
}
