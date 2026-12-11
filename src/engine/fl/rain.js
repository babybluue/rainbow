// Rain sprites drawn with the same premultiplied batch as Frostline's snow.
// Far streaks sit behind windows (depth). Drops and ripples sit on the glass.

const FAR = 0.992

function depthOf(z) {
  return 0.02 + Math.min(z || 0, 600) * 0.0015
}

export function pushRain(batches, reg, sim) {
  const { back, front } = batches
  for (const d of sim.rains) {
    const mag = Math.hypot(d.vx, d.vy) || 1
    const rot = Math.atan2(-d.vx, d.vy)
    const len = d.len
    const cx = d.x - (d.vx / mag) * len * 0.46
    const cy = d.y - (d.vy / mag) * len * 0.46
    const far = d.layer === 0
    const batch = far ? back : front
    const z = far ? FAR : 0
    const a = far ? 0.42 : d.layer === 2 ? 0.88 : 0.7
    const thick = far ? Math.max(1.6, d.w * 1.8) : Math.max(2.4, d.w * 2.8)
    batch.push(cx, cy, thick * 2.2, len, rot, z, reg.streak, 0.75, 0.86, 1, a * 0.28)
    batch.push(cx, cy, thick, len, rot, z, reg.streak, 0.9, 0.96, 1, a)
  }
  for (const d of sim.drips) {
    const win = d.win || {}
    const z = Math.max(0, depthOf(win.z) - 0.004)
    const trail = d.trail
    if (trail && trail.length >= 4) {
      const x0 = trail[trail.length - 4]
      const y0 = trail[trail.length - 3]
      const dx = d.x - x0
      const dy = d.y - y0
      const len = Math.hypot(dx, dy)
      if (len > 2) {
        front.push((x0 + d.x) / 2, (y0 + d.y) / 2, Math.max(1.4, d.w * 0.85), len + d.w, Math.atan2(-dx, dy), z, reg.streak, 0.7, 0.84, 0.95, 0.32)
      }
    }
    const falling = d.age > (d.stick || 0)
    const hh = falling ? d.w * 2.6 : d.w * 1.85
    const ww = falling ? d.w * 1.25 : d.w * 1.55
    front.push(d.x, d.y - hh * 0.12, ww, hh, 0, z, reg.drop, 1, 1, 1, 0.92)
  }
  for (const p of sim.fx) {
    const u = 1 - p.age / Math.max(0.001, p.life)
    const z = p.z || 0
    if (u <= 0) continue
    if (p.kind === 'ripple') {
      const rad = (p.r || 3) + p.age * 54
      front.push(p.x, p.y, rad * 2, rad * 0.72, 0, z, reg.ripple, 0.82, 0.9, 1, u * 0.55)
    } else if (p.kind === 'splash') {
      const rad = (p.r || 4) + p.age * 26
      front.push(p.x, p.y, rad * 2.1, rad * 1.35, 0, z, reg.splash, 1, 1, 1, u)
    } else if (p.kind === 'bit') {
      const rad = (p.r || 1.2) * (1.4 + p.age * 2)
      front.push(p.x, p.y, rad, rad * 1.4, 0, z, reg.flake, 0.9, 0.95, 1, u * 0.85)
    }
  }
  if (sim.cfg.wind && Math.abs(sim.windX) > 18) {
    const a = Math.min(0.055, Math.abs(sim.windX) * 0.00045)
    for (let i = 0; i < 4; i++) {
      const y = ((i * 180 + sim.t * 22) % (sim.h + 120)) - 40
      const x = ((i * 320 + sim.t * sim.windX * 1.4) % (sim.w + 400)) - 180
      back.push(x, y, 220, 22, sim.windX * 0.004, FAR, reg.bokeh, 1, 1, 1, a)
    }
  }
}
