import { mkdirSync, writeFileSync } from 'node:fs'
import { deflateSync, crc32 } from 'node:zlib'

function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h)
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4)
  }
  const chunk = (type, data) => {
    const t = Buffer.from(type)
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(Buffer.concat([t, data])) >>> 0)
    return Buffer.concat([len, t, data, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

function draw(size) {
  const px = Buffer.alloc(size * size * 4)
  const set = (x, y, r, g, b, a) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return
    const i = (y * size + x) * 4
    const aa = a / 255
    px[i] = r * aa + px[i] * (1 - aa)
    px[i + 1] = g * aa + px[i + 1] * (1 - aa)
    px[i + 2] = b * aa + px[i + 2] * (1 - aa)
    px[i + 3] = Math.min(255, px[i + 3] + a)
  }
  const cx = size / 2
  const cy = size / 2
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - cx, y - cy) / (size * 0.48)
      if (d <= 1) set(x, y, 22, 48, 82, 255)
    }
  }
  const flakes = [[0.32, 0.28], [0.62, 0.24], [0.5, 0.42], [0.28, 0.55], [0.7, 0.5], [0.48, 0.68]]
  for (const [fx, fy] of flakes) {
    const x = Math.round(fx * size)
    const y = Math.round(fy * size)
    const rad = Math.max(1, Math.round(size * 0.035))
    for (let yy = -rad; yy <= rad; yy++) {
      for (let xx = -rad; xx <= rad; xx++) {
        if (xx * xx + yy * yy <= rad * rad) set(x + xx, y + yy, 255, 255, 255, 235)
      }
    }
  }
  const blade = Math.round(size * 0.62)
  for (let i = 0; i < Math.round(size * 0.22); i++) set(blade + i, Math.round(size * 0.72), 226, 163, 58, 255)
  return png(size, size, px)
}

mkdirSync('build', { recursive: true })
writeFileSync('build/icon.png', draw(256))
writeFileSync('build/tray.png', draw(32))
console.log('wrote build/icon.png and build/tray.png')
