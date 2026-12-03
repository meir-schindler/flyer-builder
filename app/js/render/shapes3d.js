// Procedural shapes for 3D layers, each centered with radius 1 and cached by its settings. The arc is the curved bar
// the hands cradle in example 1 (a partial torus with round ends).
import { loopRate } from '../core/anim.js';
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { MarchingCubes } from 'three/addons/objects/MarchingCubes.js';
import { noise3, normalizeInPlace } from '../core/mesh.js';
const TAU = Math.PI * 2;

export const SHAPES = { sphere: 'Sphere', arc: 'Arc', torus: 'Ring (torus)', torusKnot: 'Torus knot', capsule: 'Capsule', icosahedron: 'Icosahedron',
  crystal: 'Crystal', blob: 'Noise blob', ribbon: 'Twisted ribbon', helix: 'Helix', metaballs: 'Liquid metal' };

export const SHAPE_PARAMS = {
  arc: [{ key: 'arc', label: 'Arc (°)', min: 20, max: 340, step: 1, default: 200 }, { key: 'thickness', label: 'Thickness', min: 0.02, max: 0.35, step: 0.005, default: 0.09 }],
  torus: [{ key: 'thickness', label: 'Thickness', min: 0.02, max: 0.6, step: 0.005, default: 0.28 }],
  torusKnot: [{ key: 'p', label: 'Winds', min: 1, max: 6, step: 1, default: 2 }, { key: 'q', label: 'Loops', min: 1, max: 9, step: 1, default: 3 },
    { key: 'thickness', label: 'Thickness', min: 0.05, max: 0.5, step: 0.005, default: 0.28 }],
  blob: [{ key: 'wobble', label: 'Wobble', min: 0, max: 0.6, step: 0.01, default: 0.3 }, { key: 'detail', label: 'Detail', min: 0.5, max: 4, step: 0.05, default: 1.4 },
    { key: 'seed', label: 'Variation', min: 1, max: 50, step: 1, default: 7 }],
  ribbon: [{ key: 'twist', label: 'Twists', min: 0, max: 4, step: 0.05, default: 1.5 }, { key: 'width', label: 'Width', min: 0.1, max: 0.8, step: 0.01, default: 0.4 }],
  helix: [{ key: 'turns', label: 'Turns', min: 1, max: 10, step: 0.25, default: 4 }, { key: 'thickness', label: 'Thickness', min: 0.02, max: 0.3, step: 0.005, default: 0.09 }],
  metaballs: [{ key: 'balls', label: 'Drops', min: 2, max: 10, step: 1, default: 6 }, { key: 'seed', label: 'Variation', min: 1, max: 50, step: 1, default: 3 }],
};

const cache = new Map();
const param = (d, key) => d[key] ?? SHAPE_PARAMS[d.shape]?.find(p => p.key === key)?.default;

/** Geometry for the layer's shape (time moves the liquid metal only). */
export function shapeGeometry(d, time = 0, D = 0) {
  const shape = SHAPES[d.shape] ? d.shape : 'sphere';
  const params = (SHAPE_PARAMS[shape] ?? []).map(p => param({ ...d, shape }, p.key));
  const key = JSON.stringify([shape, params, shape === 'metaballs' ? [time, D] : 0]);
  if (cache.has(key)) return cache.get(key);
  if (cache.size > 40) { for (const [k, g] of cache) { g.dispose(); cache.delete(k); if (cache.size < 20) break; } }
  const g = finish(build(shape, { ...d, shape }, time, D));
  cache.set(key, g);
  return g;
}

function finish(g) {
  normalizeInPlace(g.attributes.position.array);
  g.attributes.position.needsUpdate = true;
  if (!g.attributes.normal || g.userData.recompute) g.computeVertexNormals();
  g.computeBoundingSphere(); g.computeBoundingBox();
  return g;
}

/** Positions only, welded, so normals come out smooth across UV seams. */
function welded(g) {
  const p = new THREE.BufferGeometry();
  p.setAttribute('position', g.attributes.position);
  if (g.index) p.setIndex(g.index);
  const w = mergeVertices(p, 1e-5);
  w.userData.recompute = true;
  return w;
}

function build(shape, d, time, D) {
  const P = k => param(d, k);
  switch (shape) {
    case 'arc': {
      const a = P('arc') * Math.PI / 180, t = P('thickness');
      const bar = new THREE.TorusGeometry(1, t, 32, Math.max(24, Math.round(a * 40)), a);
      bar.rotateZ(Math.PI / 2 - a / 2); // symmetric about the vertical, opening downward like a rainbow
      const caps = [Math.PI / 2 - a / 2, Math.PI / 2 + a / 2].map(ang => new THREE.SphereGeometry(t, 32, 16).translate(Math.cos(ang), Math.sin(ang), 0));
      return welded(mergeGeometries([bar, ...caps].map(x => x.toNonIndexed().deleteAttribute('uv')), false));
    }
    case 'torus': return welded(new THREE.TorusGeometry(0.7, P('thickness'), 64, 192));
    case 'torusKnot': return welded(new THREE.TorusKnotGeometry(0.7, P('thickness') * 0.7, 360, 48, P('p'), P('q')));
    case 'capsule': return welded(new THREE.CapsuleGeometry(0.45, 0.9, 24, 64, 1));
    case 'icosahedron': { const g = new THREE.IcosahedronGeometry(1, 0); g.userData.recompute = true; return g; }
    case 'crystal': {
      // a long hexagonal prism with pointed ends, faceted
      const pts = [new THREE.Vector2(0, -1.25), new THREE.Vector2(0.42, -0.65), new THREE.Vector2(0.42, 0.7), new THREE.Vector2(0, 1.35)];
      const g = new THREE.LatheGeometry(pts, 6).toNonIndexed();
      g.deleteAttribute('normal'); g.deleteAttribute('uv');
      g.rotateZ(0.18);
      return g;
    }
    case 'blob': {
      const g = welded(new THREE.SphereGeometry(1, 192, 144));
      const p = g.attributes.position.array, f = P('detail'), amt = P('wobble'), s = P('seed');
      for (let i = 0; i < p.length; i += 3) {
        const x = p[i], y = p[i + 1], z = p[i + 2];
        const n = noise3(x * f, y * f, z * f, s) * 0.65 + noise3(x * f * 2.1, y * f * 2.1, z * f * 2.1, s + 1) * 0.35;
        const k = 1 + amt * n;
        p[i] = x * k; p[i + 1] = y * k; p[i + 2] = z * k;
      }
      return g;
    }
    case 'ribbon': return ribbon(P('twist'), P('width'));
    case 'helix': {
      const turns = P('turns');
      const curve = new (class extends THREE.Curve {
        getPoint(t, out = new THREE.Vector3()) { const a = t * turns * Math.PI * 2; return out.set(Math.cos(a) * 0.55, (t - 0.5) * 2.2, Math.sin(a) * 0.55); }
      })();
      return welded(new THREE.TubeGeometry(curve, Math.round(turns * 90), P('thickness'), 24, false));
    }
    case 'metaballs': return metaballs(P('balls'), P('seed'), time, D);
    default: return welded(new THREE.SphereGeometry(1, 128, 96));
  }
}

/** A flattened tube following a gentle S curve, twisting along its length. */
function ribbon(twist, width) {
  const N = 240, M = 24, pos = [], idx = [];
  const path = t => new THREE.Vector3((t - 0.5) * 2.4, Math.sin(t * Math.PI * 2) * 0.35, Math.cos(t * Math.PI * 2) * 0.3);
  const up = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i <= N; i++) {
    const t = i / N, p = path(t), T = path(Math.min(1, t + 1e-3)).sub(path(Math.max(0, t - 1e-3))).normalize();
    const n = new THREE.Vector3().crossVectors(T, up).normalize(), b = new THREE.Vector3().crossVectors(n, T).normalize();
    const a = twist * Math.PI * 2 * t, ca = Math.cos(a), sa = Math.sin(a);
    for (let j = 0; j < M; j++) {
      const th = j / M * Math.PI * 2, u = Math.cos(th) * width, v = Math.sin(th) * 0.035;
      const x = u * ca - v * sa, y = u * sa + v * ca;
      pos.push(p.x + n.x * x + b.x * y, p.y + n.y * x + b.y * y, p.z + n.z * x + b.z * y);
    }
  }
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
    const a = i * M + j, b = (i + 1) * M + j, c = (i + 1) * M + (j + 1) % M, e = i * M + (j + 1) % M;
    idx.push(a, b, c, a, c, e);
  }
  // close the two ends with fans
  for (const [ring, flip] of [[0, true], [N, false]]) {
    const center = pos.length / 3, p = path(ring / N);
    pos.push(p.x, p.y, p.z);
    for (let j = 0; j < M; j++) { const a = ring * M + j, b = ring * M + (j + 1) % M; flip ? idx.push(center, b, a) : idx.push(center, a, b); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.userData.recompute = true;
  return g;
}

let mc = null;
/** Liquid-metal drops (marching cubes); they drift with time. */
function metaballs(count, seed, time, D) {
  const w = rad => loopRate(rad / TAU, D) * TAU; // whole cycles per loop
  mc ??= new MarchingCubes(64, new THREE.MeshBasicMaterial(), false, false, 60000);
  mc.reset();
  const strength = 1.2 / ((Math.sqrt(count) - 1) / 4 + 1);
  for (let i = 0; i < count; i++) {
    const r = k => noise3(i * 1.7 + k, seed * 0.37, k * 2.3, seed);
    const sp = 0.25 + 0.15 * (i % 3);
    const x = 0.5 + 0.17 * Math.sin(time * w(sp) + i * 2.1 + r(1) * 3);
    const y = 0.5 + 0.17 * Math.cos(time * w(sp * 0.8) + i * 1.3 + r(2) * 3);
    const z = 0.5 + 0.12 * Math.sin(time * w(sp * 0.6) + i * 0.7 + r(3) * 3);
    mc.addBall(x, y, z, strength * 1.4, 12);
  }
  mc.update();
  const n = mc.count;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(mc.geometry.attributes.position.array.slice(0, n * 3), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(mc.geometry.attributes.normal.array.slice(0, n * 3), 3));
  return g;
}
