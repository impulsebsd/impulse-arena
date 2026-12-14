import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js'
import type { EnemyKind } from './types'
import { HEX } from './util'

export interface GlowMat extends THREE.MeshStandardMaterial {
  userData: { baseI: number; base: THREE.Color }
}

export interface Figure {
  visual: THREE.Group
  shards: THREE.Group
  molten: THREE.Mesh
  moltenMat: THREE.MeshBasicMaterial
  limbs: THREE.Object3D[]
  glow: GlowMat
  shells: THREE.MeshStandardMaterial[]
  robe: null
  wear: THREE.MeshStandardMaterial | null
  cracks: THREE.Object3D | null
  painted: THREE.MeshStandardMaterial[]
  mixer: THREE.AnimationMixer | null
  play: (name: 'idle' | 'move' | 'run' | 'attack' | 'hit' | 'death') => void
}

interface ClipNames {
  idle: string
  move: string
  run: string
  attack: string
  hit: string | null
  death: string
}

const CLIPS: Record<Exclude<EnemyKind, 'dummy'>, ClipNames> = {
  skitter: { idle: 'Idle', move: 'Walk', run: 'Walk', attack: 'Attack', hit: null, death: 'Death' },
  caster: { idle: 'Idle', move: 'Walking_A', run: 'Running_A', attack: 'Spellcast_Shoot', hit: 'Hit_A', death: 'Death_A' },
  bulwark: { idle: 'Idle', move: 'Walking_A', run: 'Running_A', attack: '2H_Melee_Attack_Chop', hit: 'Hit_A', death: 'Death_A' },
  boss: { idle: 'Idle', move: 'Walk', run: 'Run', attack: 'Punch', hit: 'HitReact', death: 'Death' },
}

const HEIGHT: Record<Exclude<EnemyKind, 'dummy'>, number> = {
  skitter: 0.78,
  caster: 2.2,
  bulwark: 1.95,
  boss: 4.7,
}

const FILES: Record<Exclude<EnemyKind, 'dummy'>, string> = {
  skitter: 'skitter.glb',
  caster: 'caster.glb',
  bulwark: 'bulwark.glb',
  boss: 'warden.glb',
}

const loaded = new Map<EnemyKind, Awaited<ReturnType<GLTFLoader['loadAsync']>>>()
let loading: Promise<void> | null = null

const loader = new GLTFLoader()
loader.setMeshoptDecoder(MeshoptDecoder)

export function preloadFigures() {
  if (!loading) {
    loading = (async () => {
      await MeshoptDecoder.ready
      const base = import.meta.env.BASE_URL
      await Promise.all(
        (Object.keys(FILES) as Exclude<EnemyKind, 'dummy'>[]).map(async (kind) => {
          loaded.set(kind, await loader.loadAsync(`${base}models/${FILES[kind]}`))
        }),
      )
    })()
  }
  return loading
}

export function paintDetail(materials: THREE.MeshStandardMaterial[], on: boolean) {
  for (const material of materials) {
    if (!material.userData.paintable) continue
    material.normalMap = on ? (material.userData.normal as THREE.Texture | null) : null
    material.needsUpdate = true
  }
}

function rim(material: THREE.MeshStandardMaterial) {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
      float rimDot = 1.0 - abs(dot(normalize(normal), normalize(vViewPosition)));
      outgoingLight += vec3(0.72, 0.28, 0.16) * pow(rimDot, 2.4) * 0.55;
      #include <opaque_fragment>
      `,
    )
  }
}

function glowMat(color: number, intensity: number): GlowMat {
  const material = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: intensity,
    roughness: 0.35,
    metalness: 0.1,
  }) as GlowMat
  material.userData = { baseI: intensity, base: new THREE.Color(color) }
  return material
}

function restyle(root: THREE.Object3D, kind: EnemyKind, simple: boolean, painted: THREE.MeshStandardMaterial[], shells: THREE.MeshStandardMaterial[]) {
  const tint = kind === 'caster' ? 0x4a2824 : kind === 'bulwark' ? 0x3a2822 : kind === 'boss' ? 0x5a382c : 0x1a1214
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.castShadow = !simple
    mesh.receiveShadow = true
    const source = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    const next = source.map((material) => {
      const standard = (material as THREE.MeshStandardMaterial).clone()
      standard.color.multiplyScalar(kind === 'skitter' ? 0.55 : 0.82)
      standard.color.lerp(new THREE.Color(tint), kind === 'skitter' ? 0.55 : 0.42)
      standard.roughness = THREE.MathUtils.clamp(standard.roughness, 0.35, 0.9)
      standard.metalness = kind === 'bulwark' || kind === 'boss' ? Math.max(standard.metalness, 0.28) : standard.metalness * 0.6
      if (/shield/i.test(mesh.name)) {
        standard.emissive.setHex(HEX.carmine)
        standard.emissiveIntensity = 0.08
        standard.userData.shield = true
      }
      standard.userData.baseEmissive = standard.emissive.clone()
      standard.userData.baseI = standard.emissiveIntensity
      standard.userData.paintable = true
      standard.userData.normal = standard.normalMap
      if (!simple) rim(standard)
      else standard.normalMap = null
      painted.push(standard)
      shells.push(standard)
      return standard
    })
    mesh.material = Array.isArray(mesh.material) ? next : next[0]
  })
}

function hideProps(root: THREE.Object3D, kind: EnemyKind) {
  root.traverse((obj) => {
    if (kind === 'caster' && /spellbook|wand/i.test(obj.name)) obj.visible = false
    if (kind === 'bulwark' && /axe|mug/i.test(obj.name)) obj.visible = false
  })
}

function fit(model: THREE.Object3D, height: number) {
  model.updateWorldMatrix(true, true)
  const box = new THREE.Box3().setFromObject(model)
  const size = box.getSize(new THREE.Vector3())
  const scale = height / Math.max(0.001, size.y)
  model.scale.multiplyScalar(scale)
  model.updateWorldMatrix(true, true)
  const grounded = new THREE.Box3().setFromObject(model)
  model.position.y -= grounded.min.y
}

function shards(color: number) {
  const group = new THREE.Group()
  group.visible = false
  const geo = new THREE.TetrahedronGeometry(0.16, 0)
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.45,
    metalness: 0.2,
    emissive: HEX.ember,
    emissiveIntensity: 0.4,
  })
  for (let i = 0; i < 7; i++) {
    const piece = new THREE.Mesh(geo, mat)
    const theta = (i / 7) * Math.PI * 2
    piece.userData.dir = new THREE.Vector3(Math.cos(theta) * 0.9, 0.4 + (i % 3) * 0.2, Math.sin(theta) * 0.9)
    piece.castShadow = true
    group.add(piece)
  }
  return group
}

function moltenPool(scale: number) {
  const moltenMat = new THREE.MeshBasicMaterial({
    color: 0xff5a32,
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
  })
  const molten = new THREE.Mesh(new THREE.CircleGeometry(0.7 * scale, 18), moltenMat)
  molten.rotation.x = -Math.PI / 2
  molten.position.y = 0.03
  return { molten, moltenMat }
}

function buildCreature(kind: Exclude<EnemyKind, 'dummy'>, simple: boolean): Figure {
  const source = loaded.get(kind)
  if (!source) throw new Error(`Missing model for ${kind}`)
  const clone = cloneSkeleton(source.scene) as THREE.Group
  hideProps(clone, kind)
  const painted: THREE.MeshStandardMaterial[] = []
  const shells: THREE.MeshStandardMaterial[] = []
  restyle(clone, kind, simple, painted, shells)
  const names = CLIPS[kind]
  const glow = glowMat(kind === 'boss' ? HEX.carmine : HEX.chartreuse, kind === 'boss' ? 0.45 : 0.8)
  const wrapper = new THREE.Group()
  wrapper.add(clone)
  fit(wrapper, HEIGHT[kind])
  wrapper.rotation.y = Math.PI
  const visual = new THREE.Group()
  visual.add(wrapper)
  let cracks: THREE.Object3D | null = null
  if (kind === 'boss') {
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), glow)
    core.position.set(0, 2.55, -0.55)
    visual.add(core)
    cracks = core
  }
  const shield = shells.find((material) => material.userData.shield) ?? null
  const mixer = new THREE.AnimationMixer(clone)
  const actions = new Map<string, THREE.AnimationAction>()
  for (const clip of source.animations) {
    const action = mixer.clipAction(clip)
    const loop = clip.name === names.idle || clip.name === names.move || clip.name === names.run
    action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1)
    action.clampWhenFinished = !loop
    actions.set(clip.name, action)
  }
  let current = ''
  const play = (name: 'idle' | 'move' | 'run' | 'attack' | 'hit' | 'death') => {
    const clipName = names[name]
    if (!clipName || current === clipName) return
    const next = actions.get(clipName)
    if (!next) return
    next.reset().fadeIn(0.12).play()
    const prev = actions.get(current)
    if (prev) prev.fadeOut(0.12)
    current = clipName
  }
  play('idle')
  const pool = moltenPool(kind === 'boss' ? 1.8 : kind === 'skitter' ? 0.85 : 1)
  return {
    visual,
    shards: shards(kind === 'caster' ? 0xcbbba6 : 0x3a241c),
    ...pool,
    limbs: [],
    glow,
    shells,
    robe: null,
    wear: shield,
    cracks,
    painted,
    mixer,
    play,
  }
}

function buildDummy(simple: boolean): Figure {
  const visual = new THREE.Group()
  const bone = new THREE.MeshStandardMaterial({ color: 0xcbbba6, roughness: 0.45, metalness: 0.2 })
  if (!simple) rim(bone)
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 1.45, 8), bone)
  post.position.y = 0.75
  post.castShadow = !simple
  const glow = glowMat(HEX.chartreuse, 0.6)
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.025, 6, 18), glow)
  ring.position.set(0, 1.2, -0.08)
  visual.add(post, ring)
  const pool = moltenPool(1)
  return {
    visual,
    shards: shards(0xcbbba6),
    ...pool,
    limbs: [],
    glow,
    shells: [bone],
    robe: null,
    wear: null,
    cracks: null,
    painted: [bone],
    mixer: null,
    play: () => {},
  }
}

export function buildFigure(kind: EnemyKind, simple: boolean): Figure {
  if (kind === 'dummy') return buildDummy(simple)
  return buildCreature(kind, simple)
}
