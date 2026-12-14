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
      const clip = down ? 'Death' : shooting ? 'Shoot' : speed > 2.2 ? 'Run' : 'Idle'
      puppet.play(clip)
      puppet.mixer.update(dt)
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
    if (!puppet) return
    puppet.shootUntil = performance.now() + 220
    puppet.play('Shoot', true)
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
    tintLamp(model, ACCENTS[color] ?? ACCENTS[0])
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

function tintLamp(root: THREE.Object3D, accent: string) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    if (mesh.name !== 'Lamp') return
    const source = mesh.material as THREE.MeshStandardMaterial
    const material = source.clone()
    material.color.set(accent)
    material.emissive.set(accent)
    material.emissiveIntensity = 0.95
    mesh.material = material
  })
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
  sprite.position.y = 2.15
  sprite.scale.set(1.35, 0.34, 1)
  sprite.center.set(0.5, 0.5)
  return sprite
}
