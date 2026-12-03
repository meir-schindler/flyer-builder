// Layer geometry: layers store x,y (center), w,h as fractions of the canvas and rotation in degrees.
// Pure helpers for hit tests, handles and resize/rotate drags.

export function toPx(l, W, H) {
  return { cx: l.x * W, cy: l.y * H, w: l.w * W, h: l.h * H, rot: (l.rotation || 0) * Math.PI / 180 };
}

/** Focus and Mirror of an image layer, turned into the picture's own frame so they act as seen on the flyer:
 *  Focus ←→ / ↑↓ line the picture up with the frame's right / bottom edge on screen (0.5 = centered), Mirror flips it
 *  left-right on screen. Uses the nearest quarter turn of the layer's rotation (rest, not animated, so a spinning picture
 *  doesn't jump). Returns { fx, fy } (0–1 along the picture's own x/y) and flipX / flipY. Pure. */
export function imageFrame(rotationDeg, fx = 0.5, fy = 0.5, flip = false) {
  const q = ((Math.round((rotationDeg || 0) / 90) % 4) + 4) % 4;
  const [px, py] = [[fx, fy], [fy, 1 - fx], [1 - fx, 1 - fy], [1 - fy, fx]][q];
  return { fx: px, fy: py, flipX: !!flip && q % 2 === 0, flipY: !!flip && q % 2 === 1 };
}

const rotate = (x, y, a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];

/** Point (px) in the layer's local, unrotated frame, relative to its center. */
export function toLocal(l, px, py, W, H) {
  const g = toPx(l, W, H);
  return rotate(px - g.cx, py - g.cy, -g.rot);
}

export function hitTest(l, px, py, W, H, pad = 0) {
  const g = toPx(l, W, H);
  const [x, y] = toLocal(l, px, py, W, H);
  return Math.abs(x) <= g.w / 2 + pad && Math.abs(y) <= g.h / 2 + pad;
}

/** Handles: 8 resize handles {hx,hy in -1..1} plus a rotate handle above the top edge. Positions in px. */
export function handles(l, W, H, rotOffset = 28) {
  const g = toPx(l, W, H);
  const out = [];
  for (const hy of [-1, 0, 1]) for (const hx of [-1, 0, 1]) {
    if (!hx && !hy) continue;
    const [x, y] = rotate(hx * g.w / 2, hy * g.h / 2, g.rot);
    out.push({ kind: 'resize', hx, hy, x: g.cx + x, y: g.cy + y });
  }
  const [x, y] = rotate(0, -g.h / 2 - rotOffset, g.rot);
  out.push({ kind: 'rotate', x: g.cx + x, y: g.cy + y });
  return out;
}

/** Resize from handle (hx,hy) to pointer (px,py), keeping the opposite edge fixed. Returns new {x,y,w,h} fractions. */
export function resize(l, hx, hy, px, py, W, H, keepAspect = false) {
  const g = toPx(l, W, H);
  const [lx, ly] = toLocal(l, px, py, W, H);
  const ox = -hx * g.w / 2, oy = -hy * g.h / 2;
  let w = hx ? Math.max(4, Math.abs(lx - ox)) : g.w;
  let h = hy ? Math.max(4, Math.abs(ly - oy)) : g.h;
  if (keepAspect) {
    const s = hx && hy ? Math.max(w / g.w, h / g.h) : hx ? w / g.w : h / g.h;
    w = g.w * s; h = g.h * s;
  }
  // new center in local frame: halfway between the fixed edge and the dragged edge
  const ncx = hx ? ox + hx * w / 2 : 0, ncy = hy ? oy + hy * h / 2 : 0;
  const [dx, dy] = rotate(ncx, ncy, g.rot);
  return { x: (g.cx + dx) / W, y: (g.cy + dy) / H, w: w / W, h: h / H };
}

/** Rotation (degrees) so the rotate handle points at the pointer; snap to 15° when asked. */
export function rotation(l, px, py, W, H, snap = false) {
  const g = toPx(l, W, H);
  let deg = Math.atan2(px - g.cx, -(py - g.cy)) * 180 / Math.PI;
  if (snap) deg = Math.round(deg / 15) * 15;
  return ((deg % 360) + 360) % 360;
}
