// Materials and looks for 3D layers, and the procedural reflection environment: a dark studio with glowing strips
// in the flyer's palette (no HDRI needed), pre-filtered with PMREM and cached by preset + palette. A preset may
// also be a built-in light map ("lib:env/….hdr"): loaded once, used after it arrives (neon strips until then).
// Colors are linear (palette hex made linear with gamma 2.2); scene3d's PLACE pass encodes them again.
import * as THREE from 'three';
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { linear } from '../core/mesh.js';

export const LOOKS3D = { chrome: 'Chrome', iridescent: 'Iridescent chrome', matcap: 'Matcap (flyer colors)', toon: 'Toon chrome bands',
  hologram: 'Hologram', xray: 'X-ray', wireframe: 'Wireframe glow', points: 'Point cloud (LiDAR)', original: 'Original colors (as the file has it)' };
/** Looks that only make sense for a model file (its own materials and textures). */
export const FILE_LOOKS = ['original'];
export const SURFACE_LOOKS = ['chrome', 'iridescent', 'matcap', 'toon'];
export const ENV_PRESETS = { neon: 'Neon strips (flyer colors)', studio: 'White studio', horizon: 'Horizon' };

const FALLBACK = ['#04030a', '#6a63e8', '#c7aee6', '#ff7a2a', '#ffffff']; // Violet Chrome: dark, main, accent, hot, light
export const paletteOf = env => FALLBACK.map((c, i) => env?.palette?.[i] ?? c);
const col = (hex, k = 1) => new THREE.Color(...linear(hex)).multiplyScalar(k);

// ---------- environment ----------
const SKY = {
  vertexShader: 'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform vec3 u_ground, u_sky, u_band; uniform float u_bandW;
    varying vec3 vDir;
    void main() { float y = normalize(vDir).y;
      vec3 c = mix(u_ground, u_sky, smoothstep(-0.25, 0.7, y)) + u_band * exp(-pow(y / u_bandW, 2.0));
      gl_FragColor = vec4(c, 1.0); }`,
};

function strip(scene, color, w, h, pos, k) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(k), side: THREE.DoubleSide }));
  m.position.set(...pos);
  m.lookAt(0, 0, 0);
  scene.add(m);
}

function envScene(preset, pal) {
  const [dark, main, accent, hot, light] = pal;
  const s = new THREE.Scene();
  const sky = (ground, top, band, bandW) => s.add(new THREE.Mesh(new THREE.SphereGeometry(20, 48, 24), new THREE.ShaderMaterial({ ...SKY, side: THREE.BackSide,
    uniforms: { u_ground: { value: ground }, u_sky: { value: top }, u_band: { value: band }, u_bandW: { value: bandW } } })));
  if (preset === 'studio') {
    sky(col('#000000'), col('#202024'), col('#ffffff', 0.15), 0.2);
    strip(s, col('#ffffff'), 10, 2.2, [0, 7, 3], 6);      // overhead softbox
    strip(s, col('#ffffff'), 1.5, 12, [-8, 1, 2], 4);     // left strip
    strip(s, col('#ffffff'), 1.2, 12, [8, 0, -1], 3);     // right strip
    strip(s, col('#ffffff'), 14, 1, [0, -2, -9], 1.5);    // back line
  } else if (preset === 'horizon') {
    sky(col(dark).lerp(col(hot), 0.25), col(main, 0.9), col(light, 2.5), 0.06);
    strip(s, col(light), 3, 1.2, [3, 5, 6], 4);          // sun glint
  } else { // neon (example 1): blue-violet and orange strips on black
    sky(col(dark, 0.6), col(main, 0.4), col(accent, 0.35), 0.12);
    strip(s, col(main), 2.2, 14, [-7, 1, 4], 5);          // big blue-violet strip, left
    strip(s, col(main), 12, 1.6, [0, 8, 1], 3.5);        // overhead, blue-violet
    strip(s, col(hot), 1.6, 12, [7, -1, 3], 5);           // orange strip, right
    strip(s, col(hot), 12, 1.2, [0, -7, 3], 2.5);        // orange from below
    strip(s, col(accent), 0.8, 10, [-3, 0, -8], 4);      // lavender rim from behind
    strip(s, col(light), 4, 0.6, [2, 4, 7], 3);          // small white key glint
  }
  return s;
}

const envCache = new Map();
let pmrem = null;
const hdrCache = new Map(); // "lib:env/x.hdr" -> { texture | null }
function lightMap(renderer, src, onReady) {
  let e = hdrCache.get(src);
  if (!e) {
    e = { texture: null };
    hdrCache.set(src, e);
    new HDRLoader().load('library/' + src.slice(4), tex => {
      pmrem ??= new THREE.PMREMGenerator(renderer);
      tex.mapping = THREE.EquirectangularReflectionMapping;
      const prev = renderer.getRenderTarget();
      e.texture = pmrem.fromEquirectangular(tex).texture;
      renderer.setRenderTarget(prev);
      tex.dispose();
      onReady?.();
    }, undefined, err => console.warn('Light map failed', src, err));
  }
  return e.texture;
}

export function environment(renderer, preset, pal, onReady) {
  if (preset?.startsWith('lib:')) { const t = lightMap(renderer, preset, onReady); if (t) return t; preset = 'neon'; }
  const key = JSON.stringify([preset, pal]);
  if (envCache.has(key)) return envCache.get(key);
  pmrem ??= new THREE.PMREMGenerator(renderer);
  const scene = envScene(preset, pal);
  const prev = renderer.getRenderTarget();
  const rt = pmrem.fromScene(scene, 0.02);
  renderer.setRenderTarget(prev);
  scene.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
  if (envCache.size >= 6) { const [k, v] = envCache.entries().next().value; v.dispose(); envCache.delete(k); }
  envCache.set(key, rt.texture);
  return rt.texture;
}

// ---------- matcap (drawn from the palette) ----------
const matcaps = new Map();
function matcapTexture(pal, tint) {
  const key = JSON.stringify([pal, tint]);
  if (matcaps.has(key)) return matcaps.get(key);
  const [dark, main, accent, hot, light] = pal.map(c => lin8(c, tint));
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  let gr = g.createRadialGradient(100, 90, 4, 128, 128, 128);
  gr.addColorStop(0, light); gr.addColorStop(0.25, accent); gr.addColorStop(0.65, main); gr.addColorStop(1, dark);
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  gr = g.createRadialGradient(200, 210, 10, 200, 210, 120); // hot rim light, lower right
  gr.addColorStop(0, hot); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.globalCompositeOperation = 'lighter'; g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  if (matcaps.size > 8) { const [k, v] = matcaps.entries().next().value; v.dispose(); matcaps.delete(k); }
  matcaps.set(key, t);
  return t;
}
/** A palette color as a linear-light CSS color (the canvas is read as linear), times the tint. */
function lin8(hex, tint = '#ffffff') {
  const a = linear(hex), t = linear(tint);
  return `rgb(${a.map((v, i) => Math.round(Math.min(1, v * t[i]) * 255)).join(',')})`;
}

// ---------- overlays (structured light, laser slice, contour lines), shared by every surface look ----------
export const OVERLAY_DEFAULTS = {
  stripes: { on: false, freq: 9, width: 0.5, angle: 0, yaw: 35, speed: 0, strength: 0.85 },
  laser: { on: false, pos: 0, angle: 0, width: 0.02, speed: 0, cut: false, color: '#ff3d3d' },
  contour: { on: false, freq: 14, angle: 0, width: 1, color: '#ffffff' },
};
// uLoop = loop length (s). LR snaps an angular speed (rad/s), LC a speed in cycles/s, to whole cycles per loop,
// so everything that moves repeats exactly when a Reel loops (same rule as loopRate in core/anim.js).
const LOOP_GLSL = `uniform float uLoop;
float LC(float c) { if (uLoop <= 0.0 || c == 0.0) return c; float n = floor(c * uLoop + 0.5); return (n == 0.0 ? sign(c) : n) / uLoop; }
float LR(float w) { return LC(w / 6.28318530718) * 6.28318530718; }
`;
const OVERLAY_GLSL = LOOP_GLSL + `
uniform float uTime; uniform vec4 uStripe, uStripe2, uLaser, uLaser2, uContour; uniform vec3 uLaserColor, uContourColor;
vec3 overlays(vec3 col, vec3 wp, vec3 n) {
  if (uStripe.x > 0.5) { // projector beside the camera: stripes bend over the surface
    vec3 dir = normalize(vec3(sin(uStripe2.y), 0.0, cos(uStripe2.y)));
    vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), dir)), up = cross(dir, side);
    float u = dot(wp, side * cos(uStripe2.x) + up * sin(uStripe2.x)) * uStripe.y + uTime * LC(uStripe2.z);
    float f = fract(u), aa = fwidth(u) * 1.2 + 1e-4;
    float s = smoothstep(0.0, aa, f) * (1.0 - smoothstep(uStripe.z - aa, uStripe.z + aa, f));
    float facing = clamp(dot(n, dir) * 0.7 + 0.3, 0.0, 1.0);
    col = mix(col, col * s * 1.8 + vec3(s * 0.3 * facing), uStripe.w);
  }
  if (uContour.x > 0.5) {
    float f = dot(wp, vec3(sin(uContour.w), cos(uContour.w), 0.0)) * uContour.y;
    float dI = 0.5 - abs(fract(f) - 0.5), aa = fwidth(f) + 1e-4;
    col = mix(col, uContourColor * 1.4, 1.0 - smoothstep(aa * uContour.z * 0.5, aa * (uContour.z * 0.5 + 1.0), dI));
  }
  if (uLaser.x > 0.5) {
    float h = uLaser.y + (uLaser.w > 0.0 ? sin(uTime * LR(uLaser.w * 1.5)) * 0.9 : 0.0);
    float dist = dot(wp, vec3(sin(uLaser2.x), cos(uLaser2.x), 0.0)) - h, w = uLaser.z;
    if (uLaser2.y > 0.5 && dist > w * 1.5) discard;
    col += uLaserColor * (exp(-dist * dist / (w * w)) * 5.0 + exp(-abs(dist) / (w * 5.0)) * 0.4);
  }
  return col;
}`;

function overlayUniforms(d, t, D = 0) {
  const S = { ...OVERLAY_DEFAULTS.stripes, ...d.stripes }, L = { ...OVERLAY_DEFAULTS.laser, ...d.laser }, C = { ...OVERLAY_DEFAULTS.contour, ...d.contour };
  const R = Math.PI / 180, v = x => ({ value: x });
  return { uTime: v(t), uLoop: v(D), uStripe: v(new THREE.Vector4(+!!S.on, S.freq, S.width, S.strength)), uStripe2: v(new THREE.Vector4(S.angle * R, S.yaw * R, S.speed, 0)),
    uLaser: v(new THREE.Vector4(+!!L.on, L.pos, L.width, L.speed)), uLaser2: v(new THREE.Vector4(L.angle * R, +!!L.cut, 0, 0)), uLaserColor: v(col(L.color)),
    uContour: v(new THREE.Vector4(+!!C.on, C.freq, C.width, C.angle * R)), uContourColor: v(col(C.color)) };
}
const hasOverlay = d => !!(d.stripes?.on || d.laser?.on || d.contour?.on);

/** Add the overlays to a built-in three.js material (physical, matcap). */
function withOverlays(mat, d, t, D) {
  if (!hasOverlay(d)) return mat;
  const U = overlayUniforms(d, t, D);
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = 'varying vec3 vWP; varying vec3 vWN;\n' + sh.vertexShader.replace('#include <project_vertex>',
      '#include <project_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = 'varying vec3 vWP; varying vec3 vWN;\n' + OVERLAY_GLSL + '\n' + sh.fragmentShader.replace('#include <dithering_fragment>',
      'gl_FragColor.rgb = overlays(gl_FragColor.rgb, vWP, normalize(vWN));\n#include <dithering_fragment>');
  };
  mat.customProgramCacheKey = () => 'overlays1';
  return mat;
}

// ---------- custom looks ----------
const VERT = `attribute vec3 bary; varying vec3 vWP, vWN, vBary;
  void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWP = w.xyz; vWN = normalize(mat3(modelMatrix) * normal); vBary = bary;
    gl_Position = projectionMatrix * viewMatrix * w; }`;
const FRAG_HEAD = 'varying vec3 vWP, vWN, vBary;\n' + OVERLAY_GLSL + `
  uniform vec3 uC0, uC1, uC2, uC3, uC4, uTint; uniform float uBands, uLine;
  float fres(float p) { vec3 V = normalize(cameraPosition - vWP); return pow(1.0 - abs(dot(normalize(vWN), V)), p); }`;
const FRAGS = {
  // reflection direction -> posterized palette bands: orange "ground" below the horizon, blue-violet "sky" above
  toon: `void main() { vec3 V = normalize(vWP - cameraPosition), N = normalize(vWN); if (!gl_FrontFacing) N = -N;
    vec3 R = reflect(V, N); float t = clamp(R.y * 0.5 + 0.5 + R.x * 0.08, 0.0, 1.0);
    t = floor(t * uBands) / max(1.0, uBands - 1.0);
    vec3 c = t < 0.3 ? mix(uC0, uC3, t / 0.3) : t < 0.55 ? mix(uC3, uC1, (t - 0.3) / 0.25) : t < 0.8 ? mix(uC1, uC2, (t - 0.55) / 0.25) : mix(uC2, uC4, (t - 0.8) / 0.2);
    c = c * uTint + uC2 * step(0.75, fres(3.0)) * 0.6;
    gl_FragColor = vec4(overlays(c, vWP, N), 1.0); }`,
  hologram: `void main() { float scan = 0.5 + 0.5 * sin(vWP.y * 90.0 - uTime * LR(5.0));
    float band = exp(-pow((fract(vWP.y * 0.35 - uTime * LC(0.25)) - 0.5) * 9.0, 2.0));
    float flick = 0.88 + 0.12 * sin(uTime * LR(41.0)) * sin(uTime * LR(13.0));
    vec3 c = (uC1 * uTint * (0.1 + scan * 0.18) + uC2 * fres(2.0) * 1.6 + uC4 * band * 0.5) * flick * (gl_FrontFacing ? 1.0 : 0.5);
    gl_FragColor = vec4(c, 0.0); }`,
  xray: `void main() { gl_FragColor = vec4((uC2 * 0.4 + uC4 * 0.6) * uTint * (fres(1.6) * 1.3 + 0.03), 0.0); }`,
  wireframe: `void main() { vec3 a = smoothstep(vec3(0.0), fwidth(vBary) * uLine, vBary); float e = 1.0 - min(a.x, min(a.y, a.z));
    vec3 c = uC2 * uTint * (e * 1.1 + fres(2.5) * 0.1) * (gl_FrontFacing ? 1.0 : 0.25);
    gl_FragColor = vec4(c, 0.0); }`,
};
const ADDITIVE = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };

function paletteUniforms(pal, d) {
  const v = x => ({ value: x });
  return { uC0: v(col(pal[0])), uC1: v(col(pal[1])), uC2: v(col(pal[2])), uC3: v(col(pal[3])), uC4: v(col(pal[4])), uTint: v(col(d.tint ?? '#ffffff')),
    uBands: v(d.bands ?? 5), uLine: v(1) };
}

/** Each triangle's corners get (1,0,0), (0,1,0), (0,0,1): the wireframe shader draws lines where one is near 0. */
const baryCache = new WeakMap();
function withBary(geo) {
  if (baryCache.has(geo)) return baryCache.get(geo);
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  const n = g.attributes.position.count, b = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) b[i * 3 + (i % 3)] = 1;
  g.setAttribute('bary', new THREE.BufferAttribute(b, 3));
  baryCache.set(geo, g);
  return g;
}

/** Points spread evenly over the surface (cached per geometry and count). */
const pointCache = new WeakMap();
function surfacePoints(geo, count) {
  let byCount = pointCache.get(geo);
  if (!byCount) pointCache.set(geo, byCount = new Map());
  if (byCount.has(count)) return byCount.get(count);
  const sampler = new MeshSurfaceSampler(new THREE.Mesh(geo)).build();
  const pos = new Float32Array(count * 3), p = new THREE.Vector3();
  for (let i = 0; i < count; i++) { sampler.sample(p); pos.set([p.x, p.y, p.z], i * 3); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  for (const [k, old] of byCount) { old.dispose(); byCount.delete(k); }
  byCount.set(count, g);
  return g;
}
const POINTS_VERT = `uniform float uSize; varying vec3 vWP; varying float vDepth;
  void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWP = w.xyz; vec4 mv = viewMatrix * w; vDepth = -mv.z;
    gl_Position = projectionMatrix * mv; gl_PointSize = uSize; }`;
const POINTS_FRAG = LOOP_GLSL + `uniform vec3 uC1, uC2, uC4, uTint; uniform float uTime, uCam; varying vec3 vWP; varying float vDepth;
  void main() { float r = length(gl_PointCoord - 0.5); if (r > 0.5) discard;
    float a = smoothstep(0.5, 0.15, r);
    float sweepY = fract(uTime * LC(0.2)) * 2.8 - 1.4;
    float sweep = exp(-pow((vWP.y - sweepY) / 0.07, 2.0));
    float depth = clamp(1.25 - (vDepth - uCam + 1.0) * 0.45, 0.25, 1.0);
    vec3 c = (uC2 * uTint * 0.7 * depth + mix(uC1, uC4, 0.5) * sweep * 2.5) * a;
    gl_FragColor = vec4(c, 0.0); }`;

// ---------- looks ----------
function surfaceMaterial(d, ctx, pal) {
  const look = d.look ?? 'chrome';
  if (look === 'matcap') return withOverlays(new THREE.MeshMatcapMaterial({ matcap: matcapTexture(pal, d.tint ?? '#ffffff'), side: THREE.DoubleSide }), d, ctx.time, ctx.loop);
  const m = new THREE.MeshPhysicalMaterial({ color: col(d.tint ?? '#ffffff'), metalness: 1, roughness: d.roughness ?? 0.12,
    clearcoat: 0.5, clearcoatRoughness: 0.04, envMapIntensity: 1.25, side: THREE.DoubleSide });
  if (look === 'iridescent') Object.assign(m, { iridescence: 1, iridescenceIOR: 1.35, iridescenceThicknessRange: [250, 1000], metalness: 0.35, roughness: Math.min(0.5, d.roughness ?? 0.12), clearcoat: 1 });
  return withOverlays(m, d, ctx.time, ctx.loop);
}

// ---------- original colors: the file's own materials, lit like a photo studio ----------
let studioLights = null;
/** Soft fill from above and below plus a key light from the upper left of the camera (lights stay put while the model turns). */
function lights() {
  if (studioLights) return studioLights;
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(-2.5, 3, 4);
  const rim = new THREE.DirectionalLight(0xffffff, 0.8);
  rim.position.set(3, 1, -3);
  return (studioLights = [key, rim, new THREE.HemisphereLight(0xffffff, 0x303034, 0.9)]);
}
const ORIGINAL_ENV = 'studio';

/** The file as it is (from models.getOriginal): its own materials, a studio environment and lights. Nothing to dispose: the scene is cached. */
export function buildOriginal(model, d, ctx) {
  const environmentMap = environment(ctx.renderer, d.envPreset ?? ORIGINAL_ENV, paletteOf(ctx.env), () => ctx.env?.library?.bump());
  return { root: model.root, environment: environmentMap, lights: lights() };
}

/** Mesh (and environment) for one render. ctx: { env, renderer, time, loop, scale, height, distance }. */
export function buildObject(geo, d, ctx) {
  const pal = paletteOf(ctx.env), look = d.look ?? 'chrome';
  const root = new THREE.Group();
  let mat, environmentMap = null;
  if (look === 'points') {
    const count = Math.round(2000 + (d.pointDensity ?? 0.5) * 78000);
    mat = new THREE.ShaderMaterial({ vertexShader: POINTS_VERT, fragmentShader: POINTS_FRAG, ...ADDITIVE,
      uniforms: { ...paletteUniforms(pal, d), uTime: { value: ctx.time }, uLoop: { value: ctx.loop ?? 0 }, uSize: { value: Math.max(1, (d.pointSize ?? 2) * ctx.scale) }, uCam: { value: ctx.distance ?? 4 } } });
    root.add(new THREE.Points(surfacePoints(geo, count), mat));
  } else if (FRAGS[look]) {
    const U = { ...paletteUniforms(pal, d), ...overlayUniforms(d, ctx.time, ctx.loop) };
    U.uLine.value = (d.lineWidth ?? 1.2) * ctx.scale;
    const extra = look === 'toon' ? { side: THREE.DoubleSide } : look === 'xray' ? { ...ADDITIVE, side: THREE.DoubleSide, depthTest: false } : { ...ADDITIVE, side: THREE.DoubleSide };
    mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG_HEAD + FRAGS[look], uniforms: U, ...extra });
    root.add(new THREE.Mesh(look === 'wireframe' ? withBary(geo) : withDummyBary(geo), mat));
  } else if (look === 'original') { // no colors of its own (a shape, 3D text, STL, plain OBJ): plain clay in the same light
    mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(...linear('#d9d4cb')).multiply(col(d.tint ?? '#ffffff')), roughness: 0.65, side: THREE.DoubleSide });
    root.add(new THREE.Mesh(geo, mat));
    environmentMap = environment(ctx.renderer, d.envPreset ?? ORIGINAL_ENV, pal, () => ctx.env?.library?.bump());
    return { root, environment: environmentMap, lights: lights(), dispose: () => mat.dispose() };
  } else {
    mat = surfaceMaterial(d, ctx, pal);
    root.add(new THREE.Mesh(geo, mat));
    if (mat.isMeshPhysicalMaterial) environmentMap = environment(ctx.renderer, d.envPreset ?? 'neon', pal, () => ctx.env?.library?.bump());
  }
  return { root, environment: environmentMap, dispose: () => mat.dispose() };
}

/** The custom vertex shader reads a 'bary' attribute; looks that don't need it get a constant one. */
function withDummyBary(geo) {
  if (!geo.attributes.bary) geo.setAttribute('bary', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 3).fill(1), 3));
  return geo;
}
