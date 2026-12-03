// "Place on surface": the maths for drawing a layer's finished flat picture onto a tilted flat surface or round a ball.
// Does: 3×3 homographies (box → four corner pins, with true perspective), the sphere mapping (flyer point → point of the
//       flat picture), and resolveSurface, which turns a layer's `surface` setting at one moment into numbers for the GPU pass.
// Reads: layer.surface = { mode: 'off'|'flat'|'sphere', tl, tr, br, bl: {x, y} (shares of the flyer),
//        cx, cy (shares of the flyer), r (share of the flyer width), turn, tilt, lean (degrees), follow (a 3D layer's id) }.
//        A ball that follows a 3D layer moves and grows with it and also turns with it (its Turn, Tilt, Roll, Spin on its axis).
// Assumes: y grows downwards; "units" below are shares of the flyer width on both axes (so circles stay round).
//          Pure (no DOM), so node tests can import it. The GPU pass in render/pipeline.js mirrors flatToSource/sphereToSource.
import { animateLayer } from './anim.js';

export const SURFACE_MODES = [['off', 'Off'], ['flat', 'Flat (four corner pins)'], ['sphere', 'Round a ball (sphere)']];
export const PIN_KEYS = ['tl', 'tr', 'br', 'bl'];
export const PIN_NAMES = { tl: 'Top-left', tr: 'Top-right', br: 'Bottom-right', bl: 'Bottom-left' };

// ---------- 3×3 matrices, row-major [a b c / d e f / g h i] ----------
export function mul3(A, B) {
  const o = new Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c];
  return o;
}
export function inv3(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (!det || !Number.isFinite(det)) return null;
  const k = 1 / det;
  return [A * k, -(b * i - c * h) * k, (b * f - c * e) * k,
    B * k, (a * i - c * g) * k, -(a * f - c * d) * k,
    C * k, -(a * h - b * g) * k, (a * e - b * d) * k];
}
/** Apply a homography to a point; null when the point lands at or behind the horizon. */
export function applyH(m, x, y) {
  const w = m[6] * x + m[7] * y + m[8];
  if (!(w > 1e-9)) return null;
  return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w];
}
/** The homography taking the unit square (0,0) (1,0) (1,1) (0,1) to quad q = [p0, p1, p2, p3] (Heckbert's square-to-quad). */
export function squareToQuad(q) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const dx3 = x0 - x1 + x2 - x3, dy3 = y0 - y1 + y2 - y3;
  if (Math.abs(dx3) < 1e-12 && Math.abs(dy3) < 1e-12) return [x1 - x0, x2 - x1, x0, y1 - y0, y2 - y1, y0, 0, 0, 1]; // a parallelogram
  const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2;
  const den = dx1 * dy2 - dx2 * dy1;
  if (Math.abs(den) < 1e-15) return null;
  const g = (dx3 * dy2 - dx2 * dy3) / den, h = (dx1 * dy3 - dx3 * dy1) / den;
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1];
}
/** The homography taking quad `from` onto quad `to` (each four points in the order top-left, top-right, bottom-right, bottom-left). */
export function quadToQuad(from, to) {
  const A = squareToQuad(from), B = squareToQuad(to), Ai = A && inv3(A);
  return Ai && B ? mul3(B, Ai) : null;
}

/** A layer's box corners (tl, tr, br, bl) as shares of the flyer, turned by its rotation (aspect = flyer width / height). */
export function boxCorners(l, aspect = 1) {
  const a = (l.rotation || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const hw = l.w / 2, hh = l.h / 2 / aspect; // in width units
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => {
    const x = sx * hw, y = sy * hh;
    return [l.x + (x * c - y * s), l.y + (x * s + y * c) * aspect];
  });
}

/** Starting pins for a layer switched to Flat: its own corners, so nothing moves until a pin is dragged. */
export function defaultPins(l, aspect = 1) {
  const c = boxCorners(l, aspect), r = v => Math.round(v * 10000) / 10000;
  return Object.fromEntries(PIN_KEYS.map((k, i) => [k, { x: r(c[i][0]), y: r(c[i][1]) }]));
}
/** Starting ball for a layer switched to Sphere: centred on the layer, a bit wider than it. */
export function defaultSphere(l) {
  return { cx: l.x, cy: l.y, r: Math.max(0.05, Math.min(0.6, (l.w || 0.3) * 0.6)), turn: 0, tilt: 0, lean: 0 };
}
export const pinsOf = s => PIN_KEYS.map(k => [s?.[k]?.x ?? 0, s?.[k]?.y ?? 0]);

/** Flat: which point of the flat picture shows at flyer point (x, y)? inv = homography from pins back to the box. */
export const flatToSource = (inv, x, y) => applyH(inv, x, y);

// ---------- sphere ----------
const deg = Math.PI / 180;
const rotX = a => [1, 0, 0, 0, Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a)];
const rotY = a => [Math.cos(a), 0, Math.sin(a), 0, 1, 0, -Math.sin(a), 0, Math.cos(a)];
const rotZ = a => [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1];
/** The ball's turn (spins it round its upright axis: + moves the words right), tilt (+ tips its top towards you) and
 *  lean (+ leans it clockwise) as one matrix taking a seen point back to the point of the ball's own surface. */
export function sphereBack(turn = 0, tilt = 0, lean = 0) {
  const R = mul3(rotZ(-lean * deg), mul3(rotX(tilt * deg), rotY(turn * deg))); // ball → seen (y up, z towards you)
  return [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]]; // its transpose = its inverse
}
/** Sphere: which point of the flat picture shows at flyer point (x, y)? All in width units (y down).
 *  view = the ball as seen now {cx, cy, r}; rest = the ball the flat picture was wrapped round {cx, cy, r}; back = sphereBack(…).
 *  Returns [sx, sy, facing] (facing 0 at the ball's edge … 1 facing you) or null off the ball. The flat picture is laid on the
 *  ball by distance: a point d along the surface from the rest centre sits d away on the flat picture. */
export function sphereToSource(view, rest, back, x, y) {
  const dx = (x - view.cx) / view.r, dy = -(y - view.cy) / view.r, q = dx * dx + dy * dy;
  if (q >= 1) return null;
  const nz = Math.sqrt(1 - q);
  const mx = back[0] * dx + back[1] * dy + back[2] * nz, my = back[3] * dx + back[4] * dy + back[5] * nz, mz = back[6] * dx + back[7] * dy + back[8] * nz;
  const lon = Math.atan2(mx, mz), lat = Math.asin(Math.max(-1, Math.min(1, my)));
  return [rest.cx + lon * rest.r, rest.cy - lat * rest.r, nz];
}

/** The 3D layer a ball rides on, as stored and as it is at time t. */
function followed(id, layers, t, D, fps) {
  const m = id && layers?.find(l => l.id === id && l.visible !== false);
  return m ? { raw: m, now: animateLayer(m, t, D, fps) } : null;
}
/** The ball as seen at time t (width units): the layer's (animated) ball settings, moved and grown with the 3D layer it rides on. */
export function sphereView(s, aspect, f) {
  let cx = s.cx ?? 0.5, cy = s.cy ?? 0.5, r = s.r ?? 0.3;
  if (f) {
    const k = f.raw.h > 0 ? f.now.h / f.raw.h : 1;
    cx = f.now.x + (cx - f.raw.x) * k; cy = f.now.y + (cy - f.raw.y) * k; r *= k;
  }
  return { cx, cy: cy / aspect, r }; // y from shares of the height to width units
}
/** Where a drag of the ball's centre to flyer point (x, y) (shares) should store it, undoing the ride on the 3D layer. */
export function sphereCentreFromView(x, y, f) {
  if (!f) return { cx: x, cy: y };
  const k = (f.raw.h > 0 ? f.now.h / f.raw.h : 1) || 1;
  return { cx: f.raw.x + (x - f.now.x) / k, cy: f.raw.y + (y - f.now.y) / k };
}
export const followOf = (layer, layers, t, D, fps) => followed(layer?.surface?.follow, layers, t, D, fps);
/** A 3D layer's pose as one turn matrix (model → seen, y up, z towards you), in the 3D view's order (render/scene3d.js):
 *  spin on its own axis first, then roll, tilt and turn. */
export function poseMatrix(d = {}) {
  return mul3(rotY((d.yaw ?? 0) * deg), mul3(rotX((d.pitch ?? 0) * deg), mul3(rotZ((d.roll ?? 0) * deg), rotY((d.axisTurn ?? 0) * deg))));
}
const POSE = ['yaw', 'pitch', 'roll', 'axisTurn'];
const T3 = m => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
/** back (seen → ball) for a ball riding on a 3D layer that has turned since it was placed: the ball turns with it.
 *  Turned = now·restᵀ (a turn in seen space), so the ball's own turn R becomes turned·R and back = Rᵀ·turnedᵀ. */
export function turnWith(back, f) {
  if (f?.raw?.type !== 'model' || POSE.every(k => (f.raw.data?.[k] ?? 0) === (f.now.data?.[k] ?? 0))) return back;
  return mul3(back, mul3(poseMatrix(f.raw.data), T3(poseMatrix(f.now.data))));
}

/** The numbers the GPU pass needs for this layer at time t, or null when it's drawn flat as usual.
 *  raw = the layer as stored, now = the layer at time t (its ∿ tracks applied), layers = the flyer's layers (for `follow`).
 *  Flat: { mode: 1, inv } (flyer point in shares → point of the flat picture in shares).
 *  Sphere: { mode: 2, view, rest, back } (width units; the pass converts its pixels with the aspect). */
export function resolveSurface(raw, now, layers, t, D, fps, aspect) {
  const s = now?.surface, s0 = raw?.surface;
  if (!s || !s0 || (s.mode !== 'flat' && s.mode !== 'sphere')) return null;
  if (s.mode === 'flat') {
    const H = quadToQuad(boxCorners(raw, aspect), pinsOf(s)), inv = H && inv3(H);
    return inv ? { mode: 1, inv: inv.map(v => +v.toPrecision(9)) } : null;
  }
  const f = followOf(raw, layers, t, D, fps), view = sphereView(s, aspect, f);
  const rest = { cx: s0.cx ?? 0.5, cy: (s0.cy ?? 0.5) / aspect, r: s0.r ?? 0.3 };
  if (!(view.r > 1e-4) || !(rest.r > 1e-4)) return null;
  const round = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, +v.toPrecision(7)]));
  return { mode: 2, view: round(view), rest: round(rest), back: turnWith(sphereBack(s.turn ?? 0, s.tilt ?? 0, s.lean ?? 0), f).map(v => +v.toPrecision(7)) };
}

/** Is flyer point (x, y) (shares) on the layer's surface (inside its pins, or on its ball at time t)? For clicking on the canvas. */
export function onSurface(l, x, y, layers, t, D, fps, aspect) {
  const s = l.surface;
  if (s?.mode === 'flat') {
    const q = pinsOf(s);
    let inside = false;
    for (let i = 0, j = 3; i < 4; j = i++) if ((q[i][1] > y) !== (q[j][1] > y) && x < (q[j][0] - q[i][0]) * (y - q[i][1]) / (q[j][1] - q[i][1]) + q[i][0]) inside = !inside;
    return inside;
  }
  if (s?.mode === 'sphere') {
    const v = sphereView(animateLayer(l, t, D, fps).surface, aspect, followOf(l, layers, t, D, fps));
    return Math.hypot(x - v.cx, y / aspect - v.cy) <= v.r;
  }
  return false;
}
