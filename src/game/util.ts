import type { AABB } from './types'

export const HEX = {
  ink: 0x140e10,
  fog: 0x1a1214,
  floor: 0x2c2623,
  wall: 0x3d342f,
  bone: 0xf0e6d4,
  carmine: 0xe23b32,
  ember: 0xff6b3d,
  chartreuse: 0xd6f25c,
  nickel: 0xc8c2b6,
  iron: 0x4a403a,
  slag: 0x6a5b52,
  deep: 0x120e10,
}

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t

export const damp = (current: number, target: number, speed: number, dt: number) =>
  lerp(current, target, 1 - Math.exp(-speed * dt))

export const yawTo = (x: number, z: number, tx: number, tz: number) =>
  Math.atan2(-(tx - x), -(tz - z))

export function forwardOf(yaw: number): { x: number; z: number } {
  return { x: -Math.sin(yaw), z: -Math.cos(yaw) }
}

export function aimDirection(yaw: number, pitch: number, out: { set: (x: number, y: number, z: number) => void }) {
  const cp = Math.cos(pitch)
  const sp = Math.sin(pitch)
  out.set(-Math.sin(yaw) * cp, sp, -Math.cos(yaw) * cp)
}

export function formatScore(n: number): string {
  return Math.max(0, Math.floor(n)).toLocaleString('en-US')
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${m}:${r.toString().padStart(2, '0')}`
}

export function rgbOf(hex: number): [number, number, number] {
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255]
}

export function insideXZ(b: AABB, x: number, z: number, pad = 0): boolean {
  return x > b.minX + pad && x < b.maxX - pad && z > b.minZ + pad && z < b.maxZ - pad
}
