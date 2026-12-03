// 3D model files for 3D layers: STL, GLB/glTF (self-contained, Draco too), OBJ, PLY and Draco .drc.
// Every file becomes one smooth BufferGeometry (positions only, merged, welded, normals recomputed: chrome needs
// smooth normals), centered with radius 1. Cached by reference; getModel() returns null while loading, then the
// library bumps its version so the flyer redraws.
// The "Original colors" look needs the file as it is instead: getOriginal() keeps the file's own scene (materials,
// textures, vertex colors), moved and scaled with exactly the same fit as the smooth geometry, cached the same way.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { normalizeInPlace, normalizer, fitTransform } from '../core/mesh.js';

let draco = null;
const dracoLoader = () => (draco ??= new DRACOLoader().setDecoderPath('vendor/three/addons/libs/draco/gltf/'));
const cache = new Map(); // src -> { geometry | null, error, name }

/** Smooth geometry for a model reference, or null while it loads (or if it failed: see modelStatus). */
export function getModel(src, library) {
  if (!src) return null;
  const hit = cache.get(src);
  if (hit) return hit.geometry;
  const info = library.assetInfo(src);
  const entry = { geometry: null, error: null, name: info?.name ?? src };
  cache.set(src, entry);
  if (!info) { entry.error = 'not found'; return null; }
  entry.promise = info.buffer().then(buf => parse(buf, info.name)).then(g => { entry.geometry = g; library.bump(); return g; })
    .catch(e => { entry.error = e?.message ?? e?.error ?? String(e); console.warn('Model failed', info.name, e); library.bump(); return null; });
  return null;
}

/** The same geometry as getModel, as a promise (null if it failed). */
export function loadModel(src, library) {
  const g = getModel(src, library);
  return g ? Promise.resolve(g) : cache.get(src)?.promise ?? Promise.resolve(null);
}

/** 'loading' | 'ready' | 'failed: …' for the inspector. */
export function modelStatus(src) {
  const e = cache.get(src);
  return !e ? 'not loaded' : e.geometry ? `ready (${(e.geometry.attributes.position.count).toLocaleString()} points)` : e.error ? 'failed: ' + e.error : 'loading…';
}

// ---------- the file as it is (Original colors look) ----------
const originals = new Map(); // src -> { done, root | null, plain, note, error, triangles, textures }

/** The file's own scene, centered with radius 1, or null while it loads. `plain: true` when the file has no colors
 *  of its own (or couldn't be read as it is): then the caller draws the smooth geometry in plain clay instead. */
export function getOriginal(src, library) {
  if (!src) return null;
  const hit = originals.get(src);
  if (hit) return hit.done ? hit : null;
  const info = library.assetInfo(src);
  const e = { done: false, root: null, plain: false, note: '', error: null };
  originals.set(src, e);
  if (!info) { Object.assign(e, { done: true, plain: true, error: 'not found' }); return e; }
  info.buffer().then(buf => parseOriginal(buf, info.name)).then(r => Object.assign(e, r))
    .catch(err => { e.plain = true; e.error = plainError(err); console.warn('Model (original colors) failed', info.name, err); })
    .finally(() => { e.done = true; library.bump(); });
  return null;
}

/** One line for the inspector about the Original colors look. */
export function originalStatus(src) {
  const e = originals.get(src);
  if (!e) return '';
  if (!e.done) return 'Loading the file\'s own colors… (big files take a few seconds)';
  if (e.error) return `Couldn't show this file's own colors (${e.error}): shown in plain clay instead.`;
  if (e.plain) return (e.note || 'This file has no colors of its own') + ': shown in plain clay. Pick another look for chrome and the rest.';
  return `Shown as the file has it: ${e.textures} texture${e.textures === 1 ? '' : 's'}, ${e.triangles.toLocaleString()} triangles.`;
}

const plainError = err => {
  const m = err?.message ?? String(err);
  if (/KTX2/i.test(m)) return 'it uses compressed KTX2 textures, which the builder can\'t read yet';
  if (/meshopt/i.test(m)) return 'it uses meshopt compression, which the builder can\'t read yet';
  return m;
};

const gltfParse = buf => new Promise((ok, fail) => new GLTFLoader().setDRACOLoader(dracoLoader()).parse(buf, '', ok, fail));

async function parseOriginal(buf, name) {
  const ext = name.split('.').pop().toLowerCase();
  let root;
  if (ext === 'glb' || ext === 'gltf') root = (await gltfParse(buf)).scene;
  else if (ext === 'obj') root = new OBJLoader().parse(new TextDecoder().decode(buf));
  else if (ext === 'ply') root = new THREE.Mesh(new PLYLoader().parse(buf), new THREE.MeshStandardMaterial({ roughness: 0.7 }));
  else return { plain: true, note: `${ext.toUpperCase()} files keep only the shape, no colors` };
  root.updateMatrixWorld(true);
  const meshes = [], textures = new Set();
  root.traverse(o => { if (o.isMesh && o.geometry?.attributes.position) meshes.push(o); });
  if (!meshes.length) throw new Error('no meshes in the file');
  let colored = false, triangles = 0;
  for (const m of meshes) {
    const mats = [m.material].flat(), c = m.geometry.attributes.color;
    triangles += Math.floor((m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3);
    for (const mat of mats) for (const k of ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) if (mat?.[k]) textures.add(mat[k]);
    if (mats.some(mat => mat?.map || mat?.emissiveMap || (mat?.color && mat.color.getHex() !== 0xffffff))) colored = true;
    if (c) {
      colored = true;
      // OBJ and PLY store vertex colors as seen on screen (sRGB); the 3D pass works in linear light (glTF already is)
      if (ext !== 'glb' && ext !== 'gltf') for (let i = 0; i < c.count; i++) for (let k = 0; k < 3; k++) c.setComponent(i, k, Math.pow(c.getComponent(i, k), 2.2));
      for (const mat of mats) if (mat) { mat.vertexColors = true; mat.needsUpdate = true; }
    }
  }
  if (!colored) return { plain: true, note: 'This file has no colors or textures of its own' };
  // the same center and radius as smooth() gets from these positions, so switching looks keeps the model in place
  let n = 0;
  for (const m of meshes) n += m.geometry.attributes.position.count;
  const pos = new Float32Array(n * 3), v = new THREE.Vector3();
  let j = 0;
  for (const m of meshes) {
    const a = m.geometry.attributes.position;
    for (let i = 0; i < a.count; i++, j += 3) { v.fromBufferAttribute(a, i).applyMatrix4(m.matrixWorld); pos[j] = v.x; pos[j + 1] = v.y; pos[j + 2] = v.z; }
  }
  const { scale, offset } = fitTransform(normalizer(pos));
  const fit = new THREE.Group();
  fit.scale.setScalar(scale);
  fit.position.set(...offset);
  fit.add(root);
  const wrap = new THREE.Group();
  wrap.add(fit);
  return { root: wrap, plain: false, triangles, textures: textures.size };
}

async function parse(buf, name) {
  const ext = name.split('.').pop().toLowerCase();
  if (ext === 'stl') return smooth([new STLLoader().parse(buf)]);
  if (ext === 'ply') return smooth([new PLYLoader().parse(buf)]);
  if (ext === 'obj') return fromObject(new OBJLoader().parse(new TextDecoder().decode(buf)));
  if (ext === 'drc') return smooth([await new Promise((ok, fail) => dracoLoader().parse(buf, ok, fail))]);
  if (ext === 'glb' || ext === 'gltf') {
    const loader = new GLTFLoader().setDRACOLoader(dracoLoader());
    const gltf = await new Promise((ok, fail) => loader.parse(buf, '', ok, fail));
    return fromObject(gltf.scene);
  }
  throw new Error('unknown model type .' + ext);
}

/** All meshes of a scene, in world space. */
function fromObject(root) {
  root.updateMatrixWorld(true);
  const geoms = [];
  root.traverse(o => {
    if (!o.isMesh || !o.geometry?.attributes.position) return;
    geoms.push(o.geometry.clone().applyMatrix4(o.matrixWorld));
  });
  if (!geoms.length) throw new Error('no meshes in the file');
  return smooth(geoms);
}

/** Positions only -> merged -> welded -> smooth normals -> centered, radius 1. */
export function smooth(geoms) {
  const parts = geoms.map(g => {
    const a = g.attributes.position, f = new Float32Array(a.count * 3); // plain floats (glTF may be interleaved or quantised)
    for (let i = 0; i < a.count; i++) { f[i * 3] = a.getX(i); f[i * 3 + 1] = a.getY(i); f[i * 3 + 2] = a.getZ(i); }
    const p = new THREE.BufferGeometry();
    p.setAttribute('position', new THREE.BufferAttribute(f, 3));
    if (g.index) p.setIndex(g.index);
    return p.index ? p.toNonIndexed() : p;
  });
  let g = parts.length === 1 ? parts[0] : mergeGeometries(parts, false);
  // Weld within a tolerance relative to the model size, so STL triangle soups become one smooth surface.
  g.computeBoundingSphere();
  const tol = Math.max(1e-6, g.boundingSphere.radius * 1e-5);
  g = mergeVertices(g, tol);
  normalizeInPlace(g.attributes.position.array);
  g.attributes.position.needsUpdate = true;
  g.computeVertexNormals();
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}
