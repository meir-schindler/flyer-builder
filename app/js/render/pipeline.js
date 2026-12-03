// The render pipeline (one WebGL 2 context through three.js). For each visible layer, bottom to top:
//   source (Canvas 2D drawing, or a background shader) -> its effects -> blended onto the flyer.
// Then the global effects run and the result goes to the screen (preview) or is read back (export).
// Preview caches each layer's finished image until the layer (or the event text it shows) changes.
import * as THREE from 'three';
import { GLSL_COMMON, EFFECTS, BACKGROUNDS, BG_FRAG, BG_KINDS, bgMove, expandEffects, cutoutReach, CUTOUT_ROWS, CUTOUT_FRAG } from './effects.js';
import { drawLayer } from './layers2d.js';
import { hexToRgb } from '../core/color.js';
import { isAnimated } from '../core/mesh.js';
import { animateLayer, effectsMove, DEFAULT_DURATION } from '../core/anim.js';
import { Scene3D } from './scene3d.js';
import { resolveSurface } from '../core/surface.js';
import { sequenceAt } from '../core/events.js';
import { formatSize } from '../core/formats.js';

THREE.ColorManagement.enabled = false; // composite in sRGB, like design tools

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const COPY = 'void main() { gl_FragColor = T(vUv); }';
const BRIGHT = `uniform float u_threshold; void main() { vec4 c = T(vUv); float l = luma(unpm(c).rgb) * c.a;
  gl_FragColor = c * smoothstep(u_threshold, u_threshold + 0.25, l); }`;
const BLUR = `uniform vec2 u_dir; void main() { vec4 s = T(vUv) * 0.227;
  s += (T(vUv + u_dir * 1.385) + T(vUv - u_dir * 1.385)) * 0.316; s += (T(vUv + u_dir * 3.231) + T(vUv - u_dir * 3.231)) * 0.070;
  gl_FragColor = s; }`;
const ADDGLOW = `uniform sampler2D u_glow; uniform float u_strength; uniform vec3 u_tint;
  void main() { vec4 c = T(vUv); vec4 g = texture2D(u_glow, vUv) * u_strength; g.rgb *= u_tint;
  gl_FragColor = vec4(c.rgb + g.rgb, max(c.a, clamp(g.a, 0.0, 1.0))); }`;
// Place on surface: each flyer pixel looks up the point of the layer's finished flat picture that lands there
// (mirrors flatToSource / sphereToSource in core/surface.js). 4 samples per pixel smooth the edges.
const SURFACE = `uniform float u_mode; uniform mat3 u_inv, u_back; uniform vec3 u_view, u_rest;
  vec4 S(vec2 p) { // p: shares of the flyer, y down
    vec2 q;
    if (u_mode < 1.5) {
      vec3 s = u_inv * vec3(p, 1.0);
      if (s.z <= 1e-6) return vec4(0.0);
      q = s.xy / s.z;
    } else {
      float a = res.x / res.y;
      vec2 d = vec2(p.x - u_view.x, -(p.y / a - u_view.y)) / u_view.z;
      float k = dot(d, d);
      if (k >= 1.0) return vec4(0.0);
      float nz = sqrt(1.0 - k);
      vec3 m = u_back * vec3(d, nz);
      q = vec2(u_rest.x + atan(m.x, m.z) * u_rest.z, (u_rest.y - asin(clamp(m.y, -1.0, 1.0)) * u_rest.z) * a);
      if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) return vec4(0.0);
      return T(vec2(q.x, 1.0 - q.y)) * smoothstep(0.0, 0.12, nz); // soft at the ball's edge
    }
    if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) return vec4(0.0);
    return T(vec2(q.x, 1.0 - q.y));
  }
  void main() { vec2 p = vec2(vUv.x, 1.0 - vUv.y), e = 0.25 / res;
    gl_FragColor = 0.25 * (S(p + vec2(-e.x, -e.y)) + S(p + vec2(e.x, -e.y)) + S(p + vec2(-e.x, e.y)) + S(p + e)); }`;
export const BLENDS = ['normal', 'multiply', 'screen', 'add', 'overlay', 'soft-light', 'difference', 'lighten', 'darken'];
const COMPOSITE = `uniform sampler2D u_base; uniform float u_opacity, u_mode;
  vec3 B(vec3 b, vec3 s) {
    if (u_mode < 0.5) return s; if (u_mode < 1.5) return b * s; if (u_mode < 2.5) return b + s - b * s;
    if (u_mode < 3.5) return min(b + s, 1.0);
    if (u_mode < 4.5) return mix(2.0 * b * s, 1.0 - 2.0 * (1.0 - b) * (1.0 - s), step(0.5, b));
    if (u_mode < 5.5) return mix(b - (1.0 - 2.0 * s) * b * (1.0 - b), b + (2.0 * s - 1.0) * (sqrt(b) - b), step(0.5, s));
    if (u_mode < 6.5) return abs(b - s); if (u_mode < 7.5) return max(b, s); return min(b, s); }
  void main() { vec4 s = T(vUv) * u_opacity, b = texture2D(u_base, vUv);
    vec3 Cs = s.a > 0.0 ? s.rgb / s.a : vec3(0.0), Cb = b.a > 0.0 ? b.rgb / b.a : vec3(0.0);
    gl_FragColor = vec4(s.rgb * (1.0 - b.a) + b.rgb * (1.0 - s.a) + s.a * b.a * B(Cb, Cs), s.a + b.a * (1.0 - s.a)); }`;

const vec3 = hex => new THREE.Vector3(...hexToRgb(hex).map(v => v / 255));

export class Pipeline {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, preserveDrawingBuffer: true });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.setPixelRatio(1);
    this.renderer.autoClear = false;
    this.gl = this.renderer.getContext();
    this.maxTexture = this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE);
    this.scene = new THREE.Scene();
    this.camera = new THREE.Camera();
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.materials = new Map();
    this.pool = [];
    this.cache = new Map(); // layer id -> { key, rt }
    this.scratch = document.createElement('canvas');
    this.scratchTex = null;
    this.stats = { lastMs: 0, layersDrawn: 0 };
    this.scene3d = new Scene3D(this);
  }

  mat(id, frag, extra = {}) {
    let m = this.materials.get(id);
    if (!m) {
      const uniforms = { tex: { value: null }, res: { value: new THREE.Vector2() }, time: { value: 0 }, seed: { value: 0 }, phase: { value: 0 } };
      for (const k of Object.keys(extra)) uniforms[k] = { value: extra[k] };
      m = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: GLSL_COMMON + frag,
        depthTest: false, depthWrite: false, blending: THREE.NoBlending, transparent: false });
      this.materials.set(id, m);
    }
    return m;
  }

  rt(w, h) {
    const i = this.pool.findIndex(r => r.width === w && r.height === h);
    if (i >= 0) return this.pool.splice(i, 1)[0];
    return new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
  }
  release(rt) { if (rt) { this.pool.push(rt); while (this.pool.length > 12) this.pool.shift().dispose(); } }

  pass(material, input, target, uniforms = {}) {
    const u = material.uniforms;
    u.tex.value = input?.texture ?? input ?? null;
    u.res.value.set(target.width, target.height);
    for (const [k, v] of Object.entries(uniforms)) {
      if (!u[k]) u[k] = { value: v }; else u[k].value = v;
    }
    material.uniformsNeedUpdate = true;
    this.quad.material = material;
    this.renderer.setRenderTarget(target?.isWebGLRenderTarget ? target : null); // plain {width,height} = the screen
    this.renderer.render(this.scene, this.camera);
  }

  uniformsFor(def, params) {
    const u = {};
    for (const p of def.params) u['u_' + p.key] = p.type === 'color' ? vec3(params[p.key]) : +params[p.key];
    return u;
  }

  /** Effect-specific uniforms must exist when the shader first compiles; declare them up front. */
  effectMat(id) {
    const def = EFFECTS[id];
    const extra = {};
    for (const p of def.params) extra['u_' + p.key] = p.type === 'color' ? new THREE.Vector3() : 0;
    return this.mat('fx:' + id, def.frag, extra);
  }

  applyEffect(step, src, W, H, time, seed, phase = 0) {
    const def = EFFECTS[step.effect];
    if (def.passes === 'bloom') return this.bloom(step.params, src, W, H);
    if (def.passes === 'cutout') return this.cutout(step.params, src, W, H, step.anchor);
    const out = this.rt(W, H);
    this.pass(this.effectMat(step.effect), src, out, { ...this.uniformsFor(def, step.params), time, seed, phase });
    this.release(src);
    return out;
  }

  bloom(p, src, W, H) {
    const w = Math.max(1, Math.ceil(W / 4)), h = Math.max(1, Math.ceil(H / 4));
    let a = this.rt(w, h), b = this.rt(w, h);
    this.pass(this.mat('bright', BRIGHT, { u_threshold: 0 }), src, a, { u_threshold: p.threshold });
    const blur = this.mat('blur', BLUR, { u_dir: new THREE.Vector2() });
    const U = H / 1080;
    for (const r of [p.radius * 0.5, p.radius]) {
      this.pass(blur, a, b, { u_dir: new THREE.Vector2(r * U / 4 / w, 0) });
      this.pass(blur, b, a, { u_dir: new THREE.Vector2(0, r * U / 4 / h) });
    }
    const out = this.rt(W, H);
    this.pass(this.mat('addglow', ADDGLOW, { u_glow: null, u_strength: 0, u_tint: new THREE.Vector3() }), src, out,
      { u_glow: a.texture, u_strength: p.strength, u_tint: vec3(p.tint) });
    this.release(a); this.release(b); this.release(src);
    return out;
  }

  /** Paper cut-out: row distances, then the border under the layer. anchor = the layer's centre in px (y up), or none. */
  cutout(p, src, W, H, anchor = [0, 0]) {
    const r = cutoutReach(p) * H / 1080;
    const rows = this.rt(W, H), out = this.rt(W, H);
    this.pass(this.mat('cutrows', CUTOUT_ROWS, { u_r: 0 }), src, rows, { u_r: r, seed: 0 });
    const m = this.mat('cutout', CUTOUT_FRAG, { u_src: null, u_r: 0, u_width: 0, u_rough: 0, u_size: 0, u_variant: 0, u_color: new THREE.Vector3(), u_anchor: new THREE.Vector2() });
    this.pass(m, rows, out, { ...this.uniformsFor(EFFECTS.cutout, p), u_src: src.texture, u_r: r, u_anchor: new THREE.Vector2(anchor[0], anchor[1]), seed: 0 });
    this.release(rows); this.release(src);
    return out;
  }

  /** Place on surface: draw the layer's finished flat picture onto its pins or its ball (see core/surface.js). */
  surface(src, sf, W, H) {
    const out = this.rt(W, H);
    const m3 = a => new THREE.Matrix3().set(...a);
    const m = this.mat('surface', SURFACE, { u_mode: 0, u_inv: new THREE.Matrix3(), u_back: new THREE.Matrix3(), u_view: new THREE.Vector3(), u_rest: new THREE.Vector3() });
    this.pass(m, src, out, sf.mode === 1 ? { u_mode: 1, u_inv: m3(sf.inv) }
      : { u_mode: 2, u_back: m3(sf.back), u_view: new THREE.Vector3(sf.view.cx, sf.view.cy, sf.view.r), u_rest: new THREE.Vector3(sf.rest.cx, sf.rest.cy, sf.rest.r) });
    this.release(src);
    return out;
  }

  source(layer, W, H, env) {
    const out = this.rt(W, H);
    if (layer.type === 'model') return this.scene3d.render(layer, W, H, env, out);
    if (layer.type === 'background') {
      const d = layer.data, def = BACKGROUNDS[d.kind] ?? BACKGROUNDS.solid;
      const u = { u_kind: BG_KINDS.indexOf(d.kind), u_rect: new THREE.Vector4(layer.x - layer.w / 2, 1 - layer.y - layer.h / 2, layer.x + layer.w / 2, 1 - layer.y + layer.h / 2),
        u_move: new THREE.Vector3(...bgMove(layer, W / H)) }; // Move and Size carry the stars and clouds with the box
      for (const p of def.params) u['u_' + p.key] = p.type === 'color' ? vec3(d[p.key] ?? p.default) : +(d[p.key] ?? p.default);
      const extra = { u_kind: 0, u_rect: new THREE.Vector4(), u_move: new THREE.Vector3(1, 0, 0) };
      for (const k of ['c1', 'c2', 'c3']) extra['u_' + k] = new THREE.Vector3();
      for (const k of ['density', 'glints', 'scale', 'intensity', 'spread', 'grain', 'angle', 'variant']) extra['u_' + k] = 0;
      for (const k of Object.keys(extra)) if (!(k in u)) u[k] = extra[k];
      this.pass(this.mat('bg', BG_FRAG, extra), null, out, u);
      return out;
    }
    const c = this.scratch;
    if (c.width !== W || c.height !== H) {
      c.width = W; c.height = H;
      this.scratchTex?.dispose(); this.scratchTex = null;
    }
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    drawLayer(ctx, layer, W, H, env);
    if (!this.scratchTex) {
      this.scratchTex = new THREE.CanvasTexture(c);
      this.scratchTex.premultiplyAlpha = true;
      this.scratchTex.minFilter = THREE.LinearFilter; this.scratchTex.generateMipmaps = false;
    }
    this.scratchTex.needsUpdate = true;
    this.pass(this.mat('copy', COPY), this.scratchTex, out);
    return out;
  }

  /** Finished image of one layer (source + effects), cached for preview. */
  layerImage(layer, W, H, env, useCache) {
    const usesEvent = layer.type === 'text' || (layer.type === 'model' && layer.data.source === 'text');
    const moving = (layer.type === 'model' && isAnimated(layer.data)) || effectsMove(layer.effects);
    const key = useCache ? JSON.stringify([layer, W, H, env.version, usesEvent ? env.event : 0, layer.type === 'events' ? env.events : 0, moving ? [env.time, env.duration] : 0, layer.type === 'model' ? env.palette : 0]) : null;
    const hit = useCache && this.cache.get(layer.id);
    if (hit && hit.key === key) return { rt: hit.rt, cached: true };
    let img = this.source(layer, W, H, env);
    const empty = layer.type === 'image' && !layer.data.src; // a placeholder: effects would only smear it
    const anchor = [layer.x * W, (1 - layer.y) * H]; // the layer's centre, for effects whose texture should travel with it
    if (!empty) for (const step of expandEffects(layer.effects, env.palette, this.animCtx(env))) img = this.applyEffect({ ...step, anchor }, img, W, H, env.time ?? 0, env.seed ?? 0, this.animCtx(env).phase);
    if (layer._surf) img = this.surface(img, layer._surf, W, H);
    this.stats.layersDrawn++;
    if (useCache) { if (hit) this.release(hit.rt); this.cache.set(layer.id, { key, rt: img }); }
    return { rt: img, cached: useCache };
  }

  /** Render the whole doc at W×H. Returns a render target (caller releases it). */
  renderDoc(doc, W, H, env, useCache) {
    const t0 = performance.now();
    this.stats.layersDrawn = 0;
    let acc = this.rt(W, H);
    this.renderer.setRenderTarget(acc);
    const bg = hexToRgb(doc.background || '#000000');
    this.renderer.setClearColor(new THREE.Color(bg[0] / 255, bg[1] / 255, bg[2] / 255), 1);
    this.renderer.clear();
    const comp = this.mat('composite', COMPOSITE, { u_base: null, u_opacity: 1, u_mode: 0 });
    const live = new Set(), reel = formatSize(doc.format ?? {}).kind === 'reel';
    for (const raw of doc.layers) {
      if (!raw.visible) continue;
      live.add(raw.id);
      let layer = animateLayer(raw, env.time ?? 0, env.duration ?? DEFAULT_DURATION, env.fps);
      if (!(layer.opacity > 0.001)) continue; // hidden at this moment of a reveal
      if (layer.type === 'events' && layer.data?.mode === 'sequence') { // one date at a time in Reels (part of the cache key: redraws only while it changes)
        layer = { ...layer, data: { ...layer.data, seq: reel ? sequenceAt(doc.events?.length ?? 0, env.time ?? 0, env.duration ?? DEFAULT_DURATION) : null } };
      }
      const surf = resolveSurface(raw, layer, doc.layers, env.time ?? 0, env.duration ?? DEFAULT_DURATION, env.fps, W / H);
      if (surf) layer = { ...layer, _surf: surf }; // part of the cache key: a moving ball or pin redraws
      const { rt, cached } = this.layerImage(layer, W, H, env, useCache);
      const next = this.rt(W, H);
      this.pass(comp, rt, next, { u_base: acc.texture, u_opacity: layer.opacity ?? 1, u_mode: Math.max(0, BLENDS.indexOf(layer.blend || 'normal')) });
      this.release(acc);
      if (!cached) this.release(rt);
      acc = next;
    }
    if (useCache) for (const [id, v] of this.cache) if (!live.has(id)) { this.release(v.rt); this.cache.delete(id); }
    for (const step of expandEffects(doc.globalEffects, env.palette, this.animCtx(env))) acc = this.applyEffect(step, acc, W, H, env.time ?? 0, env.seed ?? 0, this.animCtx(env).phase);
    this.stats.lastMs = performance.now() - t0;
    return acc;
  }

  /** Preview: render at W×H and show it on the canvas. */
  preview(doc, W, H, env) {
    if (this.renderer.domElement.width !== W || this.renderer.domElement.height !== H) this.renderer.setSize(W, H, false);
    const rt = this.renderDoc(doc, W, H, env, true);
    this.renderer.setRenderTarget(null);
    this.pass(this.mat('copy', COPY), rt, { width: W, height: H });
    this.release(rt);
    return this.stats.lastMs;
  }

  /** Export: full-size render read back into a 2D canvas (top row first). */
  exportCanvas(doc, W, H, env) {
    if (W > this.maxTexture || H > this.maxTexture) throw new Error(`This graphics card handles at most ${this.maxTexture} px per side; ${W}×${H} is too big.`);
    const rt = this.renderDoc(doc, W, H, env, false);
    const px = new Uint8Array(W * H * 4);
    this.renderer.readRenderTargetPixels(rt, 0, 0, W, H, px);
    this.release(rt);
    while (this.pool.length) this.pool.pop().dispose(); // free full-size buffers
    const out = document.createElement('canvas');
    out.width = W; out.height = H;
    const img = new ImageData(W, H), row = W * 4;
    for (let y = 0; y < H; y++) img.data.set(px.subarray((H - 1 - y) * row, (H - y) * row), y * row);
    out.getContext('2d').putImageData(img, 0, 0);
    return out;
  }

  /** Where we are in the loop, for moving effects and Looks. */
  animCtx(env) {
    const D = env.duration ?? DEFAULT_DURATION, t = env.time ?? 0;
    return { phase: D > 0 ? (t / D) % 1 : 0, t, D, frame: Math.floor(t * (env.fps ?? 30) + 1e-6) };
  }

  clearCache() { for (const v of this.cache.values()) this.release(v.rt); this.cache.clear(); }
}
