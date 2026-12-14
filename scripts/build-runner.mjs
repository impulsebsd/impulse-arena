import { readFileSync, writeFileSync } from 'node:fs'
import * as THREE from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

globalThis.self = globalThis
globalThis.ImageData = class ImageData {
  constructor(data, width, height) {
    this.data = data
    this.width = width
    this.height = height
  }
}
globalThis.document = {
  createElement() {
    const canvas = {
      width: 0,
      height: 0,
      getContext() {
        return {
          translate() {},
          scale() {},
          drawImage() {},
          putImageData() {},
        }
      },
      toBlob(callback) {
        const png = readFileSync('/tmp/kaykit/knight-kiln.png')
        callback(new Blob([png], { type: 'image/png' }))
      },
    }
    return canvas
  },
}
globalThis.FileReader = class FileReader {
  constructor() {
    this.onloadend = null
    this.result = null
  }
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then((buffer) => {
      this.result = buffer
      queueMicrotask(() => this.onloadend?.())
    })
  }
}

const source = readFileSync('/tmp/kaykit/Knight.glb')
const gltf = await new GLTFLoader().parseAsync(source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength), '/tmp/kaykit/')

for (const name of ['1H_Sword_Offhand', 'Badge_Shield', 'Rectangle_Shield', 'Round_Shield', 'Spike_Shield', '2H_Sword']) {
  const node = gltf.scene.getObjectByName(name)
  node?.parent?.remove(node)
}

const raw = readFileSync('/tmp/kaykit/knight.rgba.bin')
const texture = new THREE.DataTexture(new Uint8Array(raw), 1024, 1024, THREE.RGBAFormat)
texture.colorSpace = THREE.SRGBColorSpace
texture.flipY = false
texture.needsUpdate = true
gltf.scene.traverse((obj) => {
  const mesh = obj
  if (!mesh.isMesh) return
  const sourceMat = mesh.material
  const material = sourceMat.clone()
  material.map = texture
  material.color.set(0xffffff)
  material.roughness = 0.62
  material.metalness = 0.18
  mesh.material = material
})

gltf.scene.updateMatrixWorld(true)
const bounds = new THREE.Box3().setFromObject(gltf.scene)
const height = bounds.max.y - bounds.min.y
const scale = 1.78 / height
gltf.scene.scale.setScalar(scale)
gltf.scene.position.y = -bounds.min.y * scale
gltf.scene.name = 'KilnKnight'

const names = {
  Idle: 'Idle',
  Running_A: 'Run',
  Running_Strafe_Left: 'StrafeLeft',
  Running_Strafe_Right: 'StrafeRight',
  '1H_Ranged_Shoot': 'Shoot',
  Death_A: 'Death',
}
const clips = gltf.animations
  .filter((clip) => names[clip.name])
  .map((clip) => {
    const copy = clip.clone()
    copy.name = names[clip.name]
    return copy
  })

const exporter = new GLTFExporter()
const glb = await exporter.parseAsync(gltf.scene, { binary: true, animations: clips })
writeFileSync(new URL('../public/models/fighter.glb', import.meta.url), Buffer.from(glb))
console.log(`fighter.glb ${glb.byteLength} bytes, clips ${clips.map((clip) => clip.name).join(' ')}`)
