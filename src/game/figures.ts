import * as THREE from 'three'
import type { EnemyKind } from './types'
import { HEX } from './util'

export interface GlowMat extends THREE.MeshStandardMaterial {
  userData: { baseI: number; base: THREE.Color }
}

export interface RobeAnim {
  attr: THREE.BufferAttribute
  base: Float32Array
}

export interface Figure {
  visual: THREE.Group
  shards: THREE.Group
  molten: THREE.Mesh
  moltenMat: THREE.MeshBasicMaterial
  limbs: THREE.Object3D[]
  glow: GlowMat
  shells: THREE.MeshStandardMaterial[]
  robe: RobeAnim | null
  wear: THREE.MeshStandardMaterial | null
  cracks: THREE.Object3D | null
  painted: THREE.MeshStandardMaterial[]
}

interface Maps {
  normal: THREE.CanvasTexture
  rough: THREE.CanvasTexture
  cracks: THREE.CanvasTexture
}

let maps: Maps | null = null

function canvasTex(size: number, draw: (ctx: CanvasRenderingContext2D, size: number) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  draw(ctx, size)
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.NoColorSpace
  return texture
}

function ensureMaps(): Maps {
  if (maps) return maps
  const normal = canvasTex(256, (ctx, size) => {
    ctx.fillStyle = 'rgb(128,128,255)'
    ctx.fillRect(0, 0, size, size)
    ctx.strokeStyle = 'rgb(90,150,255)'
    ctx.lineWidth = 2
    for (let i = 0; i < 18; i++) {
      ctx.beginPath()
      const x = (i * 47) % size
      ctx.moveTo(x, 0)
      ctx.lineTo(x + 30, size)
      ctx.stroke()
    }
    for (let i = 0; i < 40; i++) {
      ctx.strokeStyle = i % 2 === 0 ? 'rgb(160,110,255)' : 'rgb(100,170,255)'
      ctx.beginPath()
      ctx.arc((i * 53) % size, (i * 37) % size, 6 + (i % 5), 0, Math.PI * 1.4)
      ctx.stroke()
    }
  })
  const rough = canvasTex(256, (ctx, size) => {
    ctx.fillStyle = 'rgb(150,150,150)'
    ctx.fillRect(0, 0, size, size)
    for (let i = 0; i < 700; i++) {
      const v = 90 + ((i * 17) % 120)
      ctx.fillStyle = `rgb(${v},${v},${v})`
      ctx.fillRect((i * 13) % size, (i * 29) % size, 3, 3)
    }
  })
  const cracks = canvasTex(256, (ctx, size) => {
    ctx.clearRect(0, 0, size, size)
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(20, 30)
    ctx.lineTo(90, 110)
    ctx.lineTo(70, 200)
    ctx.moveTo(140, 16)
    ctx.lineTo(160, 140)
    ctx.lineTo(230, 220)
    ctx.moveTo(40, 180)
    ctx.lineTo(180, 150)
    ctx.stroke()
  })
  cracks.colorSpace = THREE.NoColorSpace
  maps = { normal, rough, cracks }
  return maps
}

export function paintDetail(materials: THREE.MeshStandardMaterial[], on: boolean) {
  const detail = ensureMaps()
  for (const material of materials) {
    if (!material.userData.paintable) continue
    material.normalMap = on ? detail.normal : null
    material.roughnessMap = on ? detail.rough : null
    material.needsUpdate = true
  }
}

function rim(material: THREE.MeshStandardMaterial) {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
      float rimDot = 1.0 - abs(dot(normalize(normal), normalize(vViewPosition)));
      outgoingLight += vec3(0.62, 0.24, 0.16) * pow(rimDot, 2.5) * 0.42;
      #include <opaque_fragment>
      `,
    )
  }
}

function clay(color: number, roughness: number, metalness: number, simple: boolean) {
  const material = new THREE.MeshStandardMaterial({ color, roughness, metalness })
  material.userData.paintable = true
  if (!simple) {
    const detail = ensureMaps()
    material.normalMap = detail.normal
    material.normalScale = new THREE.Vector2(0.45, 0.45)
    material.roughnessMap = detail.rough
    rim(material)
  }
  return material
}

function glowMat(color: number, intensity: number): GlowMat {
  const material = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: intensity,
    roughness: 0.32,
    metalness: 0.12,
  }) as GlowMat
  material.userData = { baseI: intensity, base: new THREE.Color(color) }
  return material
}

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) {
  const item = new THREE.Mesh(geo, mat)
  item.position.set(x, y, z)
  item.castShadow = true
  item.receiveShadow = true
  return item
}

function moltenPool() {
  const moltenMat = new THREE.MeshBasicMaterial({
    color: 0xff5a32,
    transparent: true,
    opacity: 0.7,
    depthWrite: false,
  })
  const molten = new THREE.Mesh(new THREE.CircleGeometry(0.72, 20), moltenMat)
  molten.rotation.x = -Math.PI / 2
  molten.position.y = 0.03
  return { molten, moltenMat }
}

function shardGroup(color: number) {
  const group = new THREE.Group()
  group.visible = false
  const geo = new THREE.TetrahedronGeometry(0.14, 0)
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.4,
    metalness: 0.25,
    emissive: HEX.ember,
    emissiveIntensity: 0.35,
  })
  for (let i = 0; i < 7; i++) {
    const piece = new THREE.Mesh(geo, mat)
    const theta = (i / 7) * Math.PI * 2
    piece.userData.dir = new THREE.Vector3(Math.cos(theta) * 0.8, 0.35 + (i % 3) * 0.25, Math.sin(theta) * 0.8)
    piece.castShadow = true
    group.add(piece)
  }
  return group
}

function leg(parent: THREE.Object3D, limbs: THREE.Object3D[], mat: THREE.Material, x: number, y: number, z: number, phase: number, splay: number, simple: boolean) {
  const hip = new THREE.Group()
  hip.position.set(x, y, z)
  hip.rotation.z = splay
  hip.rotation.x = 0.55
  hip.userData.gait = phase
  hip.userData.baseX = 0.72
  const segs = simple ? 5 : 7
  const femur = mesh(new THREE.CylinderGeometry(0.045, 0.03, 0.34, segs), mat, 0, -0.17, 0)
  const knee = new THREE.Group()
  knee.position.y = -0.34
  knee.userData.knee = true
  const tibia = mesh(new THREE.CylinderGeometry(0.03, 0.018, 0.32, segs), mat, 0, -0.16, 0)
  knee.add(tibia)
  hip.add(femur, knee)
  parent.add(hip)
  limbs.push(hip)
}

function buildSkitter(simple: boolean): Figure {
  const visual = new THREE.Group()
  const shell = clay(0x241816, 0.28, 0.62, simple)
  const plate = clay(0x4a342c, 0.72, 0.08, simple)
  const glow = glowMat(HEX.chartreuse, 0.85)
  const belly = glowMat(HEX.carmine, 0.55)
  const segs = simple ? 10 : 18
  const profile = [
    new THREE.Vector2(0.02, -0.42),
    new THREE.Vector2(0.16, -0.36),
    new THREE.Vector2(0.34, -0.12),
    new THREE.Vector2(0.4, 0.08),
    new THREE.Vector2(0.28, 0.22),
    new THREE.Vector2(0.08, 0.28),
  ]
  const bodyGeo = new THREE.LatheGeometry(profile, segs)
  bodyGeo.rotateX(Math.PI / 2)
  const body = mesh(bodyGeo, shell, 0, 0.36, 0.02)
  body.scale.set(1.45, 0.62, 1.15)
  const back = mesh(new THREE.SphereGeometry(0.22, segs, simple ? 8 : 12), plate, 0, 0.46, 0.12)
  back.scale.set(1.35, 0.42, 0.85)
  const abdomen = mesh(new THREE.SphereGeometry(0.2, segs, simple ? 8 : 10), belly, 0, 0.28, 0.28)
  abdomen.scale.set(0.85, 0.7, 1.15)
  const head = mesh(new THREE.SphereGeometry(0.16, simple ? 8 : 12, 8), shell, 0, 0.34, -0.36)
  head.scale.set(1.05, 0.8, 1.15)
  const eyeL = mesh(new THREE.SphereGeometry(0.055, 8, 8), glow, -0.09, 0.4, -0.48)
  const eyeR = mesh(new THREE.SphereGeometry(0.055, 8, 8), glow, 0.09, 0.4, -0.48)
  const jawMat = clay(0x1a1210, 0.4, 0.4, simple)
  const jawL = mesh(new THREE.ConeGeometry(0.05, 0.22, 5), jawMat, -0.1, 0.24, -0.5)
  jawL.rotation.x = Math.PI / 2
  jawL.rotation.z = 0.45
  const jawR = jawL.clone()
  jawR.position.x = 0.1
  jawR.rotation.z = -0.45
  visual.add(body, back, abdomen, head, eyeL, eyeR, jawL, jawR)
  const limbs: THREE.Object3D[] = []
  const spots: [number, number, number, number][] = [
    [-0.34, 0.34, -0.16, 0],
    [-0.4, 0.32, 0.05, 2.1],
    [-0.32, 0.3, 0.24, 4.2],
    [0.34, 0.34, -0.16, 1.1],
    [0.4, 0.32, 0.05, 3.2],
    [0.32, 0.3, 0.24, 5.2],
  ]
  spots.forEach(([x, y, z, phase]) => {
    leg(visual, limbs, jawMat, x, y, z, phase, x < 0 ? 1.05 : -1.05, simple)
  })
  const pool = moltenPool()
  return {
    visual,
    shards: shardGroup(0x3a241c),
    ...pool,
    limbs,
    glow,
    shells: [shell, plate, jawMat],
    robe: null,
    wear: null,
    cracks: null,
    painted: [shell, plate, jawMat],
  }
}

function buildCaster(simple: boolean): Figure {
  const visual = new THREE.Group()
  const cloth = clay(0x2a1816, 0.84, 0.04, simple)
  const bone = clay(0xe4d7c4, 0.45, 0.22, simple)
  const glow = glowMat(HEX.carmine, 0.7)
  const segs = simple ? 10 : 16
  const profile = [
    new THREE.Vector2(0.12, 1.95),
    new THREE.Vector2(0.2, 1.7),
    new THREE.Vector2(0.24, 1.35),
    new THREE.Vector2(0.3, 0.9),
    new THREE.Vector2(0.38, 0.45),
    new THREE.Vector2(0.46, 0.06),
  ]
  const robeGeo = new THREE.LatheGeometry(profile, segs)
  const fold = robeGeo.getAttribute('position') as THREE.BufferAttribute
  for (let i = 0; i < fold.count; i++) {
    const x = fold.getX(i)
    const y = fold.getY(i)
    const z = fold.getZ(i)
    const wave = 1 + Math.sin(Math.atan2(x, z) * 5 + y) * 0.16
    fold.setX(i, x * wave)
    fold.setZ(i, z * wave)
  }
  fold.needsUpdate = true
  robeGeo.computeVertexNormals()
  const robe = mesh(robeGeo, cloth, 0, 0, 0)
  let robeAnim: RobeAnim | null = null
  if (!simple) {
    robeAnim = { attr: fold, base: new Float32Array(fold.array) }
  }
  const hood = mesh(new THREE.SphereGeometry(0.32, segs, 10), cloth, 0, 1.98, 0.02)
  hood.scale.set(1.15, 0.85, 1.05)
  const cowl = mesh(new THREE.TorusGeometry(0.24, 0.05, 6, 14), cloth, 0, 1.78, -0.08)
  cowl.rotation.x = 1.15
  const mask = mesh(new THREE.SphereGeometry(0.15, 10, 8), bone, 0, 1.7, -0.2)
  mask.scale.set(1.05, 1.2, 0.5)
  const slitL = mesh(new THREE.BoxGeometry(0.1, 0.035, 0.04), glow, -0.06, 1.74, -0.38)
  const slitR = mesh(new THREE.BoxGeometry(0.1, 0.035, 0.04), glow, 0.06, 1.74, -0.38)
  const collar = mesh(new THREE.TorusGeometry(0.2, 0.03, 6, 14), bone, 0, 2.02, 0)
  collar.rotation.x = Math.PI / 2
  const handMat = clay(0xcbbba6, 0.5, 0.15, simple)
  const handGeo = new THREE.SphereGeometry(0.09, 8, 6)
  const handL = mesh(handGeo, handMat, -0.42, 1.22, -0.32)
  handL.scale.set(1.3, 0.7, 0.8)
  handL.userData.hand = 1
  const handR = mesh(handGeo, handMat, 0.42, 1.16, -0.28)
  handR.scale.set(1.3, 0.7, 0.8)
  handR.userData.hand = 2
  const orbit = new THREE.Group()
  orbit.position.y = 2.28
  orbit.userData.orbit = true
  const rune = mesh(new THREE.TorusGeometry(0.36, 0.02, 6, simple ? 12 : 24), bone, 0, 0, 0)
  rune.rotation.x = 1.05
  const orb = mesh(new THREE.SphereGeometry(0.09, 10, 8), glow, 0.34, 0, 0)
  orbit.add(rune, orb)
  const hem = mesh(new THREE.TorusGeometry(0.44, 0.02, 6, 16), bone, 0, 0.05, 0)
  hem.rotation.x = Math.PI / 2
  visual.add(robe, hood, cowl, mask, slitL, slitR, collar, handL, handR, orbit, hem)
  const pool = moltenPool()
  return {
    visual,
    shards: shardGroup(0xe7dcc8),
    ...pool,
    limbs: [],
    glow,
    shells: [cloth, bone, handMat],
    robe: robeAnim,
    wear: null,
    cracks: null,
    painted: [cloth, bone, handMat],
  }
}

function buildBulwark(simple: boolean): Figure {
  const visual = new THREE.Group()
  const brick = clay(0x5a3a30, 0.78, 0.08, simple)
  const iron = clay(0x8d7b70, 0.38, 0.72, simple)
  const dark = clay(0x2a211c, 0.55, 0.4, simple)
  const glow = glowMat(HEX.ember, 0.6)
  const torso = mesh(new THREE.CylinderGeometry(0.32, 0.42, 0.72, simple ? 6 : 10), brick, 0, 0.95, 0.05)
  const chest = mesh(new THREE.BoxGeometry(0.36, 0.28, 0.08), glow, 0, 1.05, -0.22)
  const head = mesh(new THREE.SphereGeometry(0.2, simple ? 8 : 12, 8), iron, 0, 1.5, 0.02)
  const eyeL = mesh(new THREE.SphereGeometry(0.04, 8, 6), glow, -0.08, 1.54, -0.16)
  const eyeR = mesh(new THREE.SphereGeometry(0.04, 8, 6), glow, 0.08, 1.54, -0.16)
  const pauldron = new THREE.SphereGeometry(0.16, 8, 6)
  const padL = mesh(pauldron, iron, -0.38, 1.22, 0.02)
  padL.scale.set(1.2, 0.55, 0.8)
  const padR = padL.clone()
  padR.position.x = 0.38
  const shape = new THREE.Shape()
  shape.moveTo(0, -0.02)
  shape.lineTo(-0.36, 0.08)
  shape.lineTo(-0.46, 0.48)
  shape.lineTo(-0.22, 0.82)
  shape.lineTo(0.22, 0.82)
  shape.lineTo(0.46, 0.48)
  shape.lineTo(0.36, 0.08)
  const shieldGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.08,
    bevelEnabled: !simple,
    bevelThickness: 0.018,
    bevelSize: 0.016,
    bevelSegments: 1,
    curveSegments: 1,
  })
  shieldGeo.translate(0, 0.15, 0)
  shieldGeo.rotateY(Math.PI)
  const shield = mesh(shieldGeo, iron, 0, 0.28, -0.46)
  const boss = mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.06, simple ? 6 : 12), glow, 0, 0.78, -0.58)
  boss.rotation.x = Math.PI / 2
  const detail = ensureMaps()
  const wear = new THREE.MeshStandardMaterial({
    color: 0x000000,
    emissive: HEX.carmine,
    emissiveIntensity: 0.2,
    roughness: 0.45,
    metalness: 0.2,
    transparent: true,
    opacity: 0,
    alphaMap: detail.cracks,
    depthWrite: false,
  })
  const scar = mesh(shieldGeo, wear, 0, 0.28, -0.44)
  const rivetGeo = new THREE.SphereGeometry(0.04, 5, 4)
  const rivets = new THREE.InstancedMesh(rivetGeo, iron, simple ? 4 : 8)
  rivets.castShadow = true
  const matrix = new THREE.Matrix4()
  const spots = simple
    ? [[-0.22, 0.95, -0.52], [0.22, 0.95, -0.52], [-0.28, 0.55, -0.54], [0.28, 0.55, -0.54]]
    : [[-0.22, 0.98, -0.54], [0.22, 0.98, -0.54], [-0.3, 0.62, -0.56], [0.3, 0.62, -0.56], [-0.16, 0.4, -0.52], [0.16, 0.4, -0.52], [0, 1.05, -0.54], [0, 0.48, -0.54]]
  spots.forEach((spot, index) => {
    matrix.makeTranslation(spot[0], spot[1], spot[2])
    rivets.setMatrixAt(index, matrix)
  })
  rivets.count = spots.length
  visual.add(torso, chest, head, eyeL, eyeR, padL, padR, shield, boss, scar, rivets)
  const limbs: THREE.Object3D[] = []
  const thigh = new THREE.CylinderGeometry(0.1, 0.08, 0.36, simple ? 5 : 7)
  for (const side of [-1, 1]) {
    const hip = new THREE.Group()
    hip.position.set(side * 0.2, 0.58, 0.08)
    hip.userData.gait = side < 0 ? 0 : Math.PI
    hip.userData.baseX = 0.15
    const upper = mesh(thigh, dark, 0, -0.18, 0)
    const foot = mesh(new THREE.BoxGeometry(0.16, 0.08, 0.22), iron, 0, -0.4, -0.04)
    hip.add(upper, foot)
    visual.add(hip)
    limbs.push(hip)
  }
  const pool = moltenPool()
  return {
    visual,
    shards: shardGroup(0x8a7568),
    ...pool,
    limbs,
    glow,
    shells: [brick, iron, dark],
    robe: null,
    wear,
    cracks: null,
    painted: [brick, iron, dark],
  }
}

function buildBoss(simple: boolean): Figure {
  const visual = new THREE.Group()
  const armor = clay(0xd7cbb8, 0.42, 0.48, simple)
  const dark = clay(0x3a302c, 0.62, 0.28, simple)
  const iron = clay(0x6a5348, 0.5, 0.55, simple)
  const glow = glowMat(HEX.carmine, 0.5)
  const heart = glowMat(0xffc27a, 0.7)
  const segs = simple ? 8 : 14
  const profile = [
    new THREE.Vector2(0.42, 1.05),
    new THREE.Vector2(0.85, 1.4),
    new THREE.Vector2(1.05, 1.95),
    new THREE.Vector2(0.78, 2.5),
    new THREE.Vector2(0.42, 2.85),
  ]
  const torso = mesh(new THREE.LatheGeometry(profile, segs), armor, 0, 0, 0)
  torso.scale.x = 1.12
  const core = mesh(new THREE.SphereGeometry(0.38, segs, 12), glow, 0, 2.05, -0.85)
  const pupil = mesh(new THREE.SphereGeometry(0.14, 10, 8), heart, 0, 2.55, -1.05)
  const helm = mesh(new THREE.BoxGeometry(0.55, 0.38, 0.42), iron, 0, 3.05, -0.08)
  const jaw = mesh(new THREE.BoxGeometry(0.72, 0.16, 0.3), armor, 0, 2.72, -0.42)
  const brow = mesh(new THREE.BoxGeometry(0.78, 0.12, 0.28), iron, 0, 3.22, -0.22)
  const crown = mesh(new THREE.TorusGeometry(0.42, 0.045, 6, simple ? 10 : 18), iron, 0, 3.35, 0)
  crown.rotation.x = Math.PI / 2
  const dais = mesh(new THREE.CylinderGeometry(1.15, 1.45, 0.28, simple ? 6 : 10), dark, 0, 0.16, 0)
  const base = mesh(new THREE.CylinderGeometry(0.7, 0.95, 0.7, simple ? 6 : 8), iron, 0, 0.62, 0)
  const orbit = new THREE.Group()
  orbit.position.y = 2.2
  orbit.userData.orbit = true
  const plates = simple ? 3 : 5
  for (let i = 0; i < plates; i++) {
    const plate = mesh(new THREE.BoxGeometry(0.46, 0.7, 0.07), armor, 0, 0, 0)
    const angle = (i / plates) * Math.PI * 2
    plate.position.set(Math.sin(angle) * 1.28, Math.sin(i) * 0.22, Math.cos(angle) * 1.28)
    plate.lookAt(0, plate.position.y, 0)
    orbit.add(plate)
  }
  const cracks = new THREE.Group()
  cracks.visible = false
  for (const y of [1.55, 2.05, 2.5]) {
    const seam = mesh(new THREE.BoxGeometry(1.15, 0.06, 0.06), glow, 0, y, -0.95)
    cracks.add(seam)
  }
  const limbs: THREE.Object3D[] = []
  for (const side of [-1, 1]) {
    const arm = new THREE.Group()
    arm.position.set(side * 1.05, 2.45, 0)
    arm.userData.arm = side
    const upper = mesh(new THREE.CylinderGeometry(0.1, 0.14, 0.7, 6), armor, 0, -0.35, 0)
    const fist = mesh(new THREE.SphereGeometry(0.14, 8, 6), iron, 0, -0.78, -0.05)
    arm.add(upper, fist)
    visual.add(arm)
    limbs.push(arm)
  }
  if (!simple) {
    for (let i = 0; i < 5; i++) {
      const mote = mesh(new THREE.SphereGeometry(0.05, 6, 5), heart, Math.sin(i) * 0.25, 2.3, -0.9)
      mote.userData.mote = i * 0.2
      mote.userData.baseY = 1.8
      mote.userData.baseX = mote.position.x
      visual.add(mote)
    }
  }
  visual.add(torso, core, pupil, helm, jaw, brow, crown, dais, base, orbit, cracks)
  const pool = moltenPool()
  pool.molten.scale.setScalar(1.6)
  return {
    visual,
    shards: shardGroup(0xd7cbb8),
    ...pool,
    limbs,
    glow,
    shells: [armor, dark, iron],
    robe: null,
    wear: null,
    cracks,
    painted: [armor, dark, iron],
  }
}

function buildDummy(simple: boolean): Figure {
  const visual = new THREE.Group()
  const bone = clay(0xe7dcc8, 0.4, 0.2, simple)
  const glow = glowMat(HEX.chartreuse, 0.6)
  const post = mesh(new THREE.CylinderGeometry(0.1, 0.14, 1.45, 8), bone, 0, 0.75, 0)
  const ring = mesh(new THREE.TorusGeometry(0.36, 0.025, 6, 18), glow, 0, 1.2, -0.08)
  visual.add(post, ring)
  const pool = moltenPool()
  return {
    visual,
    shards: shardGroup(0xe7dcc8),
    ...pool,
    limbs: [],
    glow,
    shells: [bone],
    robe: null,
    wear: null,
    cracks: null,
    painted: [bone],
  }
}

export function buildFigure(kind: EnemyKind, simple: boolean): Figure {
  if (kind === 'skitter') return buildSkitter(simple)
  if (kind === 'caster') return buildCaster(simple)
  if (kind === 'bulwark') return buildBulwark(simple)
  if (kind === 'boss') return buildBoss(simple)
  return buildDummy(simple)
}
