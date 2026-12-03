// Pure maths for 3D layers (no three.js): bounds and normalizing of vertex positions, camera fit, the layer's pixel
// rect, glyph layout for 3D text and the deterministic noise used by procedural shapes. Tested in tests/core.test.mjs.

/** Axis-aligned bounds of a flat [x,y,z, x,y,z, ...] array. */
export function bounds(pos) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 2 < pos.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = pos[i + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }
  return { min, max };
}

/** Center (bounds center) and the scale that puts every vertex within radius 1 of it. */
export function normalizer(pos) {
  if (pos.length < 3) return { center: [0, 0, 0], scale: 1 };
  const { min, max } = bounds(pos);
  const center = [0, 1, 2].map(k => (min[k] + max[k]) / 2);
  let r2 = 0;
  for (let i = 0; i + 2 < pos.length; i += 3) {
    const dx = pos[i] - center[0], dy = pos[i + 1] - center[1], dz = pos[i + 2] - center[2];
    r2 = Math.max(r2, dx * dx + dy * dy + dz * dz);
  }
  return { center, scale: r2 > 0 ? 1 / Math.sqrt(r2) : 1 };
}

/** Apply a normalizer in place (positions become centered, radius 1). Returns the array. */
export function normalizeInPlace(pos, n = normalizer(pos)) {
  for (let i = 0; i + 2 < pos.length; i += 3) for (let k = 0; k < 3; k++) pos[i + k] = (pos[i + k] - n.center[k]) * n.scale;
  return pos;
}

/** The same fit as normalizeInPlace, as an object transform (p' = p * scale + offset), for scenes drawn as they are. */
export function fitTransform(n) {
  return { scale: n.scale, offset: n.center.map(c => -c * n.scale) };
}

/** Camera distance so a sphere of `radius` fits a perspective view (vertical fov in degrees) at this aspect. */
export function cameraDistance(fovDeg, aspect, zoom = 1, radius = 1) {
  const v = fovDeg * Math.PI / 180;
  const hfov = 2 * Math.atan(Math.tan(v / 2) * aspect);
  const fit = Math.min(v, hfov);
  return radius / Math.sin(fit / 2) / Math.max(0.05, zoom);
}

/** Pixel size of a layer's own render (its box at W×H), capped to `max` per side, aspect kept. */
export function targetSize(layer, W, H, max = 4096) {
  let w = Math.max(1, Math.round(Math.abs(layer.w) * W)), h = Math.max(1, Math.round(Math.abs(layer.h) * H));
  const k = Math.min(1, max / Math.max(w, h));
  if (k < 1) { w = Math.max(1, Math.floor(w * k)); h = Math.max(1, Math.floor(h * k)); }
  return { w, h };
}

/** x offsets of glyphs from their advances (font units) with tracking in em; returns { xs, width }. */
export function layoutGlyphs(advances, unitsPerEm, tracking = 0) {
  const xs = [];
  let x = 0;
  advances.forEach((a, i) => {
    xs.push(x);
    x += a + (i < advances.length - 1 ? tracking * unitsPerEm : 0);
  });
  return { xs, width: x };
}

/** Bends flat x,y,z positions round a circle in place, like 2D Curve: curve −1…1 (right arches up, left bends down,
 *  ±1 wraps a full ring), width = the text's widest line (same units), centered on x = 0, baseline near y = 0.
 *  normals (optional, same layout) turn with the surface so the shading stays right. */
export function bendInPlace(pos, curve, width, normals = null) {
  const c = Math.max(-1, Math.min(1, +curve || 0));
  if (Math.abs(c) < 0.005 || !(width > 0)) return pos;
  const s = Math.sign(c), R = width / (Math.abs(c) * 2 * Math.PI);
  for (let i = 0; i < pos.length; i += 3) {
    const a = pos[i] / R, r = R + s * pos[i + 1];
    pos[i] = r * Math.sin(a);
    pos[i + 1] = s * (r * Math.cos(a) - R);
    if (normals) {
      const nx = normals[i], ny = normals[i + 1], ca = Math.cos(a), sa = Math.sin(a);
      normals[i] = nx * ca + s * ny * sa;
      normals[i + 1] = -s * nx * sa + ny * ca;
    }
  }
  return pos;
}

/** Signed area of a closed 2D polygon [[x,y], ...] (positive = counter-clockwise with y up). */
export function signedArea(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j][0] - pts[i][0]) * (pts[j][1] + pts[i][1]);
  return a / 2;
}

/** Deterministic value noise in 3D (range about -1..1), for the blob shape. */
export function noise3(x, y, z, seed = 1) {
  const h = (i, j, k) => {
    let n = (i * 374761393 + j * 668265263 + k * 2147483647 + seed * 1442695041) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295 * 2 - 1;
  };
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const s = t => t * t * (3 - 2 * t);
  const u = s(x - xi), v = s(y - yi), w = s(z - zi);
  const L = (a, b, t) => a + (b - a) * t;
  return L(L(L(h(xi, yi, zi), h(xi + 1, yi, zi), u), L(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u), v),
    L(L(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u), L(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u), v), w);
}

/** sRGB hex color to linear [r,g,b] 0..1 (gamma 2.2, matching the PLACE pass that re-encodes). */
export function linear(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? '') ?? [0, 'ffffff'];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => Math.pow(v / 255, 2.2));
}

/** Is this 3D layer moving over time (its cache key then includes the time)? */
export function isAnimated(data = {}) {
  return !!(['hologram', 'points'].includes(data.look) || data.shape === 'metaballs' ||
    (data.stripes?.on && data.stripes.speed) || (data.laser?.on && data.laser.speed));
}
