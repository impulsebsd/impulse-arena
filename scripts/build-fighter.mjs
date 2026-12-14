import { writeFileSync, mkdirSync } from 'node:fs'

if (typeof FileReader === 'undefined') {
  globalThis.FileReader = class FileReader {
    constructor() {
      this.onloadend = null
      this.result = null
    }
    readAsArrayBuffer(blob) {
      blob.arrayBuffer().then((buffer) => {
        this.result = buffer
        this.onloadend?.()
      })
    }
  }
}
import { dirname } from 'node:path'
import * as THREE from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

const charcoal = new THREE.MeshStandardMaterial({
  color: 0x4e453f,
  roughness: 0.58,
  metalness: 0.28,
  name: 'Charcoal',
})
const boneMat = new THREE.MeshStandardMaterial({
  color: 0xf0e6d4,
  roughness: 0.42,
  metalness: 0.2,
  name: 'Bone',
})
const carmine = new THREE.MeshStandardMaterial({
  color: 0xe23b32,
  roughness: 0.4,
  metalness: 0.14,
  emissive: 0x4a100e,
  emissiveIntensity: 0.35,
  name: 'Carmine',
})
const lampMat = new THREE.MeshStandardMaterial({
  color: 0xd6f25c,
  roughness: 0.32,
  metalness: 0.08,
  emissive: 0xd6f25c,
  emissiveIntensity: 0.95,
  name: 'Lamp',
})

const bones = []
const hips = new THREE.Bone()
hips.name = 'Hips'
hips.position.set(0, 0.96, 0)
bones.push(hips)

function joint(name, parent, x, y, z) {
  const bone = new THREE.Bone()
  bone.name = name
  bone.position.set(x, y, z)
  parent.add(bone)
  bones.push(bone)
  return bone
}

const spine = joint('Spine', hips, 0, 0.16, 0)
const chest = joint('Chest', spine, 0, 0.22, 0)
const head = joint('Head', chest, 0, 0.24, 0)
const armL = joint('ArmL', chest, -0.28, 0.12, 0)
const foreL = joint('ForeL', armL, 0, -0.3, 0)
const armR = joint('ArmR', chest, 0.32, 0.12, 0)
const foreR = joint('ForeR', armR, 0, -0.3, 0)
const legL = joint('LegL', hips, -0.12, -0.06, 0)
const shinL = joint('ShinL', legL, 0, -0.42, 0)
const legR = joint('LegR', hips, 0.12, -0.06, 0)
const shinR = joint('ShinR', legR, 0, -0.42, 0)

const armature = new THREE.Group()
armature.name = 'Armature'
armature.add(hips)

const group = new THREE.Group()
group.name = 'KilnRunner'
group.add(armature)
group.updateMatrixWorld(true)

const skeleton = new THREE.Skeleton(bones)

function part(owner, w, h, d, x, y, z, material, name) {
  const geo = new THREE.BoxGeometry(w, h, d)
  geo.translate(x, y, z)
  const index = bones.indexOf(owner)
  const count = geo.attributes.position.count
  const skinIndex = new Uint16Array(count * 4)
  const skinWeight = new Float32Array(count * 4)
  for (let i = 0; i < count; i++) {
    skinIndex[i * 4] = index
    skinWeight[i * 4] = 1
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4))
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4))
  const mesh = new THREE.SkinnedMesh(geo, material)
  mesh.name = name
  mesh.castShadow = true
  mesh.frustumCulled = true
  group.add(mesh)
  mesh.bind(skeleton, mesh.matrixWorld)
  return mesh
}

part(hips, 0.42, 0.24, 0.32, 0, 0.96, 0, charcoal, 'Pelvis')
part(hips, 0.56, 0.2, 0.36, 0, 0.82, 0, charcoal, 'Tasset')
part(hips, 0.58, 0.06, 0.12, 0, 0.9, -0.14, boneMat, 'Waist')
part(spine, 0.28, 0.22, 0.24, 0, 1.16, 0, charcoal, 'Spine')
part(chest, 0.62, 0.38, 0.4, 0, 1.4, -0.02, charcoal, 'Chest')
part(chest, 0.4, 0.06, 0.08, 0, 1.56, -0.2, boneMat, 'Collar')
part(chest, 0.16, 0.22, 0.08, 0, 1.36, -0.24, lampMat, 'Lamp')
part(head, 0.34, 0.34, 0.36, 0, 1.72, -0.02, charcoal, 'Helm')
part(head, 0.26, 0.07, 0.06, 0, 1.68, -0.2, carmine, 'Visor')
part(head, 0.08, 0.2, 0.22, 0, 1.96, 0.02, boneMat, 'Crest')
part(chest, 0.22, 0.16, 0.32, -0.4, 1.52, 0, charcoal, 'PaulL')
part(chest, 0.26, 0.24, 0.36, 0.46, 1.56, 0, boneMat, 'PaulR')
part(armL, 0.16, 0.3, 0.16, -0.28, 1.28, 0, charcoal, 'ArmL')
part(foreL, 0.14, 0.28, 0.14, -0.28, 0.98, 0, charcoal, 'ForeL')
part(armR, 0.16, 0.3, 0.16, 0.32, 1.28, 0, charcoal, 'ArmR')
part(foreR, 0.14, 0.28, 0.14, 0.32, 0.98, 0, charcoal, 'ForeR')
part(foreR, 0.18, 0.08, 0.12, 0.32, 0.96, -0.08, boneMat, 'Bracer')
part(legL, 0.2, 0.4, 0.22, -0.14, 0.66, 0, charcoal, 'ThighL')
part(shinL, 0.16, 0.36, 0.18, -0.14, 0.28, 0, charcoal, 'ShinL')
part(legR, 0.2, 0.4, 0.22, 0.14, 0.66, 0, charcoal, 'ThighR')
part(shinR, 0.16, 0.36, 0.18, 0.14, 0.28, 0, charcoal, 'ShinR')
part(shinL, 0.18, 0.12, 0.28, -0.14, 0.08, -0.04, boneMat, 'BootL')
part(shinR, 0.18, 0.12, 0.28, 0.14, 0.08, -0.04, boneMat, 'BootR')
part(hips, 0.08, 0.42, 0.06, -0.24, 0.7, -0.16, carmine, 'Sash')

const qx = (angle) => {
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), angle)
  return [q.x, q.y, q.z, q.w]
}
const qy = (angle) => {
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), angle)
  return [q.x, q.y, q.z, q.w]
}

function quatTrack(name, times, angles, axis = 'x') {
  const values = []
  for (const angle of angles) values.push(...(axis === 'y' ? qy(angle) : qx(angle)))
  return new THREE.QuaternionKeyframeTrack(`${name}.quaternion`, times, values)
}

const idleTimes = [0, 1, 2]
const idle = new THREE.AnimationClip('Idle', 2, [
  quatTrack('Chest', idleTimes, [0.04, -0.04, 0.04], 'y'),
  quatTrack('Spine', idleTimes, [0.03, 0.06, 0.03]),
  quatTrack('ArmL', idleTimes, [0.08, 0.16, 0.08]),
  quatTrack('ArmR', idleTimes, [0.12, 0.05, 0.12]),
])

const runTimes = [0, 0.14, 0.28, 0.42, 0.56]
const run = new THREE.AnimationClip('Run', 0.56, [
  quatTrack('LegL', runTimes, [0.75, 0.05, -0.65, 0.05, 0.75]),
  quatTrack('LegR', runTimes, [-0.65, 0.05, 0.75, 0.05, -0.65]),
  quatTrack('ShinL', runTimes, [0.15, 0.35, 0.9, 0.35, 0.15]),
  quatTrack('ShinR', runTimes, [0.9, 0.35, 0.15, 0.35, 0.9]),
  quatTrack('ArmL', runTimes, [-0.55, 0, 0.7, 0, -0.55]),
  quatTrack('ArmR', runTimes, [0.7, 0, -0.55, 0, 0.7]),
  quatTrack('ForeL', runTimes, [0.2, 0.45, 0.2, 0.45, 0.2]),
  quatTrack('ForeR', runTimes, [0.2, 0.45, 0.2, 0.45, 0.2]),
  quatTrack('Hips', runTimes, [0.04, 0, -0.04, 0, 0.04], 'y'),
])

const shootTimes = [0, 0.08, 0.22]
const shoot = new THREE.AnimationClip('Shoot', 0.22, [
  quatTrack('ArmL', shootTimes, [0.15, 1.05, 1.25]),
  quatTrack('ArmR', shootTimes, [0.15, 1.15, 1.35]),
  quatTrack('ForeL', shootTimes, [0.2, 0.35, 0.2]),
  quatTrack('ForeR', shootTimes, [0.2, 0.3, 0.15]),
  quatTrack('Chest', shootTimes, [0, 0.05, 0.08]),
])

const deathTimes = [0, 0.2, 0.45, 0.7]
const death = new THREE.AnimationClip('Death', 0.7, [
  quatTrack('Hips', deathTimes, [0, 0.25, 0.45, 0.55]),
  quatTrack('Spine', deathTimes, [0, 0.2, 0.35, 0.4]),
  quatTrack('Chest', deathTimes, [0, 0.1, 0.15, 0.1]),
  quatTrack('ArmL', deathTimes, [0.1, 0.2, 0.15, 0.05]),
  quatTrack('ArmR', deathTimes, [0.1, -0.1, 0.2, 0.1]),
  new THREE.VectorKeyframeTrack('Hips.position', deathTimes, [0, 0.96, 0, 0, 0.82, 0, 0, 0.62, 0, 0, 0.5, 0]),
])

const exporter = new GLTFExporter()
const glb = await exporter.parseAsync(group, { binary: true, animations: [idle, run, shoot, death] })
const out = new URL('../public/models/fighter.glb', import.meta.url)
mkdirSync(dirname(out.pathname), { recursive: true })
writeFileSync(out, Buffer.from(glb))

const loader = new GLTFLoader()
const check = await loader.parseAsync(glb, '')
const names = check.animations.map((clip) => clip.name).sort()
if (names.join(',') !== 'Death,Idle,Run,Shoot') {
  throw new Error(`Unexpected clips: ${names.join(',')}`)
}
let skinned = 0
check.scene.traverse((obj) => {
  if (obj.isSkinnedMesh) skinned += 1
})
if (skinned < 8) throw new Error(`Expected a rigged body, found ${skinned} skinned meshes`)
console.log(`fighter.glb ${glb.byteLength} bytes, ${skinned} parts, ${names.join(' ')}`)
