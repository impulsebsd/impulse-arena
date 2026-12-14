import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js'
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js'
import type { Command, MapId, Mode, PickupKind, ResolvedQuality, Settings, Snapshot } from './types'
import { mapName } from './types'
import { HEX, aimDirection, clamp, damp, formatTime, forwardOf, yawTo } from './util'
import { loadScores, loadSettings, saveScore, saveSettings } from './storage'
import { circleBlocked, rayBoxes } from './collision'
import { AudioBus } from './audio'
import { Input } from './input'
import { Player } from './player'
import { Horde, type Enemy } from './enemies'
import { Arsenal, Bolts, WEAPONS, type WeaponDef } from './combat'
import { Viewmodel } from './viewmodel'
import { Pickups } from './pickups'
import { Particles, Streaks } from './particles'
import { Director } from './director'
import { Ui, type DrillSteps } from './ui'
import { skyMaterial } from './textures'
import { preloadFigures } from './figures'
import { buildWorld, tickForges, type World } from './world'
import { layoutOf, sameBoxes } from '../../shared/maps'
import { NetBridge, type NetHost } from '../net/bridge'

const PROFILE: Record<ResolvedQuality, { dpr: number; shadow: number; bloom: boolean; ssao: boolean; fxaa: boolean; bloomScale: number; strength: number }> = {
  low: { dpr: 1, shadow: 0, bloom: false, ssao: false, fxaa: false, bloomScale: 0.3, strength: 0 },
  medium: { dpr: 1.15, shadow: 512, bloom: true, ssao: false, fxaa: false, bloomScale: 0.35, strength: 0.05 },
  high: { dpr: 1.5, shadow: 1024, bloom: true, ssao: true, fxaa: true, bloomScale: 0.4, strength: 0.06 },
}

const _forward = new THREE.Vector3()
const _blip = new THREE.Vector3()
const _right = new THREE.Vector3()
const _up = new THREE.Vector3()
const _dir = new THREE.Vector3()
const _muzzle = new THREE.Vector3()
const _eye = new THREE.Vector3()

export class Game {
  private renderer!: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(74, 1, 0.08, 240)
  private composer: EffectComposer | null = null
  private bloom: UnrealBloomPass | null = null
  private fxaa: ShaderPass | null = null
  private readonly sun = new THREE.DirectionalLight(0xffe4cc, 2.7)
  private readonly clock = new THREE.Clock()
  private readonly canvas: HTMLCanvasElement
  private settings: Settings
  private quality: ResolvedQuality = 'high'
  private readonly touch: boolean
  private readonly reduce: boolean
  private readonly webdriver: boolean
  private readonly audio = new AudioBus()
  private readonly input: Input
  private readonly ui: Ui
  private readonly player = new Player()
  private readonly horde!: Horde
  private modelsPromise: Promise<void> = Promise.resolve()
  private ready = false
  private readonly bolts!: Bolts
  private readonly arsenal = new Arsenal()
  private readonly pickups!: Pickups
  private readonly particles!: Particles
  private readonly streaks!: Streaks
  private readonly view!: Viewmodel
  private readonly director = new Director()
  private world!: World
  private mapId: MapId = 'crucible'
  private mode: Mode = 'title'
  private score = 0
  private combo = 1
  private bestCombo = 1
  private comboTime = -10
  private kills = 0
  private shots = 0
  private hits = 0
  private runT = 0
  private frame = 0
  private time = 0
  private saved = false
  private dying = false
  private deathT = 0
  private hold = false
  private overview = false
  private portrait = false
  private buffOver = 0
  private buffHaste = 0
  private drill: DrillSteps = { move: false, look: false, fire: false, dash: false, jump: false }
  private drillLeaving = false
  private drillT = 0
  private lookAccum = 0
  private spawnX = 0
  private spawnZ = 0
  private vignette = 0
  private moving = 0
  private bareShot = false
  private orbit = 0.4
  private baseFov = 74
  private settingsOpen = false
  private spawnCursor = 0
  private adapted = false
  private adaptN = 0
  private adaptAcc = 0
  private failed = false
  private script: { moveX: number; moveZ: number; fire: boolean; yawRate: number; until: number } | null = null
  private net: NetBridge | null = null

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.touch = navigator.maxTouchPoints > 0 || window.matchMedia('(pointer: coarse)').matches
    this.reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    this.webdriver = navigator.webdriver === true
    this.settings = loadSettings()
    if (!this.settings.autoFireTouched) this.settings.autoFire = this.touch
    this.quality = resolveQuality(this.settings.quality, this.touch)
    this.input = new Input(canvas)
    this.ui = new Ui({
      onPlay: () => this.play(false),
      onDrill: () => this.play(true),
      onSkip: () => this.finishDrill(),
      onPause: () => this.pause(),
      onResume: () => this.resume(),
      onQuit: () => this.quit(),
      onRetry: () => this.retry(),
      onMap: (id) => this.selectMap(id),
      onOpenSettings: () => this.openSettings(),
      onCloseSettings: () => this.closeSettings(),
      onSettings: (patch) => this.patchSettings(patch),
    })
    this.ui.setTouch(this.touch)
    this.ui.setMode('title')
    this.ui.syncSettings(this.settings)
    this.ui.setScores(loadScores())
    this.ui.setMap(this.settings.map)
    this.audio.setVolume(this.settings.volume)
    this.audio.setMusic(this.settings.music)

    if (!this.mountRenderer()) {
      this.failed = true
      this.ui.banner('WebGL', 'Unavailable', 60000)
      return
    }

    this.scene.background = null
    this.scene.fog = new THREE.FogExp2(0x6a3428, 0.028)
    this.renderer.setClearColor(0x4a2820, 1)
    const hemi = new THREE.HemisphereLight(0xe4d2c2, 0x2a1814, 1.05)
    this.scene.add(hemi)
    this.sun.position.set(16, 26, 10)
    this.sun.intensity = 3.4
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(1024, 1024)
    this.sun.shadow.camera.near = 2
    this.sun.shadow.camera.far = 80
    this.sun.shadow.camera.left = -40
    this.sun.shadow.camera.right = 40
    this.sun.shadow.camera.top = 40
    this.sun.shadow.camera.bottom = -40
    this.sun.shadow.bias = -0.00025
    this.sun.shadow.normalBias = 0.04
    this.scene.add(this.sun, this.sun.target)
    const fill = new THREE.DirectionalLight(0xcbb8a4, 0.38)
    fill.position.set(-12, 8, -8)
    this.scene.add(fill)

    this.horde = new Horde(this.scene)
    this.modelsPromise = preloadFigures().then(() => {
      this.horde.mount(this.quality === 'low')
      this.horde.setDetail(this.quality !== 'low')
      this.ready = true
    })
    this.bolts = new Bolts(this.scene)
    this.pickups = new Pickups(this.scene)
    this.particles = new Particles(420)
    this.streaks = new Streaks(this.scene)
    this.view = new Viewmodel()
    this.scene.add(this.particles.points)
    this.scene.add(this.camera)
    this.view.mount(this.camera)
    this.loadMap(this.settings.map)
    this.mountSky()
    this.applyQuality()
    this.resize()
    window.addEventListener('resize', () => this.resize())
    window.visualViewport?.addEventListener('resize', () => this.resize())
    document.addEventListener('pointerlockchange', () => this.onLockChange())
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.mode === 'playing' && !this.net?.ownsMatch) this.pause()
    })
    canvas.addEventListener('click', () => {
      if (this.mode === 'playing') this.requestLock()
    })
    window.__ARENA__ = {
      snapshot: () => this.snapshot(),
      command: (partial) => this.command(partial),
      pose: (kind) => this.pose(kind),
      lookAtNearest: () => this.lookAtNearest(),
      layouts: () => this.dumpLayouts(),
      bare: (on) => {
        this.bareShot = on
        if (on) this.view.hide()
      },
      zoom: (fov) => {
        this.baseFov = fov
      },
    }
    this.net = new NetBridge(this.netHost())
  }

  start() {
    if (this.failed) return
    this.clock.start()
    requestAnimationFrame(() => this.loop())
  }

  private mountRenderer() {
    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: !this.touch,
        alpha: false,
        powerPreference: 'high-performance',
        stencil: false,
      })
    } catch {
      return false
    }
    if (!this.renderer.getContext()) return false
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.setClearColor(HEX.fog, 1)
    return true
  }

  private loop() {
    const dt = Math.min(0.033, this.clock.getDelta())
    this.time += dt
    this.frame += 1
    if (!this.failed) {
      this.net?.observe()
      this.input.capture = this.mode === 'playing' && !this.settingsOpen
      this.input.beginFrame(dt)
      this.consumePause()
      if (this.mode === 'title') {
        this.orbit += dt * (this.reduce ? 0.05 : 0.12)
        const radius = this.world?.orbit ?? 18
        const x = Math.sin(this.orbit) * radius
        const z = Math.cos(this.orbit) * radius * 0.72
        const y = (this.world?.orbitHeight ?? 12) + Math.sin(this.orbit * 0.6) * 0.4
        this.camera.position.set(x, y, z)
        this.camera.lookAt(Math.sin(this.orbit + 0.7) * 4, 1.2, Math.cos(this.orbit + 0.7) * 3)
        this.aimSun()
        this.view.hide()
        this.particles.update(dt)
      } else if (this.mode === 'playing' && !this.hold) {
        if (!this.net?.frame(dt)) this.simulate(dt)
        this.applyPlayCamera()
        this.presentView(dt, this.moving)
        this.syncHud()
        this.net?.paintLabel()
        this.audio.update()
        this.measure(dt)
      } else if (this.mode === 'playing') {
        this.applyPlayCamera()
        if (this.portrait || this.bareShot) this.view.hide()
        else {
          this.view.show(this.arsenal.id)
          this.view.update(dt, this.time, 0, true)
        }
        this.horde.present(dt, this.time, this.player.x, this.player.y, this.player.z)
        this.syncHud()
      } else {
        this.applyPlayCamera()
        if (this.bareShot) this.view.hide()
        else this.view.show(this.arsenal.id)
        this.particles.update(dt)
      }
      tickForges(this.world.forges, this.time)
      this.ui.stick(this.input.stickOriginX, this.input.stickOriginY, this.input.stickPx, this.input.stickPy, this.input.stickActive)
      if (this.composer) this.composer.render()
      else this.renderer.render(this.scene, this.camera)
      this.input.endFrame()
    }
    requestAnimationFrame(() => this.loop())
  }

  private simulate(dt: number) {
    this.runT += dt
    this.pullScript(dt)
    const sens = this.settings.sensitivity * (this.touch ? 1.45 : 1)
    this.player.applyLook(this.input.lookX, this.input.lookY, sens, this.settings.invertY)
    if (this.buffOver > 0) this.buffOver -= dt
    if (this.buffHaste > 0) this.buffHaste -= dt
    const flags = this.player.update(
      dt,
      this.input.moveX,
      this.input.moveZ,
      this.input.jump,
      this.input.dash,
      this.world.boxes,
      this.buffHaste > 0,
      this.world.pits,
    )
    this.moving = clamp(Math.hypot(this.player.vx, this.player.vz) / 7.6, 0, 1)
    if (flags.jumped) this.audio.jump()
    if (flags.dashed) this.audio.dash()
    if (flags.landed) this.audio.land()
    this.arsenal.update(dt)
    this.handleWeapons()
    if (this.dying) {
      this.deathT -= dt
      this.vignette = Math.max(this.vignette, 0.75)
      if (this.deathT <= 0) this.gameOver()
    } else if (this.player.alive) {
      this.tryFire()
    }
    this.bolts.update(
      dt,
      {
        boxes: this.world.boxes,
        horde: this.horde,
        px: this.player.x,
        py: this.player.y,
        pz: this.player.z,
        radius: this.player.radius,
        height: this.player.height,
      },
      {
        impact: (x, y, z) => this.particles.burst(x, y, z, HEX.bone, 5, 2.4, 0.22, 0.07),
        player: (damage, x, z) => this.hurtPlayer(damage, x, z),
        enemy: (enemy, damage, weak, blocked, x, y, z) => {
          this.damageEnemy(enemy, damage, weak, blocked, x, y, z, true)
          this.noteConnect()
        },
        splash: (x, y, z, damage, radius, ignore) => this.splash(x, y, z, damage, radius, ignore),
        trail: (x, y, z, foe) => this.particles.trail(x, y, z, foe ? HEX.carmine : HEX.chartreuse, foe ? 0.12 : 0.1),
      },
    )
    this.horde.update({
      dt,
      time: this.time,
      px: this.player.x,
      py: this.player.y,
      pz: this.player.z,
      pvx: this.player.vx,
      pvz: this.player.vz,
      boxes: this.world.boxes,
      pits: this.world.pits,
      alive: this.horde.aliveCombat(),
      hurt: (amount, x, z) => this.hurtPlayer(amount, x, z),
      shot: (x, y, z, dx, dy, dz, speed, damage) => {
        this.bolts.spawn(true, x, y, z, dx, dy, dz, speed, damage, 0)
      },
    })
    this.pickups.update(dt, this.time, this.player.x, this.player.z, (kind) => this.take(kind))
    if (this.director.phase === 'drill') this.updateDrill(dt, flags)
    else if (!this.dying) {
      this.director.update(dt, this.horde.aliveCombat(), (kind) => this.spawnKind(kind), {
        onWarmup: (wave, boss) => {
          if (boss) this.ui.banner('Kiln Warden', 'Rise', 1600)
          else this.ui.banner('Wave', String(wave).padStart(2, '0'), 1300)
          this.audio.wave()
        },
        onClear: (wave) => {
          this.score += 200 * wave
          this.spawnReward()
          this.ui.toast('Wave clear')
        },
        onWave: (wave, boss) => {
          if (boss) this.audio.boss()
          if (wave === 2) this.ui.toast('Casters bloom an eye, then fire. Step off the line.')
          if (wave === 3) this.ui.toast('Bulwarks face a shield. Take the side.')
          if (boss) this.ui.toast('Leave the rings. The volley keeps a gap.')
        },
      })
    }
    this.particles.update(dt)
    this.streaks.update(dt)
    const low = this.player.alive && this.player.hp <= 32
    this.vignette = damp(this.vignette, low ? 0.42 : 0, 5, dt)
    this.ui.setVignette(this.vignette)
    if (!this.player.alive && !this.dying) {
      this.dying = true
      this.deathT = 0.7
      this.audio.die()
    }
  }

  private updateDrill(dt: number, flags: { jumped: boolean; dashed: boolean }) {
    const dx = this.player.x - this.spawnX
    const dz = this.player.z - this.spawnZ
    if (dx * dx + dz * dz > 2.4) this.drill.move = true
    this.lookAccum += Math.abs(this.input.lookX) + Math.abs(this.input.lookY)
    if (this.lookAccum > 40) this.drill.look = true
    if (flags.dashed) this.drill.dash = true
    if (flags.jumped) this.drill.jump = true
    this.ui.setDrill(this.drill, this.touch)
    const done = this.drill.move && this.drill.look && this.drill.fire && this.drill.dash && this.drill.jump
    if (done && !this.drillLeaving) {
      this.drillLeaving = true
      this.drillT = 0.85
      this.ui.banner('Ready', 'Heat', 900)
    }
    if (!this.drillLeaving) return
    this.drillT -= dt
    if (this.drillT <= 0) this.finishDrill()
  }

  private handleWeapons() {
    let switched = false
    if (this.input.slot !== null) switched = this.arsenal.switchTo(this.input.slot)
    else if (this.input.swap) switched = this.arsenal.cycle(1)
    else if (this.input.wheel !== 0) switched = this.arsenal.cycle(this.input.wheel > 0 ? 1 : -1)
    if (switched) {
      this.ui.toast(this.arsenal.def.name)
      this.view.playSwap()
    }
    if (this.input.reload && this.arsenal.startReload()) {
      this.audio.reload()
      this.view.playReload()
    }
  }

  private tryFire() {
    const aimed = this.settings.autoFire && this.enemyAimed()
    if (!this.input.fire && !aimed) return
    if (this.arsenal.reloading) return
    if (!this.arsenal.canFire()) {
      if (this.input.fire && this.arsenal.startReload()) {
        this.audio.reload()
        this.view.playReload()
      }
      return
    }
    const wasReloading = this.arsenal.reloading
    if (!this.arsenal.pull()) return
    if (!wasReloading && this.arsenal.reloading) {
      this.audio.reload()
      this.view.playReload()
    }
    const def = this.arsenal.def
    this.player.kick(def.recoil, def.visual, def.shake, def.fov)
    this.view.pulse()
    this.audio.shot(def.id)
    this.shots += 1
    if (def.kind === 'bolt') this.fireBolt(def)
    else this.fireHitscan(def)
  }

  private fireBolt(def: WeaponDef) {
    this.muzzle(_muzzle)
    aimDirection(this.player.yaw, this.player.pitch, _forward)
    this.bolts.spawn(false, _muzzle.x, _muzzle.y, _muzzle.z, _forward.x, _forward.y, _forward.z, def.speed, def.damage, def.splash)
  }

  private fireHitscan(def: WeaponDef) {
    this.eye(_eye)
    aimDirection(this.player.yaw, this.player.pitch, _forward)
    _right.set(Math.cos(this.player.yaw), 0, -Math.sin(this.player.yaw))
    _up.crossVectors(_right, _forward).normalize()
    this.muzzle(_muzzle)
    let connected = false
    let announced = false
    for (let i = 0; i < def.pellets; i++) {
      const rx = (Math.random() - 0.5) * def.spread * 2
      const ry = (Math.random() - 0.5) * def.spread * 2
      _dir.copy(_forward).addScaledVector(_right, rx).addScaledVector(_up, ry).normalize()
      const wall = rayBoxes(_eye.x, _eye.y, _eye.z, _dir.x, _dir.y, _dir.z, this.world.boxes, def.range)
      const hit = this.horde.raycast(_eye.x, _eye.y, _eye.z, _dir.x, _dir.y, _dir.z, def.range)
      let end = Math.min(wall, def.range)
      if (hit && hit.t < wall) {
        let damage = def.damage
        if (def.id === 'cinder') damage *= clamp(1 - Math.max(0, hit.t - 3.5) / 14, 0.28, 1)
        const x = _eye.x + _dir.x * hit.t
        const y = _eye.y + _dir.y * hit.t
        const z = _eye.z + _dir.z * hit.t
        this.damageEnemy(hit.enemy, damage, hit.weak, hit.blocked, x, y, z, !announced)
        announced = true
        connected = true
        end = hit.t
      } else if (wall < def.range) {
        this.particles.burst(_eye.x + _dir.x * wall, _eye.y + _dir.y * wall, _eye.z + _dir.z * wall, HEX.bone, 4, 2.2, 0.18, 0.06)
        end = wall
      }
      const color = def.id === 'cinder' ? HEX.ember : HEX.bone
      this.streaks.spawn(_muzzle.x, _muzzle.y, _muzzle.z, _eye.x + _dir.x * end, _eye.y + _dir.y * end, _eye.z + _dir.z * end, color)
    }
    if (connected) this.noteConnect()
  }

  private damageEnemy(
    enemy: Enemy,
    amount: number,
    weak: boolean,
    blocked: boolean,
    x: number,
    y: number,
    z: number,
    announce: boolean,
  ) {
    if (!enemy.active || enemy.state === 'dead' || (enemy.spawnT > 0 && enemy.kind !== 'dummy')) return
    let damage = amount * (this.buffOver > 0 ? 1.75 : 1)
    if (blocked) damage *= 0.32
    if (weak) damage *= enemy.kind === 'boss' ? 1.55 : 1.35
    enemy.hp -= damage
    enemy.hitFlash = 0.07
    if (announce) {
      const kind = blocked ? 'block' : weak ? 'weak' : 'hit'
      this.ui.hit(kind)
      this.audio.hit(kind)
    }
    this.particles.burst(x, y, z, blocked ? HEX.nickel : HEX.chartreuse, blocked ? 4 : 7, 3.2, 0.22, 0.08)
    if (enemy.kind === 'dummy') this.drill.fire = true
    if (enemy.hp <= 0) this.kill(enemy)
  }

  private noteConnect() {
    this.hits += 1
    const now = this.time
    if (now - this.comboTime < 2.6) this.combo = Math.min(8, this.combo + 1)
    else this.combo = 1
    this.comboTime = now
    this.bestCombo = Math.max(this.bestCombo, this.combo)
    this.score += 15 * this.combo
  }

  private kill(enemy: Enemy) {
    if (!enemy.active) return
    const table = { skitter: 110, caster: 170, bulwark: 280, boss: 2200, dummy: 0 }
    if (enemy.kind !== 'dummy') {
      this.score += table[enemy.kind] * this.combo
      this.kills += 1
    } else this.drill.fire = true
    const color = enemy.kind === 'boss' ? HEX.ember : HEX.carmine
    this.particles.burst(enemy.x, enemy.centerY, enemy.z, color, enemy.kind === 'boss' ? 40 : 18, 7, 0.45, 0.16)
    this.particles.burst(enemy.x, enemy.centerY + 0.2, enemy.z, HEX.bone, enemy.kind === 'boss' ? 16 : 8, 4, 0.3, 0.08)
    enemy.shatter()
  }

  private splash(x: number, y: number, z: number, damage: number, radius: number, ignore: Enemy | null) {
    let noted = false
    for (const enemy of this.horde.active()) {
      if (enemy === ignore || enemy.spawnT > 0) continue
      const dist = Math.hypot(enemy.x - x, enemy.centerY - y, enemy.z - z)
      const reach = radius + enemy.radius * 0.4
      if (dist > reach) continue
      const fall = 1 - dist / reach
      this.damageEnemy(enemy, damage * fall, false, false, enemy.x, enemy.centerY, enemy.z, false)
      if (!noted && ignore === null) {
        noted = true
        this.noteConnect()
        this.ui.hit('hit')
      }
    }
    this.particles.burst(x, y, z, HEX.chartreuse, 12, 5, 0.32, 0.12)
  }

  private hurtPlayer(amount: number, fromX: number, fromZ: number) {
    const result = this.player.hurt(amount, performance.now())
    if (result === 'dodge') return
    if (result === 'shield') {
      this.audio.hit('block')
      this.particles.burst(this.player.x, this.player.y + 1, this.player.z, HEX.bone, 8, 3, 0.25, 0.08)
      return
    }
    this.audio.hurt()
    this.vignette = result === 'dead' ? 0.88 : 0.62
    const dx = fromX - this.player.x
    const dz = fromZ - this.player.z
    const len = Math.hypot(dx, dz) || 1
    const fx = -Math.sin(this.player.yaw)
    const fz = -Math.cos(this.player.yaw)
    const rx = Math.cos(this.player.yaw)
    const rz = -Math.sin(this.player.yaw)
    const tx = dx / len
    const tz = dz / len
    this.ui.hurtDir(Math.atan2(tx * rx + tz * rz, tx * fx + tz * fz))
    this.ui.setVignette(this.vignette)
    if (result === 'dead') {
      this.dying = true
      this.deathT = 0.7
      this.audio.die()
      this.particles.burst(this.player.x, 1, this.player.z, HEX.carmine, 22, 6, 0.45, 0.16)
    }
  }

  private take(kind: PickupKind) {
    if (kind === 'health') {
      this.player.hp = Math.min(100, this.player.hp + 32)
      this.audio.pickup('health')
      this.ui.toast('+32 health')
    } else if (kind === 'ammo') {
      this.arsenal.grant('rivet', 36)
      this.arsenal.grant('cinder', 8)
      this.arsenal.grant('lance', 6)
      this.audio.pickup('ammo')
      this.ui.toast('Ammunition')
    } else if (kind === 'overcharge') {
      this.buffOver = 8
      this.audio.pickup('power')
      this.ui.toast('Overcharge')
    } else if (kind === 'haste') {
      this.buffHaste = 8
      this.audio.pickup('power')
      this.ui.toast('Haste')
    } else {
      this.player.shield = 45
      this.audio.pickup('power')
      this.ui.toast('Aegis')
    }
  }

  private spawnKind(kind: Enemy['kind']) {
    const spots = this.world.spawns
    if (kind === 'boss') {
      let best = spots[0]
      let bestD = -1
      for (const spot of spots) {
        const d = (spot.x - this.player.x) ** 2 + (spot.z - this.player.z) ** 2
        if (d > bestD) {
          best = spot
          bestD = d
        }
      }
      return Boolean(this.horde.spawn('boss', best.x, best.z, this.director.wave))
    }
    for (let i = 0; i < spots.length; i++) {
      const spot = spots[(this.spawnCursor + i) % spots.length]
      const dx = spot.x - this.player.x
      const dz = spot.z - this.player.z
      if (dx * dx + dz * dz < 81) continue
      if (circleBlocked(spot.x, spot.z, 0.8, this.world.boxes)) continue
      this.spawnCursor = (this.spawnCursor + i + 1) % spots.length
      return Boolean(this.horde.spawn(kind, spot.x, spot.z, Math.max(1, this.director.wave)))
    }
    const fallback = spots[this.spawnCursor % spots.length]
    this.spawnCursor += 1
    return Boolean(this.horde.spawn(kind, fallback.x, fallback.z, Math.max(1, this.director.wave)))
  }

  private spawnReward() {
    const spots = [...this.world.spawns].sort((a, b) => {
      const da = (a.x - this.player.x) ** 2 + (a.z - this.player.z) ** 2
      const db = (b.x - this.player.x) ** 2 + (b.z - this.player.z) ** 2
      return db - da
    })
    const healthAt = spots[0]
    const ammoAt = spots[1] ?? spots[0]
    if (this.player.hp < 88) this.pickups.spawn('health', healthAt.x, healthAt.z)
    this.pickups.spawn('ammo', ammoAt.x + 0.6, ammoAt.z)
    if (Math.random() < 0.45) {
      const kinds: PickupKind[] = ['overcharge', 'haste', 'aegis']
      const at = spots[2] ?? spots[0]
      this.pickups.spawn(kinds[Math.floor(Math.random() * kinds.length)], at.x, at.z)
    }
  }

  private enemyAimed() {
    aimDirection(this.player.yaw, this.player.pitch, _forward)
    const ox = this.player.x
    const oy = this.player.y + this.player.eye
    const oz = this.player.z
    let best: Enemy | null = null
    let bestDot = Math.cos(0.18)
    let bestDist = 0
    for (const enemy of this.horde.active()) {
      if (enemy.spawnT > 0) continue
      const dx = enemy.x - ox
      const dy = enemy.centerY - oy
      const dz = enemy.z - oz
      const dist = Math.hypot(dx, dy, dz)
      if (dist < 0.5 || dist > 40) continue
      const dot = (dx / dist) * _forward.x + (dy / dist) * _forward.y + (dz / dist) * _forward.z
      if (dot > bestDot) {
        bestDot = dot
        best = enemy
        bestDist = dist
      }
    }
    if (!best) return false
    const wall = rayBoxes(ox, oy, oz, _forward.x, _forward.y, _forward.z, this.world.boxes, bestDist)
    return wall > bestDist - best.radius
  }

  private eye(out: THREE.Vector3) {
    out.set(this.player.x, this.player.y + this.player.eye, this.player.z)
    return out
  }

  private muzzle(out: THREE.Vector3) {
    aimDirection(this.player.yaw, this.player.pitch, _forward)
    const rx = Math.cos(this.player.yaw)
    const rz = -Math.sin(this.player.yaw)
    out.set(
      this.player.x + _forward.x * 0.55 + rx * 0.18,
      this.player.y + this.player.eye + _forward.y * 0.55 - 0.1,
      this.player.z + _forward.z * 0.55 + rz * 0.18,
    )
    return out
  }

  private presentView(dt: number, moving: number) {
    if (this.bareShot) {
      this.view.hide()
      return
    }
    this.view.show(this.arsenal.id)
    this.view.update(dt, this.time, moving, this.reduce)
  }

  private applyPlayCamera() {
    const shake = this.player.trauma * this.player.trauma * (this.reduce ? 0.2 : 1)
    const bob = this.reduce ? 0 : Math.sin(this.player.bob * 2) * 0.028 * this.player.bobAmp
    this.camera.position.set(
      this.player.x + Math.sin(this.time * 47) * shake * 0.08,
      this.player.y + this.player.eye + bob + Math.sin(this.time * 61) * shake * 0.05,
      this.player.z + Math.cos(this.time * 33) * shake * 0.06,
    )
    this.camera.rotation.order = 'YXZ'
    this.camera.rotation.y = this.player.yaw + Math.sin(this.time * 40) * shake * 0.016
    this.camera.rotation.x = this.player.pitch - this.player.visualRecoil + Math.sin(this.time * 52) * shake * 0.012
    this.camera.rotation.z = 0
    if (this.overview) {
      this.camera.position.set(0, 78, 8)
      this.camera.lookAt(0, 0, 0)
      this.camera.fov = 50
      this.camera.updateProjectionMatrix()
      this.aimSun()
      return
    }
    if (this.vista) {
      this.camera.position.set(34, 22, 26)
      this.camera.lookAt(-1, 1.4, -2)
      this.camera.fov = 38
      this.camera.updateProjectionMatrix()
      this.aimSun()
      return
    }
    this.aimSun()
    const fov = this.baseFov + this.player.fovKick
    if (Math.abs(this.camera.fov - fov) > 0.04) {
      this.camera.fov = fov
      this.camera.updateProjectionMatrix()
    }
  }

  private aimSun() {
    const cam = this.sun.shadow.camera
    cam.left = -20
    cam.right = 20
    cam.top = 20
    cam.bottom = -20
    cam.far = 52
    cam.updateProjectionMatrix()
    const x = this.overview ? 0 : this.player.x
    const z = this.overview ? 0 : this.player.z
    this.sun.position.set(x + 14, 28, z + 8)
    this.sun.target.position.set(x, 0, z)
    this.sun.target.updateMatrixWorld()
  }

  private syncHud() {
    const boss = this.horde.boss()
    const buffs: { name: string; left: number }[] = []
    if (this.buffOver > 0) buffs.push({ name: 'Overcharge', left: this.buffOver })
    if (this.buffHaste > 0) buffs.push({ name: 'Haste', left: this.buffHaste })
    if (this.player.shield > 0) buffs.push({ name: 'Aegis', left: this.player.shield })
    const spread = (this.arsenal.id === 'cinder' ? 16 : this.arsenal.id === 'lance' ? 5 : 4) + this.moving * 8 + this.player.visualRecoil * 80
    this.ui.setHud({
      hp: this.player.hp,
      shield: this.player.shield,
      score: this.score,
      combo: this.combo,
      wave: this.director.wave,
      weapon: this.arsenal.def.name,
      weaponId: this.arsenal.id,
      mag: this.arsenal.mag[this.arsenal.index],
      reserve: this.arsenal.reserve[this.arsenal.index],
      reloading: this.arsenal.reloading,
      dash: this.player.dashCd <= 0 ? 1 : 1 - this.player.dashCd / (this.buffHaste > 0 ? 0.7 : 1.12),
      spread,
      auto: this.settings.autoFire,
      buffs,
      locked: document.pointerLockElement === this.canvas,
      touch: this.touch,
    })
    this.ui.bossBar(Boolean(boss), boss?.hp ?? 0, boss?.maxHp ?? 1)
    const width = this.canvas.clientWidth || window.innerWidth
    const height = this.canvas.clientHeight || window.innerHeight
    const enemies = this.horde.active().map((enemy) => ({ x: enemy.x, z: enemy.z }))
    const pings: { x: number; y: number }[] = []
    for (const enemy of this.horde.active()) {
      _blip.set(enemy.x, enemy.centerY, enemy.z).project(this.camera)
      let nx = _blip.x
      let ny = _blip.y
      const behind = _blip.z > 1
      if (behind) {
        nx = -nx
        ny = -ny
      }
      const ax = Math.abs(nx)
      const ay = Math.abs(ny)
      if (!behind && ax < 0.86 && ay < 0.82) continue
      const scale = 0.9 / Math.max(ax, ay, 0.001)
      nx *= scale
      ny *= scale
      pings.push({
        x: (nx * 0.5 + 0.5) * width,
        y: (1 - (ny * 0.5 + 0.5)) * height,
      })
    }
    this.ui.setRadar(this.player.x, this.player.z, this.player.yaw, enemies, this.world.inner, pings)
  }

  private play(forceDrill: boolean) {
    this.audio.unlock()
    void this.modelsPromise.then(() => this.beginPlay(forceDrill))
  }

  private beginPlay(forceDrill: boolean) {
    this.audio.ui()
    this.closeSettings()
    this.startRun(forceDrill || !this.settings.tutorialDone)
    this.requestLock()
  }

  private startRun(drill: boolean) {
    this.loadMap(this.settings.map)
    this.hold = false
    this.saved = false
    this.dying = false
    this.deathT = 0
    this.score = 0
    this.combo = 1
    this.bestCombo = 1
    this.comboTime = -10
    this.kills = 0
    this.shots = 0
    this.hits = 0
    this.runT = 0
    this.buffOver = 0
    this.buffHaste = 0
    this.vignette = 0
    this.drill = { move: false, look: false, fire: false, dash: false, jump: false }
    this.drillLeaving = false
    this.lookAccum = 0
    this.spawnCursor = 0
    this.player.reset(this.world.player.x, this.world.player.z, this.world.player.yaw)
    this.spawnX = this.player.x
    this.spawnZ = this.player.z
    this.horde.clear()
    this.bolts.clear()
    this.pickups.clear()
    this.arsenal.reset()
    for (const drop of this.world.pickups) this.pickups.spawn(drop.kind, drop.x, drop.z)
    this.director.begin(drill)
    this.mode = 'playing'
    this.ui.setMode('playing')
    this.ui.hideModal()
    this.ui.showDrill(drill)
    this.ui.setVignette(0)
    this.audio.setEnergy(true)
    if (!drill) return
    const forward = forwardOf(this.player.yaw)
    let x = this.player.x + forward.x * 6
    let z = this.player.z + forward.z * 6
    if (circleBlocked(x, z, 0.7, this.world.boxes)) {
      x = this.player.x + forward.x * 4.2
      z = this.player.z + forward.z * 4.2
    }
    const dummy = this.horde.spawn('dummy', x, z, 0)
    if (dummy) dummy.yaw = yawTo(x, z, this.player.x, this.player.z)
    this.ui.setDrill(this.drill, this.touch)
  }

  private finishDrill() {
    if (this.director.phase !== 'drill') return
    this.settings.tutorialDone = true
    saveSettings(this.settings)
    this.horde.removeKind('dummy')
    this.director.leaveDrill()
    this.ui.showDrill(false)
    this.drillLeaving = false
  }

  private pause() {
    if (this.mode !== 'playing') return
    this.mode = 'paused'
    this.ui.setMode('paused')
    this.ui.showPause()
    this.audio.setEnergy(false)
    if (document.pointerLockElement) document.exitPointerLock()
  }

  private resume() {
    if (this.mode !== 'paused') return
    this.closeSettings()
    this.mode = 'playing'
    this.ui.setMode('playing')
    this.ui.hideModal()
    this.audio.unlock()
    this.audio.setEnergy(true)
    this.requestLock()
  }

  private quit() {
    this.audio.ui()
    if (document.pointerLockElement) document.exitPointerLock()
    this.hold = false
    this.dying = false
    this.mode = 'title'
    this.closeSettings()
    this.ui.setMode('title')
    this.ui.hideModal()
    this.ui.showDrill(false)
    this.ui.bossBar(false, 0, 1)
    this.view.hide()
    this.horde.clear()
    this.bolts.clear()
    this.pickups.clear()
    this.audio.setEnergy(false)
    this.loadMap(this.settings.map)
    this.ui.setScores(loadScores())
  }

  private retry() {
    this.audio.ui()
    this.startRun(false)
    this.requestLock()
  }

  private gameOver() {
    if (this.saved) return
    this.saved = true
    this.mode = 'gameover'
    this.ui.setMode('gameover')
    this.audio.setEnergy(false)
    const accuracy = this.shots > 0 ? Math.round((this.hits / this.shots) * 100) : 0
    const row = {
      score: Math.floor(this.score),
      wave: this.director.wave,
      combo: this.bestCombo,
      map: this.mapId,
      at: Date.now(),
    }
    const saved = saveScore(row)
    this.ui.setScores(saved.rows)
    this.ui.showResults({
      score: row.score,
      wave: row.wave,
      combo: this.bestCombo,
      kills: this.kills,
      accuracy,
      time: formatTime(this.runT),
      map: mapName(this.mapId),
      rank: saved.rank,
      rows: saved.rows,
    })
    if (document.pointerLockElement) document.exitPointerLock()
  }

  private selectMap(id: MapId) {
    this.settings.map = id
    saveSettings(this.settings)
    this.ui.setMap(id)
    this.audio.ui()
    if (this.mode === 'title') this.loadMap(id)
  }

  private openSettings() {
    this.settingsOpen = true
    this.ui.syncSettings(this.settings)
    this.ui.showSettings(true)
  }

  private closeSettings() {
    this.settingsOpen = false
    this.ui.showSettings(false)
    if (this.mode === 'paused') this.ui.showPause()
  }

  private patchSettings(patch: Partial<Settings>) {
    this.settings = { ...this.settings, ...patch }
    saveSettings(this.settings)
    this.audio.setVolume(this.settings.volume)
    this.audio.setMusic(this.settings.music)
    const next = resolveQuality(this.settings.quality, this.touch)
    if (next !== this.quality) {
      this.quality = next
      this.adapted = this.settings.quality !== 'auto'
      this.applyQuality()
    }
  }

  private consumePause() {
    if (!this.input.pause) return
    if (this.settingsOpen) {
      this.closeSettings()
      return
    }
    if (this.mode === 'playing') {
      if (this.net?.ownsMatch) return
      this.pause()
    }
    else if (this.mode === 'paused') this.resume()
  }

  private onLockChange() {
    const locked = document.pointerLockElement === this.canvas
    if (!locked) this.input.fire = false
    if (!locked && this.mode === 'playing' && !this.touch && !this.webdriver && !this.settingsOpen && !this.net?.ownsMatch) this.pause()
  }

  private requestLock() {
    if (this.touch || this.webdriver || this.mode !== 'playing') return
    if (document.pointerLockElement === this.canvas) return
    const pending = this.canvas.requestPointerLock()
    if (pending && typeof (pending as Promise<void>).catch === 'function') {
      void (pending as Promise<void>).catch(() => undefined)
    }
  }

  private mountSky() {
    const sky = new THREE.Mesh(new THREE.SphereGeometry(80, 32, 24), skyMaterial())
    sky.frustumCulled = false
    sky.renderOrder = -1
    this.camera.add(sky)
  }

  private loadMap(id: MapId) {
    if (this.world) this.scene.remove(this.world.group)
    this.mapId = id
    this.world = buildWorld(id)
    this.scene.add(this.world.group)
    const density = this.touch ? Math.max(0.024, this.world.fog) : Math.max(0.016, this.world.fog)
    this.scene.fog = new THREE.FogExp2(0x6a3428, density)
    this.camera.far = this.touch ? 86 : 160
    this.camera.updateProjectionMatrix()
    this.scene.background = null
    this.particles.setBounds(this.world.inner)
    const layout = layoutOf(id)
    const pitsMatch = layout.pits.length === this.world.pits.length && layout.pits.every((pit, index) => {
      const other = this.world.pits[index]
      return pit.y === other.y && pit.minX === other.minX && pit.maxX === other.maxX && pit.minZ === other.minZ && pit.maxZ === other.maxZ
    })
    if (!sameBoxes(layout.boxes, this.world.boxes) || !pitsMatch) console.error(`Arena collision drifted on ${id}`)
  }

  private applyQuality() {
    this.horde?.setDetail(this.quality !== 'low')
    const profile = PROFILE[this.quality]
    this.renderer.shadowMap.enabled = profile.shadow > 0
    this.sun.castShadow = profile.shadow > 0
    if (profile.shadow > 0) {
      this.sun.shadow.mapSize.set(profile.shadow, profile.shadow)
      this.sun.shadow.map?.dispose()
      this.sun.shadow.map = null
    }
    this.composer?.dispose()
    this.composer = null
    this.bloom = null
    this.fxaa = null
    const heavy = profile.bloom || profile.ssao || profile.fxaa
    if (heavy) {
      this.composer = new EffectComposer(this.renderer)
      this.composer.addPass(new RenderPass(this.scene, this.camera))
      if (profile.ssao) {
        const ssao = new SSAOPass(this.scene, this.camera, 512, 512, 16)
        ssao.kernelRadius = 4
        ssao.minDistance = 0.004
        ssao.maxDistance = 0.035
        this.composer.addPass(ssao)
      }
      if (profile.bloom) {
        this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), profile.strength, 0.16, 0.995)
        this.composer.addPass(this.bloom)
      }
      if (profile.fxaa) {
        this.fxaa = new ShaderPass(FXAAShader)
        this.composer.addPass(this.fxaa)
      }
      this.composer.addPass(new OutputPass())
    }
    this.resize()
  }

  private resize() {
    const width = this.canvas.clientWidth || window.innerWidth
    const height = this.canvas.clientHeight || window.innerHeight
    if (width < 2 || height < 2) return
    const profile = PROFILE[this.quality]
    const pixelRatio = Math.min(window.devicePixelRatio || 1, profile.dpr)
    this.baseFov = height > width ? 86 : 74
    this.camera.aspect = width / height
    this.camera.fov = this.baseFov
    this.camera.updateProjectionMatrix()
    this.renderer.setPixelRatio(pixelRatio)
    this.renderer.setSize(width, height, false)
    if (!this.composer) return
    this.composer.setPixelRatio(pixelRatio)
    this.composer.setSize(width, height)
    if (this.bloom && profile.bloom) {
      this.bloom.strength = profile.strength
      this.bloom.setSize(
        Math.max(2, Math.floor(width * pixelRatio * profile.bloomScale)),
        Math.max(2, Math.floor(height * pixelRatio * profile.bloomScale)),
      )
    }
    const resolution = this.fxaa?.material.uniforms.resolution?.value as { set: (x: number, y: number) => void } | undefined
    resolution?.set(1 / (width * pixelRatio), 1 / (height * pixelRatio))
  }

  private measure(dt: number) {
    if (this.settings.quality !== 'auto' || this.adapted) return
    this.adaptAcc += dt
    this.adaptN += 1
    if (this.adaptN < 150) return
    this.adapted = true
    const average = this.adaptAcc / this.adaptN
    if (average <= 0.0205 || this.quality === 'low') return
    this.quality = this.quality === 'high' ? 'medium' : 'low'
    this.applyQuality()
  }

  private vista = false

  private pose(kind: 'wave' | 'far' | 'overhead' | 'angled' | 'deck' | 'trench' | 'zone' | 'boss' | 'skitter' | 'skitter-side' | 'skitter-attack' | 'caster' | 'bulwark' | 'warden') {
    return this.modelsPromise.then(() => this.poseNow(kind))
  }

  private poseNow(kind: 'wave' | 'far' | 'overhead' | 'angled' | 'deck' | 'trench' | 'zone' | 'boss' | 'skitter' | 'skitter-side' | 'skitter-attack' | 'caster' | 'bulwark' | 'warden') {
    this.startRun(false)
    this.hold = true
    this.overview = kind === 'overhead'
    this.vista = kind === 'angled'
    this.portrait = kind !== 'wave' && kind !== 'boss' && kind !== 'far' && kind !== 'deck' && kind !== 'trench' && kind !== 'zone' && kind !== 'angled'
    if (kind === 'far') {
      this.player.x = 16
      this.player.z = -18
      this.player.yaw = yawTo(16, -18, 0, 4)
    }
    if (kind === 'overhead' || kind === 'angled') {
      this.player.x = 0
      this.player.z = 6
      this.player.yaw = yawTo(0, 6, 0, 0)
    }
    if (kind === 'deck') {
      this.player.x = 0
      this.player.y = 3.55
      this.player.z = -4
      this.player.yaw = yawTo(0, -4, 0, -18)
      this.player.pitch = -0.14
    }
    if (kind === 'trench') {
      this.player.x = 0
      this.player.y = -1.7
      this.player.z = 12
      this.player.yaw = yawTo(0, 12, 0, 4)
      this.player.pitch = 0.05
    }
    if (kind === 'zone') {
      this.player.x = 6
      this.player.z = 0
      this.player.yaw = yawTo(6, 0, 18, 8)
    }
    this.horde.clear()
    const forward = forwardOf(this.player.yaw)
    const rx = Math.cos(this.player.yaw)
    const rz = -Math.sin(this.player.yaw)
    const place = (enemyKind: Enemy['kind'], ahead: number, side: number) => {
      const x = this.player.x + forward.x * ahead + rx * side
      const z = this.player.z + forward.z * ahead + rz * side
      const enemy = this.horde.spawn(enemyKind, x, z, kind === 'boss' ? 5 : 3)
      if (!enemy) return null
      enemy.spawnT = 0
      enemy.group.scale.setScalar(1)
      enemy.group.visible = true
      if (enemy.rig) {
        enemy.rig.visual.visible = true
        enemy.rig.visual.position.set(0, 0, 0)
        enemy.rig.visual.rotation.set(0, 0, 0)
        enemy.rig.shards.visible = false
        enemy.rig.molten.visible = false
      }
      enemy.yaw = yawTo(x, z, this.player.x, this.player.z)
      enemy.group.rotation.y = enemy.yaw
      enemy.poseAttack()
      return enemy
    }
    if (kind === 'boss') {
      this.director.wave = 5
      this.director.phase = 'combat'
      const boss = place('boss', 9.2, 0)
      if (boss) boss.hp = Math.round(boss.maxHp * 0.7)
      this.score = 8640
      this.combo = 6
      this.player.hp = 61
      this.arsenal.switchTo(2)
      this.lookAtPoint(this.player.x + forward.x * 7.2, 1.35, this.player.z + forward.z * 7.2)
    } else if (kind === 'wave' || kind === 'far' || kind === 'overhead' || kind === 'angled' || kind === 'deck' || kind === 'trench' || kind === 'zone') {
      this.director.wave = 3
      this.director.phase = 'combat'
      if (kind === 'deck' || kind === 'zone' || kind === 'trench') {
        const spots: [Enemy['kind'], number, number][] = kind === 'deck'
          ? [['skitter', -8, -8], ['bulwark', 7, -9], ['caster', 4, -14]]
          : kind === 'trench'
            ? [['skitter', -6, 8], ['bulwark', 5, 6], ['caster', 0, 4]]
            : [['skitter', 14, 4], ['bulwark', 16, 12], ['caster', 12, 10]]
        for (const [enemyKind, x, z] of spots) {
          const enemy = this.horde.spawn(enemyKind, x, z, 3)
          if (!enemy) continue
          enemy.spawnT = 0
          enemy.group.visible = true
          enemy.state = 'chase'
          enemy.yaw = yawTo(x, z, this.player.x, this.player.z)
        }
      } else if (kind === 'overhead') {
        const spots: [Enemy['kind'], number, number][] = [
          ['skitter', -14, -6],
          ['skitter', 12, 8],
          ['caster', -6, 16],
          ['bulwark', 8, -14],
          ['skitter', 18, -4],
          ['caster', -18, 10],
        ]
        for (const [enemyKind, x, z] of spots) {
          const enemy = this.horde.spawn(enemyKind, x, z, 3)
          if (!enemy) continue
          enemy.spawnT = 0
          enemy.group.visible = true
          enemy.state = 'chase'
          enemy.yaw = yawTo(x, z, 0, 0)
        }
      } else {
        place('skitter', 6.1, -1.8)
        place('caster', 8.6, 0.15)
        place('bulwark', 6.5, 2.15)
      }
      this.score = 2480
      this.combo = 4
      this.player.hp = 74
      this.buffOver = 6.5
      this.arsenal.switchTo(1)
      this.arsenal.mag[1] = 4
      this.lookAtPoint(this.player.x + forward.x * 7.2, 1.35, this.player.z + forward.z * 7.2)
    } else {
      const skitterShot = kind === 'skitter' || kind === 'skitter-side' || kind === 'skitter-attack'
      const id = kind === 'warden' ? 'boss' : skitterShot ? 'skitter' : kind
      const ahead = skitterShot ? 2.7 : kind === 'caster' ? 7.2 : kind === 'bulwark' ? 7.4 : 13
      const lookY = skitterShot ? 0.34 : kind === 'caster' ? 1.35 : kind === 'bulwark' ? 1.3 : 2.1
      const enemy = place(id, ahead, 0)
      if (enemy) {
        enemy.state = 'chase'
        enemy.ring.visible = false
        enemy.timer = 40
        if (kind === 'skitter') enemy.yaw += 0.62
        if (kind === 'skitter-side') enemy.yaw += Math.PI / 2
        if (kind === 'skitter-attack') {
          enemy.state = 'windup'
          enemy.timer = 4
          enemy.rig?.play('attack')
        }
        enemy.group.rotation.y = enemy.yaw
        if (kind === 'warden') enemy.hp = Math.round(enemy.maxHp * 0.42)
        this.lookAtPoint(enemy.x, lookY, enemy.z)
      }
      this.director.wave = 3
      this.director.phase = 'combat'
      this.score = 1200
      this.combo = 2
      this.player.hp = 80
    }
    this.bestCombo = this.combo
    this.ui.showDrill(false)
    this.ui.banner('', '', 0)
    this.syncHud()
  }

  private lookAtNearest() {
    const enemy = this.horde.boss() ?? this.horde.nearest(this.player.x, this.player.z)
    if (!enemy) return
    this.lookAtPoint(enemy.x, enemy.centerY, enemy.z)
  }

  private lookAtPoint(x: number, y: number, z: number) {
    const dx = x - this.player.x
    const dy = y - (this.player.y + this.player.eye)
    const dz = z - this.player.z
    this.player.yaw = Math.atan2(-dx, -dz)
    this.player.pitch = clamp(Math.atan2(dy, Math.hypot(dx, dz)), -1.1, 1.1)
  }

  private dumpLayouts() {
    const ids: MapId[] = ['crucible', 'flue', 'yard']
    const out: Record<string, unknown> = {}
    for (const id of ids) {
      const world = buildWorld(id)
      out[id] = {
        boxes: world.boxes,
        pits: world.pits,
        spawns: world.spawns,
        pickups: world.pickups,
        player: world.player,
        inner: world.inner,
      }
    }
    return out
  }

  private pullScript(dt: number) {
    if (!this.script) return
    if (performance.now() > this.script.until) {
      this.script = null
      return
    }
    this.input.moveX = this.script.moveX
    this.input.moveZ = this.script.moveZ
    if (this.script.fire) this.input.fire = true
    this.player.yaw -= this.script.yawRate * dt
  }

  private enterOnline(map: MapId, x: number, z: number, yaw: number) {
    this.audio.unlock()
    this.closeSettings()
    this.loadMap(map)
    this.hold = false
    this.saved = true
    this.dying = false
    this.deathT = 0
    this.score = 0
    this.combo = 1
    this.bestCombo = 1
    this.kills = 0
    this.shots = 0
    this.hits = 0
    this.runT = 0
    this.buffOver = 0
    this.buffHaste = 0
    this.vignette = 0
    this.spawnCursor = 0
    this.player.reset(x, z, yaw)
    this.spawnX = x
    this.spawnZ = z
    this.horde.clear()
    this.bolts.clear()
    this.pickups.clear()
    this.arsenal.reset()
    this.director.phase = 'combat'
    this.director.wave = 0
    this.mode = 'playing'
    this.ui.setMode('playing')
    this.ui.hideModal()
    this.ui.showDrill(false)
    this.ui.setVignette(0)
    this.audio.setEnergy(true)
    this.requestLock()
  }

  private tracer(weapon: 'rivet' | 'cinder' | 'lance') {
    const def = WEAPONS[weapon]
    this.player.kick(def.recoil, def.visual, def.shake, def.fov)
    this.view.pulse()
    this.audio.shot(weapon)
    this.muzzle(_muzzle)
    aimDirection(this.player.yaw, this.player.pitch, _forward)
    const color = weapon === 'cinder' ? HEX.ember : weapon === 'lance' ? HEX.chartreuse : HEX.bone
    this.streaks.spawn(
      _muzzle.x,
      _muzzle.y,
      _muzzle.z,
      _muzzle.x + _forward.x * 16,
      _muzzle.y + _forward.y * 16,
      _muzzle.z + _forward.z * 16,
      color,
    )
  }

  private netHost(): NetHost {
    return {
      scene: this.scene,
      player: this.player,
      arsenal: this.arsenal,
      horde: this.horde,
      pickups: this.pickups,
      input: this.input,
      settings: this.settings,
      ui: this.ui,
      audio: this.audio,
      particles: this.particles,
      streaks: this.streaks,
      touch: this.touch,
      canvas: this.canvas,
      mode: () => this.mode,
      map: () => this.mapId,
      pullScript: (dt) => this.pullScript(dt),
      enterMatch: (map, x, z, yaw) => this.enterOnline(map, x, z, yaw),
      leaveMatch: () => this.quit(),
      setScore: (score) => {
        this.score = score
      },
      setWave: (wave) => {
        this.director.wave = wave
        this.director.phase = 'combat'
      },
      setMoving: (moving) => {
        this.moving = moving
      },
      tracer: (weapon) => this.tracer(weapon),
      time: () => this.time,
    }
  }

  private command(partial: Command) {
    this.script = {
      moveX: partial.moveX ?? 0,
      moveZ: partial.moveZ ?? 0,
      fire: Boolean(partial.fire),
      yawRate: partial.yawRate ?? 0,
      until: performance.now() + (partial.seconds ?? 0.5) * 1000,
    }
  }

  private snapshot(): Snapshot {
    return {
      mode: this.mode,
      map: this.mapId,
      wave: this.director.wave,
      phase: this.director.phase,
      hp: this.player.hp,
      shield: this.player.shield,
      enemies: this.horde.aliveCombat(),
      score: Math.floor(this.score),
      combo: this.combo,
      frame: this.frame,
      tutorial: this.director.phase === 'drill',
      quality: this.quality,
      ammo: this.arsenal.mag[this.arsenal.index] ?? 0,
      reserve: this.arsenal.reserve[this.arsenal.index] ?? 0,
      weapon: this.arsenal.id,
      x: this.player.x,
      y: this.player.y,
      z: this.player.z,
      yaw: this.player.yaw,
      ready: this.ready,
    }
  }
}

function resolveQuality(quality: Settings['quality'], touch: boolean): ResolvedQuality {
  if (quality !== 'auto') return quality
  const cores = navigator.hardwareConcurrency || 4
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8
  if (touch && (cores <= 4 || memory <= 3)) return 'low'
  if (touch || cores <= 4) return 'medium'
  return 'high'
}
