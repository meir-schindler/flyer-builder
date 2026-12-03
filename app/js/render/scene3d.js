// Renders one 3D layer ("model" type). The object (a procedural shape, a model file or 3D text) is drawn with
// three.js into an MSAA render target the size of the layer's box, lit in linear light, then the PLACE pass puts it
// into the full-size layer image at the layer's box and rotation, tone-mapped and encoded (gamma 2.2), premultiplied.
// Additive looks (hologram, x-ray, wireframe, points) write light only; PLACE turns that light into alpha.
import { DEFAULT_DURATION } from '../core/anim.js';
import * as THREE from 'three';
import { cameraDistance, targetSize } from '../core/mesh.js';
import { getModel, getOriginal } from './models.js';
import { shapeGeometry } from './shapes3d.js';
import { textGeometry } from './text3d.js';
import { buildObject, buildOriginal } from './materials3d.js';

const PLACE = `uniform vec2 u_c, u_size; uniform float u_rot, u_exposure;
  vec3 knee(vec3 c) { return mix(c, 0.8 + 0.2 * (1.0 - exp(-(c - 0.8) / 0.2)), step(0.8, c)); }
  void main() {
    vec2 d = vUv * res - u_c; float c = cos(u_rot), s = sin(u_rot);
    vec2 uv = vec2(d.x * c - d.y * s, d.x * s + d.y * c) / u_size + 0.5;
    if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) { gl_FragColor = vec4(0.0); return; }
    vec4 p = T(uv);
    bool solid = p.a > 0.02;
    vec3 col = solid ? p.rgb / p.a : p.rgb;           // straight color, or pure light where nothing solid was drawn
    col = pow(knee(max(col * u_exposure, 0.0)), vec3(1.0 / 2.2));
    vec3 pm = col * (solid ? p.a : 1.0);
    float a = max(solid ? p.a : 0.0, max(pm.r, max(pm.g, pm.b)));
    gl_FragColor = vec4(pm, clamp(a, 0.0, 1.0));
  }`;

const BASE_FOV = 30; // degrees; the view of the layer's own box

export class Scene3D {
  constructor(pipeline) {
    this.p = pipeline;
    this.renderer = pipeline.renderer;
    const ext = this.renderer.extensions;
    this.type = ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float') ? THREE.HalfFloatType : THREE.UnsignedByteType;
    this.target = null;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.05, 50);
    this.pivot = new THREE.Group();
    this.scene.add(this.pivot);
  }

  msaa(w, h) {
    if (this.target && (this.target.width !== w || this.target.height !== h)) { this.target.dispose(); this.target = null; }
    this.target ??= new THREE.WebGLRenderTarget(w, h, { samples: 4, type: this.type, depthBuffer: true,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    return this.target;
  }

  /** The layer's geometry (radius 1, centered), or null while loading. */
  geometry(d, env) {
    if (d.source === 'file') return getModel(d.src, env.library);
    if (d.source === 'text') return textGeometry(d, env);
    return shapeGeometry(d, env.time ?? 0, env.duration ?? DEFAULT_DURATION);
  }

  /** Draw the layer into `out` (a W×H render target, cleared to transparent). */
  render(layer, W, H, env, out) {
    const r = this.renderer, d = layer.data;
    r.setRenderTarget(out); r.setClearColor(0x000000, 0); r.clear();
    let geo = null, orig = null;
    try {
      // Original colors: the file's own scene; files without colors of their own fall back to the smooth geometry (clay)
      if (d.look === 'original' && d.source === 'file') { orig = getOriginal(d.src, env.library); if (orig?.plain) { orig = null; geo = this.geometry(d, env); } }
      else geo = this.geometry(d, env);
    } catch (e) { console.warn('3D layer failed', layer.name, e); }
    if (!geo && !orig) return out;
    // Zoomed past the box, the object would be cut at the box's edges: render a frame `k` times larger around the box
    // (same camera spot, wider view, so the box's part looks exactly the same) and place that. k moves in half steps,
    // so an animated zoom doesn't make a new render target every frame.
    const zoom = d.zoom ?? 1, k = Math.min(4, Math.ceil(Math.max(1, zoom) * 2) / 2);
    const big = { ...layer, w: layer.w * k, h: layer.h * k };
    const { w, h } = targetSize(big, W, H, Math.min(4096, this.p.maxTexture));
    const t = env.time ?? 0;
    const distance = cameraDistance(BASE_FOV, w / h, zoom, 1);
    this.camera.fov = 2 * Math.atan(k * Math.tan(BASE_FOV * Math.PI / 360)) * 180 / Math.PI;
    const ctx = { env, renderer: r, time: t, loop: env.duration ?? DEFAULT_DURATION, scale: H / 1080, height: h, distance };
    const obj = orig ? buildOriginal(orig, d, ctx) : buildObject(geo, d, ctx);
    this.pivot.clear();
    this.pivot.add(obj.root);
    this.scene.environment = obj.environment ?? null;
    const D2R = Math.PI / 180;
    // turning and bobbing are ordinary animated settings now (Motion presets Turntable and Float; core/motion.js)
    this.pivot.rotation.set((d.pitch ?? 0) * D2R, (d.yaw ?? 0) * D2R, (d.roll ?? 0) * D2R, 'YXZ');
    if (d.axisTurn) this.pivot.rotateY(d.axisTurn * D2R); // Spin on its axis: round the model's own up axis, so a tilted planet stays tilted (surface.js poseMatrix)
    this.pivot.scale.set(d.mirror ? -1 : 1, 1, 1); // mirror: a right hand becomes a left hand (materials are two-sided)
    this.camera.aspect = w / h;
    this.camera.position.set(0, 0, distance);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();
    const target = this.msaa(w, h);
    r.setRenderTarget(target); r.setClearColor(0x000000, 0); r.clear();
    for (const l of obj.lights ?? []) this.scene.add(l); // fixed to the camera's world, not turning with the model
    r.render(this.scene, this.camera);
    for (const l of obj.lights ?? []) this.scene.remove(l);
    obj.dispose?.();
    const m = this.p.mat('place3d', PLACE, { u_c: new THREE.Vector2(), u_size: new THREE.Vector2(), u_rot: 0, u_exposure: 1 });
    this.p.pass(m, target.texture, out, { u_c: new THREE.Vector2(layer.x * W, (1 - layer.y) * H), u_size: new THREE.Vector2(Math.abs(layer.w) * W * k, Math.abs(layer.h) * H * k),
      u_rot: (layer.rotation || 0) * D2R, u_exposure: d.exposure ?? 1 });
    return out;
  }
}
