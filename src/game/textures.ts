import * as THREE from 'three'

function canvasTexture(width: number, height: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  draw(ctx, width, height)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.anisotropy = 8
  return texture
}

function shade(n: number) {
  return Math.max(0, Math.min(255, n))
}

let brickTex: THREE.CanvasTexture | null = null
let metalTex: THREE.CanvasTexture | null = null
let grateTex: THREE.CanvasTexture | null = null
let floorTex: THREE.CanvasTexture | null = null
let skyTex: THREE.CanvasTexture | null = null

export function brickTexture() {
  if (brickTex) return brickTex
  brickTex = canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#241814'
    ctx.fillRect(0, 0, w, h)
    const bw = 72
    const bh = 30
    const gap = 5
    const rows = Math.ceil(h / (bh + gap)) + 1
    const cols = Math.ceil(w / (bw + gap)) + 2
    for (let row = 0; row < rows; row++) {
      const offset = row % 2 === 0 ? 0 : (bw + gap) / 2
      for (let col = -1; col < cols; col++) {
        const x = col * (bw + gap) - offset
        const y = row * (bh + gap)
        const tone = 78 + ((row * 13 + col * 7) % 36)
        ctx.fillStyle = `rgb(${shade(tone + 28)},${shade(tone - 4)},${shade(tone - 16)})`
        ctx.fillRect(x, y, bw, bh)
        ctx.fillStyle = 'rgba(255,220,190,0.05)'
        ctx.fillRect(x, y, bw, 3)
        ctx.fillStyle = 'rgba(0,0,0,0.18)'
        ctx.fillRect(x, y + bh - 3, bw, 3)
        if ((row + col) % 7 === 0) {
          ctx.strokeStyle = 'rgba(20,8,6,0.55)'
          ctx.lineWidth = 1
          ctx.beginPath()
          ctx.moveTo(x + 10, y + 8)
          ctx.lineTo(x + bw - 14, y + bh - 6)
          ctx.stroke()
        }
      }
    }
  })
  return brickTex
}

export function clayTexture() {
  if (floorTex) return floorTex
  floorTex = canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#2c1c18'
    ctx.fillRect(0, 0, w, h)
    const tw = 96
    const th = 96
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const x = col * tw
        const y = row * th
        const tone = 62 + ((row * 5 + col * 11) % 28)
        ctx.fillStyle = `rgb(${shade(tone + 22)},${shade(tone)},${shade(tone - 10)})`
        ctx.fillRect(x + 3, y + 3, tw - 6, th - 6)
        ctx.strokeStyle = 'rgba(18,8,6,0.85)'
        ctx.lineWidth = 3
        ctx.strokeRect(x + 1.5, y + 1.5, tw - 3, th - 3)
        ctx.strokeStyle = 'rgba(40,16,12,0.7)'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(x + 18, y + 22)
        ctx.lineTo(x + 46, y + 58)
        ctx.lineTo(x + 70, y + 40)
        ctx.stroke()
        if ((row + col) % 5 === 0) {
          ctx.strokeStyle = 'rgba(226,70,42,0.55)'
          ctx.lineWidth = 2
          ctx.beginPath()
          ctx.moveTo(x + tw - 4, y + 8)
          ctx.lineTo(x + tw - 4, y + th - 8)
          ctx.stroke()
        }
      }
    }
    for (let i = 0; i < 1800; i++) {
      const v = 30 + Math.random() * 40
      ctx.fillStyle = `rgba(${v},${v * 0.7},${v * 0.5},0.15)`
      ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2)
    }
  })
  return floorTex
}

export function metalTexture() {
  if (metalTex) return metalTex
  metalTex = canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#9a9086'
    ctx.fillRect(0, 0, w, h)
    for (let y = 0; y < h; y += 2) {
      const v = 150 + (y % 12)
      ctx.fillStyle = `rgba(${v},${v - 8},${v - 14},0.28)`
      ctx.fillRect(0, y, w, 1)
    }
    for (let i = 0; i < 40; i++) {
      const x = (i % 8) * 32 + 10
      const y = Math.floor(i / 8) * 40 + 14
      ctx.fillStyle = '#d4cdc4'
      ctx.beginPath()
      ctx.arc(x, y, 3.2, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#2a2420'
      ctx.beginPath()
      ctx.arc(x, y, 1.3, 0, Math.PI * 2)
      ctx.fill()
    }
  })
  return metalTex
}

export function grateTexture() {
  if (grateTex) return grateTex
  grateTex = canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#2a2422'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = '#6a5e54'
    ctx.lineWidth = 3
    for (let i = 8; i < w; i += 18) {
      ctx.beginPath()
      ctx.moveTo(i, 0)
      ctx.lineTo(i, h)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(0, i)
      ctx.lineTo(w, i)
      ctx.stroke()
    }
    ctx.strokeStyle = '#14100e'
    ctx.lineWidth = 8
    for (let i = 16; i < w; i += 18) {
      ctx.beginPath()
      ctx.moveTo(i, 0)
      ctx.lineTo(i, h)
      ctx.stroke()
    }
  })
  return grateTex
}

export function skyTexture() {
  if (skyTex) return skyTex
  skyTex = canvasTexture(1024, 512, (ctx, w, h) => {
    const sky = ctx.createLinearGradient(0, 0, 0, h)
    sky.addColorStop(0, '#10080c')
    sky.addColorStop(0.42, '#1a1014')
    sky.addColorStop(0.68, '#3a221c')
    sky.addColorStop(0.82, '#8a4030')
    sky.addColorStop(1, '#241410')
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, w, h)
    for (let i = 0; i < 36; i++) {
      const x = Math.random() * w
      const y = h * (0.55 + Math.random() * 0.28)
      const grd = ctx.createRadialGradient(x, y, 4, x, y, 70 + Math.random() * 90)
      grd.addColorStop(0, 'rgba(255,120,70,0.28)')
      grd.addColorStop(1, 'rgba(255,80,40,0)')
      ctx.fillStyle = grd
      ctx.beginPath()
      ctx.ellipse(x, y, 90 + Math.random() * 80, 22 + Math.random() * 16, 0, 0, Math.PI * 2)
      ctx.fill()
    }
    for (let i = 0; i < 80; i++) {
      ctx.fillStyle = `rgba(255,210,170,${0.15 + Math.random() * 0.35})`
      ctx.fillRect(Math.random() * w, Math.random() * h * 0.55, 1.5, 1.5)
    }
  })
  skyTex.wrapS = THREE.ClampToEdgeWrapping
  skyTex.wrapT = THREE.ClampToEdgeWrapping
  return skyTex
}

export function brickMaterial() {
  const map = brickTexture()
  map.repeat.set(2.4, 1.6)
  return new THREE.MeshStandardMaterial({ map, color: 0xffffff, roughness: 0.86, metalness: 0.05 })
}

export function floorMaterial(rx: number, rz: number) {
  const map = clayTexture().clone()
  map.repeat.set(rx, rz)
  map.needsUpdate = true
  return new THREE.MeshStandardMaterial({ map, color: 0xffffff, roughness: 0.92, metalness: 0.02 })
}

export function metalMaterial() {
  const map = metalTexture()
  map.repeat.set(1.5, 1.5)
  return new THREE.MeshStandardMaterial({ map, color: 0xc8beb4, roughness: 0.42, metalness: 0.72 })
}

export function darkMetalMaterial() {
  const map = metalTexture()
  return new THREE.MeshStandardMaterial({ map, color: 0xb3a498, roughness: 0.48, metalness: 0.55 })
}

export function grateMaterial() {
  const map = grateTexture()
  map.repeat.set(1.2, 1.2)
  return new THREE.MeshStandardMaterial({ map, color: 0xffffff, roughness: 0.48, metalness: 0.55 })
}

export function skyMaterial() {
  return new THREE.MeshBasicMaterial({ map: skyTexture(), side: THREE.BackSide, fog: false, depthWrite: false })
}
