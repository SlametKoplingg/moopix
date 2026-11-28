// renderer.js — raw WebGL first-person renderer: chunk meshes with exposed-face
// culling and baked AO/directional light, a golden-hour sky, particles and the
// small flat-shaded pass used for creatures and the block highlight.

import { BLOCKS, CHUNK, NX, NY, NZ, WX, WY, WZ } from './blocks.js';
import { buildAtlas, tileUV, ATLAS_SIZE } from './atlas.js';

const SUN = (() => {
  const v = [0.56, 0.44, -0.70];
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
})();

const FACES = [
  { n: [1, 0, 0], u: [0, 1, 0], v: [0, 0, 1], tile: 0, shade: 0.90 },
  { n: [-1, 0, 0], u: [0, 1, 0], v: [0, 0, -1], tile: 0, shade: 0.84 },
  { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, 1], tile: 1, shade: 1.0 },
  { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, -1], tile: 2, shade: 0.82 },
  { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0], tile: 0, shade: 0.96 },
  { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0], tile: 0, shade: 0.80 },
];
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
const TILE_UV = [];
for (let i = 0; i < 64; i++) TILE_UV.push(tileUV(i));

// ---------------------------------------------------------------- matrices --
export function mat4Perspective(out, fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2);
  out[0] = f / aspect; out[1] = 0; out[2] = 0; out[3] = 0;
  out[4] = 0; out[5] = f; out[6] = 0; out[7] = 0;
  out[8] = 0; out[9] = 0; out[10] = (far + near) / (near - far); out[11] = -1;
  out[12] = 0; out[13] = 0; out[14] = (2 * far * near) / (near - far); out[15] = 0;
  return out;
}

export function mat4Look(out, eye, r, u, f) {
  out[0] = r[0]; out[1] = u[0]; out[2] = -f[0]; out[3] = 0;
  out[4] = r[1]; out[5] = u[1]; out[6] = -f[1]; out[7] = 0;
  out[8] = r[2]; out[9] = u[2]; out[10] = -f[2]; out[11] = 0;
  out[12] = -(r[0] * eye[0] + r[1] * eye[1] + r[2] * eye[2]);
  out[13] = -(u[0] * eye[0] + u[1] * eye[1] + u[2] * eye[2]);
  out[14] = f[0] * eye[0] + f[1] * eye[1] + f[2] * eye[2];
  out[15] = 1;
  return out;
}

export function mat4Mul(out, a, b) {
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1]
        + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

// ------------------------------------------------------------------ shaders --
const CHUNK_VS = `
attribute vec3 aPos; attribute vec2 aUV; attribute vec3 aLight; attribute float aEmis;
uniform mat4 uVP; uniform vec3 uCam;
varying vec2 vUV; varying vec3 vLight; varying float vEmis; varying vec3 vWorld; varying float vDist;
void main(){
  vUV = aUV; vLight = aLight; vEmis = aEmis; vWorld = aPos;
  vDist = length(aPos - uCam);
  gl_Position = uVP * vec4(aPos, 1.0);
}`;
const CHUNK_FS = `
precision mediump float;
uniform sampler2D uTex; uniform vec3 uFog; uniform float uFogD; uniform float uTime;
varying vec2 vUV; varying vec3 vLight; varying float vEmis; varying vec3 vWorld; varying float vDist;
void main(){
  vec3 t = texture2D(uTex, vUV).rgb;
  vec3 c = t * vLight;
  c += t * vEmis * (0.72 + 0.28 * sin(uTime * 2.6 + vWorld.x * 0.8 + vWorld.y * 0.5));
  float fog = 1.0 - exp(-pow(vDist * uFogD, 2.2));
  c = mix(c, uFog, clamp(fog, 0.0, 0.94));
  gl_FragColor = vec4(c, 1.0);
}`;

const SKY_VS = `
attribute vec2 aP;
uniform vec3 uR; uniform vec3 uU; uniform vec3 uF;
uniform float uTan; uniform float uAspect;
varying vec3 vDir;
void main(){
  vDir = uF + uR * (aP.x * uTan * uAspect) + uU * (aP.y * uTan);
  gl_Position = vec4(aP, 0.999, 1.0);
}`;
const SKY_FS = `
precision highp float;
varying vec3 vDir;
uniform vec3 uSun; uniform float uTime;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float a = hash(i), b = hash(i + vec2(1.0, 0.0)), c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  float sd = max(dot(d, uSun), 0.0);
  vec3 zenith = vec3(0.16, 0.31, 0.58);
  vec3 horizon = vec3(0.98, 0.74, 0.47);
  vec3 cool = vec3(0.62, 0.63, 0.63);
  vec3 low = vec3(0.075, 0.105, 0.16);
  vec3 hz = mix(cool, horizon, pow(max(sd, 0.0), 1.6));
  vec3 sky = mix(hz, zenith, smoothstep(0.0, 0.62, h));
  sky = mix(sky, low, smoothstep(0.03, -0.42, h));
  sky += vec3(1.0, 0.62, 0.28) * pow(sd, 6.0) * 0.55;
  sky += vec3(1.0, 0.90, 0.70) * smoothstep(0.9986, 0.9994, sd) * 2.4;
  if (h > 0.004) {
    vec2 cp = d.xz / max(0.05, h) * 0.6 + vec2(uTime * 0.005, uTime * 0.0035);
    float n = noise(cp * 1.5) * 0.55 + noise(cp * 3.1) * 0.28 + noise(cp * 6.2) * 0.17;
    float mask = smoothstep(0.50, 0.76, n) * smoothstep(0.01, 0.18, h);
    vec3 cc = mix(vec3(0.62, 0.58, 0.64), vec3(1.0, 0.94, 0.82), pow(max(sd, 0.0), 2.0));
    sky = mix(sky, cc, mask * 0.9);
  }
  gl_FragColor = vec4(sky, 1.0);
}`;

const FX_VS = `
attribute vec3 aPos; attribute vec4 aColor;
uniform mat4 uVP; varying vec4 vC;
void main(){ vC = aColor; gl_Position = uVP * vec4(aPos, 1.0); }`;
const FX_FS = `precision mediump float; varying vec4 vC; void main(){ gl_FragColor = vC; }`;

const PT_VS = `
attribute vec3 aPos; attribute vec3 aCol; attribute float aSize; attribute float aAlpha;
uniform mat4 uVP; uniform float uScale;
varying vec3 vC; varying float vA;
void main(){
  vec4 cp = uVP * vec4(aPos, 1.0);
  gl_Position = cp;
  gl_PointSize = clamp(aSize * uScale / max(0.25, cp.w), 1.0, 110.0);
  vC = aCol; vA = aAlpha;
}`;
const PT_FS = `
precision mediump float;
varying vec3 vC; varying float vA;
void main(){
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = dot(p, p);
  if (r > 1.0) discard;
  float a = 1.0 - r;
  gl_FragColor = vec4(vC, vA * a * a);
}`;

// ------------------------------------------------------------------ meshes --
let SV = new Float32Array(1 << 19);
let SI = new Uint32Array(1 << 17);
let svLen = 0;
let siLen = 0;
let sVerts = 0;

function ensure(nv, ni) {
  if (nv * 9 > SV.length) {
    const next = new Float32Array(Math.max(SV.length * 2, nv * 9));
    next.set(SV);
    SV = next;
  }
  if (ni > SI.length) {
    const next = new Uint32Array(Math.max(SI.length * 2, ni));
    next.set(SI);
    SI = next;
  }
}

function pushQuad(x, y, z, face, tile, lightR, lightG, lightB, emis, uvT) {
  const n = face.n, u = face.u, v = face.v;
  const cx = x + 0.5 + n[0] * 0.5;
  const cy = y + 0.5 + n[1] * 0.5;
  const cz = z + 0.5 + n[2] * 0.5;
  ensure(sVerts + 4, siLen + 6);
  const base = sVerts;
  for (let i = 0; i < 4; i++) {
    const du = CORNERS[i][0] * 0.5, dv = CORNERS[i][1] * 0.5;
    const o = svLen;
    SV[o] = cx + u[0] * du + v[0] * dv;
    SV[o + 1] = cy + u[1] * du + v[1] * dv;
    SV[o + 2] = cz + u[2] * du + v[2] * dv;
    SV[o + 3] = du < 0 ? uvT.u0 : uvT.u1;
    SV[o + 4] = dv < 0 ? uvT.v0 : uvT.v1;
    SV[o + 5] = lightR;
    SV[o + 6] = lightG;
    SV[o + 7] = lightB;
    SV[o + 8] = emis;
    svLen += 9;
    sVerts++;
  }
  SI[siLen++] = base; SI[siLen++] = base + 1; SI[siLen++] = base + 2;
  SI[siLen++] = base; SI[siLen++] = base + 2; SI[siLen++] = base + 3;
}

function buildChunk(world, ox, oy, oz) {
  svLen = 0; siLen = 0; sVerts = 0;
  for (let y = 0; y < CHUNK; y++) {
    for (let z = 0; z < CHUNK; z++) {
      for (let x = 0; x < CHUNK; x++) {
        const wx = ox + x, wy = oy + y, wz = oz + z;
        const t = world.get(wx, wy, wz);
        if (t === 0) continue;
        const info = BLOCKS[t];
        for (let fi = 0; fi < 6; fi++) {
          const face = FACES[fi];
          const nx = wx + face.n[0], ny = wy + face.n[1], nz = wz + face.n[2];
          if (world.isSolid(nx, ny, nz)) continue;
          let aoSum = 0;
          for (let ci = 0; ci < 4; ci++) {
            const du = CORNERS[ci][0], dv = CORNERS[ci][1];
            const s1 = world.isSolid(nx + face.u[0] * du, ny + face.u[1] * du, nz + face.u[2] * du) ? 1 : 0;
            const s2 = world.isSolid(nx + face.v[0] * dv, ny + face.v[1] * dv, nz + face.v[2] * dv) ? 1 : 0;
            const sc = (s1 && s2) ? 1 : (world.isSolid(
              nx + face.u[0] * du + face.v[0] * dv,
              ny + face.u[1] * du + face.v[1] * dv,
              nz + face.u[2] * du + face.v[2] * dv,
            ) ? 1 : 0);
            aoSum += 1 - (s1 + s2 + sc) * 0.17;
          }
          const ao = aoSum / 4;
          const ny2 = face.n[1];
          const ndl = Math.max(0, face.n[0] * SUN[0] + ny2 * SUN[1] + face.n[2] * SUN[2]);
          const amb = (0.60 + 0.10 * ny2) * face.shade * ao;
          const sun = ndl * 1.15 * face.shade * ao;
          // shadowed undersides get a cool bounce from the bright void below
          const bounce = ny2 < 0 ? ao : 0;
          const lr = amb * 0.84 + sun * 1.0 + bounce * 0.26;
          const lg = amb * 0.94 + sun * 0.74 + bounce * 0.31;
          const lb = amb * 1.12 + sun * 0.40 + bounce * 0.40;
          const tileId = info.tiles[face.tile];
          pushQuad(wx, wy, wz, face, tileId, lr, lg, lb, info.emis, TILE_UV[tileId]);
        }
      }
    }
  }
  return sVerts;
}

// --------------------------------------------------------------- particles --
export class ParticlePool {
  constructor(n) {
    this.items = new Array(n);
    for (let i = 0; i < n; i++) {
      this.items[i] = {
        x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1,
        size: 0.2, r: 1, g: 1, b: 1, a: 1, grav: 0, drag: 0.4,
      };
    }
    this.cursor = 0;
    this.buf = new Float32Array(n * 7);
    this.count = 0;
  }

  spawn(x, y, z, opt) {
    const p = this.items[this.cursor];
    this.cursor = (this.cursor + 1) % this.items.length;
    p.x = x; p.y = y; p.z = z;
    p.vx = opt.vx || 0; p.vy = opt.vy || 0; p.vz = opt.vz || 0;
    p.life = p.max = opt.life || 0.8;
    p.size = opt.size || 0.2;
    p.r = opt.r ?? 1; p.g = opt.g ?? 1; p.b = opt.b ?? 1;
    p.a = opt.a ?? 1;
    p.grav = opt.grav || 0;
    p.drag = opt.drag ?? 0.5;
    return p;
  }

  update(dt, gravityDir) {
    for (let i = 0; i < this.items.length; i++) {
      const p = this.items[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      const d = Math.max(0, 1 - p.drag * dt);
      p.vx *= d; p.vz *= d;
      p.vy += -p.grav * gravityDir * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    }
  }

  fill() {
    let n = 0;
    const buf = this.buf;
    for (let i = 0; i < this.items.length; i++) {
      const p = this.items[i];
      if (p.life <= 0) continue;
      const t = p.life / p.max;
      buf[n] = p.x; buf[n + 1] = p.y; buf[n + 2] = p.z;
      buf[n + 3] = p.size; buf[n + 4] = p.r; buf[n + 5] = p.g; buf[n + 6] = p.b;
      buf[n + 7] = p.a * Math.min(1, t * 1.6);
      n += 8;
    }
    this.count = n / 8;
  }
}

// ---------------------------------------------------------------- renderer --
export class Renderer {
  constructor(canvas, atlasCanvas) {
    const opts = { antialias: true, alpha: false, powerPreference: 'high-performance' };
    const gl2 = canvas.getContext('webgl2', opts);
    const gl = gl2 || canvas.getContext('webgl', opts);
    if (!gl) throw new Error('WebGL is not available');
    this.gl = gl;
    this.isGL2 = !!gl2;
    this.canvas = canvas;
    this.uint = gl2 ? gl.UNSIGNED_INT
      : (gl.getExtension('OES_element_index_uint') ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT);

    this.chunkProg = this.program(CHUNK_VS, CHUNK_FS, ['aPos', 'aUV', 'aLight', 'aEmis']);
    this.skyProg = this.program(SKY_VS, SKY_FS, ['aP']);
    this.fxProg = this.program(FX_VS, FX_FS, ['aPos', 'aColor']);
    this.ptProg = this.program(PT_VS, PT_FS, ['aPos', 'aCol', 'aSize', 'aAlpha']);

    this.atlasCanvas = atlasCanvas || buildAtlas();
    this.atlas = this.texture(this.atlasCanvas);
    this.chunks = new Array(NX * NY * NZ).fill(null);
    this.stats = { faces: 0, drawn: 0 };

    this.skyBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.skyBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

    this.vp = new Float32Array(16);
    this.proj = new Float32Array(16);
    this.view = new Float32Array(16);
    this.planes = new Float32Array(24);
    this.fxData = new Float32Array(4096 * 7);
    this.fxLen = 0;
    this.fxBatches = [];
    this.parts = new ParticlePool(1100);
    this.glow = new ParticlePool(700);
    this.partBuf = gl.createBuffer();
    this.glowBuf = gl.createBuffer();
    this.fxBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.partBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.parts.buf.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.glowBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.glow.buf.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.fxBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.fxData.byteLength, gl.DYNAMIC_DRAW);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.clearColor(0.09, 0.13, 0.2, 1);
    this.width = 1;
    this.height = 1;
  }

  program(vs, fs, attribs) {
    const gl = this.gl;
    const compile = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        throw new Error('shader: ' + gl.getShaderInfoLog(sh));
      }
      return sh;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fs));
    attribs.forEach((name, i) => gl.bindAttribLocation(prog, i, name));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error('link: ' + gl.getProgramInfoLog(prog));
    }
    prog.u = {};
    const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(prog, i);
      prog.u[info.name.replace('[0]', '')] = gl.getUniformLocation(prog, info.name);
    }
    return prog;
  }

  texture(canvas) {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    return tex;
  }

  resize(w, h) {
    this.width = w;
    this.height = h;
    this.gl.viewport(0, 0, w, h);
  }

  buildAll(world) {
    for (let cy = 0; cy < NY; cy++) {
      for (let cz = 0; cz < NZ; cz++) {
        for (let cx = 0; cx < NX; cx++) this.rebuild(world, cx, cy, cz);
      }
    }
    this.stats.faces = this.totalFaces();
  }

  rebuild(world, cx, cy, cz) {
    const gl = this.gl;
    const key = (cy * NZ + cz) * NX + cx;
    const verts = buildChunk(world, cx * CHUNK, cy * CHUNK, cz * CHUNK);
    let rec = this.chunks[key];
    if (!rec) {
      rec = {
        vbo: gl.createBuffer(), ibo: gl.createBuffer(), count: 0, verts: 0,
        min: [cx * CHUNK, cy * CHUNK, cz * CHUNK],
        max: [(cx + 1) * CHUNK, (cy + 1) * CHUNK, (cz + 1) * CHUNK],
      };
      this.chunks[key] = rec;
    }
    rec.verts = verts;
    rec.count = siLen;
    if (verts === 0) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, rec.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, SV.subarray(0, svLen), gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, rec.ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, SI.subarray(0, siLen), gl.DYNAMIC_DRAW);
  }

  rebuildDirty(world, budget) {
    if (!world.dirty.size) return;
    let n = 0;
    for (const key of world.dirty) {
      const cx = key % NX;
      const cz = ((key / NX) | 0) % NZ;
      const cy = (key / (NX * NZ)) | 0;
      this.rebuild(world, cx, cy, cz);
      world.dirty.delete(key);
      if (++n >= budget) break;
    }
  }

  totalFaces() {
    let f = 0;
    for (const c of this.chunks) if (c) f += c.count / 6;
    return f;
  }

  setCamera(cam) {
    const fov = cam.fov * Math.PI / 180;
    const aspect = this.width / Math.max(1, this.height);
    mat4Perspective(this.proj, fov, aspect, 0.06, 300);
    const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
    const f = [sy * cp, sp, -cy * cp];
    let r = [cy, 0, sy];
    let u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    const ul = Math.hypot(u[0], u[1], u[2]) || 1;
    u = [u[0] / ul, u[1] / ul, u[2] / ul];
    const rl = Math.hypot(r[0], r[1], r[2]) || 1;
    r = [r[0] / rl, r[1] / rl, r[2] / rl];
    const eye = [cam.x, cam.y, cam.z];
    mat4Look(this.view, eye, r, u, f);
    mat4Mul(this.vp, this.proj, this.view);
    this.eye = eye;
    this.basis = { r, u, f };
    this.tan = Math.tan(fov / 2);
    this.aspect = aspect;
    this.fxLen = 0;
    this.extractPlanes();
  }

  extractPlanes() {
    const m = this.vp, p = this.planes;
    const set = (i, a, b, c, d) => {
      const l = Math.hypot(a, b, c) || 1;
      p[i] = a / l; p[i + 1] = b / l; p[i + 2] = c / l; p[i + 3] = d / l;
    };
    set(0, m[3] + m[0], m[7] + m[4], m[11] + m[8], m[15] + m[12]);
    set(4, m[3] - m[0], m[7] - m[4], m[11] - m[8], m[15] - m[12]);
    set(8, m[3] + m[1], m[7] + m[5], m[11] + m[9], m[15] + m[13]);
    set(12, m[3] - m[1], m[7] - m[5], m[11] - m[9], m[15] - m[13]);
    set(16, m[3] + m[2], m[7] + m[6], m[11] + m[10], m[15] + m[14]);
    set(20, m[3] - m[2], m[7] - m[6], m[11] - m[10], m[15] - m[14]);
  }

  visible(min, max) {
    const p = this.planes;
    for (let i = 0; i < 24; i += 4) {
      const a = p[i], b = p[i + 1], c = p[i + 2], d = p[i + 3];
      const px = a > 0 ? max[0] : min[0];
      const py = b > 0 ? max[1] : min[1];
      const pz = c > 0 ? max[2] : min[2];
      if (a * px + b * py + c * pz + d < 0) return false;
    }
    return true;
  }

  drawSky(time) {
    const gl = this.gl;
    const prog = this.skyProg;
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.skyBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.uniform3fv(prog.u.uR, this.basis.r);
    gl.uniform3fv(prog.u.uU, this.basis.u);
    gl.uniform3fv(prog.u.uF, this.basis.f);
    gl.uniform1f(prog.u.uTan, this.tan);
    gl.uniform1f(prog.u.uAspect, this.aspect);
    gl.uniform3fv(prog.u.uSun, SUN);
    gl.uniform1f(prog.u.uTime, time);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
  }

  drawWorld(time) {
    const gl = this.gl;
    const prog = this.chunkProg;
    gl.useProgram(prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.uniform1i(prog.u.uTex, 0);
    gl.uniformMatrix4fv(prog.u.uVP, false, this.vp);
    gl.uniform3fv(prog.u.uCam, this.eye);
    gl.uniform3f(prog.u.uFog, 0.86, 0.70, 0.53);
    gl.uniform1f(prog.u.uFogD, 0.022);
    gl.uniform1f(prog.u.uTime, time);
    gl.enableVertexAttribArray(0);
    gl.enableVertexAttribArray(1);
    gl.enableVertexAttribArray(2);
    gl.enableVertexAttribArray(3);
    let drawn = 0;
    for (let i = 0; i < this.chunks.length; i++) {
      const c = this.chunks[i];
      if (!c || c.count === 0) continue;
      if (!this.visible(c.min, c.max)) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, c.vbo);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 36, 12);
      gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 36, 20);
      gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 36, 32);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, c.ibo);
      gl.drawElements(gl.TRIANGLES, c.count, this.uint, 0);
      drawn++;
    }
    this.stats.drawn = drawn;
    gl.disableVertexAttribArray(1);
    gl.disableVertexAttribArray(2);
    gl.disableVertexAttribArray(3);
  }

  // ---- flat shaded pass (creatures, highlight, cracks) --------------------
  box(x, y, z, sx, sy, sz, r, g, b, a, shadeTop) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const top = shadeTop === undefined ? 1 : shadeTop;
    const add = (verts, cr, cg, cb) => {
      for (let i = 0; i < verts.length; i += 3) {
        const o = this.fxLen;
        this.fxData[o] = x + verts[i] * hx;
        this.fxData[o + 1] = y + verts[i + 1] * hy;
        this.fxData[o + 2] = z + verts[i + 2] * hz;
        this.fxData[o + 3] = cr; this.fxData[o + 4] = cg;
        this.fxData[o + 5] = cb; this.fxData[o + 6] = a;
        this.fxLen += 7;
      }
    };
    const s = 0.72, t = top, bt = 0.5, side2 = 0.84;
    add([1, -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, -1, 1, 1, 1, 1, -1, 1], r * s, g * s, b * s);
    add([-1, -1, -1, -1, -1, 1, -1, 1, 1, -1, -1, -1, -1, 1, 1, -1, 1, -1], r * side2, g * side2, b * side2);
    add([-1, 1, -1, -1, 1, 1, 1, 1, 1, -1, 1, -1, 1, 1, 1, 1, 1, -1], r * t, g * t, b * t);
    add([-1, -1, -1, 1, -1, -1, 1, -1, 1, -1, -1, -1, 1, -1, 1, -1, -1, 1], r * bt, g * bt, b * bt);
    add([-1, -1, 1, 1, -1, 1, 1, 1, 1, -1, -1, 1, 1, 1, 1, -1, 1, 1], r * 0.94, g * 0.94, b * 0.94);
    add([-1, -1, -1, -1, 1, -1, 1, 1, -1, -1, -1, -1, 1, 1, -1, 1, -1, -1], r * 0.8, g * 0.8, b * 0.8);
  }

  wireBox(x, y, z, s, r, g, b, a) {
    const h = s / 2;
    const p = [
      [-h, -h, -h], [h, -h, -h], [h, -h, h], [-h, -h, h],
      [-h, h, -h], [h, h, -h], [h, h, h], [-h, h, h],
    ];
    const edges = [0, 1, 1, 2, 2, 3, 3, 0, 4, 5, 5, 6, 6, 7, 7, 4, 0, 4, 1, 5, 2, 6, 3, 7];
    for (let i = 0; i < edges.length; i++) {
      const v = p[edges[i]];
      const o = this.fxLen;
      this.fxData[o] = x + v[0]; this.fxData[o + 1] = y + v[1]; this.fxData[o + 2] = z + v[2];
      this.fxData[o + 3] = r; this.fxData[o + 4] = g; this.fxData[o + 5] = b; this.fxData[o + 6] = a;
      this.fxLen += 7;
    }
  }

  drawFx() {
    if (this.fxLen === 0) return;
    const gl = this.gl;
    const prog = this.fxProg;
    gl.useProgram(prog);
    gl.uniformMatrix4fv(prog.u.uVP, false, this.vp);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.fxBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.fxData.subarray(0, this.fxLen));
    gl.enableVertexAttribArray(0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 28, 12);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.drawArrays(gl.TRIANGLES, 0, this.fxLen / 7);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disableVertexAttribArray(1);
    this.fxLen = 0;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
  }

  drawLines() {
    if (this.fxLen === 0) return;
    const gl = this.gl;
    const prog = this.fxProg;
    gl.useProgram(prog);
    gl.uniformMatrix4fv(prog.u.uVP, false, this.vp);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.fxBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.fxData.subarray(0, this.fxLen));
    gl.enableVertexAttribArray(0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 28, 12);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.LINES, 0, this.fxLen / 7);
    gl.disable(gl.BLEND);
    gl.disableVertexAttribArray(1);
    this.fxLen = 0;
  }

  uploadParticles(pool, buf) {
    const gl = this.gl;
    pool.fill();
    if (pool.count === 0) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, pool.buf.subarray(0, pool.count * 8));
    const prog = this.ptProg;
    gl.useProgram(prog);
    gl.uniformMatrix4fv(prog.u.uVP, false, this.vp);
    gl.uniform1f(prog.u.uScale, this.height * 0.5 / this.tan);
    gl.enableVertexAttribArray(0);
    gl.enableVertexAttribArray(1);
    gl.enableVertexAttribArray(2);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 32, 12);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 32, 24);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 32, 28);
    gl.drawArrays(gl.POINTS, 0, pool.count);
  }

  drawParticles() {
    const gl = this.gl;
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    this.uploadParticles(this.glow, this.glowBuf);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.uploadParticles(this.parts, this.partBuf);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disableVertexAttribArray(1);
    gl.disableVertexAttribArray(2);
    gl.disableVertexAttribArray(3);
  }

  begin() {
    const gl = this.gl;
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }

  project(x, y, z) {
    const m = this.vp;
    const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
    const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
    const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (cw <= 0.01) return null;
    return {
      x: (cx / cw * 0.5 + 0.5) * this.width,
      y: (1 - (cy / cw * 0.5 + 0.5)) * this.height,
      w: cw,
    };
  }
}
