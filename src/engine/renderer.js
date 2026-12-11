// WebGL2 overlay. Windows are depth-only occluders, so snow and far flakes
// disappear where a nearer window covers them, instead of being sliced column by column.
import { buildAtlas, PLOW } from './atlas.js'
import { compile, OCC_FS, OCC_VS, PILE_FS, PILE_VS, SPRITE_FS, SPRITE_VS } from './gl.js'
import { CELL } from './sim.js'

const SPRITE_FLOATS = 14
const PILE_FLOATS = 7
const FEATHER = 2.6
const SHADOW = 6
const FAR_Z = 0.992

function depthOf(z) {
  if (z >= 9000) return 0
  return 0.02 + Math.min(z, 600) * 0.0015
}

class Batch {
  constructor(cap) {
    this.cap = cap
    this.data = new Float32Array(cap * SPRITE_FLOATS)
    this.n = 0
  }
  reset() { this.n = 0 }
  push(x, y, w, h, rot, z, reg, r, g, b, a) {
    if (!reg || this.n >= this.cap || a <= 0.001) return
    const d = this.data
    const o = this.n++ * SPRITE_FLOATS
    d[o] = x
    d[o + 1] = y
    d[o + 2] = w
    d[o + 3] = h
    d[o + 4] = rot
    d[o + 5] = z
    d[o + 6] = reg.u0
    d[o + 7] = reg.v0
    d[o + 8] = reg.u1
    d[o + 9] = reg.v1
    d[o + 10] = r * a
    d[o + 11] = g * a
    d[o + 12] = b * a
    d[o + 13] = a
  }
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: true,
      stencil: false,
      preserveDrawingBuffer: true,
    })
    if (!gl) throw new Error('WebGL2 unavailable')
    this.gl = gl
    this.dpr = 1
    this.W = 1
    this.H = 1

    this.occ = compile(gl, OCC_VS, OCC_FS, 'occ')
    this.pile = compile(gl, PILE_VS, PILE_FS, 'pile')
    this.sprite = compile(gl, SPRITE_VS, SPRITE_FS, 'sprite')

    const { canvas: atlas, regions } = buildAtlas()
    this.reg = regions
    this.tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, this.tex)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

    this.quad = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]), gl.STATIC_DRAW)

    this.occData = new Float32Array(3 * 6 * 256)
    this.occBuf = gl.createBuffer()
    this.occVao = gl.createVertexArray()
    gl.bindVertexArray(this.occVao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.occBuf)
    gl.bufferData(gl.ARRAY_BUFFER, this.occData.byteLength, gl.DYNAMIC_DRAW)
    const la = gl.getAttribLocation(this.occ.p, 'a_pos')
    gl.enableVertexAttribArray(la)
    gl.vertexAttribPointer(la, 3, gl.FLOAT, false, 12, 0)

    this.pileData = new Float32Array(PILE_FLOATS * 2 * 4096)
    this.pileBuf = gl.createBuffer()
    this.pileVao = gl.createVertexArray()
    gl.bindVertexArray(this.pileVao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pileBuf)
    gl.bufferData(gl.ARRAY_BUFFER, this.pileData.byteLength, gl.DYNAMIC_DRAW)
    const pa = gl.getAttribLocation(this.pile.p, 'a_pos')
    const pd = gl.getAttribLocation(this.pile.p, 'a_data')
    gl.enableVertexAttribArray(pa)
    gl.vertexAttribPointer(pa, 3, gl.FLOAT, false, PILE_FLOATS * 4, 0)
    gl.enableVertexAttribArray(pd)
    gl.vertexAttribPointer(pd, 4, gl.FLOAT, false, PILE_FLOATS * 4, 12)
    this.pileRanges = []

    this.back = new Batch(5000)
    this.front = new Batch(9000)
    this.add = new Batch(1500)
    this.instBuf = gl.createBuffer()
    this.instCap = 9000
    this.spriteVao = gl.createVertexArray()
    gl.bindVertexArray(this.spriteVao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad)
    const sc = gl.getAttribLocation(this.sprite.p, 'a_corner')
    gl.enableVertexAttribArray(sc)
    gl.vertexAttribPointer(sc, 2, gl.FLOAT, false, 8, 0)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf)
    gl.bufferData(gl.ARRAY_BUFFER, this.instCap * SPRITE_FLOATS * 4, gl.DYNAMIC_DRAW)
    const attr = (name, size, off) => {
      const loc = gl.getAttribLocation(this.sprite.p, name)
      gl.enableVertexAttribArray(loc)
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, SPRITE_FLOATS * 4, off * 4)
      gl.vertexAttribDivisor(loc, 1)
    }
    attr('a_rect', 4, 0)
    attr('a_rotz', 2, 4)
    attr('a_uv', 4, 6)
    attr('a_color', 4, 10)
    gl.bindVertexArray(null)
    gl.disable(gl.CULL_FACE)
    gl.clearColor(0, 0, 0, 0)
    gl.clearDepth(1)
  }

  resize(W, H, dpr) {
    this.W = W
    this.H = H
    this.dpr = dpr
    const pw = Math.max(1, Math.round(W * dpr))
    const ph = Math.max(1, Math.round(H * dpr))
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw
      this.canvas.height = ph
    }
  }

  buildOccluders(windows) {
    const need = windows.length * 18
    if (need > this.occData.length) this.occData = new Float32Array(need * 2)
    const d = this.occData
    let o = 0
    for (const w of windows) {
      const z = depthOf(w.z)
      const x0 = w.x
      const y0 = w.y
      const x1 = w.x + w.w
      const y1 = w.y + w.h
      d[o++] = x0; d[o++] = y0; d[o++] = z
      d[o++] = x1; d[o++] = y0; d[o++] = z
      d[o++] = x0; d[o++] = y1; d[o++] = z
      d[o++] = x1; d[o++] = y0; d[o++] = z
      d[o++] = x1; d[o++] = y1; d[o++] = z
      d[o++] = x0; d[o++] = y1; d[o++] = z
    }
    return o / 3
  }

  buildPiles(roofs) {
    this.pileRanges.length = 0
    let total = 0
    for (const r of roofs) total += r.h.length * 2
    if (total * PILE_FLOATS > this.pileData.length) this.pileData = new Float32Array(Math.ceil(total * PILE_FLOATS * 1.4))
    const d = this.pileData
    let o = 0
    let v = 0
    for (const r of roofs) {
      const h = r.h
      const n = h.length
      if (n < 2) continue
      let peak = 0
      for (let i = 0; i < n; i++) if (h[i] > peak) peak = h[i]
      if (peak < 0.35) continue
      const start = v
      const lumps = r.lump
      const drop = r.drop
      const drips = r.drip
      const z = r.kind === 'ground' ? 0 : depthOf(r.z)
      const isWin = r.kind === 'window'
      const endFade = (r.radius || 8) + 7
      let i0 = 0
      let i1 = n - 1
      if (i1 <= i0) continue
      for (let i = i0; i <= i1; i++) {
        const lx = Math.min(r.w, i * CELL)
        const x = r.x + lx
        const base = r.y + (drop[i] || 0)
        const raw = h[i]
        const lump = lumps[i] || 0
        const hv = raw > 0.05 ? raw + Math.min(raw, 18) * lump + Math.min(raw, 3) * lump * 2.2 : 0
        const hl = i > 0 ? h[i - 1] - (drop[i - 1] || 0) : raw - (drop[i] || 0)
        const hr = i < n - 1 ? h[i + 1] - (drop[i + 1] || 0) : raw - (drop[i] || 0)
        const slope = (hr - hl) / (2 * CELL)
        let ov = 0
        if (isWin && raw > 0.4) {
          const fade = Math.min(1, lx / endFade, (r.w - lx) / endFade)
          ov = Math.min(raw * 0.42, 7) * (drips[i] || 0) * Math.max(0, fade)
        }
        const th = Math.max(0, hv + ov)
        d[o++] = x; d[o++] = base - hv - FEATHER; d[o++] = z
        d[o++] = -FEATHER; d[o++] = th; d[o++] = slope; d[o++] = lx
        d[o++] = x; d[o++] = base + ov + SHADOW; d[o++] = z
        d[o++] = th + SHADOW; d[o++] = th; d[o++] = slope; d[o++] = lx
        v += 2
      }
      if (v > start) this.pileRanges.push(start, v - start)
    }
    return o
  }

  drawTruck(sim, truck, nb, ab) {
    const ledge = truck.ledge
    const reg = this.reg
    const s = truck.scale
    const dir = truck.dir
    const z = ledge.kind === 'ground' ? 0 : depthOf(ledge.z)
    const wx = ledge.x + truck.x
    const wy = ledge.y
    const bob = Math.sin(sim.t * 17 + (truck.beacon || 0)) * 0.28 * s
    const cy = wy - (PLOW.GROUND - PLOW.H / 2) * s + bob
    nb.push(wx, wy + 1.5, 68 * s, 7 * s, 0, z, reg.shadow, 0, 0, 0, 0.32)
    const hx = wx + dir * (PLOW.headlight.x - PLOW.W / 2) * s
    const hy = cy + (PLOW.headlight.y - PLOW.H / 2) * s
    ab.push(hx + dir * 16 * s, hy, 34 * s * dir, 16 * s, 0, z, reg.beam, 1, 0.97, 0.86, 0.22)
    nb.push(wx, cy, PLOW.W * s * dir, PLOW.H * s, 0, z, reg.plow, 1, 1, 1, 1)
    for (const w of PLOW.wheels) {
      const ox = wx + (w.x - PLOW.W / 2) * s * dir
      const oy = cy + (w.y - PLOW.H / 2) * s
      nb.push(ox, oy, 14 * s, 14 * s, truck.wheel * dir, z, reg.wheel, 1, 1, 1, 1)
    }
    const flash = Math.pow(Math.max(0, Math.sin(sim.t * 7.5 + (truck.beacon || 0))), 6)
    const bx = wx + (PLOW.beacon.x - PLOW.W / 2) * s * dir
    const by = cy + (PLOW.beacon.y - PLOW.H / 2) * s
    ab.push(bx, by, 10 * s, 10 * s, 0, z, reg.glow, 1, 0.72, 0.2, 0.55 + 0.45 * flash)
    ab.push(bx, by, 36 * s, 36 * s, 0, z, reg.glow, 1, 0.62, 0.12, 0.4 * flash)
    ab.push(hx, hy, 8 * s, 8 * s, 0, z, reg.glow, 1, 0.95, 0.75, 0.75)
  }

  fillSprites(sim) {
    const reg = this.reg
    const crystals = [reg.crystal0, reg.crystal1, reg.crystal2]
    for (const f of sim.flakes) {
      const far = f.layer === 0
      const near = f.layer === 2
      const batch = far ? this.back : this.front
      const z = far ? FAR_Z : 0
      if (f.tex > 0 && !near) {
        batch.push(f.x, f.y, f.r * 2.4, f.r * 2.4, f.rot || 0, z, crystals[(f.tex - 1) % 3], 1, 1, 1, f.a)
      } else if (near) {
        batch.push(f.x, f.y, f.r * 2.2, f.r * 2.2, 0, 0, reg.bokeh, 1, 1, 1, f.a)
      } else {
        batch.push(f.x, f.y, f.r * 2.15, f.r * 2.15, 0, z, reg.flake, 1, 1, 1, f.a)
      }
    }
    for (const d of sim.rains) {
      const mag = Math.hypot(d.vx, d.vy) || 1
      const rot = Math.atan2(-d.vx, d.vy)
      const len = d.len
      const cx = d.x - (d.vx / mag) * len * 0.5
      const cy = d.y - (d.vy / mag) * len * 0.5
      const far = d.layer === 0
      const batch = far ? this.back : this.front
      const z = far ? FAR_Z : 0
      const a = far ? 0.55 : d.layer === 2 ? 0.9 : 0.78
      const thick = far ? Math.max(2.2, d.w * 2.4) : Math.max(2.8, d.w * 3.4)
      batch.push(cx, cy, thick, len, rot, z, reg.streak, 0.86, 0.93, 1, a)
    }
    for (const d of sim.drips) {
      const win = d.win
      const z = Math.max(0, depthOf(win.z ?? 0) - 0.004)
      const trail = d.trail
      if (trail && trail.length >= 4) {
        const x0 = trail[trail.length - 4]
        const y0 = trail[trail.length - 3]
        const x1 = d.x
        const y1 = d.y
        const dx = x1 - x0
        const dy = y1 - y0
        const len = Math.hypot(dx, dy)
        if (len > 1) {
          const rot = Math.atan2(-dx, dy)
          this.front.push((x0 + x1) / 2, (y0 + y1) / 2, Math.max(1.2, d.w * 0.7), len + d.w, rot, z, reg.streak, 0.75, 0.85, 0.95, 0.28)
        }
      }
      const falling = d.age > (d.stick || 0)
      const hh = falling ? d.w * 2.5 : d.w * 1.7
      const ww = falling ? d.w * 1.25 : d.w * 1.45
      this.front.push(d.x, d.y - hh * 0.1, ww, hh, 0, z, reg.drop, 1, 1, 1, 0.9)
    }
    for (const c of sim.clumps) {
      const tex = (c.rot || 0) > 3 ? reg.clump1 : reg.clump0
      this.front.push(c.x, c.y, c.r * 2.4, c.r * 2.2, c.rot || 0, c.z || 0, tex, 1, 1, 1, 1)
    }
    for (const p of sim.fx) {
      const u = 1 - p.age / p.life
      const z = p.z || 0
      if (p.kind === 'ripple' || p.kind === 'ring') {
        const rad = (p.r || 2) + p.age * (p.kind === 'ripple' ? 42 : 22)
        const squash = p.kind === 'ripple' ? 0.36 : 0.7
        this.front.push(p.x, p.y, rad * 2, rad * 2 * squash, 0, z, reg.ripple, 0.85, 0.92, 1, u * (p.kind === 'ripple' ? 0.55 : 0.4))
      } else if (p.kind === 'splash') {
        const rad = (p.r || 4) + p.age * 18
        this.front.push(p.x, p.y, rad * 2, rad * 1.3, 0, z, reg.splash, 1, 1, 1, u)
      } else if (p.kind === 'exhaust') {
        const rad = (p.r || 2) + p.age * 14
        this.front.push(p.x, p.y, rad * 2, rad * 2, p.age, z, reg.puff, 0.86, 0.88, 0.92, u * 0.45)
      } else if (p.kind === 'powder' || p.kind === 'puff' || p.kind === 'bit') {
        const rad = (p.r || 1.4) * (p.kind === 'bit' ? 1.6 : 2.2)
        this.front.push(p.x, p.y, rad, rad, 0, z, reg.flake, 1, 1, 1, u * 0.9)
      }
    }
    if (sim.cfg.wind && Math.abs(sim.windX) > 0.2) {
      const n = 5
      const a = Math.min(0.07, Math.abs(sim.windX) * 0.05)
      for (let i = 0; i < n; i++) {
        const y = ((i * 140 + sim.t * 18) % (sim.h + 80)) - 40
        const x = ((i * 260 + sim.t * sim.windX * 70) % (sim.w + 320)) - 160
        this.back.push(x, y, 180 + i * 16, 18 + (i % 3) * 4, sim.windX * 0.15, FAR_Z, reg.wisp, 1, 1, 1, a)
      }
    }
    for (const truck of sim.trucks) this.drawTruck(sim, truck, this.front, this.add)
  }

  drawBatch(batch) {
    if (!batch.n) return
    const gl = this.gl
    if (batch.n > this.instCap) {
      this.instCap = batch.n * 2
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf)
      gl.bufferData(gl.ARRAY_BUFFER, this.instCap * SPRITE_FLOATS * 4, gl.DYNAMIC_DRAW)
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, batch.data, 0, batch.n * SPRITE_FLOATS)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, batch.n)
  }

  render(sim) {
    const gl = this.gl
    const W = this.W
    const H = this.H
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.depthMask(true)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)

    const occCount = this.buildOccluders(sim.windows)
    gl.enable(gl.DEPTH_TEST)
    gl.depthFunc(gl.LEQUAL)
    if (occCount) {
      gl.useProgram(this.occ.p)
      gl.uniform2f(this.occ.u.u_res, W, H)
      gl.colorMask(false, false, false, false)
      gl.bindVertexArray(this.occVao)
      gl.bindBuffer(gl.ARRAY_BUFFER, this.occBuf)
      if (this.occData.byteLength > gl.getBufferParameter(gl.ARRAY_BUFFER, gl.BUFFER_SIZE)) {
        gl.bufferData(gl.ARRAY_BUFFER, this.occData.byteLength, gl.DYNAMIC_DRAW)
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.occData, 0, occCount * 3)
      gl.drawArrays(gl.TRIANGLES, 0, occCount)
      gl.colorMask(true, true, true, true)
    }
    gl.depthMask(false)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)

    this.back.reset()
    this.front.reset()
    this.add.reset()
    this.fillSprites(sim)

    gl.useProgram(this.sprite.p)
    gl.uniform2f(this.sprite.u.u_res, W, H)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.tex)
    gl.uniform1i(this.sprite.u.u_tex, 0)
    gl.bindVertexArray(this.spriteVao)
    this.drawBatch(this.back)

    const ordered = []
    const ledges = [...sim.ledges.values()].sort((a, b) => b.z - a.z)
    for (const ledge of ledges) ordered.push(ledge)
    ordered.push(sim.ground)
    const floats = this.buildPiles(ordered)
    if (floats) {
      gl.useProgram(this.pile.p)
      gl.uniform2f(this.pile.u.u_res, W, H)
      gl.uniform1f(this.pile.u.u_px, 1 / this.dpr)
      gl.uniform1f(this.pile.u.u_time, sim.t)
      gl.uniform1f(this.pile.u.u_light, 0.55)
      gl.bindVertexArray(this.pileVao)
      gl.bindBuffer(gl.ARRAY_BUFFER, this.pileBuf)
      if (this.pileData.byteLength > gl.getBufferParameter(gl.ARRAY_BUFFER, gl.BUFFER_SIZE)) {
        gl.bufferData(gl.ARRAY_BUFFER, this.pileData.byteLength, gl.DYNAMIC_DRAW)
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.pileData, 0, floats)
      const rr = this.pileRanges
      for (let k = 0; k < rr.length; k += 2) gl.drawArrays(gl.TRIANGLE_STRIP, rr[k], rr[k + 1])
    }

    gl.useProgram(this.sprite.p)
    gl.bindVertexArray(this.spriteVao)
    this.drawBatch(this.front)
    gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    this.drawBatch(this.add)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.bindVertexArray(null)
  }
}
