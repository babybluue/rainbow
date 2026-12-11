// WebGL2 helpers and shaders.
// The snow-pile shader (antialiased crust, cool gradient, slope light, grain,
// sparkle, rim, halo, contact shadow) follows Frostline's pile shader (MIT).
// Copyright (c) 2026 Yorben Vander Sleyen — https://github.com/Yvsleyen00941/Frostline

export function compile(gl, vsSrc, fsSrc, name) {
  const sh = (type, src) => {
    const s = gl.createShader(type)
    gl.shaderSource(s, src)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      throw new Error(`[${name}] shader compile failed: ${gl.getShaderInfoLog(s)}`)
    }
    return s
  }
  const p = gl.createProgram()
  gl.attachShader(p, sh(gl.VERTEX_SHADER, vsSrc))
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fsSrc))
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error(`[${name}] link failed: ${gl.getProgramInfoLog(p)}`)
  }
  const u = {}
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS)
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i)
    u[info.name] = gl.getUniformLocation(p, info.name)
  }
  return { p, u }
}

const COMMON = `
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
             mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; }
  return s;
}
`

export const OCC_VS = `#version 300 es
in vec3 a_pos;
uniform vec2 u_res;
void main() {
  vec2 c = a_pos.xy / u_res * 2.0 - 1.0;
  gl_Position = vec4(c.x, -c.y, a_pos.z * 2.0 - 1.0, 1.0);
}`

export const OCC_FS = `#version 300 es
precision mediump float;
out vec4 o;
void main() { o = vec4(0.0); }`

// a_data: x = distance below the snow surface (negative = above), y = thickness,
//         z = slope, w = ledge-local x
export const PILE_VS = `#version 300 es
in vec3 a_pos;
in vec4 a_data;
uniform vec2 u_res;
out float v_d;
out float v_h;
out float v_slope;
out vec2 v_anchor;
void main() {
  vec2 c = a_pos.xy / u_res * 2.0 - 1.0;
  gl_Position = vec4(c.x, -c.y, a_pos.z * 2.0 - 1.0, 1.0);
  v_d = a_data.x;
  v_h = a_data.y;
  v_slope = a_data.z;
  v_anchor = vec2(a_data.w, a_data.y - a_data.x);
}`

export const PILE_FS = `#version 300 es
precision highp float;
in float v_d;
in float v_h;
in float v_slope;
in vec2 v_anchor;
uniform float u_px;
uniform float u_time;
uniform float u_light;
out vec4 o;
${COMMON}
void main() {
  float h = v_h;
  float d = v_d;
  float present = smoothstep(0.05, 0.9, h);
  float top = smoothstep(-u_px * 0.9, u_px * 0.9, d);
  float inside = 1.0 - smoothstep(h - u_px * 0.6, h + u_px * 0.6, d);
  float snowA = top * inside * present;

  float t = clamp(d / max(h, 1.5), 0.0, 1.0);
  vec3 crust = vec3(1.0, 1.0, 1.0);
  vec3 deep = vec3(0.78, 0.86, 0.96);
  vec3 col = mix(crust, deep, smoothstep(0.05, 1.0, t) * 0.68);
  col += clamp(-v_slope, -1.5, 1.5) * 0.055 * (1.0 - smoothstep(5.0, 34.0, d));
  col += vec3(0.02, 0.035, 0.06) * (1.0 - smoothstep(1.0, 5.0, d));
  col *= 1.0 - 0.16 * smoothstep(h - 3.5, h, d) * smoothstep(1.0, 5.0, h);
  float g = fbm(v_anchor * vec2(0.55, 0.75));
  col *= 0.95 + 0.07 * g;
  float rim = 1.0 - smoothstep(0.0, 1.7, d);
  col = mix(col, vec3(1.0), rim * 0.58);

  vec2 cell = floor(v_anchor / 2.2);
  float r = hash12(cell);
  float tw = max(0.0, sin(u_time * (1.2 + r * 2.8) + r * 73.0));
  float sp = step(0.978, r) * pow(tw, 18.0);
  vec2 f = fract(v_anchor / 2.2) - 0.5;
  sp *= smoothstep(0.42, 0.0, length(f));
  sp *= 1.0 - smoothstep(0.5, 8.0, d);
  col += vec3(0.85, 0.95, 1.0) * sp * 1.6;

  float halo = (1.0 - top) * smoothstep(-2.4, -0.2, d) * present * (0.12 + 0.12 * u_light);
  float below = d - h;
  float sh = below > 0.0 ? 1.0 - smoothstep(0.0, 5.5, below) : 0.0;
  sh = sh * sh * 0.32 * smoothstep(0.5, 6.0, h);
  float shadowA = max(halo, sh);
  vec3 shadowC = vec3(0.10, 0.14, 0.22);

  float a = snowA + shadowA * (1.0 - snowA);
  vec3 c = col * snowA + shadowC * shadowA * (1.0 - snowA);
  o = vec4(c, a);
}`

export const SPRITE_VS = `#version 300 es
in vec2 a_corner;
in vec4 a_rect;
in vec2 a_rotz;
in vec4 a_uv;
in vec4 a_color;
uniform vec2 u_res;
out vec2 v_uv;
out vec4 v_color;
void main() {
  vec2 c = a_corner * a_rect.zw;
  float s = sin(a_rotz.x), k = cos(a_rotz.x);
  vec2 p = vec2(c.x * k - c.y * s, c.x * s + c.y * k) + a_rect.xy;
  vec2 cl = p / u_res * 2.0 - 1.0;
  gl_Position = vec4(cl.x, -cl.y, a_rotz.y * 2.0 - 1.0, 1.0);
  v_uv = mix(a_uv.xy, a_uv.zw, a_corner + 0.5);
  v_color = a_color;
}`

export const SPRITE_FS = `#version 300 es
precision mediump float;
in vec2 v_uv;
in vec4 v_color;
uniform sampler2D u_tex;
out vec4 o;
void main() { o = texture(u_tex, v_uv) * v_color; }`
