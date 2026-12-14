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
  skitter: { idle: 'Idle', move: 'Walk', run: 'Walk', attack: 'Attack', hit: 'Hit', death: 'Death' },
  caster: { idle: 'Idle', move: 'Walking_A', run: 'Running_A', attack: 'Spellcast_Shoot', hit: 'Hit_A', death: 'Death_A' },
  bulwark: { idle: 'Idle', move: 'Walking_A', run: 'Running_A', attack: '1H_Melee_Attack_Chop', hit: 'Hit_A', death: 'Death_A' },
  boss: { idle: 'Flying_Idle', move: 'Fast_Flying', run: 'Fast_Flying', attack: 'Headbutt', hit: 'HitReact', death: 'Death' },
}

const HEIGHT: Record<Exclude<EnemyKind, 'dummy'>, number> = {
  skitter: 0.78,
  caster: 2.86,
  bulwark: 2.75,
  boss: 4.4,
}

const FILES: Record<Exclude<EnemyKind, 'dummy'>, string> = {
  skitter: 'skitter.glb',
  caster: 'caster.glb',
  bulwark: 'bulwark.glb',
  boss: 'warden.glb',
}

const loaded = new Map<EnemyKind, Awaited<ReturnType<GLTFLoader['loadAsync']>>>()
let shieldGltf: Awaited<ReturnType<GLTFLoader['loadAsync']>> | null = null
let loading: Promise<void> | null = null

const loader = new GLTFLoader()
loader.setMeshoptDecoder(MeshoptDecoder)

export function preloadFigures() {
  if (!loading) {
    loading = (async () => {
      await MeshoptDecoder.ready
      const base = import.meta.env.BASE_URL
      const [shield, ...models] = await Promise.all([
        loader.loadAsync(`${base}models/shield.glb`),
        ...(Object.keys(FILES) as Exclude<EnemyKind, 'dummy'>[]).map((kind) => loader.loadAsync(`${base}models/${FILES[kind]}`)),
      ])
      shieldGltf = shield
      ;(Object.keys(FILES) as Exclude<EnemyKind, 'dummy'>[]).forEach((kind, index) => {
        loaded.set(kind, models[index])
      })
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

const kilnTime = { value: 0 }

export function tickKiln(time: number) {
  kilnTime.value = time
}

function kilnShade(material: THREE.MeshStandardMaterial, veins: boolean) {
  material.customProgramCacheKey = () => (veins ? 'kiln-vein' : 'kiln-rim')
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = kilnTime
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vKilnPos;')
      .replace(
        '#include <project_vertex>',
        'vKilnPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#include <project_vertex>',
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vKilnPos;
         uniform float uTime;
         vec3 kilnHash(vec3 p) {
           p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)));
           return fract(sin(p) * 43758.5453);
         }
         float kilnEdge(vec3 p) {
           vec3 base = floor(p);
           vec3 f = fract(p);
           float d1 = 8.0;
           float d2 = 8.0;
           for (int z = -1; z <= 1; z++) {
             for (int y = -1; y <= 1; y++) {
               for (int x = -1; x <= 1; x++) {
                 vec3 g = vec3(float(x), float(y), float(z));
                 vec3 o = kilnHash(base + g);
                 float d = dot(g + o - f, g + o - f);
                 if (d < d1) { d2 = d1; d1 = d; }
                 else if (d < d2) { d2 = d; }
               }
             }
           }
           return sqrt(d2) - sqrt(d1);
         }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         ${veins ? `         float edge = kilnEdge(vKilnPos * 1.15);
         float line = 1.0 - smoothstep(0.0, 0.055, edge);
         float seam = smoothstep(0.22, 0.0, abs(fract(vKilnPos.y * 0.85) - 0.5));
         float joint = smoothstep(0.1, 0.0, abs(fract(vKilnPos.y * 1.7 + 0.37) - 0.5));
         float crack = line * max(seam, joint * 0.8);
         float pulse = 0.58 + 0.42 * sin(uTime * 0.75);
         totalEmissiveRadiance += vec3(0.4, 0.05, 0.016) * crack * pulse;` : ''}`,
      )
      .replace(
        '#include <opaque_fragment>',
        `
        float rimDot = 1.0 - abs(dot(normalize(normal), normalize(vViewPosition)));
        outgoingLight += vec3(0.42, 0.07, 0.03) * pow(rimDot, 3.1) * 0.18;
        #include <opaque_fragment>
        `,
      )
  }
}

function skitterSheen(material: THREE.MeshStandardMaterial) {
  material.customProgramCacheKey = () => 'skitter-sheen'
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
      float rimDot = 1.0 - abs(dot(normalize(normal), normalize(vViewPosition)));
      outgoingLight += vec3(0.62, 0.28, 0.22) * pow(rimDot, 2.2) * 0.42;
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

function kilnColor(kind: EnemyKind, name: string) {
  const id = name.toLowerCase()
  if (/eye/.test(id)) return kind === 'skitter' ? HEX.chartreuse : HEX.carmine
  if (/skull|jaw|head|helmet|horn/.test(id)) return 0xd7cbb8
  if (/hat|cloak|cape/.test(id)) return 0x140e10
  if (/shield/.test(id)) return 0x8a7568
  if (kind === 'boss') return 0x1a1012
  if (kind === 'skitter') return 0x140e10
  return 0x221816
}

function restyle(root: THREE.Object3D, kind: EnemyKind, simple: boolean, painted: THREE.MeshStandardMaterial[], shells: THREE.MeshStandardMaterial[]) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.castShadow = !simple
    mesh.receiveShadow = true
    mesh.frustumCulled = false
    const eye = /eye/i.test(mesh.name)
    const source = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    const next = source.map((material) => {
      const standard = (material as THREE.MeshStandardMaterial).clone()
      const authored = kind === 'skitter'
      const core = /core|carmine/i.test(mesh.name)
      const seam = /ember/i.test(standard.name)
      const glyph = /glyph/i.test(standard.name)
      if (!authored) {
        standard.map = null
        standard.aoMap = null
        standard.normalMap = null
        standard.color.setHex(kilnColor(kind, mesh.name))
      } else if (eye) {
        standard.map = null
        standard.color.setHex(0x101806)
        standard.emissive.setHex(0x9fe028)
        standard.emissiveIntensity = 3.6
        standard.emissiveMap = null
        standard.roughness = 0.06
        standard.metalness = 0.2
      } else if (core) {
        standard.map = null
        standard.color.setHex(0x1a0606)
        standard.emissive.setHex(HEX.carmine)
        standard.emissiveIntensity = 2.2
        standard.roughness = 0.08
      } else if (seam) {
        standard.color.setHex(0x1a0806)
        standard.emissive.setHex(0xff4a1a)
        standard.emissiveIntensity = 2.1
        standard.userData.seam = true
      } else if (glyph) {
        standard.color.setHex(0x2a0808)
        standard.emissive.setHex(HEX.carmine)
        standard.emissiveIntensity = 0.55
      } else if (/bone/i.test(standard.name)) {
        standard.color.setHex(0x8c7a68)
        standard.roughness = 0.32
        standard.metalness = 0.35
      } else {
        standard.color.setHex(0xffffff)
        if (standard.roughnessMap) standard.roughness = 1
        if (standard.metalnessMap) standard.metalness = 1
        if (!standard.map) {
          standard.color.setHex(0x1c1210)
          standard.roughness = 0.2
          standard.metalness = 0.48
        }
        if (standard.normalMap) standard.normalScale = new THREE.Vector2(1.6, 1.6)
      }
      if (!authored) {
        standard.roughness = eye ? 0.28 : 0.86
        standard.metalness = /shield|helmet/.test(mesh.name.toLowerCase()) ? 0.55 : 0.18
      }
      if (!authored && eye) {
        standard.emissive.setHex(kilnColor(kind, mesh.name))
        standard.emissiveIntensity = 0.42
      } else if (!authored && /shield/i.test(mesh.name)) {
        standard.emissive.setHex(HEX.carmine)
        standard.emissiveIntensity = 0.05
        standard.userData.shield = true
      }
      standard.userData.baseEmissive = standard.emissive.clone()
      standard.userData.baseI = standard.emissiveIntensity
      standard.userData.paintable = true
      standard.userData.normal = standard.normalMap
      if (!simple && !eye && !authored) kilnShade(standard, !/shield/i.test(mesh.name))
      if (!simple && authored && !eye && !core && !seam) skitterSheen(standard)
      painted.push(standard)
      shells.push(standard)
      return standard
    })
    mesh.material = Array.isArray(mesh.material) ? next : next[0]
    if (kind === 'skitter' && mesh.geometry.getAttribute('normal') && mesh.geometry.getAttribute('uv') && !mesh.geometry.getAttribute('tangent')) {
      try {
        mesh.geometry.computeTangents()
      } catch {
        /* a non-indexed island can skip tangents; the normal map still binds */
      }
    }
  })
}

function hideProps(root: THREE.Object3D, kind: EnemyKind) {
  root.traverse((obj) => {
    if (kind === 'caster' && /spellbook|wand/i.test(obj.name)) obj.visible = false
    if (kind === 'bulwark' && /axe|mug/i.test(obj.name)) obj.visible = false
  })
}

function boundsOf(model: THREE.Object3D) {
  const box = new THREE.Box3()
  const point = new THREE.Vector3()
  let bones = 0
  model.updateWorldMatrix(true, true)
  model.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) {
      bones += 1
      box.expandByPoint(obj.getWorldPosition(point))
    }
  })
  if (bones > 2 && !box.isEmpty()) return box
  return new THREE.Box3().setFromObject(model)
}

function fit(model: THREE.Object3D, height: number) {
  const box = boundsOf(model)
  const size = box.getSize(new THREE.Vector3())
  const scale = height / Math.max(0.001, size.y)
  model.scale.multiplyScalar(scale)
  const grounded = boundsOf(model)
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
  if (kind === 'bulwark' && shieldGltf) {
    const shield = cloneSkeleton(shieldGltf.scene)
    shield.name = 'RoundShield'
    shield.traverse((obj) => {
      if (obj === shield) return
      obj.name = obj.name ? `shield-${obj.name}` : 'shield'
    })
    const arm = clone.getObjectByName('lowerarm.l')
    if (arm) {
      shield.scale.setScalar(0.48)
      shield.position.set(0, 0.2, 0.16)
      shield.rotation.set(0.2, 0.5, 1.05)
      arm.add(shield)
    } else clone.add(shield)
  }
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
    if (clip.name === 'Fast_Flying') action.timeScale = 0.55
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
  if (!simple) kilnShade(bone, true)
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
