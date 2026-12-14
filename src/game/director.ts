import type { EnemyKind } from './types'

export type Phase = 'drill' | 'warmup' | 'combat' | 'clear'

export interface WaveEntry {
  kind: EnemyKind
  count: number
}

export function planWave(wave: number): { entries: WaveEntry[]; boss: boolean } {
  if (wave > 0 && wave % 5 === 0) {
    const tier = wave / 5
    return {
      boss: true,
      entries: [
        { kind: 'boss', count: 1 },
        { kind: 'caster', count: Math.min(5, tier + 2) },
        { kind: 'skitter', count: Math.min(6, tier + 2) },
      ],
    }
  }
  let skitter = 4 + Math.floor(wave * 1.35)
  const caster = wave >= 2 ? 2 + Math.floor((wave - 1) / 2) : 0
  const bulwark = wave >= 3 ? 1 + Math.floor((wave - 2) / 2) : 0
  while (skitter + caster + bulwark > 16) skitter -= 1
  const entries: WaveEntry[] = []
  if (skitter > 0) entries.push({ kind: 'skitter', count: skitter })
  if (caster > 0) entries.push({ kind: 'caster', count: caster })
  if (bulwark > 0) entries.push({ kind: 'bulwark', count: bulwark })
  return { entries, boss: false }
}

export class Director {
  wave = 0
  phase: Phase = 'drill'
  timer = 0
  private queue: EnemyKind[] = []
  private drip = 0
  private announced = false

  begin(drill: boolean) {
    this.wave = 0
    this.queue = []
    this.drip = 0
    this.announced = false
    if (drill) {
      this.phase = 'drill'
      this.timer = 0
    } else {
      this.phase = 'warmup'
      this.timer = 1.25
    }
  }

  leaveDrill() {
    if (this.phase !== 'drill') return
    this.phase = 'warmup'
    this.timer = 1.15
    this.announced = false
  }

  update(dt: number, alive: number, spawn: (kind: EnemyKind) => boolean, hooks: {
    onWarmup: (wave: number, boss: boolean) => void
    onClear: (wave: number) => void
    onWave: (wave: number, boss: boolean) => void
  }) {
    if (this.phase === 'drill') return
    if (this.phase === 'warmup') {
      if (!this.announced) {
        this.announced = true
        hooks.onWarmup(1, false)
      }
      this.timer -= dt
      if (this.timer <= 0) this.startWave(hooks)
      return
    }
    if (this.phase === 'combat') {
      if (this.queue.length > 0) {
        this.drip -= dt
        if (this.drip <= 0) {
          const kind = this.queue.shift()!
          spawn(kind)
          this.drip = kind === 'boss' ? 0.45 : 0.28
        }
      } else if (alive === 0) {
        this.phase = 'clear'
        this.timer = 1.45
        hooks.onClear(this.wave)
      }
      return
    }
    if (this.phase === 'clear') {
      this.timer -= dt
      if (this.timer <= 0) {
        this.phase = 'warmup'
        this.timer = 1.3
        this.announced = false
        const next = planWave(this.wave + 1)
        hooks.onWarmup(this.wave + 1, next.boss)
        this.announced = true
      }
    }
  }

  private startWave(hooks: { onWave: (wave: number, boss: boolean) => void }) {
    this.wave += 1
    const plan = planWave(this.wave)
    this.queue = []
    for (const entry of plan.entries) {
      for (let i = 0; i < entry.count; i++) this.queue.push(entry.kind)
    }
    this.drip = 0.15
    this.phase = 'combat'
    hooks.onWave(this.wave, plan.boss)
  }
}
