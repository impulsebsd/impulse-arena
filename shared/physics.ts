import type { AABB } from '../src/game/types'
import { moveBody, type Pit } from '../src/game/collision'
import { clamp, forwardOf } from '../src/game/util'

export const TICK_HZ = 25
export const TICK_DT = 1 / TICK_HZ

export const PAWN = {
  radius: 0.36,
  height: 1.66,
  eye: 1.5,
  speed: 7.6,
  haste: 10.1,
  dash: 17.5,
  dashTime: 0.16,
  dashCd: 1.12,
  dashCdHaste: 0.7,
  jump: 8.6,
  gravity: 28,
}

export interface Pawn {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  yaw: number
  pitch: number
  grounded: boolean
  dashT: number
  dashCd: number
  coyote: number
}

export interface PawnInput {
  moveX: number
  moveZ: number
  yaw: number
  pitch: number
  jump: boolean
  dash: boolean
  haste: boolean
}

export interface PawnFlags {
  jumped: boolean
  dashed: boolean
}

export function makePawn(x: number, z: number, yaw: number): Pawn {
  return {
    x,
    y: 0,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw,
    pitch: 0,
    grounded: true,
    dashT: 0,
    dashCd: 0,
    coyote: 0,
  }
}

/** Same integration the single-player pawn uses, on a fixed tick. */
export function stepPawn(pawn: Pawn, input: PawnInput, boxes: AABB[], dt: number, pits: Pit[] = []): PawnFlags {
  const flags: PawnFlags = { jumped: false, dashed: false }
  pawn.yaw = input.yaw
  pawn.pitch = clamp(input.pitch, -1.25, 1.25)
  const forward = forwardOf(pawn.yaw)
  const rightX = Math.cos(pawn.yaw)
  const rightZ = -Math.sin(pawn.yaw)
  let wishX = forward.x * input.moveZ + rightX * input.moveX
  let wishZ = forward.z * input.moveZ + rightZ * input.moveX
  const wish = Math.hypot(wishX, wishZ)
  if (wish > 1) {
    wishX /= wish
    wishZ /= wish
  }
  const speed = input.haste ? PAWN.haste : PAWN.speed
  if (input.dash && pawn.dashCd <= 0) {
    const dx = wish > 0.1 ? wishX : forward.x
    const dz = wish > 0.1 ? wishZ : forward.z
    const mag = Math.hypot(dx, dz) || 1
    pawn.vx = (dx / mag) * PAWN.dash
    pawn.vz = (dz / mag) * PAWN.dash
    pawn.dashT = PAWN.dashTime
    pawn.dashCd = input.haste ? PAWN.dashCdHaste : PAWN.dashCd
    flags.dashed = true
  }
  if (pawn.dashT > 0) pawn.dashT -= dt
  else {
    const rate = pawn.grounded ? 16 : 2.4
    const blend = 1 - Math.exp(-rate * dt)
    pawn.vx += (wishX * speed - pawn.vx) * blend
    pawn.vz += (wishZ * speed - pawn.vz) * blend
  }
  if (pawn.dashCd > 0) pawn.dashCd -= dt
  if (pawn.grounded) pawn.coyote = 0.1
  else pawn.coyote -= dt
  if (input.jump && pawn.coyote > 0) {
    pawn.vy = PAWN.jump
    pawn.grounded = false
    pawn.coyote = 0
    flags.jumped = true
  }
  pawn.vy -= PAWN.gravity * dt
  const moved = moveBody(pawn.x, pawn.y, pawn.z, pawn.vx, pawn.vy, pawn.vz, PAWN.radius, PAWN.height, boxes, dt, pits)
  pawn.x = moved.x
  pawn.y = moved.y
  pawn.z = moved.z
  pawn.vy = moved.vy
  pawn.grounded = moved.grounded
  return flags
}
