import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js'
import { PlayerFlags, type PlayerSnap } from '../../shared/protocol'
import { ACCENTS } from './config'

interface Puppet {
  root: THREE.Group
  mixer: THREE.AnimationMixer
  actions: Map<string, THREE.AnimationAction>
  current: string
  shootUntil: number
  pinned: string | null
  x: number
  z: number
  name: string
  play: (clip: string, restart?: boolean) => void
}

export class Avatars {
  private template: THREE.Object3D | null = null
  private clips: THREE.AnimationClip[] = []
  private readonly puppets = new Map<number, Puppet>()
  private loading: Promise<void> | null = null

  constructor(private readonly scene: THREE.Scene) {}

  load() {
    if (!this.loading) {
      const loader = new GLTFLoader()
      this.loading = loader.loadAsync(`${import.meta.env.BASE_URL}models/fighter.glb`).then((gltf) => {
        this.template = gltf.scene
        this.clips = gltf.animations
      }).catch((error: unknown) => {
        this.template = null
        console.warn(error instanceof Error ? error.message : 'fighter failed to load')
      })
    }
    return this.loading
  }

  sync(players: { snap: PlayerSnap; name: string }[], selfId: number, dt: number) {
    if (!this.template) return
    const live = new Set<number>()
    for (const player of players) {
      if (player.snap.id === selfId) continue
      live.add(player.snap.id)
      const puppet = this.ensure(player.snap.id, player.snap.color, player.name)
      const down = (player.snap.flags & (PlayerFlags.down | PlayerFlags.dead)) !== 0
      const speed = Math.hypot(player.snap.x - puppet.x, player.snap.z - puppet.z) / Math.max(dt, 0.008)
      puppet.root.position.set(player.snap.x, player.snap.y, player.snap.z)
      puppet.root.rotation.y = player.snap.yaw
      const shooting = puppet.shootUntil > performance.now()
      const clip = puppet.pinned ?? (down ? 'Death' : shooting ? 'Shoot' : gait(player.snap.x - puppet.x, player.snap.z - puppet.z, player.snap.yaw, speed))
      puppet.play(clip)
      if (!puppet.pinned) puppet.mixer.update(dt)
      puppet.x = player.snap.x
      puppet.z = player.snap.z
      const flicker = (player.snap.flags & PlayerFlags.invuln) !== 0 && Math.floor(performance.now() / 80) % 2 === 0
      puppet.root.visible = !flicker
    }
    for (const [id, puppet] of this.puppets) {
      if (live.has(id)) continue
      this.scene.remove(puppet.root)
      this.puppets.delete(id)
    }
  }

  kick(id: number) {
    const puppet = this.puppets.get(id)
    if (!puppet || puppet.pinned) return
    puppet.shootUntil = performance.now() + 220
    puppet.play('Shoot', true)
  }

  /** Hold a remote figure on one frame. Used by the close-up capture. */
  pin(id: number, clip: string | null, time = 0) {
    const puppet = this.puppets.get(id)
    if (!puppet) return false
    puppet.pinned = clip
    if (!clip) {
      for (const action of puppet.actions.values()) action.paused = false
      return true
    }
    for (const [name, action] of puppet.actions) {
      if (name === clip) continue
      action.stop()
    }
    const action = puppet.actions.get(clip)
    if (!action) return false
    action.reset().play()
    action.setEffectiveWeight(1)
    action.paused = true
    action.time = time
    puppet.current = clip
    puppet.mixer.update(0.05)
    return true
  }

  clear() {
    for (const puppet of this.puppets.values()) this.scene.remove(puppet.root)
    this.puppets.clear()
  }

  private ensure(id: number, color: number, name: string) {
    const existing = this.puppets.get(id)
    if (existing) {
      if (existing.name !== name) {
        existing.name = name
        const tag = existing.root.getObjectByName('tag')
        if (tag) existing.root.remove(tag)
        existing.root.add(nameTag(name, ACCENTS[color] ?? ACCENTS[0]))
      }
      return existing
    }
    const model = cloneSkeleton(this.template!) as THREE.Object3D
    model.rotation.y = Math.PI
    tintVisor(model, ACCENTS[color] ?? ACCENTS[0])
    const root = new THREE.Group()
    root.name = `runner-${id}`
    root.add(model)
    root.add(nameTag(name, ACCENTS[color] ?? ACCENTS[0]))
    const mixer = new THREE.AnimationMixer(model)
    const actions = new Map<string, THREE.AnimationAction>()
    for (const clip of this.clips) {
      const action = mixer.clipAction(clip)
      if (clip.name === 'Death' || clip.name === 'Shoot') {
        action.setLoop(THREE.LoopOnce, 1)
        action.clampWhenFinished = true
      }
      actions.set(clip.name, action)
    }
    const puppet: Puppet = {
      root,
      mixer,
      actions,
      current: '',
      shootUntil: 0,
      pinned: null,
      x: 0,
      z: 0,
      name,
      play(clip: string, restart = false) {
        if (!restart && this.current === clip) return
        const next = this.actions.get(clip)
        if (!next) return
        const prev = this.actions.get(this.current)
        if (prev && prev !== next) prev.fadeOut(0.1)
        next.reset().fadeIn(0.1).play()
        this.current = clip
      },
    }
    this.scene.add(root)
    this.puppets.set(id, puppet)
    return puppet
  }
}

function gait(dx: number, dz: number, yaw: number, speed: number) {
  if (speed <= 2.2) return 'Idle'
  const along = dx * -Math.sin(yaw) + dz * -Math.cos(yaw)
  const side = dx * Math.cos(yaw) + dz * -Math.sin(yaw)
  if (Math.abs(side) > Math.abs(along) * 1.15) return side > 0 ? 'StrafeRight' : 'StrafeLeft'
  return 'Run'
}

function tintVisor(root: THREE.Object3D, accent: string) {
  let found = false
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh || mesh.name !== 'Visor') return
    found = true
    const source = mesh.material as THREE.MeshStandardMaterial
    const material = source.clone()
    material.color.set(accent)
    material.emissive.set(accent)
    material.emissiveIntensity = 2.6
    mesh.material = material
  })
  if (!found) addVisor(root, accent)
}

function addVisor(root: THREE.Object3D, accent: string) {
  const head = root.getObjectByName('head') ?? root.getObjectByName('Knight_Helmet')
  if (!head) return
  const visor = new THREE.Mesh(
    new THREE.BoxGeometry(0.16, 0.04, 0.012),
    new THREE.MeshStandardMaterial({
      color: accent,
      emissive: accent,
      emissiveIntensity: 1.8,
      roughness: 0.2,
      metalness: 0.05,
    }),
  )
  visor.name = 'Visor'
  visor.position.set(0, 0.05, 0.11)
  head.add(visor)
}

function nameTag(name: string, accent: string) {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 64
  const ctx = canvas.getContext('2d')
  if (!ctx) return new THREE.Group()
  ctx.clearRect(0, 0, 256, 64)
  ctx.font = '600 36px "Barlow Condensed", sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = 'rgba(12, 8, 9, 0.55)'
  ctx.fillRect(28, 10, 200, 44)
  ctx.fillStyle = accent
  ctx.fillText(name.slice(0, 16), 128, 34)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false })
  const sprite = new THREE.Sprite(material)
  sprite.name = 'tag'
  sprite.position.y = 2.05
  sprite.scale.set(0.78, 0.2, 1)
  sprite.center.set(0.5, 0.5)
  return sprite
}
