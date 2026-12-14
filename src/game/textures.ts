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
    const tw = 128
    const th = 128
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 5; col++) {
        const x = col * tw
        const y = row * th
        const tone = 92 + ((row * 17 + col * 9) % 22)
        ctx.fillStyle = `rgb(${shade(tone + 18)},${shade(tone - 6)},${shade(tone - 18)})`
        ctx.fillRect(x, y, tw, th)
        ctx.fillStyle = 'rgba(20,10,8,0.45)'
        ctx.fillRect(x, y, tw, 1)
        ctx.fillRect(x, y, 1, th)
        if ((row * 3 + col) % 4 === 0) {
          ctx.fillStyle = 'rgba(18,10,8,0.28)'
          ctx.beginPath()
          ctx.ellipse(x + 40 + (col % 3) * 12, y + 50, 18, 8, 0.4, 0, Math.PI * 2)
          ctx.fill()
        }
        if ((row + col) % 6 === 0) {
          ctx.strokeStyle = 'rgba(90,28,18,0.35)'
          ctx.lineWidth = 1
          ctx.beginPath()
          ctx.moveTo(x + 22, y + 30)
          ctx.lineTo(x + 58, y + 78)
          ctx.stroke()
        }
      }
    }
    for (let i = 0; i < 900; i++) {
      const v = 40 + Math.random() * 30
      ctx.fillStyle = `rgba(${v},${v * 0.55},${v * 0.4},0.08)`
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
    sky.addColorStop(0, '#140c10')
    sky.addColorStop(0.22, '#2a1618')
    sky.addColorStop(0.4, '#6a3024')
    sky.addColorStop(0.5, '#c4623a')
    sky.addColorStop(0.6, '#4a241c')
    sky.addColorStop(1, '#140c0e')
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, w, h)
    for (let i = 0; i < 24; i++) {
      const x = (i / 24) * w + 20
      const y = h * 0.46
      const grd = ctx.createRadialGradient(x, y, 4, x, y, 90)
      grd.addColorStop(0, 'rgba(255,150,80,0.45)')
      grd.addColorStop(1, 'rgba(180,50,30,0)')
      ctx.fillStyle = grd
      ctx.beginPath()
      ctx.ellipse(x, y, 110, 28, 0, 0, Math.PI * 2)
      ctx.fill()
    }
    for (let i = 0; i < 70; i++) {
      ctx.fillStyle = `rgba(255,220,190,${0.2 + Math.random() * 0.45})`
      ctx.fillRect(Math.random() * w, Math.random() * h * 0.42, 1.4, 1.4)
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
