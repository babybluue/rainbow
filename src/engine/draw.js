function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function occluded(sim, x, y, z) {
  for (const w of sim.windows) {
    if (w.z >= z) break
    if (x >= w.x && x <= w.x + w.w && y >= w.y + 1 && y <= w.y + w.h) return true
  }
  return false
}

function ridgeY(ledge, i) {
  const h = ledge.h[i] || 0
  const lump = ledge.lump[i] || 0
  const lift = h + lump * Math.min(h, 14) * 0.42
  return ledge.y - lift
}

function drawDrift(ctx, sim, ledge) {
  const n = ledge.h.length
  if (n < 2) return
  const cell = 4
  let run = []
  const flush = () => {
    if (run.length < 2) {
      run = []
      return
    }
    paintRun(ctx, ledge, run)
    run = []
  }
  for (let i = 0; i < n; i++) {
    const x = ledge.x + Math.min(ledge.w, i * cell)
    const y = ridgeY(ledge, i)
    const hide = ledge.h[i] < 0.6 || occluded(sim, x, (y + ledge.y) * 0.5, ledge.z)
    if (hide) flush()
    else run.push({ x, y, h: ledge.h[i], i })
  }
  flush()
}

function paintRun(ctx, ledge, run) {
  const lip = ledge.kind === 'window' ? 6 : 2
  let top = run[0].y
  for (const p of run) if (p.y < top) top = p.y
  ctx.save()
  ctx.beginPath()
  ctx.moveTo(run[0].x, ledge.y + lip * 0.3)
  ctx.lineTo(run[0].x, run[0].y)
  for (let i = 1; i < run.length; i++) {
    const a = run[i - 1]
    const b = run[i]
    const mx = (a.x + b.x) / 2
    const my = (a.y + b.y) / 2
    ctx.quadraticCurveTo(a.x, a.y, mx, my)
  }
  const last = run[run.length - 1]
  ctx.lineTo(last.x, last.y)
  ctx.lineTo(last.x, ledge.y + lip)
  for (let i = run.length - 1; i >= 0; i--) {
    const hang = ledge.kind === 'window' ? Math.max(0, ledge.drip[run[i].i] || 0) * Math.min(1, run[i].h / 10) * 8 : 1
    ctx.lineTo(run[i].x, ledge.y + hang)
  }
  ctx.closePath()
  const g = ctx.createLinearGradient(0, top, 0, ledge.y + lip)
  g.addColorStop(0, 'rgba(255,255,255,0.97)')
  g.addColorStop(0.42, 'rgba(236,244,252,0.95)')
  g.addColorStop(1, 'rgba(186,206,224,0.9)')
  ctx.fillStyle = g
  ctx.shadowColor = 'rgba(40, 60, 80, 0.35)'
  ctx.shadowBlur = 8
  ctx.shadowOffsetY = 3
  ctx.fill()
  ctx.shadowColor = 'transparent'
  ctx.beginPath()
  ctx.moveTo(run[0].x, run[0].y)
  for (let i = 1; i < run.length; i++) ctx.lineTo(run[i].x, run[i].y)
  ctx.strokeStyle = 'rgba(255,255,255,0.9)'
  ctx.lineWidth = 1.2
  ctx.stroke()
  ctx.restore()
}

function wheel(ctx, x, y, spin) {
  ctx.save()
  ctx.translate(x, y)
  ctx.fillStyle = '#12161c'
  ctx.beginPath()
  ctx.arc(0, 0, 4.6, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#d5dee8'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.arc(0, 0, 2.2, 0, Math.PI * 2)
  ctx.stroke()
  ctx.rotate(spin)
  ctx.beginPath()
  ctx.moveTo(-2.3, 0)
  ctx.lineTo(2.3, 0)
  ctx.moveTo(0, -2.3)
  ctx.lineTo(0, 2.3)
  ctx.stroke()
  ctx.restore()
}

function drawTruck(ctx, sim, truck) {
  const ledge = truck.ledge
  const sc = truck.scale
  const wx = ledge.x + truck.x
  const wy = ledge.y
  if (occluded(sim, wx, wy - 8, ledge.z)) return
  const blink = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(sim.t * 11 + truck.beacon))
  ctx.save()
  ctx.translate(wx, wy)
  ctx.scale(truck.dir * sc, sc)
  ctx.fillStyle = 'rgba(0,0,0,0.32)'
  ctx.beginPath()
  ctx.ellipse(0, 2, 30, 3.4, 0, 0, Math.PI * 2)
  ctx.fill()
  if (truck.pile > 3) {
    const pw = Math.min(36, 8 + truck.pile * 0.1)
    const ph = Math.min(20, 4 + truck.pile * 0.05)
    const g = ctx.createLinearGradient(18, 0, 20 + pw, -ph)
    g.addColorStop(0, 'rgba(255,255,255,0.98)')
    g.addColorStop(1, 'rgba(210,224,236,0.92)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.moveTo(18, -1)
    ctx.quadraticCurveTo(24 + pw * 0.4, -ph - 3, 24 + pw, -1)
    ctx.closePath()
    ctx.fill()
  }
  ctx.fillStyle = '#d7e0e8'
  ctx.strokeStyle = '#7f93a6'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(14, -1)
  ctx.lineTo(27, 1)
  ctx.lineTo(23, -18)
  ctx.lineTo(11, -15)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#2f74b8'
  roundRect(ctx, -22, -13, 36, 11, 2)
  ctx.fill()
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'
  ctx.stroke()
  ctx.fillStyle = '#f0b429'
  ctx.fillRect(-20, -7.4, 32, 2.3)
  ctx.fillStyle = '#3c86c9'
  roundRect(ctx, -20, -24, 17, 13, 2)
  ctx.fill()
  ctx.fillStyle = 'rgba(186,226,255,0.95)'
  roundRect(ctx, -17.2, -21.4, 11, 7, 1.4)
  ctx.fill()
  wheel(ctx, -11, -3.2, truck.wheel)
  wheel(ctx, 8, -3.2, truck.wheel)
  ctx.fillStyle = `rgba(255,176,40,${0.45 + blink * 0.55})`
  ctx.beginPath()
  ctx.arc(-11, -26.5, 2.5, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  const gx = wx - truck.dir * 11 * sc
  const gy = wy - 26 * sc
  const glow = ctx.createRadialGradient(gx, gy, 1, gx, gy, 20 * sc)
  glow.addColorStop(0, `rgba(255,180,50,${0.5 * blink})`)
  glow.addColorStop(1, 'rgba(255,180,50,0)')
  ctx.fillStyle = glow
  ctx.beginPath()
  ctx.arc(gx, gy, 20 * sc, 0, Math.PI * 2)
  ctx.fill()

  ctx.save()
  ctx.translate(wx + truck.dir * 30 * sc, wy - 8 * sc)
  ctx.scale(truck.dir, 1)
  const cone = ctx.createLinearGradient(0, 0, 78, 0)
  cone.addColorStop(0, 'rgba(255,236,190,0.42)')
  cone.addColorStop(1, 'rgba(255,236,190,0)')
  ctx.fillStyle = cone
  ctx.beginPath()
  ctx.moveTo(0, -2)
  ctx.lineTo(80, -18)
  ctx.lineTo(80, 12)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

function drawMist(ctx, sim) {
  if (!sim.cfg.wind || Math.abs(sim.windX) < 0.25) return
  const n = 14
  ctx.save()
  ctx.lineWidth = 2
  ctx.strokeStyle = `rgba(255,255,255,${0.04 + Math.min(0.12, Math.abs(sim.windX) * 0.08)})`
  for (let i = 0; i < n; i++) {
    const y = ((i * 97 + sim.t * 40 * Math.sign(sim.windX || 1)) % (sim.h + 40)) - 20
    const x = (i * 180 + sim.t * sim.windX * 90) % (sim.w + 200) - 100
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + sim.windX * 70, y + 8)
    ctx.stroke()
  }
  ctx.restore()
}

function drawRains(ctx, sim, front) {
  ctx.save()
  ctx.lineCap = 'round'
  for (const d of sim.rains) {
    if (!!d.front !== front) continue
    const mag = Math.hypot(d.vx, d.vy) || 1
    ctx.strokeStyle = front ? 'rgba(236,246,255,0.78)' : 'rgba(206,226,240,0.66)'
    ctx.lineWidth = d.w
    ctx.beginPath()
    ctx.moveTo(d.x - (d.vx / mag) * d.len, d.y - (d.vy / mag) * d.len)
    ctx.lineTo(d.x, d.y)
    ctx.stroke()
  }
  ctx.restore()
}

function drawFlakes(ctx, sim) {
  ctx.save()
  ctx.lineCap = 'round'
  for (const f of sim.flakes) {
    const streak = Math.abs(f.vx) > 36
    if (streak) {
      ctx.strokeStyle = `rgba(255,255,255,${0.35 + f.a * 0.4})`
      ctx.lineWidth = Math.max(1, f.r * 0.7)
      ctx.beginPath()
      ctx.moveTo(f.x - f.vx * 0.04, f.y - f.vy * 0.04)
      ctx.lineTo(f.x, f.y)
      ctx.stroke()
    }
    ctx.fillStyle = `rgba(255,255,255,${f.a})`
    ctx.beginPath()
    ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

function drawDrips(ctx, sim) {
  ctx.save()
  ctx.lineCap = 'round'
  for (const d of sim.drips) {
    const win = d.win
    if (occluded(sim, d.x, d.y, win.z ?? 0)) continue
    if (d.trail.length >= 4) {
      ctx.beginPath()
      ctx.moveTo(d.trail[0], d.trail[1])
      for (let i = 2; i < d.trail.length; i += 2) ctx.lineTo(d.trail[i], d.trail[i + 1])
      ctx.strokeStyle = 'rgba(210,230,245,0.35)'
      ctx.lineWidth = d.w * 0.7
      ctx.stroke()
    }
    const grd = ctx.createLinearGradient(d.x, d.y - d.w * 2, d.x, d.y + d.w * 3)
    grd.addColorStop(0, 'rgba(255,255,255,0.15)')
    grd.addColorStop(0.4, 'rgba(220,236,248,0.75)')
    grd.addColorStop(1, 'rgba(170,200,220,0.2)')
    ctx.fillStyle = grd
    ctx.beginPath()
    ctx.ellipse(d.x, d.y, d.w * 0.62, d.w * 2.5, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

function drawFx(ctx, sim) {
  for (const p of sim.fx) {
    const u = 1 - p.age / p.life
    if (p.kind === 'ring' || p.kind === 'ripple') {
      const rad = (p.r || 2) + p.age * (p.kind === 'ripple' ? 46 : 28)
      ctx.beginPath()
      if (p.kind === 'ripple') ctx.ellipse(p.x, p.y, rad, rad * 0.32, 0, 0, Math.PI * 2)
      else ctx.arc(p.x, p.y, rad, 0, Math.PI * 2)
      ctx.strokeStyle = `rgba(230,242,250,${u * 0.7})`
      ctx.lineWidth = 1.2
      ctx.stroke()
    } else if (p.kind === 'exhaust') {
      ctx.fillStyle = `rgba(170,176,182,${u * 0.35})`
      ctx.beginPath()
      ctx.arc(p.x, p.y, (p.r || 2) + p.age * 10, 0, Math.PI * 2)
      ctx.fill()
    } else {
      const alpha = p.kind === 'powder' ? u * 0.85 : u * 0.9
      ctx.fillStyle = `rgba(255,255,255,${alpha})`
      ctx.beginPath()
      ctx.arc(p.x, p.y, p.r || 1.4, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

function drawClumps(ctx, sim) {
  ctx.fillStyle = 'rgba(255,255,255,0.92)'
  for (const c of sim.clumps) {
    ctx.beginPath()
    ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2)
    ctx.fill()
  }
}

export function draw(ctx, sim) {
  ctx.clearRect(0, 0, sim.w, sim.h)
  drawMist(ctx, sim)
  drawRains(ctx, sim, false)
  const ledges = [...sim.ledges.values()].sort((a, b) => b.z - a.z)
  for (const ledge of ledges) {
    drawDrift(ctx, sim, ledge)
    for (const truck of sim.trucks) if (truck.ledge === ledge) drawTruck(ctx, sim, truck)
  }
  drawDrift(ctx, sim, sim.ground)
  for (const truck of sim.trucks) if (truck.ledge === sim.ground) drawTruck(ctx, sim, truck)
  drawDrips(ctx, sim)
  drawClumps(ctx, sim)
  drawFlakes(ctx, sim)
  drawRains(ctx, sim, true)
  drawFx(ctx, sim)
}
