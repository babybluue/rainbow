export async function listWindows(opts) {
  if (process.platform === 'win32') return (await import('./win32.js')).listWindows(opts)
  if (process.platform === 'linux') return (await import('./linux.js')).listWindows(opts)
  return []
}

export async function cursorPoint() {
  if (process.platform !== 'win32') return null
  return (await import('./win32.js')).cursorPos()
}

export function virtualBounds(screen) {
  const displays = screen.getAllDisplays()
  if (displays.length === 0) return { x: 0, y: 0, width: 1280, height: 720 }
  const minX = Math.min(...displays.map((d) => d.bounds.x))
  const minY = Math.min(...displays.map((d) => d.bounds.y))
  const maxX = Math.max(...displays.map((d) => d.bounds.x + d.bounds.width))
  const maxY = Math.max(...displays.map((d) => d.bounds.y + d.bounds.height))
  return { x: minX, y: minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) }
}

export function toLocal(rect, origin, screen) {
  let x = rect.x
  let y = rect.y
  let w = rect.w
  let h = rect.h
  if (rect.physical && screen) {
    const displays = screen.getAllDisplays()
    const cx = rect.x + rect.w / 2
    const cy = rect.y + rect.h / 2
    let best = displays[0]
    let bestDist = Infinity
    for (const d of displays) {
      const sf = d.scaleFactor || 1
      const left = d.bounds.x * sf
      const top = d.bounds.y * sf
      const right = left + d.bounds.width * sf
      const bottom = top + d.bounds.height * sf
      const dx = Math.max(left - cx, 0, cx - right)
      const dy = Math.max(top - cy, 0, cy - bottom)
      const dist = dx * dx + dy * dy
      if (dist < bestDist) {
        bestDist = dist
        best = d
      }
    }
    const sf = best?.scaleFactor || 1
    x = rect.x / sf
    y = rect.y / sf
    w = rect.w / sf
    h = rect.h / sf
  }
  return { id: rect.id, x: x - origin.x, y: y - origin.y, w, h }
}

export function demoWindows(width, height) {
  return [
    { id: 'browser', x: 72, y: 48, w: Math.min(560, width * 0.42), h: Math.min(360, height * 0.46) },
    { id: 'notes', x: Math.max(40, width - 520), y: 86, w: Math.min(460, width * 0.34), h: Math.min(400, height * 0.5) },
    { id: 'files', x: 190, y: Math.max(140, height - 250), w: Math.min(440, width * 0.34), h: 200 },
  ]
}
