// Flyer Builder: wires the store, library, render pipeline, canvas handles, panels and export together.
import { Pipeline } from './render/pipeline.js';
import { Library } from './state/library.js';
import { Store } from './state/store.js';
import { Panels, h } from './ui/panels.js';
import { MediaLibrary } from './ui/media.js';
import { BrandPanel } from './ui/brand.js';
import { GeneratePanel } from './ui/generate.js';
import { firstStartDoc, firstStartFromTemplate, FIRST_START_TEMPLATE } from './core/start.js';
import { FileMenu } from './ui/files.js';
import { FORMATS, formatSize, safeZones } from './core/formats.js';
import { handles, hitTest, resize, rotation } from './core/geom.js';
import { PIN_KEYS, followOf, sphereView, sphereCentreFromView, onSurface } from './core/surface.js';
import { unionBox, snapTargets, snapBox, snapValue, resizeBox, scaleInto } from './core/snap.js';
import { makeSet, removeSet, editSet, leaveSet, setLayerIds, pruneSets } from './core/sets.js';
import { fromTemplate, toTemplate, checkTemplate, newLayer, newDoc, uid } from './core/doc.js';
import { saveTarget, saveAsPlan, renamePlan, uniqueName, safeFileName, defaultFileName } from './core/saving.js';
import { fillSlots, applyCase, withArtist } from './core/slots.js';
import { proofItems } from './core/proof.js';
import { missingLetters, loadFontData } from './render/fontdata.js';
import { nextEvent } from './core/brand.js';
import { sortEvents } from './core/events.js';
import { exportFlyer, download } from './export/export.js';
import { exportVideo, exportCover } from './export/video.js';
import { DURATIONS, DEFAULT_DURATION, DEFAULT_FPS, FPS_CHOICES, coverTime } from './core/anim.js';
import { Walkthrough, savedStep } from './ui/walkthrough.js';
import { TOURS } from './ui/tours.js';

/** Tell the walkthrough that something happened (it waits for these to move on). */
const did = name => window.dispatchEvent(new CustomEvent('flyer:did', { detail: name }));

const $ = s => document.querySelector(s);
new ResizeObserver(([e]) => document.documentElement.style.setProperty('--topbar-h', Math.round(e.target.getBoundingClientRect().height) + 'px')).observe(document.querySelector('.topbar'));
const glCanvas = $('#gl'), overlay = $('#overlay'), stage = $('#stage');
let pipeline;
try { pipeline = new Pipeline(glCanvas); } catch (e) {
  document.body.innerHTML = `<p style="padding:20px">This browser could not start WebGL 2 (${e.message}). Try Chrome or Safari 17+.</p>`;
  throw e;
}

const library = new Library(() => requestRender());
await library.init();
const templates = {};
async function loadTemplate(id) {
  if (id.startsWith('mine:')) return library.myTemplates.find(x => x.id === id);
  const t = library.templates.find(x => x.id === id);
  if (!t) return null; // a removed built-in template: callers cope with null
  templates[id] ??= await (await fetch('library/' + t.file)).json();
  return templates[id];
}

const saved = await Store.loadSaved();
const firstStart = !saved;
const startTpl = firstStart ? await loadTemplate(FIRST_START_TEMPLATE) : null; // the first visit opens the Deep Space Reel
const store = new Store(saved ?? (startTpl ? firstStartFromTemplate(startTpl) : firstStartDoc({ palettes: library.palettes, fonts: library.fonts.map(f => f.family) })));

/** The template's month layout for these events, keeping the flyer's format, colors and the pictures put into it. */
function switchToMulti(doc, tpl, events) {
  const next = fromTemplate(tpl, doc.format.id, events, doc.fields);
  next.format = structuredClone(doc.format); next.templateId = doc.templateId;
  next.palette = [...(doc.palette ?? next.palette)]; next.background = doc.background; next.duration = doc.duration;
  for (const l of next.layers) {
    const old = doc.layers.find(o => o.type === l.type && o.name === l.name && (l.type === 'image' || l.type === 'model'));
    if (old) l.data = { ...l.data, src: old.data.src, source: old.data.source ?? l.data.source };
  }
  return next;
}
window.flyer = { store, pipeline, library }; // handy for checks in the browser console

// ---------- preview rendering ----------
let renderQueued = false, lastMs = 0;
const ui = { msgUntil: 0, safeOff: loadSafeOff(), fast: false, scale: 1, W: 0, H: 0, cssScale: 1, time: 0, animating: false, frameMs: 0 };
/** The active brand profile's artist name ({artist} on every flyer); empty until the profiles are read. */
const artistName = () => window.flyer.brand?.profile.artist ?? '';
function env() {
  const events = withArtist(store.doc.events, artistName());
  return { event: events[0], events, version: library.version, palette: store.doc.palette ?? [], time: ui.time, seed: store.doc.seed ?? 1,
    duration: store.doc.duration ?? DEFAULT_DURATION, fps: store.doc.fps ?? DEFAULT_FPS,
    getImage: src => library.getImage(src), placeholders: true, library };
}
export function requestRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; renderNow(); });
}
function renderNow() {
  if (ui.exporting) return; // the video export is drawing its own frames on this canvas
  const doc = store.doc, size = formatSize(doc.format);
  for (const l of doc.layers) if ((l.type === 'text' || l.type === 'events') && l.visible) { library.ensureFont(l.data.font, l.data.weight, l.data.style); if (l.data.bigFont) library.ensureFont(l.data.bigFont, l.data.bigWeight); }
  ui.scale = Math.min(1, 1080 / Math.max(size.w, size.h)) * (ui.fast ? 0.5 : 1);
  ui.W = Math.max(1, Math.round(size.w * ui.scale)); ui.H = Math.max(1, Math.round(size.h * ui.scale));
  lastMs = pipeline.preview(doc, ui.W, ui.H, env());
  layoutCanvas();
  drawOverlay();
  if (!ui.playbarReady) return; // a font or file can finish loading (and redraw) before the play bar below is set up
  if (performance.now() > ui.msgUntil) $('#status').textContent = `${size.w} × ${size.h} px${size.kind === 'print' ? ' (300 DPI)' : ''}`;
  syncPlaybar();
}
function layoutCanvas() {
  const box = stage.getBoundingClientRect(), pad = 32;
  ui.cssScale = Math.min((box.width - pad) / ui.W, (box.height - pad) / ui.H, 2 / (ui.fast ? 0.5 : 1));
  const cw = Math.round(ui.W * ui.cssScale), ch = Math.round(ui.H * ui.cssScale);
  glCanvas.style.width = cw + 'px'; glCanvas.style.height = ch + 'px';
  const dpr = window.devicePixelRatio || 1;
  if (overlay.width !== Math.round(cw * dpr) || overlay.height !== Math.round(ch * dpr)) { overlay.width = Math.round(cw * dpr); overlay.height = Math.round(ch * dpr); }
}
new ResizeObserver(() => requestRender()).observe(stage);

// ---------- overlay: safe zones and handles ----------
function drawOverlay() {
  const ctx = overlay.getContext('2d'), W = overlay.width, H = overlay.height, dpr = window.devicePixelRatio || 1;
  ctx.clearRect(0, 0, W, H);
  {
    ctx.save(); ctx.setLineDash([6 * dpr, 5 * dpr]); ctx.lineWidth = dpr; ctx.font = `${10 * dpr}px system-ui`;
    safeZones(store.doc.format).forEach((z, i) => {
      if (ui.safeOff.has(z.id)) return;
      ctx.strokeStyle = i === 0 ? '#ff8a3dcc' : '#a9a4ffaa'; ctx.fillStyle = ctx.strokeStyle;
      ctx.strokeRect(z.x * W, z.y * H, z.w * W, z.h * H);
      ctx.fillText(z.label, z.x * W + 4 * dpr, z.y * H + (12 + i * 12) * dpr);
    });
    ctx.restore();
  }
  const l = store.selected;
  if (!l || !l.visible) return;
  const many = store.selection.filter(x => x.visible);
  if (many.length > 1) { // several selected: dashed outlines plus one shared box whose corners resize them all
    ctx.save(); ctx.strokeStyle = '#a9a4ff'; ctx.lineWidth = 1.5 * dpr; ctx.setLineDash([5 * dpr, 4 * dpr]);
    for (const x of many) {
      const c = handles(x, W, H, 22 * dpr).filter(p => p.kind === 'resize' && p.hx && p.hy);
      ctx.beginPath(); [c[0], c[2], c[3], c[1]].forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath(); ctx.stroke();
    }
    ctx.setLineDash([]);
    const b = unionBox(many, W, H);
    ctx.strokeRect(b.l * W, b.t * H, (b.r - b.l) * W, (b.b - b.t) * H);
    if (many.some(x => !x.locked)) for (const c of groupCorners(b, W, H)) { ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.rect(c.x - 4 * dpr, c.y - 4 * dpr, 8 * dpr, 8 * dpr); ctx.fill(); ctx.stroke(); }
    ctx.restore();
    drawGuides(ctx, W, H, dpr);
    return;
  }
  const hs = handles(l, W, H, 22 * dpr);
  const corners = hs.filter(p => p.kind === 'resize' && p.hx && p.hy);
  ctx.save(); ctx.strokeStyle = '#a9a4ff'; ctx.lineWidth = 1.5 * dpr;
  ctx.beginPath(); [corners[0], corners[2], corners[3], corners[1]].forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath(); ctx.stroke();
  if (!l.locked) for (const p of hs) {
    ctx.fillStyle = p.kind === 'rotate' ? '#ff8a3d' : '#ffffff';
    ctx.beginPath(); p.kind === 'rotate' ? ctx.arc(p.x, p.y, 5 * dpr, 0, 7) : ctx.rect(p.x - 4 * dpr, p.y - 4 * dpr, 8 * dpr, 8 * dpr);
    ctx.fill(); ctx.stroke();
  }
  ctx.restore();
  drawSurface(ctx, l, W, H, dpr);
  drawGuides(ctx, W, H, dpr);
}
/** Place on surface handles (px): Flat = four round pins and their outline; Sphere = the ball, its middle and an edge dot. */
function surfaceHandles(l, W, H) {
  const s = l.surface;
  if (s?.mode === 'flat') return PIN_KEYS.map(k => ({ kind: 'pin', key: k, x: (s[k]?.x ?? 0) * W, y: (s[k]?.y ?? 0) * H }));
  if (s?.mode === 'sphere') {
    const f = followOf(l, store.doc.layers, ui.time, store.doc.duration ?? DEFAULT_DURATION, store.doc.fps ?? DEFAULT_FPS);
    const v = sphereView(s, W / H, f);
    return [{ kind: 'scentre', x: v.cx * W, y: v.cy * W, r: v.r * W, f }, { kind: 'sradius', x: (v.cx + v.r) * W, y: v.cy * W, f }];
  }
  return [];
}
function drawSurface(ctx, l, W, H, dpr) {
  const hs = surfaceHandles(l, W, H);
  if (!hs.length) return;
  ctx.save(); ctx.strokeStyle = '#7fffd4'; ctx.lineWidth = 1.5 * dpr; ctx.setLineDash([4 * dpr, 4 * dpr]);
  ctx.beginPath();
  if (hs[0].kind === 'pin') hs.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  else ctx.arc(hs[0].x, hs[0].y, hs[0].r, 0, 7);
  ctx.closePath(); ctx.stroke(); ctx.setLineDash([]);
  if (!l.locked) for (const p of hs) { ctx.fillStyle = '#7fffd4'; ctx.beginPath(); ctx.arc(p.x, p.y, 6 * dpr, 0, 7); ctx.fill(); ctx.strokeStyle = '#04030a'; ctx.stroke(); }
  ctx.restore();
}
/** Corner handles of the shared box around several layers (px). */
const groupCorners = (b, W, H) => [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([hx, hy]) => ({ hx, hy, x: (hx < 0 ? b.l : b.r) * W, y: (hy < 0 ? b.t : b.b) * H }));
/** Pink smart-guide lines while a drag snaps to something (ui.guides, in fractions). */
function drawGuides(ctx, W, H, dpr) {
  if (!ui.guides?.length) return;
  ctx.save(); ctx.strokeStyle = '#ff3fa4'; ctx.lineWidth = dpr; ctx.setLineDash([]);
  for (const g of ui.guides) {
    ctx.beginPath();
    if (g.axis === 'x') { ctx.moveTo(g.at * W, 0); ctx.lineTo(g.at * W, H); } else { ctx.moveTo(0, g.at * H); ctx.lineTo(W, g.at * H); }
    ctx.stroke();
  }
  ctx.restore();
}

// ---------- canvas interaction ----------
let drag = null;
const pt = e => { const r = overlay.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, r }; };
overlay.addEventListener('pointerdown', e => {
  const p = pt(e), W = p.r.width, H = p.r.height, px = p.x * W, py = p.y * H;
  const sel = store.selected, single = store.selection.length < 2;
  if (single && sel && !sel.locked && sel.visible) {
    const sh = surfaceHandles(sel, W, H).find(hd => Math.hypot(hd.x - px, hd.y - py) < 10);
    if (sh) { drag = { kind: sh.kind, key: sh.key, id: sel.id, f: sh.f }; overlay.setPointerCapture(e.pointerId); return; }
    const hit = handles(sel, W, H, 22).find(hd => Math.hypot(hd.x - px, hd.y - py) < 9);
    if (hit) { drag = { kind: hit.kind, hx: hit.hx, hy: hit.hy, id: sel.id, from: [[sel.id, sel.x, sel.y, sel.w, sel.h, sel.data?.size]] }; overlay.setPointerCapture(e.pointerId); return; }
  }
  const group = store.selection.filter(l => l.visible && !l.locked);
  if (!single && group.length) { // a corner of the shared box: resize every selected layer together
    const box = unionBox(store.selection.filter(l => l.visible), W, H);
    const hit = groupCorners(box, W, H).find(c => Math.hypot(c.x - px, c.y - py) < 9);
    if (hit) {
      drag = { kind: 'group', hx: hit.hx, hy: hit.hy, id: sel.id, box, layers: structuredClone(group) };
      overlay.setPointerCapture(e.pointerId); return;
    }
  }
  const layers = store.doc.layers.filter(l => l.visible);
  // topmost movable layer under the pointer; locked layers (full backgrounds) only when nothing else is there
  const D = store.doc.duration ?? DEFAULT_DURATION, fps = store.doc.fps ?? DEFAULT_FPS;
  const under = [...layers].reverse().filter(l => hitTest(l, px, py, W, H, 4) || (l.surface && onSurface(l, p.x, p.y, store.doc.layers, ui.time, D, fps, W / H)));
  const target = under.find(l => !l.locked) ?? under[0];
  const adding = e.shiftKey || e.metaKey || e.ctrlKey;
  if (adding && target) { store.toggleSelect(target.id); requestRender(); return; } // ⇧-click: add to (or take out of) the selection
  if (!target || !store.selection.some(l => l.id === target.id)) store.select(target?.id ?? null);
  const moving = store.selection.filter(l => !l.locked);
  if (target && !target.locked) { drag = { kind: 'move', id: target.id, start: p, from: moving.map(l => [l.id, l.x, l.y]) }; overlay.setPointerCapture(e.pointerId); }
  requestRender();
});
overlay.addEventListener('pointermove', e => {
  if (!drag) return;
  const p = pt(e), W = p.r.width, H = p.r.height, snap = !e.metaKey && !e.ctrlKey; // hold ⌘ to drag without snapping
  const tol = 6 / W, tolY = 6 / H; // snap when within 6 screen pixels
  const moving = new Set(drag.kind === 'group' ? drag.layers.map(l => l.id) : drag.kind === 'move' ? drag.from.map(f => f[0]) : [drag.id]);
  const targets = () => snapTargets(store.doc.layers.filter(l => l.visible && !moving.has(l.id) && !(l.locked && l.w >= 0.98 && l.h >= 0.98)), W, H);
  ui.guides = [];
  store.change(d => {
    const l = d.layers.find(x => x.id === drag.id);
    if (drag.kind === 'pin') { // a corner pin of a Flat surface
      l.surface = { ...l.surface, [drag.key]: { x: +p.x.toFixed(4), y: +p.y.toFixed(4) } };
    } else if (drag.kind === 'scentre') { // the middle of a Sphere surface's ball (undoing its ride on a 3D layer)
      const c = sphereCentreFromView(p.x, p.y, drag.f);
      l.surface = { ...l.surface, cx: +c.cx.toFixed(4), cy: +c.cy.toFixed(4) };
    } else if (drag.kind === 'sradius') {
      const v = sphereView(l.surface, W / H, drag.f), k = drag.f && drag.f.raw.h > 0 ? drag.f.now.h / drag.f.raw.h : 1;
      l.surface = { ...l.surface, r: +Math.max(0.01, Math.hypot(p.x - v.cx, p.y * H / W - v.cy) / (k || 1)).toFixed(4) };
    } else if (drag.kind === 'move') {
      let dx = p.x - drag.start.x, dy = p.y - drag.start.y;
      if (snap) {
        const box = unionBox(drag.from.map(([id, fx, fy]) => ({ ...d.layers.find(z => z.id === id), x: fx + dx, y: fy + dy })), W, H);
        const s = snapBox(box, targets(), tol, tolY);
        dx += s.dx; dy += s.dy; ui.guides = s.guides;
      }
      for (const [id, fx, fy] of drag.from) { const m = d.layers.find(z => z.id === id); if (m) { m.x = fx + dx; m.y = fy + dy; } }
    } else if (drag.kind === 'resize') {
      let px = p.x, py = p.y;
      if (snap && !((l.rotation || 0) % 360)) { // upright layers: the dragged edge snaps (the pointer is that edge)
        const t = targets();
        if (drag.hx) { const s = snapValue(px, t.xs, tol, 'x'); px = s.v; if (s.guide) ui.guides.push(s.guide); }
        if (drag.hy) { const s = snapValue(py, t.ys, tolY, 'y'); py = s.v; if (s.guide) ui.guides.push(s.guide); }
      }
      const keep = e.shiftKey || l.type === 'image' || l.type === 'qr';
      const [, , , w0, , size0] = drag.from[0];
      Object.assign(l, resize(l, drag.hx, drag.hy, px * W, py * H, W, H, keep));
      if (keep && e.shiftKey && size0 && (l.type === 'text' || l.type === 'events')) l.data.size = size0 * l.w / w0; // ⇧: the words grow with the box
    } else if (drag.kind === 'group') {
      let px = p.x, py = p.y;
      if (snap) { const t = targets(); const sx = snapValue(px, t.xs, tol, 'x'), sy = snapValue(py, t.ys, tolY, 'y'); px = sx.v; py = sy.v; ui.guides = [sx.guide, sy.guide].filter(Boolean); }
      const keep = e.shiftKey || drag.layers.some(x => x.type === 'image' || x.type === 'qr');
      const to = resizeBox(drag.box, drag.hx, drag.hy, px, py, keep);
      const fit = scaleInto(drag.layers, drag.box, to);
      drag.layers.forEach((o, i) => {
        const m = d.layers.find(z => z.id === o.id); if (!m) return;
        const { scale, ...g } = fit[i]; Object.assign(m, g);
        if ((o.type === 'text' || o.type === 'events') && o.data?.size) m.data.size = o.data.size * scale; // text grows with the box
      });
    } else l.rotation = rotation(l, p.x * W, p.y * H, W, H, e.shiftKey);
  }, 'drag:' + drag.id, false);
  requestRender(); // the guide lines can change even when nothing moved
});
const endDrag = () => { ui.guides = []; requestRender(); if (drag) { if (drag.kind === 'move') did('layer-moved'); drag = null; store.seal(); store.emit({ rebuild: true }); } };
overlay.addEventListener('pointerup', endDrag);
overlay.addEventListener('pointercancel', endDrag);
overlay.addEventListener('dblclick', () => { if (store.selected?.type === 'text') document.querySelector('#inspector textarea')?.focus(); });

// ---------- actions ----------
const actions = {
  add(type) {
    if (type === 'logo') return this.addLogo();
    const pal = store.doc.palette ?? [];
    const p = window.flyer.brand?.profile ?? {};
    const l = newLayer(type, type === 'text' ? { data: { text: '{series}', ...(p.font2 ? { font: p.font2, weight: 400 } : {}), ...(p.color2 ? { color: p.color2 } : {}) } } : type === 'events' ? { data: { color: pal[4] ?? '#ffffff', accent: pal[2] ?? '#c7aee6' } } : {});
    store.change(d => { d.layers.push(l); }); store.select(l.id);
  },
  /** The active profile's logo: its picture, or the artist name in the logo font. */
  addLogo() {
    const b = window.flyer.brand;
    if (!b?.hasProfile) { $('#brandBox').open = true; $('#brandBox').scrollIntoView({ block: 'nearest' }); setStatus('Make a brand profile first (Brand profiles, on the left): its logo goes on the flyer.'); return; }
    const p = b.profile, box = { x: 0.5, y: 0.12, w: 0.5, h: 0.12 };
    const l = p.logoImage ? newLayer('image', { name: 'Logo', ...box, data: { src: p.logoImage, fit: 'contain' } })
      : newLayer('text', { name: 'Logo', ...box, data: { text: '{artist}', font: p.logoFont || 'Tektur', weight: 700, case: 'upper', tracking: 0.06 } });
    store.change(d => { d.layers.push(l); }); store.select(l.id);
    setStatus(p.logoImage ? 'Logo added.' : 'Logo added: the artist name in the logo font (pick a logo picture in Brand profiles to use one).');
  },
  remove() { const ids = store.selection.map(l => l.id); if (!ids.length) return; store.change(d => { d.layers = d.layers.filter(l => !ids.includes(l.id)); pruneSets(d); }); store.select(null); },
  // ----- named sets: one click selects all their layers; they never change layer order -----
  makeSet(name, color) { const ids = store.selection.map(l => l.id); if (ids.length < 2) return; let set; store.change(d => { set = makeSet(d, ids, name, color); }); store.selectMany(ids); setStatus(`Set “${set.name}” made: click its dot in the Layers list to select all ${ids.length} layers again.`); },
  selectSet(id) { const ids = setLayerIds(store.doc, id); if (ids.length) store.selectMany(ids); },
  removeSet(id) { store.change(d => removeSet(d, id)); },
  editSet(id, props) { store.change(d => editSet(d, id, props), 'set:' + id); },
  leaveSet() { const ids = store.selection.map(l => l.id); store.change(d => leaveSet(d, ids)); },
  renameLayer(id, name) { name = String(name).trim(); if (name) store.change(d => { const l = d.layers.find(x => x.id === id); if (l) l.name = name.slice(0, 80); }); },
  duplicate() {
    const sel = store.selection; if (!sel.length) return;
    const copies = sel.map(s => ({ ...structuredClone(s), id: uid(), name: s.name + ' copy', x: Math.min(1, s.x + 0.02), y: Math.min(1, s.y + 0.02) }));
    store.change(d => { sel.forEach((s, k) => d.layers.splice(d.layers.findIndex(l => l.id === s.id) + 1, 0, copies[k])); });
    store.selectMany(copies.map(c => c.id));
  },
  /** Move the selected layers one step forward (1) or back (-1) in the stack. */
  move(dir) {
    const ids = store.selection.map(l => l.id); if (!ids.length) return;
    store.change(d => {
      const order = dir > 0 ? [...d.layers.keys()].reverse() : [...d.layers.keys()];
      for (const i of order) { const j = i + dir; if (ids.includes(d.layers[i].id) && j >= 0 && j < d.layers.length && !ids.includes(d.layers[j].id)) [d.layers[i], d.layers[j]] = [d.layers[j], d.layers[i]]; }
    });
  },
  /** A font for every selected text or event-list layer (keeps a weight the font has). */
  setFont(family) {
    const f = library.allFonts().find(x => x.family === family), ws = f?.faces?.map(x => x.weight) ?? [];
    const ids = store.selection.filter(l => l.type === 'text' || l.type === 'events' || (l.type === 'model' && l.data.source === 'text')).map(l => l.id);
    if (!ids.length) { setStatus('Select a text layer first, then pick a font.'); return; }
    store.change(d => { for (const l of d.layers) if (ids.includes(l.id)) { l.data.font = family; if (ws.length && !ws.includes(l.data.weight)) l.data.weight = ws[0]; } });
    did('font-set');
  },
  /** One color on the selected layers (text color, shape fill, background color). */
  paint(c) {
    const ids = store.selection.map(l => l.id); if (!ids.length) { setStatus('Select a layer first, then click a color.'); return; }
    store.change(d => { for (const l of d.layers) if (ids.includes(l.id)) {
      if (l.type === 'text' || l.type === 'events' || l.type === 'qr') l.data.color = c; else if (l.type === 'shape') l.data.fill = c; else if (l.type === 'background') l.data.c2 = c; } });
  },
  /** Add an effect or Look to every selected layer, or to the whole flyer when nothing is selected. */
  addEffect(step) {
    const ids = store.selection.map(l => l.id);
    store.change(d => { if (!ids.length) d.globalEffects.push(structuredClone(step)); else for (const l of d.layers) if (ids.includes(l.id)) l.effects.push(structuredClone(step)); });
    did('effect-added');
  },
  openLibrary(tab, target = null) { media.open(tab, target); },
  /** Add a date (picked on the calendar, or a week after the last); the first time a flyer gets a second date it switches to its month layout. */
  async addEvent(date = '') {
    const doc = store.doc, prev = sortEvents(doc.events).at(-1);
    const ev = nextEvent(prev, date);
    const events = [...doc.events, ev];
    let msg = `Added date ${events.length} (${fillSlots('{date_short}', ev) || 'no date'}).`;
    if (events.length === 2 && !doc.layers.some(l => l.type === 'events') && doc.gen) {
      const next = await genPanel.make(doc.gen.seed ?? 1, { events, locks: { palette: true, font: true, hero: true, look: true, background: true } });
      store.eventIndex = 1; store.replace(next);
      setStatus(msg + ' The flyer was made again as a month layout with the same colors, fonts, hero and background (Undo goes back).');
      return;
    }
    if (events.length === 2 && !doc.layers.some(l => l.type === 'events')) {
      const tpl = doc.templateId ? await loadTemplate(doc.templateId).catch(() => null) : null;
      if (tpl?.multi) {
        const next = switchToMulti(doc, tpl, events);
        store.eventIndex = 1; store.replace(next);
        setStatus(msg + ' The flyer now uses its month layout (Undo goes back).');
        return;
      }
      const pal = doc.palette ?? [];
      store.change(d => { d.events = events; d.layers.push(newLayer('events', { data: { color: pal[4] ?? '#ffffff', accent: pal[2] ?? '#c7aee6', shadow: true } })); });
      msg += ' An event list was added to the flyer; move it where it fits.';
    } else store.change(d => { d.events = events; });
    store.eventIndex = events.length - 1;
    store.emit({ all: true });
    setStatus(msg);
  },
  removeEvent(i) {
    if (store.doc.events.length < 2) return;
    store.change(d => { d.events.splice(i, 1); });
    store.eventIndex = Math.max(0, i - 1);
    store.emit({ all: true });
    setStatus('Event removed (Undo brings it back).');
  },
  useModel(src) {
    const s = store.selected, ids = store.selection.filter(l => l.type === 'model').map(l => l.id);
    if (s?.type === 'model') store.change(d => { for (const l of d.layers) if (ids.includes(l.id)) Object.assign(l.data, { source: 'file', src }); });
    else { const l = newLayer('model', { data: { source: 'file', src, yaw: 0, pitch: 0 } }); store.change(d => { d.layers.push(l); }); store.select(l.id); }
  },
  /** A picture picked in the Library is always a new layer (round 4); swapping one goes through the image panel's "change…". */
  useImage(src) {
    const l = newLayer('image', { data: { src } }); store.change(d => { d.layers.push(l); }); store.select(l.id);
    setStatus('Picture added as a new layer. To swap a picture instead, select it and use "change…" in its settings.');
  },
};
const panels = new Panels(store, library, actions);
const setStatus = msg => { $('#status').textContent = msg; ui.msgUntil = performance.now() + 8000; };
const media = new MediaLibrary({ store, library, actions, setStatus });
window.flyer.media = media;
$('#openLib').onclick = () => media.toggle();
const brand = new BrandPanel(store, library, setStatus);
brand.openLibrary = (tab, target) => media.open(tab, target);
brand.onChange = () => requestRender();
await brand.init();
window.flyer.brand = brand;
const envFor = doc => ({ event: withArtist(doc.events, artistName())[0], events: withArtist(doc.events, artistName()), version: library.version, palette: doc.palette ?? [], time: 0, seed: doc.seed ?? 1,
  duration: doc.duration ?? DEFAULT_DURATION, fps: doc.fps ?? DEFAULT_FPS, getImage: src => library.getImage(src), placeholders: false, library });
const genPanel = new GeneratePanel({ store, library, pipeline, brand, envFor, setStatus, afterRender: () => requestRender(),
  showCover: () => { if (formatSize(store.doc.format).kind === 'reel') { setPlaying(false); ui.time = coverTime(store.doc); requestRender(); } },
  // older computers: Fast preview on, few processor cores, or playback measured at over 40 ms a frame
  isSlow: () => ui.fast || (navigator.hardwareConcurrency ?? 8) <= 4 || ui.frameMs > 40 });
window.flyer.gen = genPanel;
if (firstStart && !startTpl) { await genPanel.fixContrast(store.doc); store.autosave?.(); requestRender(); } // the first flyer gets the same contrast check as Generate, no undo step
store.on(() => requestRender());

// ---------- top bar ----------
const fmtSel = $('#format');
for (const [id, f] of Object.entries(FORMATS)) fmtSel.append(new Option(f.name, id));
const tplSel = $('#template');
function fillTemplates(selectId) {
  tplSel.replaceChildren();
  const add = (label, list) => { if (!list.length) return; const g = document.createElement('optgroup'); g.label = label; for (const t of list) g.append(new Option(t.name, t.id)); tplSel.append(g); };
  add('Built-in', library.templates);
  add('Mine', [...library.myTemplates].sort((a, b) => a.name.localeCompare(b.name)));
  if (selectId) tplSel.value = selectId;
  syncTplButtons();
}
function syncTplButtons() { $('#tplDelete').disabled = $('#tplRename').disabled = !tplSel.value.startsWith('mine:'); }
fillTemplates(store.doc.templateId?.startsWith('tpl-') ? store.doc.templateId : undefined);
tplSel.onchange = syncTplButtons;
function syncTopbar() {
  const f = store.doc.format, size = formatSize(f);
  fmtSel.value = f.id;
  $('#customSize').hidden = f.id !== 'custom';
  $('#customW').value = size.w; $('#customH').value = size.h;
  $('#bleedWrap').hidden = size.kind !== 'print';
  $('#bleed').checked = !!f.bleed;
}
store.on(info => { if (info.all || info.rebuild) syncTopbar(); });
fmtSel.onchange = () => store.change(d => { d.format = { id: fmtSel.value, bleed: false, ...(fmtSel.value === 'custom' ? { w: 1080, h: 1080 } : {}) }; });
$('#customW').onchange = $('#customH').onchange = () => store.change(d => { d.format.w = Math.max(64, Math.min(8000, +$('#customW').value)); d.format.h = Math.max(64, Math.min(8000, +$('#customH').value)); });
$('#bleed').onchange = e => { store.change(d => { d.format.bleed = e.target.checked; }); $('#safeMenu').ontoggle(); }; // the list of guides changes with bleed
/** "Use the template's event details, or keep the ones on screen?" → 'template', 'keep' or null (Cancel). */
function askEventDetails(tplName) {
  const dlg = $('#tplEventsDialog');
  $('#tplEventsName').textContent = tplName;
  dlg.returnValue = '';
  dlg.showModal();
  return new Promise(res => dlg.addEventListener('close', () => res(['template', 'keep'].includes(dlg.returnValue) ? dlg.returnValue : null), { once: true }));
}
async function applyTemplate(id, ask = true) {
  const tpl = await loadTemplate(id);
  if (!tpl) { setStatus('That template is no longer in the app.'); return; }
  const which = ask ? await askEventDetails(tpl.name) : 'keep'; // walkthroughs keep the details on screen
  if (!which) return;
  const next = which === 'keep' ? fromTemplate(tpl, store.doc.format.id, store.doc.events, store.doc.fields) : fromTemplate(tpl, store.doc.format.id, null);
  next.templateId = id;
  if (!tpl.format) next.format = structuredClone(store.doc.format); // keep custom size and bleed; Reel templates switch to 9:16
  tplSel.value = id;
  store.replace(next);
  did('template-applied');
}
$('#applyTemplate').onclick = () => applyTemplate(tplSel.value);
// ---------- templates, like a word processor: Save (⌘S) overwrites the one being worked on; Save as new, Rename, Delete, Open ----------
const closeMenu = () => { $('#tplMenu').open = false; };
/** Remember which own template the flyer is now (Save overwrites it). Not an undo step. */
function workingOn(t) { store.doc.templateId = t.id; store.doc.template = t.name; store.autosave(); }
async function storeTemplate(name, id) {
  const t = { ...toTemplate(store.doc, name), id, saved: new Date().toISOString() };
  await library.saveTemplate(t);
  workingOn(t);
  fillTemplates(t.id);
  did('template-saved');
  return t;
}
/** Save as a new template under `name`; a name already in use asks "Replace it?" (ask = false replaces without asking: walkthroughs).
 *  Answering No asks for another name. Returns the saved template, or null when canceled. */
async function saveTemplate(name, ask = true) {
  for (;;) {
    name = name?.trim();
    if (!name) return null;
    const plan = saveAsPlan(library.myTemplates, name, 'mine:' + uid());
    if (!ask || !plan.replaces || confirm(`You already have a template called "${plan.replaces.name}". Replace it?`)) {
      const t = await storeTemplate(name, plan.id);
      setStatus(`Saved template "${t.name}" (under Template → Mine). Save (⌘S) now updates it.`);
      return t;
    }
    name = prompt('Pick another name for this template:', name);
  }
}
async function saveAsNew() {
  const suggestion = store.doc.template ? (store.doc.templateId?.startsWith('mine:') ? store.doc.template + ' copy' : store.doc.template + ' (mine)') : 'My template';
  return saveTemplate(prompt('Name for the new template:', suggestion));
}
/** Save (⌘S): overwrite the own template this flyer came from; a built-in one or none → Save as new. */
async function saveOver() {
  const s = saveTarget(library.myTemplates, store.doc.templateId);
  if (s.ask) return saveAsNew();
  const t = await storeTemplate(s.overwrite.name, s.overwrite.id);
  setStatus(`Saved "${t.name}".`);
  return t;
}
/** A template from a file: a name already in use asks "Replace it?"; No keeps both (the new one gets a number). */
async function addTemplate(template) {
  const plan = saveAsPlan(library.myTemplates, template.name, 'mine:' + uid());
  let { id } = plan, name = template.name;
  if (plan.replaces && !confirm(`You already have a template called "${plan.replaces.name}". Replace it with the one from the file?\n\nOK replaces it. Cancel keeps both.`)) {
    id = 'mine:' + uid(); name = uniqueName(library.myTemplates, name);
  }
  const t = { ...template, name, id, saved: new Date().toISOString() };
  await library.saveTemplate(t);
  fillTemplates(t.id);
  return t;
}
$('#tplMenu').addEventListener('toggle', () => {
  if (!$('#tplMenu').open) return;
  const s = saveTarget(library.myTemplates, store.doc.templateId);
  $('#tplSaveOver').textContent = s.ask ? 'Save… (⌘S)' : `Save "${s.overwrite.name}" (⌘S)`;
  $('#tplWorking').textContent = s.ask
    ? (store.doc.template ? `This flyer comes from the built-in "${store.doc.template}". Save makes your own copy.` : 'This flyer is not saved as a template yet.')
    : `Working on your template "${s.overwrite.name}". Save updates it; Save as new makes a copy.`;
});
$('#tplSaveOver').onclick = () => { closeMenu(); saveOver(); };
$('#tplSave').onclick = () => { closeMenu(); saveAsNew(); };
$('#tplExport').onclick = async () => { // the flyer as it is now (not the stored template), so recent changes travel too
  closeMenu();
  await files.saveTemplate({ ...toTemplate(store.doc, store.doc.template || 'My template') });
  did('template-file');
};
$('#tplImport').onclick = () => { closeMenu(); $('#tplPick').click(); };
$('#tplPick').onchange = async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  if (!/\.json$/i.test(file.name)) { await openFile(file); return; } // .flyer template (with its own files)
  let r;
  try { r = checkTemplate(JSON.parse(await file.text())); } catch { r = { ok: false, error: 'This file is not a template (it could not be read as JSON).' }; }
  if (!r.ok) { alert(r.error); return; }
  const t = await addTemplate(r.template);
  setStatus(`Added template "${t.name}". Click Apply to use it.`);
  did('template-imported');
};
$('#tplRename').onclick = async () => {
  closeMenu();
  const t = library.myTemplates.find(x => x.id === tplSel.value);
  if (!t) return;
  const name = prompt('New name for this template:', t.name)?.trim();
  if (!name || name === t.name) return;
  const plan = renamePlan(library.myTemplates, t.id, name);
  if (plan.clash) {
    if (!confirm(`You already have a template called "${plan.clash.name}". Replace it? (That one is deleted.)`)) return;
    await library.deleteTemplate(plan.clash.id);
    if (store.doc.templateId === plan.clash.id) workingOn(t);
  }
  await library.saveTemplate({ ...t, name });
  if (store.doc.templateId === t.id) workingOn({ id: t.id, name });
  fillTemplates(t.id);
  setStatus(`Renamed "${t.name}" to "${name}".`);
};
$('#tplDelete').onclick = async () => {
  closeMenu();
  const t = library.myTemplates.find(x => x.id === tplSel.value);
  if (!t || !confirm(`Delete your template "${t.name}"? This can't be undone. (Flyers made from it stay.)`)) return;
  await library.deleteTemplate(t.id);
  if (store.doc.templateId === t.id) { delete store.doc.templateId; store.autosave(); } // Save now asks for a name
  fillTemplates();
  setStatus(`Deleted template "${t.name}".`);
};
// ---------- File menu: .flyer project files, backup and restore ----------
const files = new FileMenu({ store, library, brand, setStatus, addTemplate, afterTemplates: id => fillTemplates(id), afterAssets: () => media.render() });
window.flyer.files = files;
const closeFileMenu = () => { $('#fileMenu').open = false; };
/** Open a .flyer or backup; tells the walkthrough when it added a template. */
async function openFile(file) {
  const before = library.myTemplates.length;
  await files.open(file);
  if (library.myTemplates.length > before) did('template-imported');
}
/** File → Start a blank flyer: no layers or effects, the same format, the first event's details. Undo goes back. */
function blankFlyer() {
  closeFileMenu();
  store.replace({ ...newDoc(store.doc.format.id), format: structuredClone(store.doc.format), events: [{ ...store.doc.events[0] }], duration: store.doc.duration ?? DEFAULT_DURATION });
  setStatus('Blank flyer. Add layers from the top bar (Undo brings the old flyer back).');
  did('blank');
}
$('#fileBlank').onclick = blankFlyer;
$('#fileMenu').addEventListener('toggle', async () => {
  if (!$('#fileMenu').open) return;
  const t = await files.lastBackup();
  $('#lastBackup').textContent = t ? `Last backup: ${new Date(t).toLocaleDateString()}` : 'No backup yet. Browsers can wipe their storage, so back up now and then.';
});
$('#fileSave').onclick = () => { closeFileMenu(); files.saveProject(); };
$('#fileOpen').onclick = $('#fileRestore').onclick = () => { closeFileMenu(); $('#flyerPick').click(); };
$('#fileBackup').onclick = () => { closeFileMenu(); files.backup(); };
$('#flyerPick').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) openFile(f); };
$('#undo').onclick = () => store.undo();
$('#redo').onclick = () => store.redo();
document.querySelectorAll('[data-add]').forEach(b => { b.onclick = () => { $('#addMenu').open = false; actions.add(b.dataset.add); }; });
document.addEventListener('pointerdown', e => { if (!e.target.closest('#addMenu')) $('#addMenu').open = false; }); // the Add menu closes when you click elsewhere
// ---------- eyedropper: a pipette button beside every color box ----------
// Chrome and Edge have a screen-wide eyedropper (EyeDropper); Firefox and Safari 17.6 don't, so there the button picks
// a color from the flyer itself: click the button, then click on the flyer (Esc cancels).
const PIPETTE = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true">'
  + '<path d="M10.5 2.5a1.8 1.8 0 0 1 2.5 0l.5.5a1.8 1.8 0 0 1 0 2.5L12 7 9 4z"/><path d="M11 6 4.5 12.5 2.5 13.5 3.5 11.5 10 5"/></svg>';
function addDroppers(root) {
  const list = root.matches?.('input[type=color]') ? [root] : root.querySelectorAll?.('input[type=color]') ?? [];
  for (const inp of list) {
    if (inp.dataset.dropper) continue;
    inp.dataset.dropper = '1';
    const btn = h('button', { type: 'button', class: 'dropper', title: window.EyeDropper ? 'Pick a color from anywhere on the screen' : 'Pick a color from the flyer: click here, then on the flyer',
      'aria-label': 'Pick a color', onclick: () => pickColor(inp) });
    btn.innerHTML = PIPETTE;
    const next = inp.nextElementSibling;
    if (next?.tagName === 'SPAN' && !next.childNodes.length) next.append(btn); else inp.after(btn); // settings rows keep an empty cell for it
  }
}
new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) addDroppers(n); }).observe(document.body, { childList: true, subtree: true });
addDroppers(document);
async function pickColor(inp) {
  let hex = null;
  if (window.EyeDropper) { try { hex = (await new window.EyeDropper().open()).sRGBHex; } catch { return; } } // Esc: nothing picked
  else hex = await pickFromFlyer();
  if (!hex) return;
  if (hex.startsWith('rgb')) hex = '#' + hex.match(/\d+/g).slice(0, 3).map(n => (+n).toString(16).padStart(2, '0')).join('');
  inp.value = hex;
  inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true }));
}
function pickFromFlyer() {
  return new Promise(resolve => {
    stage.classList.add('picking'); setStatus('Click on the flyer to pick a color (Esc cancels).');
    const done = v => { stage.classList.remove('picking'); window.removeEventListener('pointerdown', down, true); window.removeEventListener('keydown', key, true); resolve(v); };
    const key = e => { if (e.key === 'Escape') { e.preventDefault(); done(null); } };
    const down = e => {
      e.preventDefault(); e.stopPropagation();
      const r = glCanvas.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return done(null);
      renderNow(); // read the pixel straight after drawing, while the WebGL picture is still there
      const c = document.createElement('canvas'); c.width = c.height = 1;
      const x = Math.min(glCanvas.width - 1, Math.floor((e.clientX - r.left) / r.width * glCanvas.width)), y = Math.min(glCanvas.height - 1, Math.floor((e.clientY - r.top) / r.height * glCanvas.height));
      const g = c.getContext('2d'); g.drawImage(glCanvas, x, y, 1, 1, 0, 0, 1, 1);
      const [R, G, B] = g.getImageData(0, 0, 1, 1).data;
      done('#' + [R, G, B].map(n => n.toString(16).padStart(2, '0')).join(''));
    };
    setTimeout(() => { window.addEventListener('pointerdown', down, true); window.addEventListener('keydown', key, true); });
  });
}
// Safe zones menu: one tick box per guide of the current format; what's switched off is remembered in this browser.
function loadSafeOff() { try { return new Set(JSON.parse(localStorage.getItem('flyer.safeOff') ?? '[]')); } catch { return new Set(); } }
$('#safeMenu').ontoggle = () => {
  if (!$('#safeMenu').open) return;
  $('#safeBody').replaceChildren(...safeZones(store.doc.format).map(z => h('label', { class: 'check' },
    h('input', { type: 'checkbox', checked: !ui.safeOff.has(z.id), onchange: e => {
      ui.safeOff[e.target.checked ? 'delete' : 'add'](z.id);
      try { localStorage.setItem('flyer.safeOff', JSON.stringify([...ui.safeOff])); } catch { /* private window: not remembered */ }
      drawOverlay();
    } }), z.label)), h('small', { class: 'hint' }, 'Guides only: they never appear in exports.'));
};
document.addEventListener('pointerdown', e => { if (!e.target.closest('#safeMenu')) $('#safeMenu').open = false; });
$('#fast').onchange = e => { ui.fast = e.target.checked; pipeline.clearCache(); requestRender(); };
// ---------- play bar: the loop clock. Still exports save the frame shown; MP4 renders the whole loop ----------
const duration = () => store.doc.duration ?? DEFAULT_DURATION;
const durSel = $('#duration'), scrub = $('#scrub');
ui.playbarReady = true;
for (const d of DURATIONS) durSel.append(new Option(d + ' s', d));
const fpsSel = $('#fps');
for (const f of FPS_CHOICES) fpsSel.append(new Option(f + ' fps', f));
let lastTick = 0;
function tick(ts) {
  if (!ui.animating) return;
  if (lastTick) {
    ui.time = (ui.time + Math.min(0.1, (ts - lastTick) / 1000)) % duration();
    if (document.visibilityState === 'visible') ui.frameMs = ui.frameMs ? ui.frameMs * 0.9 + Math.min(500, ts - lastTick) * 0.1 : ts - lastTick; // running average of real frame times while playing (hidden tabs run slow on purpose)
  }
  lastTick = ts;
  renderNow();
  requestAnimationFrame(tick);
}
function setPlaying(on) {
  ui.animating = on; lastTick = 0;
  $('#play').textContent = on ? '❚❚' : '▶';
  if (on) requestAnimationFrame(tick);
}
function syncPlaybar() {
  const D = duration();
  if (ui.time > D) ui.time = 0;
  if (!DURATIONS.includes(D) && !durSel.querySelector(`option[value="${D}"]`)) durSel.append(new Option(D + ' s', D));
  durSel.value = D; scrub.max = D; scrub.value = ui.time;
  const F = store.doc.fps ?? DEFAULT_FPS;
  if (!fpsSel.querySelector(`option[value="${F}"]`)) fpsSel.append(new Option(F + ' fps', F));
  fpsSel.value = F;
  $('#clock').textContent = `${ui.time.toFixed(1)} / ${D} s`;
  $('#coverInfo').textContent = `cover at ${coverTime(store.doc).toFixed(1)} s${store.doc.cover == null ? ' (auto)' : ''}`;
}
$('#play').onclick = () => setPlaying(!ui.animating);
scrub.oninput = () => { setPlaying(false); ui.time = +scrub.value; requestRender(); };
durSel.onchange = () => store.change(d => { d.duration = +durSel.value; });
fpsSel.onchange = () => store.change(d => { d.fps = +fpsSel.value; });
$('#setCover').onclick = () => store.change(d => { d.cover = Math.round(ui.time * 100) / 100; });

// ---------- keyboard ----------
window.addEventListener('keydown', e => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); if (!e.repeat) saveOver(); return; } // Save the template (also while typing), never the web page
  if (mod && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); e.shiftKey ? store.redo() : store.undo(); return; }
  if (typing) return;
  if (e.key === ' ' && !mod) { e.preventDefault(); setPlaying(!ui.animating); return; }
  const s = store.selected;
  if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); actions.duplicate(); return; }
  if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); store.selectMany(store.doc.layers.filter(l => !l.locked).map(l => l.id)); return; }
  if (!s) return;
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); actions.remove(); return; }
  const px = e.shiftKey ? 10 : 1, size = formatSize(store.doc.format); // arrows: 1 px of the finished flyer, ⇧: 10 px
  const dx = { ArrowLeft: -px, ArrowRight: px }[e.key] ?? 0, dy = { ArrowUp: -px, ArrowDown: px }[e.key] ?? 0;
  if (dx || dy) { e.preventDefault(); const ids = store.selection.filter(l => !l.locked).map(l => l.id); store.change(d => { for (const l of d.layers) if (ids.includes(l.id)) { l.x += dx / size.w; l.y += dy / size.h; } }, 'nudge:' + ids.join()); }
});

// ---------- drag and drop / file picker ----------
async function addFiles(files) {
  const added = await library.addFiles([...files]);
  const img = added.find(a => a.kind === 'image');
  if (img) actions.useImage('mine:' + img.sha);
  const model = added.find(a => a.kind === 'model');
  if (model) actions.useModel('mine:' + model.sha);
  const font = added.find(a => a.kind === 'font');
  if (added.length) setStatus(`Added ${added.map(a => a.name).join(', ')} to your library (Library button, right side).` + (font ? ' Fonts appear in every font list.' : ''));
  else setStatus('Those files are not images, fonts or 3D models.');
  media.render();
  did('files-added');
}
stage.addEventListener('pointerdown', e => { if (e.target === stage || e.target.id === 'canvasWrap') store.select(null); }); // click beside the flyer: nothing selected (whole-flyer settings)
// Files dropped anywhere on the window: .flyer and backup .zip files open; pictures, fonts and 3D files join the library.
// (The Library drawer handles its own drops.) Without this the browser would open a dropped file in place of the app.
const hasFiles = e => [...(e.dataTransfer?.types ?? [])].includes('Files');
let dragDepth = 0;
window.addEventListener('dragenter', e => { if (hasFiles(e)) { dragDepth++; stage.classList.add('dragover'); } });
window.addEventListener('dragover', e => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
window.addEventListener('dragleave', e => { if (hasFiles(e) && --dragDepth <= 0) { dragDepth = 0; stage.classList.remove('dragover'); } });
window.addEventListener('drop', () => { dragDepth = 0; stage.classList.remove('dragover'); }, true); // also when the Library drawer takes the drop
window.addEventListener('drop', e => {
  if (!hasFiles(e)) return;
  e.preventDefault(); dragDepth = 0; stage.classList.remove('dragover');
  const dropped = [...e.dataTransfer.files], zips = dropped.filter(f => /\.(flyer|zip)$/i.test(f.name));
  for (const z of zips) openFile(z);
  if (dropped.length > zips.length) addFiles(dropped.filter(f => !zips.includes(f)));
});
$('#filePick').onchange = e => { addFiles(e.target.files); e.target.value = ''; };

// ---------- export ----------
const dlg = $('#exportDialog');
let videoJob = null; // { cancel } while an MP4 is being made; the Export button then stops it
$('#export').onclick = () => {
  if (videoJob) { videoJob.cancel = true; return; }
  setPlaying(false);
  const size = formatSize(store.doc.format);
  $('#exportNote').innerHTML = size.kind === 'print'
    ? `Print: ${size.w}×${size.h}px at 300 DPI${size.bleedPx ? ' with bleed' : ' (turn on bleed in Safe zones ▾ if the print shop asks)'}. <span class="warn">Colors are RGB: bright blues, greens and neons can look duller on paper.</span>`
    : `${size.w}×${size.h}px${size.kind === 'post' ? ' (2× makes ' + size.w * 2 + '×' + size.h * 2 + ')' : ''}. PNG/JPEG save the frame shown. MP4: ${duration()} s at ${store.doc.fps ?? DEFAULT_FPS} fps, loops; older Macs take a few minutes${(store.doc.fps ?? DEFAULT_FPS) > 30 ? ' (60 fps takes about twice as long; Instagram may play it at 30)' : ''} (press Stop to cancel).`;
  dlg.querySelector('[value=mp4]').disabled = size.kind === 'print';
  dlg.querySelector('[value=pdf]').checked = size.kind === 'print';
  dlg.querySelector('[value=png]').checked = size.kind === 'post' || size.kind === 'custom';
  dlg.querySelector('[value=mp4]').checked = size.kind === 'reel';
  $('#exportName').value = defaultFileName(store.doc, localToday());
  syncExportExt();
  renderProof();
  dlg.showModal();
};
const localToday = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const EXT = { mp4: 'mp4', png: 'png', jpeg: 'jpg', pdf: 'pdf' };
function syncExportExt() { $('#exportExt').textContent = ' .' + EXT[new FormData(dlg.querySelector('form')).get('kind')]; }
dlg.querySelector('form').addEventListener('change', e => { if (e.target.name === 'kind') syncExportExt(); });
$('#exportName').addEventListener('keydown', e => { if (e.key === 'Enter') e.preventDefault(); }); // Enter in the name box doesn't export by surprise
// Proof step: every text on the flyer as it will print, with things worth a second look.
function renderProof() {
  const k = brand.profile, ev = store.doc.events[0] ?? {};
  const brandWords = [k.artist, k.name, ...store.doc.events.flatMap(e => [e.series, e.venue, ...(e.guests ?? []).flatMap(g => [g.name, g.city, g.genre])]), ...Object.values(ev.custom ?? {})]
    .join(' ').split(/[^A-Za-zÀ-ÿ']+/).filter(Boolean);
  const today = localToday();
  const waiting = [];
  const lack = (f, w, t) => { const r = missingLetters(f, w, t, library); if (!r) waiting.push(loadFontData(f, w, library)); return r; };
  const { items, notes, count } = proofItems({ ...store.doc, events: withArtist(store.doc.events, artistName()) }, { today, brandWords, creditOf: src => library.builtIn(src)?.credit ?? null, missingLetters: lack });
  if (waiting.length) Promise.all(waiting).then(() => { if (dlg.open) renderProof(); }); // fonts read: check their letters
  $('#proofSummary').textContent = count ? `${count} thing${count > 1 ? 's' : ''} to check (marked ⚠). Click a text to see the spell-checker\'s red underlines.` : 'Nothing flagged. Read it once anyway; click a text to see the spell-checker\'s red underlines.';
  $('#proofSummary').className = count ? 'hint warn' : 'hint';
  const ul = $('#proof'); ul.replaceChildren();
  for (const n of notes) { const li = document.createElement('li'); li.className = 'warn'; li.textContent = '⚠ ' + n; ul.append(li); }
  for (const it of items) {
    const li = document.createElement('li');
    const txt = document.createElement('div'); txt.className = 'proofText'; txt.textContent = it.text || '(empty)';
    txt.contentEditable = 'true'; txt.spellcheck = true; txt.title = 'For reading only: fix words in the event details or the layer';
    const go = document.createElement('button'); go.type = 'button'; go.textContent = 'Go to'; go.title = 'Close and select this text layer';
    go.onclick = () => { dlg.close('cancel'); store.select(it.id); };
    const head = document.createElement('div'); head.className = 'inline'; head.append(Object.assign(document.createElement('span'), { className: 'muted small', textContent: it.name }), go);
    li.append(head, txt);
    for (const w of it.warnings) li.append(Object.assign(document.createElement('div'), { className: 'warn small', textContent: '⚠ ' + w }));
    ul.append(li);
  }
}
dlg.addEventListener('close', async () => {
  if (dlg.returnValue !== 'ok') return;
  did('export-start');
  const f = new FormData(dlg.querySelector('form'));
  const btn = $('#export'), base = safeFileName(f.get('fileName'), 'x', defaultFileName(store.doc, localToday())).slice(0, -2);
  if (f.get('kind') === 'mp4') { await exportMp4(!!f.get('cover'), base); return; }
  btn.disabled = true; btn.textContent = 'Exporting…';
  try {
    const r = await exportFlyer(pipeline, store.doc, env(), library, { kind: f.get('kind'), scale: f.get('double') ? 2 : 1, marks: !!f.get('marks') });
    r.name = `${base}.${EXT[f.get('kind')]}`;
    download(r.blob, r.name);
    setStatus(`Exported ${r.name} (${r.w}×${r.h}px, ${(r.blob.size / 1e6).toFixed(1)} MB)`);
    window.flyer.lastExport = r;
  } catch (e) { alert('Export failed: ' + e.message); console.error(e); }
  finally { btn.disabled = false; btn.textContent = 'Export…'; pipeline.clearCache(); requestRender(); }
});

async function exportMp4(withCover, base) {
  const btn = $('#export'), job = videoJob = { cancel: false };
  ui.exporting = true;
  btn.textContent = 'Stop (0%)';
  const doc = structuredClone(store.doc);
  try {
    const r = await exportVideo(pipeline, doc, env(), library, { isCanceled: () => job.cancel,
      onProgress: p => { btn.textContent = `Stop (${Math.round(p * 100)}%)`; } });
    if (!r) { setStatus('Video export stopped.'); return; }
    r.name = base + '.mp4';
    download(r.blob, r.name);
    let msg = `Exported ${r.name} (${r.w}×${r.h}, ${r.seconds} s, H.264 ${r.codec}, ${(r.blob.size / 1e6).toFixed(1)} MB, made in ${(r.ms / 1000).toFixed(0)} s)`;
    if (withCover) { const c = await exportCover(pipeline, doc, env(), library); c.name = base + '-cover.png'; setTimeout(() => download(c.blob, c.name), 400); msg += ` + ${c.name}`; }
    setStatus(msg);
    window.flyer.lastExport = r;
  } catch (e) {
    console.error(e);
    if (e.code === 'no-encoder') {
      alert('This browser can\'t make MP4 video here. Try the latest Chrome or Safari. Saving the cover image instead, so you have a still for the post.');
      const c = await exportCover(pipeline, doc, env(), library).catch(() => null);
      if (c) download(c.blob, base + '-cover.png');
    } else alert('Video export failed: ' + e.message);
  } finally { videoJob = null; ui.exporting = false; btn.textContent = 'Export…'; pipeline.clearCache(); requestRender(); }
}

// ---------- help: the manual (its own tab) and the walkthroughs ----------
const walk = new Walkthrough({ store, library, actions, panels, ui, setStatus, blank: blankFlyer, applyTemplate: id => applyTemplate(id, false),
  saveTemplate: name => saveTemplate(name, false), exporting: () => !!ui.exporting, setPlaying,
  importCopy: async () => { // the walkthrough's stand-in for picking the .flyer file: a copy of the chosen template
    const src = await loadTemplate(tplSel.value);
    if (!src) return;
    const { id, saved, ...rest } = structuredClone(src);
    const t = { ...rest, name: rest.name + ' (imported)', id: 'mine:' + uid(), saved: new Date().toISOString() };
    await library.saveTemplate(t); fillTemplates(t.id); setStatus(`Added template "${t.name}". Click Apply to use it.`); did('template-imported');
  } });
window.flyer.walk = walk;
const tourList = $('#tourList');
function fillTours() { // a walkthrough left with ✕ says where it will pick up
  tourList.replaceChildren(...TOURS.map(t => {
    const b = document.createElement('button'), at = savedStep(t.id);
    b.innerHTML = `<b>${t.title}</b>${at ? `<em class="wtLeft">Picks up at step ${at + 1}</em>` : ''}<small>${t.summary}</small>`;
    b.onclick = () => { $('#helpMenu').open = false; walk.start(t); };
    return b;
  }));
}
fillTours();
$('#helpMenu').addEventListener('toggle', () => { if ($('#helpMenu').open) fillTours(); });

syncTopbar();
store.emit({ rebuild: true, all: true });
export { fillSlots, applyCase };
