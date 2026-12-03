// Library thumbnails for 3D models: each model is drawn once (soft studio light, three-quarter view) on a small
// WebGL canvas of its own, kept as a picture for the rest of the session. Reads: models.js (geometry).
// Writes: nothing stored. Assumes WebGL works; if not, the tile keeps its ⬢ icon.
import * as THREE from 'three';
import { loadModel } from './models.js';
import { cameraDistance } from '../core/mesh.js';

const SIZE = 192;
const pics = new Map(); // src -> Promise<string | null> (a PNG data URL)
let kit = null;

function setup() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xdfe4ff, 0x30283a, 1.6));
  const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(2, 3, 4); scene.add(key);
  const rim = new THREE.DirectionalLight(0xb9a6ff, 1.4); rim.position.set(-3, 1, -2); scene.add(rim);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 50);
  const d = cameraDistance(30, 1, 1.05, 1);
  camera.position.set(0, 0, d); camera.lookAt(0, 0, 0);
  const material = new THREE.MeshStandardMaterial({ color: 0xc9c4d8, roughness: 0.45, metalness: 0.15, side: THREE.DoubleSide });
  return { renderer, scene, camera, material };
}

/** A thumbnail picture (data URL) for a model reference, or null if the model or WebGL fails. Drawn once per session. */
export function modelThumb(src, library) {
  if (!pics.has(src)) pics.set(src, loadModel(src, library).then(geo => {
    if (!geo) return null;
    try {
      kit ??= setup();
      const mesh = new THREE.Mesh(geo, kit.material);
      mesh.rotation.set(0.25, -0.6, 0, 'YXZ');
      kit.scene.add(mesh);
      kit.renderer.setClearColor(0x000000, 0); kit.renderer.clear();
      kit.renderer.render(kit.scene, kit.camera);
      kit.scene.remove(mesh);
      return kit.renderer.domElement.toDataURL('image/png');
    } catch (e) { console.warn('Model thumbnail failed', src, e); return null; }
  }));
  return pics.get(src);
}
