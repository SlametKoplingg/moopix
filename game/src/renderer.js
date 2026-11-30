// renderer.js - raw WebGL2. One draw call per 16x96x16 chunk column, faces
// culled against their neighbour, per-vertex ambient occlusion, a procedural
// sky, a headlamp so caves are readable, dynamic boxes for creatures and
// particles, and a wireframe outline around whatever you are looking at.

import { buildAtlas, tileUV } from './atlas.js';
import { fxOn } from './fx.js';
import { BLOCKS, isOpaque, isCross, blockOf } from './blocks.js';
import { CHUNK, CHUNKS_X, CHUNKS_Z, WX, WY, WZ, SKY_LINE } from './world.js';

// ---------------------------------------------------------------- mat4

function mat4() {
  return new Float32Array(16);
}

function perspective(out, fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2);
  out.fill(0);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) / (near - far);
  out[11] = -1;
  out[14] = (2 * far * near) / (near - far);
  return out;
}

function multiply(out, a, b) {
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] =
        a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

// ---------------------------------------------------------------- geometry tables

const FACES = [
  { n: [1, 0, 0], shade: 0.84, t1: 2, t2: 1, face: 'side', corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]] },
  { n: [-1, 0, 0], shade: 0.76, t1: 2, t2: 1, face: 'side', corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
  { n: [0, 1, 0], shade: 1.0, t1: 0, t2: 2, face: 'top', corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
  { n: [0, -1, 0], shade: 0.48, t1: 0, t2: 2, face: 'bottom', corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { n: [0, 0, 1], shade: 0.9, t1: 0, t2: 1, face: 'side', corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { n: [0, 0, -1], shade: 0.7, t1: 0, t2: 1, face: 'side', corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] },
];

const AO_LEVEL = [0.5, 0.67, 0.84, 1.0];
const FLOATS_PER_VERT = 7;

class MeshBuilder {
  constructor() {
    this.f = new Float32Array(FLOATS_PER_VERT * 8192);
    this.n = 0;
    this.ind = new Uint32Array(6 * 4096);
    this.ni = 0;
    this.verts = 0;
    this.minY = WY;
    this.maxY = 0;
  }

  reset() {
    this.n = 0;
    this.ni = 0;
    this.verts = 0;
    this.minY = WY;
    this.maxY = 0;
  }

  ensure(verts, indices) {
    const needF = this.n + verts * FLOATS_PER_VERT;
    if (needF > this.f.length) {
      let size = this.f.length * 2;
      while (size < needF) size *= 2;
      const next = new Float32Array(size);
      next.set(this.f);
      this.f = next;
    }
    const needI = this.ni + indices;
    if (needI > this.ind.length) {
      let size = this.ind.length * 2;
      while (size < needI) size *= 2;
      const next = new Uint32Array(size);
      next.set(this.ind);
      this.ind = next;
    }
  }

  vert(x, y, z, u, v, light, emit) {
    const f = this.f;
    let o = this.n;
    f[o++] = x;
    f[o++] = y;
    f[o++] = z;
    f[o++] = u;
    f[o++] = v;
    f[o++] = light;
    f[o++] = emit;
    this.n = o;
  }

  tri(a, b, c) {
    const d = this.ind;
    d[this.ni++] = a;
    d[this.ni++] = b;
    d[this.ni++] = c;
  }

  /** Adds a face quad, four vertices already pushed in CCW order. */
  quad() {
    const b = this.verts;
    this.tri(b, b + 1, b + 2);
    this.tri(b, b + 2, b + 3);
    this.verts += 4;
  }
}

// ---------------------------------------------------------------- shaders

const TERRAIN_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aUV;
layout(location=2) in float aLight;
layout(location=3) in float aEmit;
uniform mat4 uVP;
out vec2 vUV;
out float vLight;
out float vEmit;
out vec3 vWorld;
void main() {
  vUV = aUV;
  vLight = aLight;
  vEmit = aEmit;
  vWorld = aPos;
  gl_Position = uVP * vec4(aPos, 1.0);
}`;

const TERRAIN_FS = `#version 300 es
precision highp float;
in vec2 vUV;
in float vLight;
in float vEmit;
in vec3 vWorld;
uniform sampler2D uAtlas;
uniform vec3 uCam;
uniform float uAmbient;
uniform vec3 uFog;
uniform float uFogNear;
uniform float uFogFar;
uniform float uFxFog;
uniform float uFxGlow;
out vec4 outColor;
void main() {
  vec4 tex = texture(uAtlas, vUV);
  if (tex.a < 0.5) discard;
  float d = distance(vWorld, uCam);
  float lamp = clamp(1.0 - d / 14.0, 0.0, 1.0);
  lamp = lamp * lamp * (1.0 - vEmit * 0.55);
  float lit = vLight * (uAmbient * 0.85 + 0.12) + lamp * 0.95;
  vec3 col = tex.rgb * lit;
  col += tex.rgb * vEmit * mix(1.7, 3.4, uFxGlow);
  float sunlit = smoothstep(0.62, 0.98, vLight) * uFxGlow;
  col = mix(col, col * vec3(1.16, 1.0, 0.78), sunlit * 0.85);
  float fog = smoothstep(uFogNear, uFogFar, d);
  col = mix(col, uFog, fog);
  float haze = smoothstep(uFogNear * 0.3, uFogFar * 0.8, d) * 0.55 * uFxFog;
  col = mix(col, vec3(0.95, 0.70, 0.46), haze);
  outColor = vec4(col, 1.0);
}`;

const SKY_VS = `#version 300 es
precision highp float;
uniform vec3 uForward;
uniform vec3 uRight;
uniform vec3 uUp;
uniform float uAspect;
uniform float uTan;
out vec3 vDir;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)) - 1.0;
  vDir = normalize(uForward + uRight * (p.x * uAspect * uTan) + uUp * (p.y * uTan));
  gl_Position = vec4(p, 0.9999, 1.0);
}`;

const SKY_FS = `#version 300 es
precision highp float;
in vec3 vDir;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uStars;
uniform float uTime;
out vec4 outColor;

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

void main() {
  vec3 dir = normalize(vDir);
  float h = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 col = mix(uHorizon, uZenith, smoothstep(0.38, 0.98, h));
  col = mix(col, uHorizon * 0.82, clamp(-dir.y * 3.5, 0.0, 1.0));

  float sun = max(dot(dir, uSunDir), 0.0);
  col += uSunColor * pow(sun, 600.0) * 2.2;
  col += uSunColor * pow(sun, 6.0) * 0.10;

  if (uStars > 0.01) {
    vec3 cell = floor(dir * 220.0);
    float s = hash13(cell);
    if (s > 0.9975) {
      float tw = 0.55 + 0.45 * sin(uTime * 1.7 + s * 90.0);
      float edge = smoothstep(0.9975, 0.9998, s);
      col += vec3(0.8, 0.88, 1.0) * uStars * tw * edge * 1.5;
    }
    float band = smoothstep(0.72, 1.0, 1.0 - abs(dir.y - 0.12) * 2.4) * 0.02;
    col += vec3(0.42, 0.34, 0.62) * band * uStars;
  }
  outColor = vec4(col, 1.0);
}`;

const SUNSET_VS = `#version 300 es
precision highp float;
uniform vec3 uForward;
uniform vec3 uRight;
uniform vec3 uUp;
uniform float uAspect;
uniform float uTan;
out vec3 vDir;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)) * 2.0 - 1.0;
  vDir = normalize(uForward + uRight * (p.x * uAspect * uTan) + uUp * (p.y * uTan));
  gl_Position = vec4(p, 0.9999, 1.0);
}`;

const SUNSET_FS = `#version 300 es
precision highp float;
in vec3 vDir;
uniform vec3 uSunDir;
out vec4 outColor;
void main() {
  vec3 dir = normalize(vDir);
  float h = clamp(dir.y, 0.0, 1.0);
  vec3 col = mix(vec3(1.0, 0.34, 0.10), vec3(0.95, 0.36, 0.62), smoothstep(0.0, 0.30, h));
  col = mix(col, vec3(0.12, 0.28, 0.72), smoothstep(0.12, 0.45, h));
  col += vec3(1.0, 0.72, 0.38) * pow(max(dot(dir, uSunDir), 0.0), 64.0);
  outColor = vec4(col, 1.0);
}`;

const CLOUD_VS = `#version 300 es
precision highp float;
uniform vec3 uForward;
uniform vec3 uRight;
uniform vec3 uUp;
uniform float uAspect;
uniform float uTan;
out vec3 vDir;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)) * 2.0 - 1.0;
  vDir = normalize(uForward + uRight * (p.x * uAspect * uTan) + uUp * (p.y * uTan));
  gl_Position = vec4(p, 0.9998, 1.0);
}`;

const CLOUD_FS = `#version 300 es
precision highp float;
in vec3 vDir;
uniform sampler2D uClouds;
uniform float uTime;
uniform vec3 uTint;
uniform float uOpacity;
out vec4 outColor;
void main() {
  vec3 dir = normalize(vDir);
  float up = dir.y;
  if (up <= 0.02) discard;
  // project the view direction onto a drifting sky plane
  vec2 uv = dir.xz / max(up, 0.16);
  uv = uv * 0.34 + vec2(uTime * 0.0035, uTime * 0.0016);
  vec4 a = texture(uClouds, uv);
  vec4 b = texture(uClouds, uv * 0.45 + vec2(uTime * 0.0012, -uTime * 0.0009) + 0.37);
  float density = smoothstep(0.18, 0.85, a.a * 0.72 + b.a * 0.55);
  density *= smoothstep(0.03, 0.22, up);
  if (density <= 0.001) discard;
  outColor = vec4(uTint, density * uOpacity);
}`;

const GLOW_VS = `#version 300 es
precision highp float;
uniform mat4 uVP;
uniform vec3 uCam;
uniform vec3 uSunDir;
uniform float uAspect;
uniform float uSize;
out vec2 vLocal;
void main() {
  vec3 center = uCam + uSunDir * 120.0;
  vec4 clip = uVP * vec4(center, 1.0);
  vec2 c = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1)) * 2.0 - 1.0;
  clip.xy += c * uSize * clip.w * vec2(1.0 / uAspect, 1.0);
  gl_Position = clip;
  vLocal = c;
}`;

const GLOW_FS = `#version 300 es
precision highp float;
in vec2 vLocal;
uniform vec3 uColor;
uniform float uIntensity;
out vec4 outColor;
void main() {
  float d = length(vLocal);
  if (d >= 1.0) discard;
  float halo = pow(1.0 - d, 2.1);
  float core = pow(1.0 - d, 22.0) * 2.5;
  float a = (halo * 0.46 + core) * uIntensity;
  outColor = vec4(uColor * a, a);
}`;

const SOLID_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aColor;
uniform mat4 uVP;
out vec3 vColor;
out vec3 vWorld;
void main() {
  vColor = aColor;
  vWorld = aPos;
  gl_Position = uVP * vec4(aPos, 1.0);
}`;

const SOLID_FS = `#version 300 es
precision highp float;
in vec3 vColor;
in vec3 vWorld;
uniform vec3 uCam;
uniform vec3 uFog;
uniform float uFogNear;
uniform float uFogFar;
out vec4 outColor;
void main() {
  float d = distance(vWorld, uCam);
  float fog = smoothstep(uFogNear, uFogFar, d);
  outColor = vec4(mix(vColor, uFog, fog * 0.9), 1.0);
}`;

const LINE_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
uniform mat4 uVP;
void main() {
  gl_Position = uVP * vec4(aPos, 1.0);
}`;

const LINE_FS = `#version 300 es
precision highp float;
uniform vec4 uColor;
out vec4 outColor;
void main() {
  outColor = uColor;
}`;

const DUST_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aSeed;
uniform mat4 uVP;
uniform vec3 uCam;
uniform float uTime;
uniform float uRange;
uniform float uSize;
out float vAlpha;
void main() {
  vec3 base = mod(aSeed * uRange + uCam + vec3(0.0, uTime * 0.7, 0.0), uRange);
  vec3 p = base + uCam - uRange * 0.5;
  p.x += sin(uTime * 0.5 + aSeed.y * 20.0) * 2.0;
  p.z += cos(uTime * 0.4 + aSeed.x * 18.0) * 2.0;
  gl_Position = uVP * vec4(p, 1.0);
  gl_PointSize = uSize * (90.0 / max(2.0, gl_Position.w));
  vAlpha = 0.25 + 0.6 * aSeed.x;
}`;

const DUST_FS = `#version 300 es
precision highp float;
in float vAlpha;
uniform vec4 uColor;
out vec4 outColor;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  outColor = vec4(uColor.rgb, uColor.a * vAlpha * (1.0 - d * 2.0));
}`;

// ---------------------------------------------------------------- helpers

// The last program that compiled and linked. Shader failures fall back to it
// instead of throwing, so a bad polish effect can never take the page down.
let lastWorkingProgram = null;

function recordGlError(kind, name, log) {
  const entry = { kind, name, log: log || '(no info log)', time: Date.now() };
  if (typeof window !== 'undefined') {
    if (!Array.isArray(window.__glErrors)) window.__glErrors = [];
    window.__glErrors.push(entry);
  }
  console.error(`[gl] ${kind} failed: ${name}\n${entry.log}`);
}

function compileShader(gl, type, src, name) {
  const sh = gl.createShader(type);
  if (!sh) {
    recordGlError('shader', name, 'createShader returned null');
    return null;
  }
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    recordGlError('shader', name, log);
    return null;
  }
  return sh;
}

/**
 * Compiles and links a program, logging every failure to window.__glErrors and
 * console. Returns the previous working program when this one fails, or null
 * when there has never been a working program.
 */
function program(gl, vs, fs, name = 'program') {
  const v = compileShader(gl, gl.VERTEX_SHADER, vs, `${name}.vert`);
  const f = compileShader(gl, gl.FRAGMENT_SHADER, fs, `${name}.frag`);
  let p = null;
  if (v && f) {
    p = gl.createProgram();
    if (!p) {
      recordGlError('program', name, 'createProgram returned null');
    } else {
      gl.attachShader(p, v);
      gl.attachShader(p, f);
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        const log = gl.getProgramInfoLog(p);
        gl.deleteProgram(p);
        recordGlError('program', name, log);
        p = null;
      }
    }
  }
  if (v) gl.deleteShader(v);
  if (f) gl.deleteShader(f);
  if (p) {
    lastWorkingProgram = p;
    return p;
  }
  if (lastWorkingProgram) {
    console.warn(`[gl] ${name}: using the previous working program`);
    return lastWorkingProgram;
  }
  console.warn(`[gl] ${name}: no previous working program to fall back to`);
  return null;
}

function locations(gl, p, names) {
  const out = {};
  for (const n of names) out[n] = gl.getUniformLocation(p, n);
  return out;
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// ---------------------------------------------------------------- renderer

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      antialias: true,
      alpha: false,
      depth: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    if (!gl) throw new Error('WebGL2 is not available in this browser.');
    this.gl = gl;
    this.chunks = new Array(CHUNKS_X * CHUNKS_Z).fill(null);
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.builder = new MeshBuilder();
    this.vp = mat4();
    this.proj = mat4();
    this.view = mat4();
    this.forward = [0, 0, -1];
    this.right = [1, 0, 0];
    this.up = [0, 1, 0];
    this.fog = { near: 60, far: 150 };
    this.ambient = 1;
    this.sky = { zenith: [0.3, 0.52, 0.8], horizon: [0.75, 0.83, 0.9], sun: [1, 0.95, 0.8], sunDir: [0.3, 0.6, -0.6], stars: 0 };
    this.solidVerts = new Float32Array(6 * 6 * 7 * 64);
    this.solidCount = 0;
    this.bursts = [];
    this.cloudState = 'idle';
    this.cloudTex = null;
    this.ready = false;
  }

  init() {
    const gl = this.gl;
    this.pTerrain = program(gl, TERRAIN_VS, TERRAIN_FS, 'terrain');
    this.pSky = program(gl, SKY_VS, SKY_FS, 'sky');
    this.pSunset = program(gl, SUNSET_VS, SUNSET_FS, 'sunset');
    this.pClouds = program(gl, CLOUD_VS, CLOUD_FS, 'clouds');
    this.pGlow = program(gl, GLOW_VS, GLOW_FS, 'glow');
    this.pSolid = program(gl, SOLID_VS, SOLID_FS, 'solid');
    this.pLine = program(gl, LINE_VS, LINE_FS, 'line');
    this.pDust = program(gl, DUST_VS, DUST_FS, 'dust');

    this.uTerrain = this.programLocations(this.pTerrain, ['uVP', 'uCam', 'uAtlas', 'uAmbient', 'uFog', 'uFogNear', 'uFogFar', 'uFxFog', 'uFxGlow']);
    this.uSky = this.programLocations(this.pSky, ['uForward', 'uRight', 'uUp', 'uAspect', 'uTan', 'uZenith', 'uHorizon', 'uSunDir', 'uSunColor', 'uStars', 'uTime']);
    this.uSunset = this.programLocations(this.pSunset, ['uForward', 'uRight', 'uUp', 'uAspect', 'uTan', 'uSunDir']);
    this.uClouds = this.programLocations(this.pClouds, ['uForward', 'uRight', 'uUp', 'uAspect', 'uTan', 'uClouds', 'uTime', 'uTint', 'uOpacity']);
    this.uGlow = this.programLocations(this.pGlow, ['uVP', 'uCam', 'uSunDir', 'uAspect', 'uSize', 'uColor', 'uIntensity']);
    this.uSolid = this.programLocations(this.pSolid, ['uVP', 'uCam', 'uFog', 'uFogNear', 'uFogFar']);
    this.uLine = this.programLocations(this.pLine, ['uVP', 'uColor']);
    this.uDust = this.programLocations(this.pDust, ['uVP', 'uCam', 'uTime', 'uRange', 'uSize', 'uColor']);

    // atlas texture
    const canvas = buildAtlas();
    this.atlas = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);

    // sky: an empty VAO is enough, positions come from gl_VertexID
    this.skyVAO = gl.createVertexArray();

    // solid dynamic geometry
    this.solidVAO = gl.createVertexArray();
    this.solidVBO = gl.createBuffer();
    this.solidCapacity = this.solidVerts.byteLength;
    gl.bindVertexArray(this.solidVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.solidVBO);
    gl.bufferData(gl.ARRAY_BUFFER, this.solidCapacity, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);

    // outline
    this.lineVAO = gl.createVertexArray();
    this.lineVBO = gl.createBuffer();
    this.outline = new Float32Array(24 * 3);
    gl.bindVertexArray(this.lineVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineVBO);
    gl.bufferData(gl.ARRAY_BUFFER, this.outline.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);

    // dust field
    const dustCount = 700;
    const seeds = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount * 3; i++) seeds[i] = Math.random();
    this.dustCount = dustCount;
    this.dustVAO = gl.createVertexArray();
    const dbo = gl.createBuffer();
    gl.bindVertexArray(this.dustVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, dbo);
    gl.bufferData(gl.ARRAY_BUFFER, seeds, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
    gl.bindVertexArray(null);

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.clearColor(0.35, 0.5, 0.68, 1);

    this.ready = true;
    this.resize();
    return this;
  }

  /** Uniform locations for a program, or empty when there is no program. */
  programLocations(p, names) {
    if (!p) return {};
    return locations(this.gl, p, names);
  }

  resize() {
    const c = this.canvas;
    const w = Math.max(1, Math.floor((c.clientWidth || window.innerWidth) * this.dpr));
    const h = Math.max(1, Math.floor((c.clientHeight || window.innerHeight) * this.dpr));
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    this.gl.viewport(0, 0, w, h);
    this.aspect = w / h;
  }

  // ------------------------------------------------------------ meshing

  /** Builds at most `budgetMs` of dirty chunks; returns how many are left. */
  stepMeshing(world, budgetMs = 7) {
    if (!world) return 0;
    const started = performance.now();
    for (const key of world.dirty) {
      this.buildChunk(world, key);
      world.dirty.delete(key);
      if (performance.now() - started > budgetMs) break;
    }
    return world.dirty.size;
  }

  buildChunk(world, key) {
    const gl = this.gl;
    const cx = key % CHUNKS_X;
    const cz = (key / CHUNKS_X) | 0;
    const b = this.builder;
    b.reset();

    const x0 = cx * CHUNK;
    const z0 = cz * CHUNK;

    for (let y = 0; y < WY; y++) {
      for (let z = z0; z < z0 + CHUNK; z++) {
        for (let x = x0; x < x0 + CHUNK; x++) {
          const id = world.getUnchecked(x, y, z);
          if (id === 0) continue;
          const def = BLOCKS[id];
          if (!def) continue;
          if (def.cross) {
            this.addCross(b, x, y, z, def);
            continue;
          }
          const emit = def.emit;
          for (let fi = 0; fi < 6; fi++) {
            const f = FACES[fi];
            const nx = x + f.n[0];
            const ny = y + f.n[1];
            const nz = z + f.n[2];
            if (isOpaque(world.get(nx, ny, nz))) continue;
            const tile =
              f.face === 'top' ? def.tiles[0] : f.face === 'bottom' ? def.tiles[1] : def.tiles[2];
            const uv = tileUV(tile);
            b.ensure(4, 6);
            for (let ci = 0; ci < 4; ci++) {
              const c = f.corners[ci];
              // per-vertex ambient occlusion against the three neighbours
              const s1 = c[f.t1] ? 1 : -1;
              const s2 = c[f.t2] ? 1 : -1;
              const q1 = [0, 0, 0];
              const q2 = [0, 0, 0];
              const qc = [0, 0, 0];
              q1[f.t1] = s1;
              q2[f.t2] = s2;
              qc[f.t1] = s1;
              qc[f.t2] = s2;
              const o1 = isOpaque(world.get(nx + q1[0], ny + q1[1], nz + q1[2])) ? 1 : 0;
              const o2 = isOpaque(world.get(nx + q2[0], ny + q2[1], nz + q2[2])) ? 1 : 0;
              const oc = isOpaque(world.get(nx + qc[0], ny + qc[1], nz + qc[2])) ? 1 : 0;
              const ao = o1 && o2 ? 0 : 3 - (o1 + o2 + oc);
              const light = f.shade * AO_LEVEL[ao];
              const cu = ci === 0 ? uv[0] : ci === 1 ? uv[2] : ci === 2 ? uv[2] : uv[0];
              const cv = ci < 2 ? uv[1] : uv[3];
              b.vert(x + c[0], y + c[1], z + c[2], cu, cv, light, emit);
              if (y < b.minY) b.minY = y;
              if (y + 1 > b.maxY) b.maxY = y + 1;
            }
            b.quad();
          }
        }
      }
    }

    const count = b.ni;
    let chunk = this.chunks[key];
    if (!chunk) {
      chunk = { cx, cz, vao: gl.createVertexArray(), vbo: gl.createBuffer(), ibo: gl.createBuffer(), count: 0 };
      this.chunks[key] = chunk;
    }
    chunk.count = count;
    chunk.minY = b.minY === WY ? 0 : b.minY;
    chunk.maxY = b.maxY;
    if (count === 0) {
      chunk.cx = cx;
      chunk.cz = cz;
      chunk.minY = 0;
      chunk.maxY = WY;
      return;
    }

    gl.bindVertexArray(chunk.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, chunk.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, b.f.subarray(0, b.n), gl.STATIC_DRAW);
    const stride = FLOATS_PER_VERT * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, stride, 20);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 24);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, chunk.ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, b.ind.subarray(0, b.ni), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    chunk.cx = cx;
    chunk.cz = cz;
  }

  addCross(b, x, y, z, def) {
    const uv = tileUV(def.tiles[0]);
    const emit = def.emit;
    const h = 0.92;
    const quads = [
      [x + 0.16, z + 0.16, x + 0.84, z + 0.84],
      [x + 0.84, z + 0.16, x + 0.16, z + 0.84],
    ];
    for (let q = 0; q < quads.length; q++) {
      const [ax, az, bx, bz] = quads[q];
      b.ensure(8, 12);
      const light = 0.92;
      // front
      b.vert(ax, y, az, uv[0], uv[1], light, emit);
      b.vert(bx, y, bz, uv[2], uv[1], light, emit);
      b.vert(bx, y + h, bz, uv[2], uv[3], light, emit);
      b.vert(ax, y + h, az, uv[0], uv[3], light, emit);
      b.quad();
      // back
      b.vert(bx, y, bz, uv[0], uv[1], light, emit);
      b.vert(ax, y, az, uv[2], uv[1], light, emit);
      b.vert(ax, y + h, az, uv[2], uv[3], light, emit);
      b.vert(bx, y + h, bz, uv[0], uv[3], light, emit);
      b.quad();
    }
    if (y < b.minY) b.minY = y;
    if (y + 1 > b.maxY) b.maxY = y + 1;
  }

  // ------------------------------------------------------------ small geometry

  pushBox(x, y, z, sx, sy, sz, color, lightBoost = 1) {
    const base = this.solidCount;
    const need = (base + 36) * 6;
    if (need > this.solidVerts.length) {
      let size = this.solidVerts.length * 2;
      while (size < need) size *= 2;
      const next = new Float32Array(size);
      next.set(this.solidVerts.subarray(0, base * 6));
      this.solidVerts = next;
    }
    const v = this.solidVerts;
    const r = color[0] * lightBoost;
    const g = color[1] * lightBoost;
    const bl = color[2] * lightBoost;
    const x1 = x + sx;
    const y1 = y + sy;
    const z1 = z + sz;
    let o = base * 6;
    const vert = (px, py, pz, cr, cg, cb) => {
      v[o++] = px;
      v[o++] = py;
      v[o++] = pz;
      v[o++] = cr;
      v[o++] = cg;
      v[o++] = cb;
    };
    const shade = 0.72;
    // +x
    vert(x1, y, z1, r * shade, g * shade, bl * shade);
    vert(x1, y, z, r * shade, g * shade, bl * shade);
    vert(x1, y1, z, r * shade, g * shade, bl * shade);
    vert(x1, y1, z1, r * shade, g * shade, bl * shade);
    // -x
    vert(x, y, z, r * shade, g * shade, bl * shade);
    vert(x, y, z1, r * shade, g * shade, bl * shade);
    vert(x, y1, z1, r * shade, g * shade, bl * shade);
    vert(x, y1, z, r * shade, g * shade, bl * shade);
    // +y
    vert(x, y1, z1, r * lightBoost, g * lightBoost, bl * lightBoost);
    vert(x1, y1, z1, r * lightBoost, g * lightBoost, bl * lightBoost);
    vert(x1, y1, z, r * lightBoost, g * lightBoost, bl * lightBoost);
    vert(x, y1, z, r * lightBoost, g * lightBoost, bl * lightBoost);
    // -y
    vert(x, y, z, r * 0.5, g * 0.5, bl * 0.5);
    vert(x1, y, z, r * 0.5, g * 0.5, bl * 0.5);
    vert(x1, y, z1, r * 0.5, g * 0.5, bl * 0.5);
    vert(x, y, z1, r * 0.5, g * 0.5, bl * 0.5);
    // +z
    vert(x, y, z1, r * 0.86, g * 0.86, bl * 0.86);
    vert(x1, y, z1, r * 0.86, g * 0.86, bl * 0.86);
    vert(x1, y1, z1, r * 0.86, g * 0.86, bl * 0.86);
    vert(x, y1, z1, r * 0.86, g * 0.86, bl * 0.86);
    // -z
    vert(x1, y, z, r * 0.66, g * 0.66, bl * 0.66);
    vert(x, y, z, r * 0.66, g * 0.66, bl * 0.66);
    vert(x, y1, z, r * 0.66, g * 0.66, bl * 0.66);
    vert(x1, y1, z, r * 0.66, g * 0.66, bl * 0.66);
    this.solidCount = base + 24;
  }

  // ------------------------------------------------------------ camera

  updateCamera(cam) {
    const cp = Math.cos(cam.pitch);
    const sp = Math.sin(cam.pitch);
    const cy = Math.cos(cam.yaw);
    const sy = Math.sin(cam.yaw);
    const fwd = [-sy * cp, sp, -cy * cp];
    const right = [cy, 0, -sy];
    const up = [
      right[1] * fwd[2] - right[2] * fwd[1],
      right[2] * fwd[0] - right[0] * fwd[2],
      right[0] * fwd[1] - right[1] * fwd[0],
    ];
    this.forward = fwd;
    this.right = right;
    this.up = up;
    const fovy = ((cam.fov || 72) * Math.PI) / 180;
    const aspect = this.aspect || 1.6;
    perspective(this.proj, fovy, aspect, 0.08, 240);
    // view matrix, column-major. Its ROWS are right, up and -forward:
    //   [ rx ux -fx -dot(r,e) ]
    //   [ ry uy -fy -dot(u,e) ]
    //   [ rz uz -fz  dot(f,e) ]
    // (writing these as columns instead transposes the rotation, which mirrors
    // the whole world as soon as yaw or pitch is not zero)
    const v = this.view;
    v[0] = right[0];
    v[1] = up[0];
    v[2] = -fwd[0];
    v[3] = 0;
    v[4] = right[1];
    v[5] = up[1];
    v[6] = -fwd[1];
    v[7] = 0;
    v[8] = right[2];
    v[9] = up[2];
    v[10] = -fwd[2];
    v[11] = 0;
    v[12] = -(right[0] * cam.x + right[1] * cam.y + right[2] * cam.z);
    v[13] = -(up[0] * cam.x + up[1] * cam.y + up[2] * cam.z);
    v[14] = fwd[0] * cam.x + fwd[1] * cam.y + fwd[2] * cam.z;
    v[15] = 1;
    multiply(this.vp, this.proj, v);
    this.cam = cam;
  }

  // ------------------------------------------------------------ palette

  palette(cam, dayT, gravityUp) {
    const e = Math.sin((dayT - 0.25) * Math.PI * 2);
    const day = clamp(e * 1.6 + 0.5, 0, 1);
    const y = cam.y;
    const skyF = smoothstep(60, 70, y);
    const caveF = smoothstep(30, 16, y);

    const dayZenith = [0.27, 0.49, 0.78];
    const dayHorizon = [0.72, 0.82, 0.9];
    const nightZenith = [0.025, 0.033, 0.085];
    const nightHorizon = [0.075, 0.09, 0.16];
    const surfZ = mix3(nightZenith, dayZenith, day);
    const surfH = mix3(nightHorizon, dayHorizon, day);
    const surfSun = mix3([0.65, 0.35, 0.22], [1.0, 0.95, 0.8], day);
    const surfSunDir = [0.42, Math.max(-0.2, e), -0.55];
    const sl = Math.hypot(surfSunDir[0], surfSunDir[1], surfSunDir[2]) || 1;
    surfSunDir[0] /= sl;
    surfSunDir[1] /= sl;
    surfSunDir[2] /= sl;

    const skySky = {
      zenith: [0.022, 0.018, 0.075],
      horizon: [0.24, 0.18, 0.42],
      fog: [0.2, 0.16, 0.34],
      sun: [0.9, 0.85, 1.0],
      sunDir: surfSunDir,
      stars: 1,
      ambient: 0.85,
      cloudOpacity: 0,
      sunGlow: 0,
    };
    const caveSky = {
      zenith: [0.012, 0.011, 0.014],
      horizon: [0.02, 0.018, 0.02],
      fog: [0.022, 0.02, 0.022],
      sun: [0, 0, 0],
      sunDir: [0, 1, 0],
      stars: 0,
      ambient: 0.2,
      cloudOpacity: 0,
      sunGlow: 0,
    };
    const surfaceSky = {
      zenith: surfZ,
      horizon: surfH,
      fog: mix3(surfH, surfZ, 0.28),
      sun: surfSun,
      sunDir: surfSunDir,
      stars: 1 - day,
      ambient: 0.28 + 0.72 * day,
      cloudOpacity: 0.34 + 0.24 * day,
      sunGlow: 1,
    };

    let p = surfaceSky;
    if (caveF > 0.5) p = caveSky;
    else if (skyF > 0.5) p = skySky;

    let fogNear = 62;
    let fogFar = 165;
    if (p === caveSky) {
      fogNear = 8;
      fogFar = 48;
    } else if (p === skySky) {
      fogNear = 44;
      fogFar = 155;
    }
    if (gravityUp) p = { ...p, ambient: p.ambient * 0.95 };
    return { ...p, fogNear, fogFar };
  }

  // ------------------------------------------------------------ frame

  render(world, cam, time, opts = {}) {
    if (!this.ready) return;
    const gl = this.gl;
    this.resize();
    this.updateCamera(cam);
    const pal = this.palette(cam, opts.dayT !== undefined ? opts.dayT : 0.42, !!opts.gravityUp);
    this.sky = pal;
    this.ambient = pal.ambient;
    this.fog.near = pal.fogNear;
    this.fog.far = pal.fogFar;

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.clearColor(pal.fog[0], pal.fog[1], pal.fog[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // sunset sky replaces the default sky pass; drawn first, no depth write
    if (fxOn('sky')) this.drawSunsetSky(pal);
    else this.drawSky(pal, cam, time);
    if (fxOn('glow')) this.drawSunGlow(pal);
    if (fxOn('clouds')) this.drawClouds(pal, time);
    this.drawTerrain(world, cam, pal);

    // dynamic solid geometry: creatures, caches, bursts
    this.solidCount = 0;
    if (opts.enemies) this.drawEnemies(opts.enemies, time);
    if (opts.cache) this.drawCache(opts.cache, time);
    if (opts.bursts) this.drawBursts(opts.bursts);
    if (this.solidCount > 0) this.flushSolid(cam, pal);

    if (opts.target) this.drawOutline(opts.target);

    if (opts.dust !== false) this.drawDust(cam, time, pal, opts.gravityUp);
  }

  drawSunsetSky(pal) {
    const gl = this.gl;
    if (!this.pSunset) return;
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(this.pSunset);
    const u = this.uSunset;
    gl.uniform3f(u.uForward, this.forward[0], this.forward[1], this.forward[2]);
    gl.uniform3f(u.uRight, this.right[0], this.right[1], this.right[2]);
    gl.uniform3f(u.uUp, this.up[0], this.up[1], this.up[2]);
    gl.uniform1f(u.uAspect, this.aspect);
    gl.uniform1f(u.uTan, Math.tan((((this.cam && this.cam.fov) || 74) * Math.PI) / 360));
    gl.uniform3f(u.uSunDir, pal.sunDir[0], pal.sunDir[1], pal.sunDir[2]);
    gl.bindVertexArray(this.skyVAO);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
  }

  /**
   * Additive sun billboard: a camera-facing quad along the same sunDir the sky
   * shader uses, faded out as the sun sets. Drawn before clouds and terrain so
   * both occlude it; no extra framebuffer or post-processing pass.
   */
  drawSunGlow(pal) {
    const gl = this.gl;
    if (!this.pGlow || !pal.sunGlow || pal.sunDir[1] < -0.05) return;
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(this.pGlow);
    const u = this.uGlow;
    gl.uniformMatrix4fv(u.uVP, false, this.vp);
    gl.uniform3f(u.uCam, this.cam.x, this.cam.y, this.cam.z);
    gl.uniform3f(u.uSunDir, pal.sunDir[0], pal.sunDir[1], pal.sunDir[2]);
    gl.uniform1f(u.uAspect, this.aspect);
    gl.uniform1f(u.uSize, 0.8);
    const tint = mix3([1.0, 0.96, 0.88], pal.sun, 0.55);
    gl.uniform3f(u.uColor, tint[0], tint[1], tint[2]);
    gl.uniform1f(u.uIntensity, clamp(pal.sunDir[1] * 5 + 0.25, 0, 1) * 0.9);
    gl.bindVertexArray(this.skyVAO);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
  }

  /**
   * Loads the baked cloud texture, but only after the core game has finished
   * loading. Never touches the loading path: before `window.moopix.loaded`
   * this is a no-op, and the image decode happens off the critical path.
   */
  ensureClouds() {
    if (this.cloudState !== 'idle') return;
    if (typeof window === 'undefined' || !window.moopix || !window.moopix.loaded) return;
    this.cloudState = 'loading';
    const img = new Image();
    img.onload = () => {
      const gl = this.gl;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.bindTexture(gl.TEXTURE_2D, null);
      this.cloudTex = tex;
      this.cloudState = 'ready';
    };
    img.onerror = () => {
      this.cloudState = 'failed';
      console.warn('[fx] clouds: texture failed to load');
    };
    img.src = 'assets/clouds.png';
  }

  drawClouds(pal, time) {
    this.ensureClouds();
    const opacity = pal.cloudOpacity || 0;
    const gl = this.gl;
    if (!this.cloudTex || !this.pClouds || opacity <= 0) return;
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.pClouds);
    const u = this.uClouds;
    gl.uniform3f(u.uForward, this.forward[0], this.forward[1], this.forward[2]);
    gl.uniform3f(u.uRight, this.right[0], this.right[1], this.right[2]);
    gl.uniform3f(u.uUp, this.up[0], this.up[1], this.up[2]);
    gl.uniform1f(u.uAspect, this.aspect);
    gl.uniform1f(u.uTan, Math.tan((((this.cam && this.cam.fov) || 74) * Math.PI) / 360));
    gl.uniform1f(u.uTime, time);
    const tint = mix3([0.97, 0.95, 0.92], pal.sun, 0.18);
    const light = 0.3 + 0.8 * clamp(pal.ambient, 0, 1);
    gl.uniform3f(u.uTint, tint[0] * light, tint[1] * light, tint[2] * light);
    gl.uniform1f(u.uOpacity, opacity);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.cloudTex);
    gl.uniform1i(u.uClouds, 0);
    gl.bindVertexArray(this.skyVAO);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
  }

  drawSky(pal, cam, time) {
    const gl = this.gl;
    if (!this.pSky) return;
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(this.pSky);
    const u = this.uSky;
    gl.uniform3f(u.uForward, this.forward[0], this.forward[1], this.forward[2]);
    gl.uniform3f(u.uRight, this.right[0], this.right[1], this.right[2]);
    gl.uniform3f(u.uUp, this.up[0], this.up[1], this.up[2]);
    gl.uniform1f(u.uAspect, this.aspect);
    gl.uniform1f(u.uTan, Math.tan((((this.cam && this.cam.fov) || 72) * Math.PI) / 360));
    gl.uniform3f(u.uZenith, pal.zenith[0], pal.zenith[1], pal.zenith[2]);
    gl.uniform3f(u.uHorizon, pal.horizon[0], pal.horizon[1], pal.horizon[2]);
    gl.uniform3f(u.uSunDir, pal.sunDir[0], pal.sunDir[1], pal.sunDir[2]);
    gl.uniform3f(u.uSunColor, pal.sun[0], pal.sun[1], pal.sun[2]);
    gl.uniform1f(u.uStars, pal.stars);
    gl.uniform1f(u.uTime, time);
    gl.bindVertexArray(this.skyVAO);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
  }

  chunkVisible(chunk, cam) {
    if (!chunk || chunk.count === 0) return false;
    const cx = chunk.cx * CHUNK + CHUNK * 0.5;
    const cz = chunk.cz * CHUNK + CHUNK * 0.5;
    const cy = (chunk.minY + chunk.maxY) * 0.5;
    const dx = cx - cam.x;
    const dy = cy - cam.y;
    const dz = cz - cam.z;
    const r = 26 + (chunk.maxY - chunk.minY) * 0.5;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > this.fog.far + r) return false;
    if (dist > r) {
      const dot = dx * this.forward[0] + dy * this.forward[1] + dz * this.forward[2];
      // keep a wide cone so the world does not pop at the screen edges
      if (dot < -r * 1.2) return false;
    }
    return true;
  }

  drawTerrain(world, cam, pal) {
    const gl = this.gl;
    if (!this.pTerrain) return;
    gl.useProgram(this.pTerrain);
    const u = this.uTerrain;
    gl.uniformMatrix4fv(u.uVP, false, this.vp);
    gl.uniform3f(u.uCam, cam.x, cam.y, cam.z);
    gl.uniform1f(u.uAmbient, this.ambient);
    gl.uniform3f(u.uFog, pal.fog[0], pal.fog[1], pal.fog[2]);
    gl.uniform1f(u.uFogNear, pal.fogNear);
    gl.uniform1f(u.uFogFar, pal.fogFar);
    gl.uniform1f(u.uFxFog, fxOn('fog') ? 1 : 0);
    gl.uniform1f(u.uFxGlow, fxOn('glow') ? 1 : 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.uniform1i(u.uAtlas, 0);
    for (let i = 0; i < this.chunks.length; i++) {
      const chunk = this.chunks[i];
      if (!this.chunkVisible(chunk, cam)) continue;
      gl.bindVertexArray(chunk.vao);
      gl.drawElements(gl.TRIANGLES, chunk.count, gl.UNSIGNED_INT, 0);
    }
    gl.bindVertexArray(null);
  }

  drawEnemies(enemies, time) {
    for (const e of enemies) {
      if (!e.alive) continue;
      const d = e.def || {};
      const scale = d.scale || 1;
      const bob = Math.sin(time * 3 + (e.phase || 0)) * 0.06 * scale;
      const hurt = e.hurt > 0 ? 0.45 + 0.55 * Math.abs(Math.sin(e.hurt * 30)) : 0;
      const tint = (c) => [
        c[0] + (1 - c[0]) * hurt * 0.8,
        c[1] + (1 - c[1]) * hurt * 0.8,
        c[2] + (1 - c[2]) * hurt * 0.8,
      ];
      const body = tint(d.body || [0.4, 0.6, 0.3]);
      const head = tint(d.head || [0.5, 0.7, 0.35]);
      const x = e.x;
      const y = e.y;
      const z = e.z;
      const bodyH = 0.7 * scale;
      const bodyW = 0.72 * scale;
      this.pushBox(x - bodyW / 2, y + bob, z - bodyW / 2, bodyW, bodyH, bodyW, body);
      const headS = 0.5 * scale;
      this.pushBox(x - headS / 2, y + bodyH + bob, z - headS / 2, headS, headS, headS, head);
      // eyes facing the player, little glowing cubes
      const eyeC = d.eye || [1, 0.85, 0.3];
      const ex = Math.cos(e.facing || 0) * headS * 0.5;
      const ez = Math.sin(e.facing || 0) * headS * 0.5;
      this.pushBox(x + ex - 0.06, y + bodyH + bob + headS * 0.5, z + ez - 0.06, 0.12, 0.1, 0.12, eyeC, 1.4);
      // feet
      const foot = 0.16 * scale;
      const sway = Math.sin(time * 6 + (e.phase || 0)) * 0.12 * scale;
      this.pushBox(x - bodyW / 2, y, z - bodyW / 2 + sway, foot, 0.18 * scale, foot, body);
      this.pushBox(x + bodyW / 2 - foot, y, z - bodyW / 2 - sway, foot, 0.18 * scale, foot, body);
      if (d.wings) {
        const flap = Math.sin(time * 9 + (e.phase || 0)) * 0.3;
        const wc = d.accent || [0.6, 0.8, 1];
        this.pushBox(x - bodyW * 0.95, y + bodyH * 0.45 + bob + flap, z - 0.05, bodyW * 0.5, 0.1, bodyW * 0.9, wc);
        this.pushBox(x + bodyW * 0.45, y + bodyH * 0.45 + bob - flap, z - 0.05, bodyW * 0.5, 0.1, bodyW * 0.9, wc);
      }
    }
  }

  drawCache(cache, time) {
    const list = Array.isArray(cache) ? cache : [cache];
    for (const item of list) {
      const bob = Math.sin(time * 2.2 + item.age * 2) * 0.12;
      const pulse = 0.8 + 0.2 * Math.sin(time * 3.4);
      const c = [1.0 * pulse, 0.82 * pulse, 0.38 * pulse];
      this.pushBox(item.x - 0.22, item.y + bob, item.z - 0.22, 0.44, 0.44, 0.44, c, 1.25);
      this.pushBox(item.x - 0.32, item.y - 0.28 + bob, item.z - 0.32, 0.64, 0.16, 0.64, [0.85, 0.62, 0.25], 1.1);
    }
  }

  drawBursts(bursts) {
    for (const p of bursts) {
      if (p.life <= 0) continue;
      const s = p.size * Math.min(1, p.life / p.max);
      this.pushBox(p.x - s / 2, p.y - s / 2, p.z - s / 2, s, s, s, p.color, 1.2);
    }
  }

  flushSolid(cam, pal) {
    const gl = this.gl;
    if (!this.pSolid) return;
    gl.useProgram(this.pSolid);
    const u = this.uSolid;
    gl.uniformMatrix4fv(u.uVP, false, this.vp);
    gl.uniform3f(u.uCam, cam.x, cam.y, cam.z);
    gl.uniform3f(u.uFog, pal.fog[0], pal.fog[1], pal.fog[2]);
    gl.uniform1f(u.uFogNear, pal.fogNear);
    gl.uniform1f(u.uFogFar, pal.fogFar);
    gl.bindVertexArray(this.solidVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.solidVBO);
    const bytes = this.solidCount * 6 * 4;
    if (bytes > this.solidCapacity) {
      this.solidCapacity = this.solidVerts.byteLength;
      gl.bufferData(gl.ARRAY_BUFFER, this.solidCapacity, gl.DYNAMIC_DRAW);
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.solidVerts.subarray(0, this.solidCount * 6));
    gl.drawArrays(gl.TRIANGLES, 0, this.solidCount);
    gl.bindVertexArray(null);
  }

  drawOutline(target) {
    const gl = this.gl;
    if (!this.pLine) return;
    const x = target.x;
    const y = target.y;
    const z = target.z;
    const e = 0.004;
    const x0 = x - e;
    const x1 = x + 1 + e;
    const y0 = y - e;
    const y1 = y + 1 + e;
    const z0 = z - e;
    const z1 = z + 1 + e;
    const edges = [
      [x0, y0, z0, x1, y0, z0], [x1, y0, z0, x1, y0, z1], [x1, y0, z1, x0, y0, z1], [x0, y0, z1, x0, y0, z0],
      [x0, y1, z0, x1, y1, z0], [x1, y1, z0, x1, y1, z1], [x1, y1, z1, x0, y1, z1], [x0, y1, z1, x0, y1, z0],
      [x0, y0, z0, x0, y1, z0], [x1, y0, z0, x1, y1, z0], [x1, y0, z1, x1, y1, z1], [x0, y0, z1, x0, y1, z1],
    ];
    let o = 0;
    for (const e2 of edges) {
      this.outline[o++] = e2[0];
      this.outline[o++] = e2[1];
      this.outline[o++] = e2[2];
      this.outline[o++] = e2[3];
      this.outline[o++] = e2[4];
      this.outline[o++] = e2[5];
    }
    gl.useProgram(this.pLine);
    gl.uniformMatrix4fv(this.uLine.uVP, false, this.vp);
    gl.uniform4f(this.uLine.uColor, 0.06, 0.05, 0.04, 0.55);
    gl.bindVertexArray(this.lineVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineVBO);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.outline);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.LINES, 0, 24);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }

  drawDust(cam, time, pal, gravityUp) {
    const gl = this.gl;
    if (!this.pDust) return;
    gl.useProgram(this.pDust);
    const u = this.uDust;
    gl.uniformMatrix4fv(u.uVP, false, this.vp);
    gl.uniform3f(u.uCam, cam.x, cam.y, cam.z);
    gl.uniform1f(u.uTime, time);
    gl.uniform1f(u.uRange, 34);
    gl.uniform1f(u.uSize, 2.0);
    const sky = smoothstep(60, 70, cam.y);
    const cave = smoothstep(30, 16, cam.y);
    if (cave > 0.5) gl.uniform4f(u.uColor, 0.9, 0.7, 0.4, 0.5);
    else if (sky > 0.5) gl.uniform4f(u.uColor, 0.65, 0.95, 1.0, 0.75);
    else gl.uniform4f(u.uColor, 1.0, 0.96, 0.78, 0.3);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.depthMask(false);
    gl.bindVertexArray(this.dustVAO);
    gl.drawArrays(gl.POINTS, 0, this.dustCount);
    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  /** Spawns a short-lived cube burst at a world position. */
  burst(x, y, z, color, count = 8, speed = 3.2) {
    for (let i = 0; i < count; i++) {
      if (this.bursts.length > 120) this.bursts.shift();
      const a = Math.random() * Math.PI * 2;
      const up = Math.random();
      this.bursts.push({
        x,
        y,
        z,
        vx: Math.cos(a) * speed * (0.4 + Math.random()),
        vy: (0.6 + up) * speed * 0.7,
        vz: Math.sin(a) * speed * (0.4 + Math.random()),
        life: 0.45 + Math.random() * 0.4,
        max: 0.85,
        size: 0.08 + Math.random() * 0.12,
        color,
      });
    }
  }

  stepBursts(dt, gravity) {
    const g = gravity || -1;
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const p = this.bursts[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.bursts.splice(i, 1);
        continue;
      }
      p.vy += 9 * g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vx *= 1 - dt * 1.5;
      p.vz *= 1 - dt * 1.5;
    }
  }
}
