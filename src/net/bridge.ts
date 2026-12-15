import * as THREE from 'three'
import type { MapId, Mode } from '../game/types'
import type { Arsenal } from '../game/combat'
import type { Horde, Enemy } from '../game/enemies'
import type { Input } from '../game/input'
import type { Particles, Streaks } from '../game/particles'
import type { Pickups } from '../game/pickups'
import type { Player } from '../game/player'
import type { Settings } from '../game/types'
import type { Ui } from '../game/ui'
import type { AudioBus } from '../game/audio'
import { aimDirection, clamp } from '../game/util'
import { layoutOf } from '../../shared/maps'
import { TICK_DT, makePawn, stepPawn, type Pawn } from '../../shared/physics'
import {
  PlayerFlags,
  type GameEvent,
  type InputFrame,
  type MatchMode,
  type RosterEntry,
  type ServerMsg,
  type WorldSnap,
  type YouSnap,
  cleanName,
  weaponIdOf,
} from '../../shared/protocol'
import { WEAPONS } from '../../shared/weapons'
import { Avatars } from './avatars'
import { resolveServerUrl, socketUrl } from './config'
import { NetHud, deadFlag, downedFlag, feedLine } from './hud'
import { Lobby, saveName } from './lobby'
import { NetSession } from './session'

const _aim = new THREE.Vector3()
const KIND = ['skitter', 'caster', 'bulwark', 'boss'] as const

export interface NetHost {
  scene: THREE.Scene
  player: Player
  arsenal: Arsenal
  horde: Horde
  pickups: Pickups
  input: Input
  settings: Settings
  ui: Ui
  audio: AudioBus
  particles: Particles
  streaks: Streaks
  touch: boolean
  canvas: HTMLCanvasElement
  mode: () => Mode
  map: () => MapId
  pullScript: (dt: number) => void
  enterMatch: (map: MapId, x: number, z: number, yaw: number) => void
  leaveMatch: () => void
  setScore: (score: number) => void
  setWave: (wave: number) => void
  setMoving: (moving: number) => void
  tracer: (weapon: 'rivet' | 'cinder' | 'lance') => void
  time: () => number
}

interface Sample {
  at: number
  snap: WorldSnap
}

export class NetBridge {
  private readonly session: NetSession
  private readonly avatars: Avatars
  private readonly hud: NetHud
  private readonly lobby: Lobby
  private match = false
  private pawn: Pawn | null = null
  private pending: InputFrame[] = []
  private seq = 1
  private acc = 0
  private latch = { jump: false, dash: false, reload: false, weapon: 0 }
  private world: WorldSnap | null = null
  private you: YouSnap | null = null
  private roster: RosterEntry[] = []
  private selfId = 0
  private code = ''
  private samples: Sample[] = []
  private actors = new Map<number, Enemy>()
  private pickupKey = ''
  private lastHp = 100
  private mode: MatchMode = 'coop'
  private name = 'Runner'
  private sendNoted = false
  private lastTry: { kind: 'create' | 'join' | 'quick'; mode: MatchMode; map: MapId; name: string; code: string } | null = null

  constructor(private readonly host: NetHost) {
    this.avatars = new Avatars(host.scene)
    void this.avatars.load()
    this.hud = new NetHud(
      () => this.leave(),
      () => {
        if (this.world) this.hud.showBoard(this.world, this.roster, this.world.phase === 'end')
      },
    )
    this.lobby = new Lobby({
      onCreate: (mode, map, name) => void this.create(mode, map, name),
      onJoin: (code, name) => void this.join(code, name),
      onQuick: (mode, map, name) => void this.quick(mode, map, name),
      onStart: () => {
        if (!this.session.start()) this.lost('start')
      },
      onLeave: () => this.leave(),
      onRename: (name) => {
        this.name = cleanName(name)
        if (!this.code) return
        this.session.retarget(socketUrl(this.code, this.name))
        if (!this.session.rename(this.name)) this.lost('rename')
      },
      onRetry: () => this.retry(),
    })
    this.session = new NetSession(
      (message) => this.onMessage(message),
      (status, detail) => this.onStatus(status, detail),
      () => this.roomStillThere(),
    )
    const room = new URLSearchParams(location.search).get('room')
    if (room && /^[A-Za-z0-9]{5}$/.test(room)) this.lobby.openCode(room.toUpperCase(), host.map())
    const api = window.__ARENA__
    if (api) {
      api.net = {
        code: () => this.code,
        phase: () => this.world?.phase ?? (this.code ? 'lobby' : 'offline'),
        players: () => this.world?.players.length ?? this.roster.length,
        enemies: () => this.world?.enemies.filter((enemy) => enemy.hp > 0).length ?? 0,
        score: () => this.world?.score ?? 0,
        aim: (yaw: number, pitch: number) => {
          this.host.player.yaw = yaw
          this.host.player.pitch = pitch
        },
        foes: () => (this.world?.enemies ?? []).filter((enemy) => enemy.hp > 0).map((enemy) => ({ x: enemy.x, y: enemy.y, z: enemy.z })),
        self: () => this.selfId,
        bodies: () => (this.world?.players ?? []).map((player) => ({ id: player.id, x: player.x, y: player.y, z: player.z, yaw: player.yaw, hp: player.hp })),
        pin: (id: number, clip: string | null, time?: number) => this.avatars.pin(id, clip, time),
        connected: () => this.session.isOpen,
        drop: () => this.session.simulateDrop(),
        hold: (on: boolean) => this.session.hold(on),
      }
    }
  }

  get ownsMatch() {
    return this.match
  }

  observe() {
    if (this.host.mode() !== 'playing' || this.match) return
    this.lobby.close()
    if (this.code) this.dropSocket()
  }

  paintLabel() {
    if (!this.match || !this.world) return
    const label = document.getElementById('wave-label')
    if (!label) return
    if (this.mode === 'dm') {
      const seconds = Math.max(0, this.world.clock)
      const m = Math.floor(seconds / 60)
      const s = seconds % 60
      label.textContent = `${m}:${String(s).padStart(2, '0')}`
    }
  }

  frame(dt: number): boolean {
    if (!this.match || !this.pawn) return false
    this.host.pullScript(dt)
    const sens = this.host.settings.sensitivity * (this.host.touch ? 1.45 : 1)
    this.host.player.applyLook(this.host.input.lookX, this.host.input.lookY, sens, this.host.settings.invertY)
    this.latch.jump = this.latch.jump || this.host.input.jump
    this.latch.dash = this.latch.dash || this.host.input.dash
    this.latch.reload = this.latch.reload || this.host.input.reload
    if (this.host.input.slot !== null) this.latch.weapon = this.host.input.slot
    else if (this.host.input.swap || this.host.input.wheel !== 0) this.latch.weapon = (this.latch.weapon + 1) % 3
    this.acc += dt
    let steps = 0
    while (this.acc >= TICK_DT && steps < 4) {
      this.acc -= TICK_DT
      steps += 1
      this.stepLocal()
    }
    this.copyPawn()
    this.reconcile()
    this.present(dt)
    return true
  }

  private async create(mode: MatchMode, map: MapId, name: string) {
    this.mode = mode
    this.lastTry = { kind: 'create', mode, map, name, code: '' }
    const response = await this.post('/api/room', { mode, map })
    if (!response) return
    this.connect(response.code, name)
  }

  private async join(code: string, name: string) {
    const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5)
    if (clean.length !== 5) {
      this.lobby.formError('Enter the five letter code.', false)
      return
    }
    this.lastTry = { kind: 'join', mode: this.mode, map: this.host.map(), name, code: clean }
    const found = await this.probe(clean)
    if (found === 'missing') {
      this.lobby.formError(MISSING_ROOM, true)
      return
    }
    if (found === 'down') {
      this.lobby.formError(reachMessage(), true)
      return
    }
    this.connect(clean, name)
  }

  private async quick(mode: MatchMode, map: MapId, name: string) {
    this.mode = mode
    this.lastTry = { kind: 'quick', mode, map, name, code: '' }
    const response = await this.post('/api/quick', { mode, map })
    if (!response) return
    this.connect(response.code, name)
  }

  private retry() {
    if (this.code && this.lobby.inRoom()) {
      this.session.kick()
      return
    }
    const job = this.lastTry
    if (!job) return
    if (job.kind === 'join') void this.join(job.code, job.name)
    else if (job.kind === 'quick') void this.quick(job.mode, job.map, job.name)
    else void this.create(job.mode, job.map, job.name)
  }

  private async post(path: string, body: unknown): Promise<{ code: string } | null> {
    try {
      const response = await fetch(`${resolveServerUrl()}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!response.ok) {
        this.lobby.formError('The room server refused that.', true)
        return null
      }
      return (await response.json()) as { code: string }
    } catch {
      this.lobby.formError(reachMessage(), true)
      return null
    }
  }

  private async probe(code: string): Promise<'ok' | 'missing' | 'down'> {
    try {
      const response = await fetch(`${resolveServerUrl()}/api/room/${code}`)
      if (response.status === 404) return 'missing'
      if (!response.ok) return 'down'
      return 'ok'
    } catch {
      return 'down'
    }
  }

  private async roomStillThere() {
    if (!this.code) return true
    const found = await this.probe(this.code)
    return found !== 'missing'
  }

  private connect(code: string, name: string) {
    this.code = code
    this.name = cleanName(name)
    this.selfId = 0
    this.world = null
    this.you = null
    this.sendNoted = false
    saveName(name)
    this.session.connect(socketUrl(code, this.name))
    this.lobby.showRoom(code, shareLink(code), [], 0, false)
    this.lobby.setLink('joining')
  }

  private onStatus(status: 'open' | 'closed' | 'error' | 'reconnecting', detail?: string) {
    if (detail === 'missing') {
      this.roomGone()
      return
    }
    if (status === 'open') {
      this.sendNoted = false
      this.lobby.setLink('open')
      this.hud.link(null)
      return
    }
    if (status === 'reconnecting' || status === 'error') {
      const notice = status === 'reconnecting' ? 'Reconnecting…' : reachMessage()
      if (this.match) this.hud.link(notice)
      else this.lobby.setLink('down', notice)
    }
  }

  private lost(action: string) {
    const text = this.session.isOpen ? `Could not send ${action}.` : 'Reconnecting…'
    if (this.match) {
      this.hud.link(text)
      return
    }
    if (this.session.isOpen) {
      this.lobby.setStatus(text)
      return
    }
    this.lobby.setLink('down', text)
  }

  private roomGone() {
    const playing = this.match
    this.match = false
    this.code = ''
    this.world = null
    this.you = null
    this.roster = []
    this.session.close()
    this.hud.clear()
    this.avatars.clear()
    this.actors.clear()
    this.lobby.home(MISSING_ROOM)
    if (playing) this.host.leaveMatch()
  }

  private onMessage(message: ServerMsg) {
    if (message.type === 'reject') {
      const text = rejectText(message.reason)
      if (message.reason === 'missing') {
        this.roomGone()
        return
      }
      if (this.match) this.hud.push(text, '#f0e6d4')
      else if (this.lobby.inRoom()) this.lobby.setStatus(text)
      else this.lobby.formError(text, false)
      return
    }
    if (message.type === 'welcome') {
      this.selfId = message.selfId
      this.mode = message.mode
      this.code = message.code
      this.lobby.useMode(message.mode)
      if (message.phase === 'play' && !this.match) this.begin(message.map)
      return
    }
    if (message.type === 'roster') {
      this.roster = message.players
      const self = message.players.find((player) => player.id === this.selfId)
      if (!this.match) this.lobby.showRoom(this.code, shareLink(this.code), message.players, this.selfId, Boolean(self?.host))
      return
    }
    if (message.type === 'you') {
      this.you = message
      return
    }
    if (message.type === 'world') {
      const started = this.world?.phase !== 'play' && message.phase === 'play'
      this.world = message
      this.samples.push({ at: performance.now(), snap: message })
      if (this.samples.length > 8) this.samples.shift()
      if (started) this.begin(message.map)
      if (message.phase === 'end') this.hud.showBoard(message, this.roster, true)
      return
    }
    this.onEvent(message.event)
  }

  private begin(map: MapId) {
    const self = this.world?.players.find((player) => player.id === this.selfId)
    const x = self?.x ?? 0
    const z = self?.z ?? 0
    const yaw = self?.yaw ?? 0
    this.pawn = makePawn(x, z, yaw)
    this.pawn.y = self?.y ?? 0
    this.pending = []
    this.seq = 1
    this.acc = 0
    this.actors.clear()
    this.pickupKey = ''
    this.host.horde.clear()
    this.match = true
    this.lobby.close()
    this.host.enterMatch(map, x, z, yaw)
    this.latch.weapon = 0
    this.hud.showScores(true)
    void this.avatars.load()
  }

  private stepLocal() {
    if (!this.pawn) return
    const down = this.you ? downedFlag(this.you.flags) || deadFlag(this.you.flags) : false
    aimDirection(this.host.player.yaw, this.host.player.pitch, _aim)
    const frame: InputFrame = {
      seq: this.seq++,
      aimTick: this.world?.tick ?? 0,
      moveX: this.host.input.moveX,
      moveZ: this.host.input.moveZ,
      yaw: this.host.player.yaw,
      pitch: this.host.player.pitch,
      jump: this.latch.jump,
      dash: this.latch.dash,
      fire: this.host.input.fire,
      reload: this.latch.reload,
      weapon: this.latch.weapon,
      aimX: _aim.x,
      aimY: _aim.y,
      aimZ: _aim.z,
    }
    this.latch.jump = false
    this.latch.dash = false
    this.latch.reload = false
    if (!down) {
      const weapon = WEAPONS[weaponIdOf(frame.weapon)]
      stepPawn(
        this.pawn,
        {
          moveX: frame.moveX,
          moveZ: frame.moveZ,
          yaw: frame.yaw,
          pitch: frame.pitch,
          jump: frame.jump,
          dash: frame.dash,
          haste: false,
        },
        layoutOf(this.world?.map ?? this.host.map()).boxes,
        TICK_DT,
        layoutOf(this.world?.map ?? this.host.map()).pits,
      )
      if (frame.fire && (this.you?.mag ?? 1) > 0) this.host.tracer(weapon.id)
    }
    this.pending.push(frame)
    if (this.pending.length > 32) this.pending.shift()
    if (this.session.sendInput(frame)) this.sendNoted = false
    else if (!this.sendNoted) {
      this.sendNoted = true
      this.lost('input')
    }
  }

  private copyPawn() {
    if (!this.pawn) return
    const player = this.host.player
    player.x = this.pawn.x
    player.y = this.pawn.y
    player.z = this.pawn.z
    player.vx = this.pawn.vx
    player.vy = this.pawn.vy
    player.vz = this.pawn.vz
    player.grounded = this.pawn.grounded
    const speed = Math.hypot(this.pawn.vx, this.pawn.vz)
    if (player.grounded && speed > 0.8) player.bob += TICK_DT * speed * 1.55
    this.host.setMoving(clamp(speed / 7.6, 0, 1))
  }

  private reconcile() {
    if (!this.you || !this.pawn) return
    const server = this.you
    const err = Math.hypot(this.pawn.x - server.x, this.pawn.z - server.z)
    const locked = downedFlag(server.flags) || deadFlag(server.flags)
    if (locked || err > 3) {
      this.pawn.x = server.x
      this.pawn.y = server.y
      this.pawn.z = server.z
      this.pawn.vx = server.vx
      this.pawn.vy = server.vy
      this.pawn.vz = server.vz
      this.pending = []
    } else if (err > 0.4) {
      this.pawn.x = server.x
      this.pawn.y = server.y
      this.pawn.z = server.z
      this.pawn.vx = server.vx
      this.pawn.vy = server.vy
      this.pawn.vz = server.vz
      const layout = layoutOf(this.world?.map ?? 'crucible')
      const boxes = layout.boxes
      for (const frame of this.pending) {
        if (frame.seq <= server.ack) continue
        stepPawn(
          this.pawn,
          {
            moveX: frame.moveX,
            moveZ: frame.moveZ,
            yaw: frame.yaw,
            pitch: frame.pitch,
            jump: frame.jump,
            dash: frame.dash,
            haste: false,
          },
          boxes,
          TICK_DT,
          layout.pits,
        )
      }
    }
    this.pending = this.pending.filter((frame) => frame.seq > server.ack)
    this.host.player.hp = server.hp
    this.host.player.shield = server.shield
    this.host.player.alive = !deadFlag(server.flags) && !downedFlag(server.flags)
    if (this.host.arsenal.index !== server.weapon) this.host.arsenal.switchTo(server.weapon)
    this.host.arsenal.mag[server.weapon] = server.mag
    this.host.arsenal.reserve[server.weapon] = server.reserve
    this.latch.weapon = server.weapon
    if (server.hp < this.lastHp) this.host.ui.hit('hit')
    this.lastHp = server.hp
    this.host.setScore(this.world?.score ?? 0)
    this.host.setWave(this.world?.wave ?? 0)
    this.hud.downed(downedFlag(server.flags))
    const near = this.world?.players.find((player) => player.id !== this.selfId && downedFlag(player.flags) && player.revive > 0.02)
    this.hud.reviveBar(near?.revive ?? server.revive, Boolean(near) || (downedFlag(server.flags) && server.revive > 0.02))
  }

  private present(dt: number) {
    const snap = this.sample(performance.now() - 90) ?? this.world
    if (!snap) return
    const names = new Map(this.roster.map((player) => [player.id, player.name]))
    this.avatars.sync(
      snap.players.map((player) => ({ snap: player, name: names.get(player.id) ?? 'Runner' })),
      this.selfId,
      dt,
    )
    this.syncEnemies(snap, dt)
    this.syncPickups(snap)
    const boss = snap.enemies.find((enemy) => enemy.kind === 3 && enemy.hp > 0)
    this.host.ui.bossBar(Boolean(boss), boss?.hp ?? 0, boss?.maxHp ?? 1)
    this.host.particles.update(dt)
    this.host.streaks.update(dt)
  }

  private sample(time: number) {
    if (this.samples.length === 0) return null
    let previous = this.samples[0]
    let next = this.samples[this.samples.length - 1]
    for (let i = 0; i < this.samples.length; i++) {
      if (this.samples[i].at <= time) previous = this.samples[i]
      if (this.samples[i].at >= time) {
        next = this.samples[i]
        break
      }
    }
    if (previous === next) return previous.snap
    const span = Math.max(1, next.at - previous.at)
    const t = clamp((time - previous.at) / span, 0, 1)
    const players = next.snap.players.map((player) => {
      const from = previous.snap.players.find((entry) => entry.id === player.id) ?? player
      return {
        ...player,
        x: from.x + (player.x - from.x) * t,
        y: from.y + (player.y - from.y) * t,
        z: from.z + (player.z - from.z) * t,
        yaw: lerpYaw(from.yaw, player.yaw, t),
      }
    })
    return { ...next.snap, players }
  }

  private syncEnemies(snap: WorldSnap, dt: number) {
    const live = new Set<number>()
    for (const enemy of snap.enemies) {
      live.add(enemy.id)
      let actor = this.actors.get(enemy.id)
      if (!actor) {
        const kind = KIND[enemy.kind] ?? 'skitter'
        const spawned = this.host.horde.spawn(kind, enemy.x, enemy.z, snap.wave)
        if (!spawned) continue
        spawned.spawnT = 0
        spawned.group.visible = true
        if (spawned.rig) {
          spawned.rig.visual.position.set(0, 0, 0)
          spawned.rig.molten.visible = false
        }
        actor = spawned
        this.actors.set(enemy.id, actor)
      }
      actor.x += (enemy.x - actor.x) * 0.45
      actor.y += (enemy.y - actor.y) * 0.45
      actor.z += (enemy.z - actor.z) * 0.45
      actor.yaw = enemy.yaw
      actor.hp = enemy.hp
      actor.maxHp = enemy.maxHp
      actor.group.position.set(actor.x, actor.y, actor.z)
      actor.group.rotation.y = actor.yaw
      actor.group.visible = true
      const clip = enemy.state === 4 ? 'death' : enemy.state === 2 || enemy.state === 3 ? 'attack' : enemy.state === 1 ? 'run' : 'idle'
      actor.rig?.play(clip)
      actor.rig?.mixer?.update(dt)
      if (enemy.hp <= 0 && actor.state !== 'dead') actor.shatter()
    }
    for (const [id, actor] of this.actors) {
      if (live.has(id)) continue
      if (actor.state !== 'dead') actor.shatter()
      this.host.horde.retire(actor)
      this.actors.delete(id)
    }
  }

  private syncPickups(snap: WorldSnap) {
    const key = snap.pickups.map((pickup) => `${pickup.id}:${pickup.kind}`).join('|')
    if (key === this.pickupKey) {
      this.host.pickups.update(0.016, this.host.time(), 9999, 9999, () => {})
      return
    }
    this.pickupKey = key
    this.host.pickups.clear()
    for (const pickup of snap.pickups) this.host.pickups.spawn(pickup.kind, pickup.x, pickup.z)
  }

  private onEvent(event: GameEvent) {
    const names = new Map(this.roster.map((player) => [player.id, player.name]))
    if (event.kind === 'kill') this.hud.push(feedLine('kill', names, event.killer, event.victim), '#f0e6d4')
    if (event.kind === 'down') this.hud.push(feedLine('down', names, event.by, event.id), '#e23b32')
    if (event.kind === 'revive') this.hud.push(feedLine('revive', names, event.by, event.id), '#d6f25c')
    if (event.kind === 'ko') this.hud.push(feedLine('ko', names, event.killer, 0, 0, event.enemy), '#ff6b3d')
    if (event.kind === 'hit' && event.shooter === this.selfId && event.amount > 0) {
      this.host.ui.hit(event.enemy ? 'hit' : 'hit')
      this.host.audio.hit('hit')
      if (!event.enemy) this.avatars.kick(event.target)
      else this.avatars.kick(event.shooter)
    }
    if (event.kind === 'hit' && !event.enemy && event.target === this.selfId && event.amount > 0) {
      const from = this.world?.players.find((player) => player.id === event.shooter)
      this.host.ui.hurtDir(0)
      void from
      this.host.audio.hurt()
    }
    if (event.kind === 'wave') {
      this.host.ui.banner(event.boss ? 'Kiln Warden' : 'Wave', event.boss ? 'Rise' : String(event.wave).padStart(2, '0'), 1400)
      if (event.boss) this.host.audio.boss()
      else this.host.audio.wave()
    }
    if (event.kind === 'end' && this.world) this.hud.showBoard({ ...this.world, phase: 'end', reason: event.reason, winner: event.winner }, this.roster, true)
    if ((event.kind === 'kill' || event.kind === 'ko') && event.killer) this.avatars.kick(event.kind === 'kill' ? event.killer : event.killer)
  }

  leave() {
    const was = this.match
    this.match = false
    this.dropSocket()
    this.hud.clear()
    this.avatars.clear()
    this.actors.clear()
    this.lobby.close()
    if (was) this.host.leaveMatch()
  }

  private dropSocket() {
    this.session.close()
    this.code = ''
    this.world = null
    this.you = null
    this.roster = []
    this.lobby.close()
  }
}

function shareLink(code: string) {
  const url = new URL(location.href)
  url.searchParams.set('room', code)
  return url.toString()
}

const MISSING_ROOM = "That room doesn't exist or has expired. Check the code."

function reachMessage() {
  const host = location.hostname
  const local = host === 'localhost' || host === '127.0.0.1' || host === '[::1]'
  return local
    ? "The room server couldn't be reached. Local play uses wrangler dev on port 8787."
    : "The room server couldn't be reached."
}

function rejectText(reason: string) {
  if (reason === 'full') return 'That room is full.'
  if (reason === 'closed') return 'That match has ended.'
  if (reason === 'missing') return MISSING_ROOM
  if (reason === 'host') return 'Only the host can start.'
  if (reason === 'count') return 'Need at least two players.'
  if (reason === 'started') return 'That match already started.'
  return 'Could not join.'
}

function lerpYaw(a: number, b: number, t: number) {
  const diff = Math.atan2(Math.sin(b - a), Math.cos(b - a))
  return a + diff * t
}
