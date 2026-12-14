import { deflateSync } from 'node:zlib'
import { writeFileSync, mkdirSync } from 'node:fs'

function crc32(buf) {
  let c = ~0 >>> 0
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
  }
  return ~c >>> 0
}

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length, 0)
  const body = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body), 0)
  return Buffer.concat([length, body, crc])
}

function encodePNG(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

function setPixel(data, size, x, y, r, g, b, a = 255) {
  const px = Math.round(x)
  const py = Math.round(y)
  if (px < 0 || py < 0 || px >= size || py >= size) return
  const i = (py * size + px) * 4
  data[i] = r
  data[i + 1] = g
  data[i + 2] = b
  data[i + 3] = a
}

function fill(data, size, r, g, b) {
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = r
    data[i * 4 + 1] = g
    data[i * 4 + 2] = b
    data[i * 4 + 3] = 255
  }
}

function ring(data, size, cx, cy, radius, thick, color) {
  const outer = radius + thick / 2
  const inner = radius - thick / 2
  for (let y = Math.floor(cy - outer - 1); y <= cy + outer + 1; y++) {
    for (let x = Math.floor(cx - outer - 1); x <= cx + outer + 1; x++) {
      const d = Math.hypot(x - cx, y - cy)
      if (d <= outer && d >= inner) setPixel(data, size, x, y, ...color)
    }
  }
}

function disc(data, size, cx, cy, radius, color) {
  const r2 = radius * radius
  for (let y = Math.floor(cy - radius); y <= cy + radius; y++) {
    for (let x = Math.floor(cx - radius); x <= cx + radius; x++) {
      const dx = x - cx
      const dy = y - cy
      if (dx * dx + dy * dy <= r2) setPixel(data, size, x, y, ...color)
    }
  }
}

function strokeSegment(data, size, ax, ay, bx, by, thick, color) {
  const minX = Math.min(ax, bx) - thick
  const maxX = Math.max(ax, bx) + thick
  const minY = Math.min(ay, by) - thick
  const maxY = Math.max(ay, by) + thick
  const abx = bx - ax
  const aby = by - ay
  const ab2 = abx * abx + aby * aby || 1
  for (let y = Math.floor(minY); y <= maxY; y++) {
    for (let x = Math.floor(minX); x <= maxX; x++) {
      const t = Math.max(0, Math.min(1, ((x - ax) * abx + (y - ay) * aby) / ab2))
      const dx = x - (ax + abx * t)
      const dy = y - (ay + aby * t)
      if (dx * dx + dy * dy <= (thick / 2) * (thick / 2)) setPixel(data, size, x, y, ...color)
    }
  }
}

function draw(size, pad) {
  const data = Buffer.alloc(size * size * 4)
  fill(data, size, 20, 14, 16)
  const cx = size / 2
  const cy = size / 2
  const radius = size * (0.5 - pad)
  const bone = [240, 230, 212, 255]
  const carmine = [226, 59, 50, 255]
  const chartreuse = [214, 242, 92, 255]
  ring(data, size, cx, cy, radius * 0.72, Math.max(2, size * 0.018), bone)
  const top = [cx, cy - radius * 0.46]
  const right = [cx + radius * 0.42, cy + radius * 0.32]
  const left = [cx - radius * 0.42, cy + radius * 0.32]
  const thick = Math.max(2, size * 0.016)
  strokeSegment(data, size, top[0], top[1], right[0], right[1], thick, bone)
  strokeSegment(data, size, right[0], right[1], left[0], left[1], thick, bone)
  strokeSegment(data, size, left[0], left[1], top[0], top[1], thick, bone)
  disc(data, size, cx, cy - radius * 0.02, Math.max(2, radius * 0.07), carmine)
  disc(data, size, top[0], top[1], Math.max(1.5, radius * 0.035), chartreuse)
  return encodePNG(size, size, data)
}

mkdirSync(new URL('../public/icons/', import.meta.url), { recursive: true })
const files = [
  ['favicon-32.png', 32, 0.12],
  ['apple-touch-icon.png', 180, 0.16],
  ['icon-192.png', 192, 0.14],
  ['icon-512.png', 512, 0.14],
  ['maskable-512.png', 512, 0.28],
]
for (const [name, size, pad] of files) {
  const png = draw(size, pad)
  writeFileSync(new URL(`../public/icons/${name}`, import.meta.url), png)
}
console.log('wrote icons')
