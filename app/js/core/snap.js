// Smart guides and group boxes. Pure.
// Does: the upright box around a layer or several layers, snapping a moving box (or a dragged edge) to the flyer's
//   edges and center and to other layers' edges and centers, and scaling several layers together from a shared box.
// Reads: layers {x,y,w,h,rotation} in canvas fractions (x,y = center). Writes nothing.
// Assumes: W,H are the canvas size in px (only their ratio matters, for rotated layers); tolerances are fractions.

/** Upright bounding box of a layer in fractions: { l, r, t, b }. Rotated layers get the box around their corners. */
export function bbox(layer, W = 1, H = 1) {
  const a = (layer.rotation || 0) * Math.PI / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
  const wp = layer.w * W, hp = layer.h * H;
  const hw = (wp * c + hp * s) / 2 / W, hh = (wp * s + hp * c) / 2 / H;
  return { l: layer.x - hw, r: layer.x + hw, t: layer.y - hh, b: layer.y + hh };
}

/** The box around several layers. */
export function unionBox(layers, W = 1, H = 1) {
  const bs = layers.map(l => bbox(l, W, H));
  return { l: Math.min(...bs.map(b => b.l)), r: Math.max(...bs.map(b => b.r)), t: Math.min(...bs.map(b => b.t)), b: Math.max(...bs.map(b => b.b)) };
}

/** Lines a box can snap to: the flyer's edges and center, then every other layer's edges and center. */
export function snapTargets(others, W = 1, H = 1) {
  const xs = [0, 0.5, 1], ys = [0, 0.5, 1];
  for (const o of others) {
    const b = bbox(o, W, H);
    xs.push(b.l, (b.l + b.r) / 2, b.r); ys.push(b.t, (b.t + b.b) / 2, b.b);
  }
  return { xs, ys };
}

/** Closest target to any of the given values, within tol: { d (shift to add), at } or null. */
function nearest(values, targets, tol) {
  let best = null;
  for (const v of values) for (const t of targets) {
    const d = t - v;
    if (Math.abs(d) <= tol && (!best || Math.abs(d) < Math.abs(best.d) - 1e-9)) best = { d, at: t };
  }
  return best;
}

/** Snap a moving box (fractions) to the targets. Returns { dx, dy, guides: [{ axis:'x'|'y', at }] }:
 *  add dx,dy to the move; draw a vertical line at x = at (axis 'x') or a horizontal line at y = at (axis 'y'). */
export function snapBox(box, targets, tolX, tolY = tolX) {
  const sx = nearest([box.l, (box.l + box.r) / 2, box.r], targets.xs, tolX);
  const sy = nearest([box.t, (box.t + box.b) / 2, box.b], targets.ys, tolY);
  const guides = [];
  if (sx) guides.push({ axis: 'x', at: sx.at });
  if (sy) guides.push({ axis: 'y', at: sy.at });
  return { dx: sx?.d ?? 0, dy: sy?.d ?? 0, guides };
}

/** Snap a single value (a dragged edge) to a list of targets: { v, guide|null }. */
export function snapValue(v, targets, tol, axis) {
  const s = nearest([v], targets, tol);
  return s ? { v: s.at, guide: { axis, at: s.at } } : { v, guide: null };
}

/** Resize a shared box from corner (hx,hy in -1|1) to the pointer (fractions); the opposite corner stays put.
 *  keepAspect keeps the box's proportions. Returns the new box. */
export function resizeBox(box, hx, hy, px, py, keepAspect = false, min = 0.005) {
  const ax = hx > 0 ? box.l : box.r, ay = hy > 0 ? box.t : box.b;
  let w = Math.max(min, (px - ax) * hx), h = Math.max(min, (py - ay) * hy);
  if (keepAspect) {
    const s = Math.max(w / (box.r - box.l), h / (box.b - box.t));
    w = (box.r - box.l) * s; h = (box.b - box.t) * s;
  }
  return hx > 0 ? (hy > 0 ? { l: ax, t: ay, r: ax + w, b: ay + h } : { l: ax, b: ay, r: ax + w, t: ay - h })
    : (hy > 0 ? { r: ax, t: ay, l: ax - w, b: ay + h } : { r: ax, b: ay, l: ax - w, t: ay - h });
}

/** Fit layers (as they were in box `from`) into box `to`: new { x, y, w, h, scale } per layer, in the same order.
 *  scale is how much text sizes should grow (the geometric mean of the two stretches). Rotated layers keep their shape
 *  (they scale by that mean too) so they don't skew. */
export function scaleInto(layers, from, to) {
  const sx = (to.r - to.l) / Math.max(1e-9, from.r - from.l), sy = (to.b - to.t) / Math.max(1e-9, from.b - from.t);
  const scale = Math.sqrt(sx * sy);
  return layers.map(l => {
    const upright = !((l.rotation || 0) % 180);
    const [kw, kh] = upright ? [sx, sy] : [scale, scale];
    return { x: to.l + (l.x - from.l) * sx, y: to.t + (l.y - from.t) * sy, w: l.w * kw, h: l.h * kh, scale };
  });
}
