import type { MapId, Mode, ScoreRow, Settings, WeaponId } from './types'
import { MAP_LIST, mapName } from './types'
import { formatScore } from './util'

export interface DrillSteps {
  move: boolean
  look: boolean
  fire: boolean
  dash: boolean
  jump: boolean
}

export interface HudState {
  hp: number
  shield: number
  score: number
  combo: number
  wave: number
  weapon: string
  weaponId: WeaponId
  mag: number
  reserve: number
  reloading: boolean
  dash: number
  spread: number
  auto: boolean
  buffs: { name: string; left: number }[]
  locked: boolean
  touch: boolean
}

export interface Results {
  score: number
  wave: number
  combo: number
  kills: number
  accuracy: number
  time: string
  map: string
  rank: number | null
  rows: ScoreRow[]
}

interface Handlers {
  onPlay: () => void
  onDrill: () => void
  onSkip: () => void
  onPause: () => void
  onResume: () => void
  onQuit: () => void
  onRetry: () => void
  onMap: (id: MapId) => void
  onOpenSettings: (from: 'title' | 'pause') => void
  onCloseSettings: () => void
  onSettings: (patch: Partial<Settings>) => void
}

export class Ui {
  private readonly handlers: Handlers
  private readonly scoreEl = must<HTMLElement>('score')
  private readonly comboEl = must<HTMLElement>('combo')
  private readonly waveEl = must<HTMLElement>('wave-label')
  private readonly boss = must<HTMLElement>('boss')
  private readonly bossFill = must<HTMLElement>('boss-fill')
  private readonly hpFill = must<HTMLElement>('hp-fill')
  private readonly shieldFill = must<HTMLElement>('shield-fill')
  private readonly hpNum = must<HTMLElement>('hp-num')
  private readonly weaponName = must<HTMLElement>('weapon-name')
  private readonly ammoEl = must<HTMLElement>('ammo')
  private readonly dashFill = must<HTMLElement>('dash-fill')
  private readonly buffs = must<HTMLElement>('buffs')
  private readonly autoBadge = must<HTMLElement>('auto-badge')
  private readonly crosshair = must<HTMLElement>('crosshair')
  private readonly hitmark = must<HTMLElement>('hitmark')
  private readonly hitText = must<HTMLElement>('hit-text')
  private readonly vignette = must<HTMLElement>('vignette')
  private readonly dir = must<HTMLElement>('dir')
  private readonly bannerEl = must<HTMLElement>('banner')
  private readonly bannerKicker = must<HTMLElement>('banner-kicker')
  private readonly bannerTitle = must<HTMLElement>('banner-title')
  private readonly toastEl = must<HTMLElement>('toast')
  private readonly drill = must<HTMLElement>('drill')
  private readonly drillHint = must<HTMLElement>('drill-hint')
  private readonly lockHint = must<HTMLElement>('lockhint')
  private readonly modal = must<HTMLElement>('modal')
  private readonly modalKicker = must<HTMLElement>('modal-kicker')
  private readonly modalTitle = must<HTMLElement>('modal-title')
  private readonly modalBody = must<HTMLElement>('modal-body')
  private readonly modalActions = must<HTMLElement>('modal-actions')
  private readonly settings = must<HTMLElement>('settings')
  private readonly scoresEl = must<HTMLElement>('scores')
  private readonly bestEl = must<HTMLElement>('best-line')
  private readonly stickEl = must<HTMLElement>('stick')
  private readonly knob = must<HTMLElement>('stick-knob')
  private readonly sens = must<HTMLInputElement>('sens')
  private readonly sensOut = must<HTMLElement>('sens-out')
  private readonly invert = must<HTMLInputElement>('invert')
  private readonly quality = must<HTMLSelectElement>('quality')
  private readonly volume = must<HTMLInputElement>('volume')
  private readonly volumeOut = must<HTMLElement>('volume-out')
  private readonly music = must<HTMLInputElement>('music')
  private readonly musicOut = must<HTMLElement>('music-out')
  private readonly auto = must<HTMLInputElement>('autofire')
  private readonly mapCanvas: HTMLCanvasElement
  private readonly mapCtx: CanvasRenderingContext2D
  private readonly pings: HTMLElement
  private readonly pingPool: HTMLElement[] = []
  private bannerTimer = 0
  private toastTimer = 0
  private lastCombo = 1

  constructor(handlers: Handlers) {
    this.handlers = handlers
    const hud = must<HTMLElement>('hud')
    this.mapCanvas = document.createElement('canvas')
    this.mapCanvas.id = 'minimap'
    this.mapCanvas.width = 180
    this.mapCanvas.height = 180
    hud.appendChild(this.mapCanvas)
    const ctx = this.mapCanvas.getContext('2d')
    if (!ctx) throw new Error('Minimap canvas is unavailable')
    this.mapCtx = ctx
    this.pings = document.createElement('div')
    this.pings.id = 'pings'
    hud.appendChild(this.pings)
    for (let i = 0; i < 16; i++) {
      const pip = document.createElement('i')
      pip.className = 'ping'
      pip.hidden = true
      this.pings.append(pip)
      this.pingPool.push(pip)
    }
    must<HTMLButtonElement>('btn-play').addEventListener('click', () => handlers.onPlay())
    must<HTMLButtonElement>('btn-drill').addEventListener('click', () => handlers.onDrill())
    must<HTMLButtonElement>('btn-settings').addEventListener('click', () => handlers.onOpenSettings('title'))
    must<HTMLButtonElement>('btn-settings-close').addEventListener('click', () => handlers.onCloseSettings())
    must<HTMLButtonElement>('btn-skip').addEventListener('click', () => handlers.onSkip())
    must<HTMLButtonElement>('btn-pause').addEventListener('click', () => handlers.onPause())
    for (const info of MAP_LIST) {
      document.querySelector<HTMLButtonElement>(`[data-map="${info.id}"]`)?.addEventListener('click', () => {
        handlers.onMap(info.id)
      })
    }
    this.sens.addEventListener('input', () => {
      this.sensOut.textContent = `${Math.round(Number(this.sens.value) * 100)}%`
      handlers.onSettings({ sensitivity: Number(this.sens.value) })
    })
    this.invert.addEventListener('change', () => handlers.onSettings({ invertY: this.invert.checked }))
    this.quality.addEventListener('change', () => handlers.onSettings({ quality: this.quality.value as Settings['quality'] }))
    this.volume.addEventListener('input', () => {
      this.volumeOut.textContent = `${Math.round(Number(this.volume.value) * 100)}%`
      handlers.onSettings({ volume: Number(this.volume.value) })
    })
    this.music.addEventListener('input', () => {
      this.musicOut.textContent = `${Math.round(Number(this.music.value) * 100)}%`
      handlers.onSettings({ music: Number(this.music.value) })
    })
    this.auto.addEventListener('change', () => {
      handlers.onSettings({ autoFire: this.auto.checked, autoFireTouched: true })
    })
  }

  setTouch(on: boolean) {
    document.documentElement.classList.toggle('touch', on)
  }

  setMode(mode: Mode) {
    document.documentElement.dataset.mode = mode
    if (mode !== 'paused' && mode !== 'gameover') this.modal.hidden = true
  }

  setMap(id: MapId) {
    for (const info of MAP_LIST) {
      const button = document.querySelector<HTMLButtonElement>(`[data-map="${info.id}"]`)
      if (!button) continue
      const on = info.id === id
      button.setAttribute('aria-pressed', on ? 'true' : 'false')
      button.classList.toggle('selected', on)
    }
  }

  setScores(rows: ScoreRow[]) {
    this.scoresEl.replaceChildren()
    if (rows.length === 0) {
      const empty = document.createElement('li')
      empty.textContent = 'No marks yet'
      this.scoresEl.append(empty)
    } else {
      rows.forEach((row, index) => {
        const li = document.createElement('li')
        li.textContent = `${index + 1}   ${formatScore(row.score)}   ${mapName(row.map)}   wave ${row.wave}`
        this.scoresEl.append(li)
      })
    }
    this.bestEl.textContent = rows[0] ? `Best ${formatScore(rows[0].score)}` : 'Best —'
  }

  syncSettings(settings: Settings) {
    this.sens.value = String(settings.sensitivity)
    this.sensOut.textContent = `${Math.round(settings.sensitivity * 100)}%`
    this.invert.checked = settings.invertY
    this.quality.value = settings.quality
    this.volume.value = String(settings.volume)
    this.volumeOut.textContent = `${Math.round(settings.volume * 100)}%`
    this.music.value = String(settings.music)
    this.musicOut.textContent = `${Math.round(settings.music * 100)}%`
    this.auto.checked = settings.autoFire
  }

  showSettings(on: boolean) {
    this.settings.hidden = !on
    const title = document.getElementById('title')
    if (title) title.hidden = on && document.documentElement.dataset.mode === 'title'
    if (on) this.modal.hidden = true
  }

  setHud(state: HudState) {
    this.scoreEl.textContent = formatScore(state.score)
    this.comboEl.textContent = `x${state.combo}`
    if (state.combo !== this.lastCombo) {
      this.comboEl.classList.remove('pop')
      void this.comboEl.offsetWidth
      this.comboEl.classList.add('pop')
      this.lastCombo = state.combo
    }
    this.waveEl.textContent = state.wave > 0 ? `Wave ${String(state.wave).padStart(2, '0')}` : 'Drill'
    this.hpFill.style.transform = `scaleX(${Math.max(0, state.hp) / 100})`
    this.hpNum.textContent = String(Math.ceil(state.hp))
    this.shieldFill.hidden = state.shield <= 0
    this.shieldFill.style.transform = `scaleX(${Math.max(0, state.shield) / 45})`
    this.weaponName.textContent = state.weapon
    this.ammoEl.textContent = state.reloading ? 'Reloading' : `${state.mag} / ${state.reserve}`
    this.dashFill.style.transform = `scaleX(${state.dash})`
    this.dashFill.classList.toggle('ready', state.dash >= 1)
    this.crosshair.style.setProperty('--gap', `${state.spread}px`)
    this.autoBadge.hidden = !state.auto
    this.lockHint.hidden = state.touch || state.locked || document.documentElement.dataset.mode !== 'playing'
    this.buffs.replaceChildren()
    for (const buff of state.buffs) {
      const li = document.createElement('li')
      li.textContent = `${buff.name} ${buff.left.toFixed(0)}s`
      this.buffs.append(li)
    }
  }

  setDrill(steps: DrillSteps, touch: boolean) {
    for (const key of ['move', 'look', 'fire', 'dash', 'jump'] as const) {
      document.querySelector(`[data-step="${key}"]`)?.classList.toggle('done', steps[key])
    }
    this.drillHint.textContent = touch
      ? 'Left stick moves. Drag the right side to aim.'
      : 'WASD moves. Mouse aims and fires. Shift dashes. Space jumps.'
  }

  showDrill(on: boolean) {
    this.drill.hidden = !on
  }

  setRadar(
    px: number,
    pz: number,
    yaw: number,
    enemies: { x: number; z: number }[],
    bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
    pings: { x: number; y: number }[],
  ) {
    const ctx = this.mapCtx
    const size = this.mapCanvas.width
    ctx.clearRect(0, 0, size, size)
    ctx.fillStyle = 'rgba(18, 10, 10, 0.72)'
    ctx.fillRect(0, 0, size, size)
    const spanX = Math.max(1, bounds.maxX - bounds.minX)
    const spanZ = Math.max(1, bounds.maxZ - bounds.minZ)
    const pad = 10
    const plot = (x: number, z: number) => ({
      x: pad + ((x - bounds.minX) / spanX) * (size - pad * 2),
      y: pad + ((bounds.maxZ - z) / spanZ) * (size - pad * 2),
    })
    ctx.strokeStyle = 'rgba(215, 203, 184, 0.45)'
    ctx.strokeRect(pad, pad, size - pad * 2, size - pad * 2)
    ctx.fillStyle = '#e23b32'
    for (const enemy of enemies) {
      const point = plot(enemy.x, enemy.z)
      ctx.fillRect(point.x - 2, point.y - 2, 4, 4)
    }
    const player = plot(px, pz)
    ctx.save()
    ctx.translate(player.x, player.y)
    ctx.rotate(-yaw)
    ctx.fillStyle = '#d6f25c'
    ctx.beginPath()
    ctx.moveTo(0, -6)
    ctx.lineTo(4, 5)
    ctx.lineTo(-4, 5)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
    this.pingPool.forEach((pip, index) => {
      const ping = pings[index]
      pip.hidden = !ping
      if (!ping) return
      pip.style.left = `${ping.x}px`
      pip.style.top = `${ping.y}px`
    })
  }

  bossBar(active: boolean, hp: number, max: number) {
    this.boss.hidden = !active
    if (!active || max <= 0) return
    this.bossFill.style.transform = `scaleX(${Math.max(0, hp / max)})`
  }

  banner(kicker: string, title: string, ms: number) {
    window.clearTimeout(this.bannerTimer)
    if (!title) {
      this.bannerEl.hidden = true
      return
    }
    this.bannerKicker.textContent = kicker
    this.bannerTitle.textContent = title
    this.bannerEl.hidden = false
    this.bannerTimer = window.setTimeout(() => {
      this.bannerEl.hidden = true
    }, ms)
  }

  toast(text: string) {
    window.clearTimeout(this.toastTimer)
    this.toastEl.textContent = text
    this.toastEl.hidden = false
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.hidden = true
    }, 2200)
  }

  hit(kind: 'hit' | 'weak' | 'block') {
    this.hitText.textContent = kind === 'weak' ? 'Clean' : kind === 'block' ? 'Glance' : ''
    this.crosshair.classList.add('hot')
    window.setTimeout(() => this.crosshair.classList.remove('hot'), 110)
    this.hitmark.classList.remove('on')
    void this.hitmark.offsetWidth
    this.hitmark.className = `on ${kind}`
  }

  setVignette(amount: number) {
    this.vignette.style.opacity = String(Math.max(0, Math.min(1, amount)))
  }

  hurtDir(angle: number) {
    this.dir.style.transform = `translate(-50%, -50%) rotate(${angle}rad)`
    this.dir.classList.add('on')
    window.setTimeout(() => this.dir.classList.remove('on'), 320)
  }

  stick(x: number, y: number, px: number, py: number, active: boolean) {
    this.stickEl.classList.toggle('on', active)
    if (!active) return
    this.stickEl.style.left = `${x}px`
    this.stickEl.style.top = `${y}px`
    this.knob.style.transform = `translate(${px}px, ${py}px)`
  }

  showPause() {
    this.modalKicker.textContent = 'Hold'
    this.modalTitle.textContent = 'Paused'
    this.modalTitle.classList.remove('score')
    this.modalBody.replaceChildren()
    const line = document.createElement('p')
    line.textContent = 'The kiln waits.'
    this.modalBody.append(line)
    this.fillActions([
      ['Resume', true, () => this.handlers.onResume()],
      ['Settings', false, () => this.handlers.onOpenSettings('pause')],
      ['Title', false, () => this.handlers.onQuit()],
    ])
    this.modal.hidden = false
  }

  showResults(results: Results) {
    const marked = results.rank === 1 ? 'New best' : results.rank ? 'Marked' : 'Down'
    this.modalKicker.textContent = marked
    this.modalTitle.textContent = formatScore(results.score)
    this.modalTitle.classList.add('score')
    this.modalBody.replaceChildren()
    const list = document.createElement('dl')
    const rows: [string, string][] = [
      ['Map', results.map],
      ['Wave', String(results.wave)],
      ['Best combo', `x${results.combo}`],
      ['Kills', String(results.kills)],
      ['Accuracy', `${results.accuracy}%`],
      ['Time', results.time],
    ]
    if (results.rank) rows.unshift(['Rank', `#${results.rank}`])
    for (const [term, value] of rows) {
      const dt = document.createElement('dt')
      dt.textContent = term
      const dd = document.createElement('dd')
      dd.textContent = value
      list.append(dt, dd)
    }
    this.modalBody.append(list)
    this.fillActions([
      ['Run it back', true, () => this.handlers.onRetry()],
      ['Title', false, () => this.handlers.onQuit()],
    ])
    this.modal.hidden = false
  }

  hideModal() {
    this.modal.hidden = true
  }

  private fillActions(buttons: [string, boolean, () => void][]) {
    this.modalActions.replaceChildren()
    for (const [label, primary, action] of buttons) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = primary ? 'primary' : 'ghost'
      button.textContent = label
      button.addEventListener('click', action)
      this.modalActions.append(button)
    }
  }
}

function must<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id)
  if (!node) throw new Error(`Missing #${id}`)
  return node as T
}
