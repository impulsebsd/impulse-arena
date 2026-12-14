export type WeaponId = 'rivet' | 'cinder' | 'lance'

export interface WeaponDef {
  id: WeaponId
  name: string
  kind: 'hitscan' | 'bolt'
  damage: number
  pellets: number
  spread: number
  range: number
  rate: number
  magSize: number
  reserveStart: number
  reload: number
  recoil: number
  visual: number
  shake: number
  fov: number
  speed: number
  splash: number
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  rivet: {
    id: 'rivet',
    name: 'Rivet',
    kind: 'hitscan',
    damage: 15,
    pellets: 1,
    spread: 0.004,
    range: 80,
    rate: 10,
    magSize: 30,
    reserveStart: 90,
    reload: 1.2,
    recoil: 0.012,
    visual: 0.02,
    shake: 0.08,
    fov: 0.7,
    speed: 0,
    splash: 0,
  },
  cinder: {
    id: 'cinder',
    name: 'Cinder',
    kind: 'hitscan',
    damage: 8,
    pellets: 7,
    spread: 0.13,
    range: 18,
    rate: 1.15,
    magSize: 6,
    reserveStart: 24,
    reload: 1.55,
    recoil: 0.03,
    visual: 0.055,
    shake: 0.28,
    fov: 3.4,
    speed: 0,
    splash: 0,
  },
  lance: {
    id: 'lance',
    name: 'Lance',
    kind: 'bolt',
    damage: 46,
    pellets: 1,
    spread: 0.008,
    range: 70,
    rate: 1.05,
    magSize: 5,
    reserveStart: 16,
    reload: 1.4,
    recoil: 0.02,
    visual: 0.04,
    shake: 0.16,
    fov: 1.5,
    speed: 46,
    splash: 2.6,
  },
}

export const WEAPON_ORDER: WeaponId[] = ['rivet', 'cinder', 'lance']

export const AMMO_CAP: Record<WeaponId, number> = { rivet: 180, cinder: 48, lance: 32 }

export const AMMO_GRANT: Record<WeaponId, number> = { rivet: 36, cinder: 8, lance: 6 }

export function weaponIndex(id: WeaponId): number {
  const index = WEAPON_ORDER.indexOf(id)
  return index < 0 ? 0 : index
}
