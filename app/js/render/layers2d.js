// Canvas 2D drawing for text (straight or curved), image, shape, event-list and QR code layers. Each layer is drawn onto a canvas the size of the flyer
// (at preview or export scale), rotated and placed, then uploaded to the GPU for effects and compositing.
import { toPx, imageFrame } from '../core/geom.js';
import { fillSlots, applyCase } from '../core/slots.js';
import { revealText } from '../core/anim.js';
import { listLayout, calendarCells, WEEKDAYS_SUN, CARD_MODES, eventCards, cardsLayout, timelineLayout, bigDatesLayout } from '../core/events.js';
import { qrMatrix, qrShapes, qrText } from '../core/qr.js';
import { hasGradient, gradientStops, gradientLine, gradientRadius, echoCopies, ECHO_DEFAULT } from '../core/paint.js';

/** Fill for a w×h box centered on 0,0: the color c1, or a blend from it (layer data gradient, color2, color3, gradAngle). Shared by text, shapes and QR codes. */
export function paintFor(ctx, d, c1, w, h) {
  if (!hasGradient(d)) return c1;
  let g;
  if (d.gradient === 'radial') g = ctx.createRadialGradient(0, 0, 0, 0, 0, Math.max(1, gradientRadius(w, h)));
  else { const [x0, y0, x1, y1] = gradientLine(d.gradAngle, w, h); g = ctx.createLinearGradient(x0, y0, x1, y1); }
  for (const [o, c] of gradientStops(c1, d)) g.addColorStop(o, c);
  return g;
}

export function drawLayer(ctx, layer, W, H, env) {
  const g = toPx(layer, W, H);
  ctx.save();
  ctx.translate(g.cx, g.cy);
  ctx.rotate(g.rot);
  if (layer.data.wipe != null && layer.data.wipe < 1) { // wipe reveal: show the left part of the box
    ctx.beginPath(); ctx.rect(-g.w / 2 - 2, -g.h * 2, (g.w + 4) * layer.data.wipe, g.h * 4); ctx.clip();
  }
  if (layer.type === 'text') drawText(ctx, layer.data, g.w, g.h, H, env);
  else if (layer.type === 'image') drawImage(ctx, layer.data, g.w, g.h, env, layer.restRotation ?? layer.rotation);
  else if (layer.type === 'shape') drawShape(ctx, layer.data, g.w, g.h, H);
  else if (layer.type === 'events') drawEvents(ctx, layer.data, g.w, g.h, H, env);
  else if (layer.type === 'qr') drawQr(ctx, layer.data, g.w, g.h, H, env);
  ctx.restore();
}

// ---------- text ----------
export function textLines(d, ev) {
  const s = applyCase(fillSlots(d.text, ev), d.case);
  if (d.vertical) return [...s.replace(/\n/g, ' ')].map(ch => (ch === ' ' ? '' : ch));
  return s.split('\n');
}

const fontString = (d, px) => `${d.style || 'normal'} ${d.weight || 400} ${px}px "${d.font}", sans-serif`;

function lineWidth(ctx, line, px, tracking) {
  if (!line) return 0;
  if (!tracking) return ctx.measureText(line).width;
  let w = 0;
  for (const ch of line) w += ctx.measureText(ch).width;
  return w + tracking * px * ([...line].length - 1);
}

function drawLine(ctx, line, x, y, px, tracking, op) {
  if (!tracking) { op(line, x, y); return; }
  for (const ch of line) { op(ch, x, y); x += ctx.measureText(ch).width + tracking * px; }
}

/** One line of text bent round a circle of radius R (sign +1 arches up, −1 bends down); letters stay upright to the curve. */
function drawArcLine(ctx, p, px, tr, st, R, sign, op) {
  let x = p.x * st;
  for (const ch of p.line) {
    const cw = ctx.measureText(ch).width * st, a = (x + cw / 2) / R;
    ctx.save();
    ctx.translate(R * Math.sin(a), p.y + sign * R * (1 - Math.cos(a)));
    ctx.rotate(sign * a); ctx.scale(st, 1);
    op(ch, -cw / (2 * st), 0);
    ctx.restore();
    x += cw + tr * px * st;
  }
}

/** Font size in px after fitting (exported for tests in the browser and for the inspector readout). */
export function fitTextSize(ctx, d, lines, w, h, H) {
  let px = Math.max(1, d.size * H);
  const lh = d.lineHeight ?? 1.1, st = d.stretch ?? 1, tr = d.tracking ?? 0;
  if (!d.fit || d.fit === 'none') return px;
  ctx.font = fontString(d, 100);
  const widest = Math.max(1, ...lines.map(l => lineWidth(ctx, l, 100, tr))) * st / 100; // width per px of size
  const byW = w / widest, byH = h / (lines.length * lh);
  if (d.fit === 'width') return Math.max(1, Math.min(byW, byH * 1.5));
  return Math.max(1, Math.min(px, byW, byH)); // 'box': shrink only
}

function drawText(ctx, d, w, h, H, env) {
  const lines = textLines(d, env.event);
  const px = fitTextSize(ctx, d, lines, w, h, H);
  const lh = (d.lineHeight ?? 1.1) * px, st = d.stretch ?? 1, tr = d.tracking ?? 0;
  ctx.font = fontString(d, px);
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const total = lines.length * lh;
  const va = d.valign || 'middle';
  let y0 = va === 'top' ? -h / 2 + lh / 2 : va === 'bottom' ? h / 2 - total + lh / 2 : -total / 2 + lh / 2;
  const placed = lines.map((line, i) => {
    const lw = lineWidth(ctx, line, px, tr) * st;
    const al = d.vertical ? 'center' : d.align || 'center';
    const x = al === 'left' ? -w / 2 : al === 'right' ? w / 2 - lw : -lw / 2;
    return { line, x: x / st, y: y0 + i * lh };
  });
  // Curve: share of a full circle the widest line wraps round (+ arches up like a rainbow, − bends down like a smile);
  // measured on the full text, so the curve doesn't change while a typewriter reveal adds letters
  const curve = d.vertical ? 0 : Math.max(-1, Math.min(1, +(d.curve ?? 0)));
  const R = Math.abs(curve) > 0.005 ? Math.max(1, ...placed.map(p => lineWidth(ctx, p.line, px, tr) * st)) / (Math.abs(curve) * 2 * Math.PI) : 0;
  // typewriter and glitch reveals: laid out with the full text, so letters appear in place without shifting
  const shown = revealText(placed.map(p => p.line), d.reveal ?? 1, d.scramble ?? 0, d.frame ?? 0);
  placed.forEach((p, i) => { p.line = shown[i]; });
  const each = op => {
    if (R) { placed.forEach(p => drawArcLine(ctx, p, px, tr, st, R, Math.sign(curve), op)); return; }
    ctx.save(); ctx.scale(st, 1); placed.forEach(p => drawLine(ctx, p.line, p.x, p.y, px, tr, op)); ctx.restore();
  };
  const fillOp = (s, x, y) => ctx.fillText(s, x, y), strokeOp = (s, x, y) => ctx.strokeText(s, x, y);
  const hasFill = d.fill !== false, ow = (d.outline?.width ?? 0) * px;

  if (d.glow?.blur) { // glow: blurred copies in the glow color
    ctx.save(); ctx.shadowColor = d.glow.color; ctx.shadowBlur = d.glow.blur * px; ctx.fillStyle = d.glow.color; ctx.strokeStyle = d.glow.color;
    ctx.lineWidth = Math.max(ow, px * 0.02);
    for (let i = 0; i < 2; i++) each(hasFill ? fillOp : strokeOp);
    ctx.restore();
  }
  if (d.shadow?.color) { // drop shadow (Ex2: dark outline plus shadow)
    ctx.save(); ctx.shadowColor = d.shadow.color; ctx.shadowBlur = (d.shadow.blur ?? 0.05) * px;
    ctx.shadowOffsetX = (d.shadow.x ?? 0.03) * px; ctx.shadowOffsetY = (d.shadow.y ?? 0.04) * px;
    ctx.fillStyle = d.shadow.color; ctx.strokeStyle = d.shadow.color; ctx.lineWidth = Math.max(ow, 1);
    each(hasFill ? fillOp : strokeOp);
    ctx.restore();
  }
  if (d.echo?.color) { // offset copies behind the text (Ex1 logo: lavender outline behind solid periwinkle); farthest first
    const ew = (d.echo.width ?? ECHO_DEFAULT.width) * px, solid = !!d.echo.solid;
    for (const c of echoCopies(d.echo)) {
      if (!(c.alpha > 0)) continue;
      ctx.save(); ctx.translate(c.dx * px, c.dy * px); ctx.globalAlpha = c.alpha;
      ctx.strokeStyle = c.color; ctx.fillStyle = c.color; ctx.lineWidth = Math.max(0.5, ew);
      if (solid) each(fillOp);
      if (!solid || ew > 0) each(strokeOp);
      ctx.restore();
    }
  }
  if (ow > 0) {
    ctx.save(); ctx.strokeStyle = d.outline.color || '#000';
    if (d.outline.double) { // two thin lines: thick stroke, then cut the middle out
      ctx.lineWidth = ow * 3; each(strokeOp);
      ctx.globalCompositeOperation = 'destination-out'; ctx.lineWidth = ow; each(strokeOp);
    } else { ctx.lineWidth = ow * 2; each(strokeOp); }
    ctx.restore();
  }
  if (hasFill && R && hasGradient(d)) { // curved + blend: each letter is turned on its own, which would turn the blend with it,
    // so the letters are drawn as a stencil on a spare canvas and the blend is poured through it in the layer's own frame
    const cv = ctx.canvas, m = document.createElement('canvas'); m.width = cv.width; m.height = cv.height;
    const mc = m.getContext('2d');
    mc.setTransform(ctx.getTransform()); mc.font = ctx.font; mc.textBaseline = 'middle';
    placed.forEach(p => drawArcLine(mc, p, px, tr, st, R, Math.sign(curve), (s, x, y) => mc.fillText(s, x, y)));
    mc.globalCompositeOperation = 'source-in'; mc.fillStyle = paintFor(mc, d, d.color || '#fff', w, h);
    const big = 4 * Math.max(cv.width, cv.height); mc.fillRect(-big, -big, 2 * big, 2 * big);
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(m, 0, 0); ctx.restore();
  } else if (hasFill) { ctx.fillStyle = paintFor(ctx, d, d.color || '#fff', w, h); each(fillOp); }
}

// ---------- event list, calendar, cards, timeline, big day numbers, sequence (2+ events) ----------
function drawEvents(ctx, d, w, h, H, env) {
  const events = env.events ?? (env.event ? [env.event] : []);
  const tr = d.tracking ?? 0;
  // big day numbers may use their own font (the generator gives them the title font); they are set without tracking
  const font = (px, weight = d.weight, role = 'line') => (role === 'big' && d.bigFont ? `${d.bigWeight || 400} ${px}px "${d.bigFont}", sans-serif` : `${weight || 400} ${px}px "${d.font}", sans-serif`);
  const trOf = role => (role === 'big' ? 0 : tr);
  const measure = (t, px, role = 'line') => { ctx.font = font(px, d.weight, role); return lineWidth(ctx, applyCase(t, d.case), px, trOf(role)); };
  // Text is queued and drawn at the end, so a typewriter or glitch reveal can run through all of it in reading order.
  const queue = [];
  const put = (t, x, y, px, align, color, role = 'line') => queue.push({ t: applyCase(t, d.case), x, y, px, align, color, role, shadow: ctx.shadowColor });
  const flush = () => {
    const shown = revealText(queue.map(q => q.t), d.reveal ?? 1, d.scramble ?? 0, d.frame ?? 0);
    queue.forEach((q, i) => {
      ctx.font = font(q.px, d.weight, q.role); ctx.fillStyle = q.color; ctx.strokeStyle = q.color; ctx.shadowColor = q.shadow;
      const t = trOf(q.role), lw = lineWidth(ctx, q.t, q.px, t); // placed by the full text, so letters appear in place
      const outline = q.role === 'big' && d.bigOutline;
      if (outline) ctx.lineWidth = Math.max(1, q.px * 0.03);
      drawLine(ctx, shown[i], q.align === 'right' ? q.x - lw : q.align === 'center' ? q.x - lw / 2 : q.x, q.y, q.px, t,
        outline ? (s, xx, yy) => ctx.strokeText(s, xx, yy) : (s, xx, yy) => ctx.fillText(s, xx, yy));
    });
  };
  ctx.textBaseline = 'middle';
  if (d.shadow) { ctx.shadowColor = 'rgba(0,0,0,0.85)'; ctx.shadowBlur = 0.004 * H; ctx.shadowOffsetY = 0.002 * H; }
  if (CARD_MODES.includes(d.mode)) { drawDateBlocks(ctx, d, w, h, H, events, put, measure); flush(); return; }
  if (d.mode !== 'grid') {
    const L = listLayout(events, d, w, h, H, measure);
    // accent on the first column; with 3+ columns the last one too, so the row is framed evenly (round 4)
    const accentCol = (j, n) => j === 0 || (n >= 3 && j === n - 1);
    for (const r of L.rows) r.cells.forEach((c, j) => put(c.text, -w / 2 + c.x, -h / 2 + r.y, L.px, c.align, accentCol(j, r.cells.length) ? d.accent || d.color : d.color || '#fff'));
    if (d.rules && L.rows.length > 1) { // thin lines between rows
      ctx.save(); ctx.shadowColor = 'transparent'; ctx.strokeStyle = d.accent || d.color; ctx.globalAlpha = 0.35; ctx.lineWidth = Math.max(1, H * 0.0008);
      const perCol = Math.ceil(L.rows.length / L.cols), colW = (w - 0.06 * w * (L.cols - 1)) / L.cols;
      L.rows.forEach((r, k) => { if (k % perCol === perCol - 1) return; const y = -h / 2 + r.y + L.px * (d.lineHeight ?? 1.7) / 2; ctx.beginPath(); ctx.moveTo(-w / 2 + r.x, y); ctx.lineTo(-w / 2 + r.x + colW, y); ctx.stroke(); });
      ctx.restore();
    }
    flush();
    return;
  }
  const cal = calendarCells(events, !!d.mondayFirst);
  if (!cal) { if (env.placeholders) { put('Give the events dates to fill the calendar', 0, 0, Math.min(w, h) / 24, 'center', d.color || '#fff'); flush(); } return; }
  const headH = h * 0.07, cw = w / 7, ch = (h - headH) / cal.weeks;
  const names = d.mondayFirst ? [...WEEKDAYS_SUN.slice(1), WEEKDAYS_SUN[0]] : WEEKDAYS_SUN;
  const hpx = Math.min(headH * 0.5, cw * 0.28);
  names.forEach((n, i) => put(n, -w / 2 + (i + 0.5) * cw, -h / 2 + headH / 2, hpx, 'center', d.accent || d.color));
  ctx.save(); ctx.shadowColor = 'transparent'; ctx.strokeStyle = d.lines || d.color || '#fff'; ctx.globalAlpha = 0.4; ctx.lineWidth = Math.max(1, H * 0.0008);
  for (let r = 0; r <= cal.weeks; r++) { ctx.beginPath(); ctx.moveTo(-w / 2, -h / 2 + headH + r * ch); ctx.lineTo(w / 2, -h / 2 + headH + r * ch); ctx.stroke(); }
  for (let c = 0; c <= 7; c++) { ctx.beginPath(); ctx.moveTo(-w / 2 + c * cw, -h / 2 + headH); ctx.lineTo(-w / 2 + c * cw, h / 2); ctx.stroke(); }
  ctx.restore();
  const dpx = Math.min(ch * 0.2, cw * 0.2), pad = dpx * 0.45;
  for (const cell of cal.cells) {
    const x = -w / 2 + cell.col * cw, y = -h / 2 + headH + cell.row * ch;
    if (cell.events.length) {
      ctx.save(); ctx.shadowColor = 'transparent'; ctx.fillStyle = d.accent || d.color; ctx.globalAlpha = d.cellFill ?? 0.22; ctx.fillRect(x + 1, y + 1, cw - 2, ch - 2); ctx.restore();
    }
    put(String(cell.day), x + pad, y + pad + dpx / 2, dpx, 'left', cell.events.length ? (d.color || '#fff') : (d.dim || d.color || '#fff'));
    const lines = cell.events.flatMap(e => fillSlots(d.cell ?? '{start}', e).split('\n').filter(Boolean));
    if (!lines.length) continue;
    let px = Math.min(dpx * 0.85, (ch - dpx - pad * 3) / (lines.length * 1.25));
    const widest = Math.max(...lines.map(t => measure(t, 100))) / 100;
    px = Math.max(1, Math.min(px, (cw - pad * 2) / Math.max(widest, 0.01)));
    lines.forEach((t, i) => put(t, x + pad, y + pad * 2 + dpx + (i + 0.5) * px * 1.25, px, 'left', d.color || '#fff'));
  }
  flush();
}

/** Cards, timeline, big day numbers and the Reel sequence (posts and print show a sequence as cards). Header text
 *  (weekday · month, day number) in the accent, lines in the text color; fills, the timeline and its markers without shadow. */
function drawDateBlocks(ctx, d, w, h, H, events, put, measure) {
  const cards = eventCards(events, d);
  if (!cards.length) return;
  const color = d.color || '#fff', accent = d.accent || color, ox = -w / 2, oy = -h / 2;
  const text = it => put(it.text, ox + it.x, oy + it.y, it.px, it.align, it.role === 'line' ? color : accent, it.role);
  const plain = fn => { ctx.save(); ctx.shadowColor = 'transparent'; fn(); ctx.restore(); };
  const drawCards = L => {
    if (d.cardFill > 0) plain(() => {
      ctx.fillStyle = d.cardColor || accent; ctx.globalAlpha *= Math.min(1, d.cardFill);
      for (const c of L.cards) { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(ox + c.x, oy + c.y, c.w, c.h, Math.min(c.w, c.h) * 0.08); else ctx.rect(ox + c.x, oy + c.y, c.w, c.h); ctx.fill(); }
    });
    for (const c of L.cards) c.items.forEach(text);
  };
  if (d.mode === 'timeline') {
    const L = timelineLayout(cards, d, w, h, H, measure);
    plain(() => {
      ctx.strokeStyle = accent; ctx.lineWidth = Math.max(1, L.px * 0.08); ctx.globalAlpha *= 0.5;
      ctx.beginPath(); ctx.moveTo(ox + L.line.x, oy + L.line.y0); ctx.lineTo(ox + L.line.x, oy + L.line.y1); ctx.stroke();
      ctx.globalAlpha /= 0.5; ctx.fillStyle = accent;
      for (const m of L.markers) { ctx.beginPath(); ctx.arc(ox + m.x, oy + m.y, m.r, 0, Math.PI * 2); ctx.fill(); }
    });
    L.items.forEach(text);
    return;
  }
  if (d.mode === 'bigdates') { bigDatesLayout(cards, d, w, h, H, measure).items.forEach(text); return; }
  const seq = d.mode === 'sequence' ? d.seq : null; // set by the pipeline for Reels only
  if (!seq) { drawCards(cardsLayout(cards, d, w, h, H, measure)); return; }
  if (seq.phase === 'none' || !(seq.alpha > 0)) return;
  ctx.globalAlpha *= seq.alpha;
  if (seq.phase === 'all') { drawCards(cardsLayout(cards, d, w, h, H, measure)); return; }
  ctx.translate(seq.shift * w, 0); // one date alone, bigger, sliding
  drawCards(cardsLayout([cards[Math.min(seq.index, cards.length - 1)]], { ...d, size: d.oneSize ?? (d.size ?? 0.035) * 1.8, columns: 1 }, w, h, H, measure));
}

// ---------- image ----------
function drawImage(ctx, d, w, h, env, rotation = 0) {
  const img = env.getImage?.(d.src);
  ctx.beginPath(); ctx.rect(-w / 2, -h / 2, w, h); ctx.clip();
  if (!img) { // placeholder so empty heroes are visible while editing
    if (env.placeholders) {
      ctx.fillStyle = 'rgba(22,20,31,0.3)'; ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.strokeStyle = '#5b5680'; ctx.setLineDash([12, 10]); ctx.lineWidth = 3; ctx.strokeRect(-w / 2 + 2, -h / 2 + 2, w - 4, h - 4);
      ctx.fillStyle = '#8f89b8'; ctx.font = `${Math.max(12, Math.min(w, h) / 14)}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(d.src ? 'Loading image…' : 'Drop an image here', 0, 0);
    }
    return;
  }
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const fit = d.fit || 'cover';
  let s = fit === 'contain' ? Math.min(w / iw, h / ih) : Math.max(w / iw, h / ih);
  s *= d.zoom ?? 1;
  const dw = fit === 'stretch' ? w : iw * s, dh = fit === 'stretch' ? h : ih * s;
  const f = imageFrame(rotation, d.fx, d.fy, d.flip); // focus and mirror as seen on the flyer, whatever the rotation
  const x = -w / 2 + (w - dw) * f.fx, y = -h / 2 + (h - dh) * f.fy;
  ctx.save();
  ctx.translate(x + dw / 2, y + dh / 2); // mirror the picture in its own place, so Focus keeps lining it up the same way
  ctx.scale(f.flipX ? -1 : 1, f.flipY ? -1 : 1);
  ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
  ctx.restore();
}

// ---------- shape ----------
function drawShape(ctx, d, w, h, H) {
  const sw = (d.strokeWidth ?? 0) * H;
  ctx.beginPath();
  switch (d.shape) {
    case 'ellipse': ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2); break;
    case 'ring': ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2); ctx.ellipse(0, 0, Math.max(0, w / 2 - (d.thickness ?? 0.1) * w), Math.max(0, h / 2 - (d.thickness ?? 0.1) * h), 0, 0, Math.PI * 2, true); break;
    case 'line': ctx.moveTo(-w / 2, 0); ctx.lineTo(w / 2, 0); break;
    case 'star4': { // 4-point sparkle with concave sides
      const k = d.pinch ?? 0.12;
      ctx.moveTo(0, -h / 2);
      ctx.quadraticCurveTo(w * k, -h * k, w / 2, 0); ctx.quadraticCurveTo(w * k, h * k, 0, h / 2);
      ctx.quadraticCurveTo(-w * k, h * k, -w / 2, 0); ctx.quadraticCurveTo(-w * k, -h * k, 0, -h / 2); break;
    }
    default: { const r = Math.min(w, h) / 2 * (d.radius ?? 0); ctx.roundRect ? ctx.roundRect(-w / 2, -h / 2, w, h, r) : ctx.rect(-w / 2, -h / 2, w, h); }
  }
  if (d.glow) { ctx.shadowColor = d.glowColor || d.fill || d.stroke; ctx.shadowBlur = d.glow * H; }
  if (d.fill && d.shape !== 'line') {
    if (hasGradient(d)) ctx.fillStyle = paintFor(ctx, d, d.fill, w, h);
    else if (d.fill2) { // banded gradient (older shapes): gives effects like liquid chrome something to reflect
      const g = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
      const n = Math.max(1, d.bands ?? 1);
      for (let i = 0; i <= n * 2; i++) g.addColorStop(i / (n * 2), i % 2 ? d.fill2 : d.fill);
      ctx.fillStyle = g;
    } else ctx.fillStyle = d.fill;
ctx.fill(d.shape === 'ring' ? 'evenodd' : 'nonzero'); }
  if ((d.stroke && sw > 0) || d.shape === 'line') {
    ctx.strokeStyle = d.stroke || d.fill || '#fff'; ctx.lineWidth = Math.max(1, sw || H * 0.003); ctx.stroke();
  }
}

// ---------- QR code ----------
function addQrShape(path, s, u, ox, oy) {
  const X = v => ox + v * u, Y = v => oy + v * u;
  const rr = (p, x, y, w, h, r) => { if (r && p.roundRect) p.roundRect(x, y, w, h, Array.isArray(r) ? r.map(v => v * u) : r * u); else p.rect(x, y, w, h); };
  if (s.k === 'rect') rr(path, X(s.x), Y(s.y), s.w * u, s.h * u, s.r);
  else if (s.k === 'circle') { path.moveTo(X(s.x) + s.r * u, Y(s.y)); path.arc(X(s.x), Y(s.y), s.r * u, 0, Math.PI * 2); }
  else if (s.k === 'poly') { s.pts.forEach(([a, b], i) => (i ? path.lineTo(X(a), Y(b)) : path.moveTo(X(a), Y(b)))); path.closePath(); }
  else if (s.k === 'ring') {
    const out = { square: 0, rounded: 2, circle: s.s / 2, leaf: [3, 0.4, 3, 0.4] }[s.eye] ?? 0;
    const inn = Array.isArray(out) ? out.map(v => Math.max(0, v - s.t)) : Math.max(0, out - s.t);
    rr(path, X(s.x), Y(s.y), s.s * u, s.s * u, out);
    rr(path, X(s.x + s.t), Y(s.y + s.t), (s.s - 2 * s.t) * u, (s.s - 2 * s.t) * u, inn);
  }
}

/** QR code layer: the link (slots fill from the event) as a square code, styled dots and eyes, optional logo in the middle. */
function drawQr(ctx, d, w, h, H, env) {
  const text = qrText(d, env.events ?? [env.event]);
  const m = qrMatrix(text, d.logo ? 'H' : d.level ?? 'M');
  const S = Math.min(w, h);
  if (!m) {
    if (env.placeholders) {
      ctx.strokeStyle = '#8f89b8'; ctx.setLineDash([10, 8]); ctx.lineWidth = 2; ctx.strokeRect(-S / 2, -S / 2, S, S);
      ctx.fillStyle = '#8f89b8'; ctx.font = `${Math.max(10, S / 14)}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(text ? 'Address too long' : 'QR: add a Link', 0, 0);
    }
    return;
  }
  const q = d.margin ?? 2, u = S / (m.n + 2 * q), ox = -S / 2 + q * u, oy = -S / 2 + q * u;
  if (d.bg !== false) {
    ctx.fillStyle = d.bgColor ?? '#ffffff'; ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(-S / 2, -S / 2, S, S, (d.bgRadius ?? 0) * S / 2) : ctx.rect(-S / 2, -S / 2, S, S); ctx.fill();
  }
  let clear = null;
  if (d.logo) { const s = 2 * Math.floor(m.n * (d.logoSize ?? 0.22) / 2) + 1, c = (m.n - s) / 2; clear = { x: c, y: c, s }; }
  const body = new Path2D(), eyes = new Path2D();
  for (const s of qrShapes(m, { dots: d.dots, eyes: d.eyes }, clear)) addQrShape(s.eye ? eyes : body, s, u, ox, oy);
  const span = m.n * u, paint = paintFor(ctx, d, d.color ?? '#000000', span, span); // the code is centered on 0,0
  ctx.fillStyle = paint; ctx.fill(body);
  ctx.fillStyle = d.eyeColor || paint; ctx.fill(eyes, 'evenodd');
  if (clear) {
    const img = env.getImage?.(d.logo), x = ox + clear.x * u, y = oy + clear.y * u, s = clear.s * u, pad = u * 0.6;
    if (img) {
      const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height, k = Math.min((s - pad * 2) / iw, (s - pad * 2) / ih);
      ctx.drawImage(img, x + (s - iw * k) / 2, y + (s - ih * k) / 2, iw * k, ih * k);
    }
  }
}
