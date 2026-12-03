// Motion presets, "reset all motion", and converting older flyers' motion. Pure (no DOM), so node tests can import it.
// Does: "Keeps moving" motions (Spin, Sway, Pulse…), each its own setting stacked on top of the layer's ∿ settings;
//       resetMotion clears every animation on a layer; upgradeDoc converts older flyers (old Keeps moving, 3D Turntable
//       and Float, negative "How far", round-2 presets that filled in ∿ settings).
// Reads/writes: layer.motions, layer.tracks, layer.anim, layer.dx/dy/scale, effect steps' tracks/anim, model data.spin/float (old).
// Assumes: D = loop length in seconds (doc.duration, default 15). The slider ranges below match the inspector's sliders.

// Slider ranges of the settings presets use (the inspector uses the same ones, so the ∿ panel shows the right numbers).
export const RANGES = {
  rotation: { min: 0, max: 360, wrap: true },
  'data.yaw': { min: -180, max: 180, wrap: true },
  'data.roll': { min: -180, max: 180, wrap: true },
  'data.axisTurn': { min: -180, max: 180, wrap: true },
  dx: { min: -0.5, max: 0.5 },
  dy: { min: -0.5, max: 0.5 },
  scale: { min: 0.5, max: 2 },
  opacity: { min: 0, max: 1 },
};
const tr = (path, t) => [path, { ...RANGES[path], ...t }];
const TAU = Math.PI * 2;

// "Keeps moving" motions: each is its own setting on the layer (layer.motions = [{ id, strength, cycles, reverse }]),
// stacked on top of the layer's ∿ settings instead of rewriting them.
// kind: turn = full turns of `path`; swing = ± size (in the setting's units) round the value; scale = size × (1 ± size);
//       drift = Move ←→ ± size and ↑↓ ± size/2 at twice the speed; fade = opacity dips by `size` and back; flicker = opacity drops by `size` at random.
// legacy = the ∿ settings the round-2 presets filled in (older flyers with exactly these are turned into motions).
export const MOTIONS = [
  { id: 'spin', name: 'Spin (flat)', hint: 'Turns round on the flyer.', kind: 'turn', path: 'rotation', cycles: 1, legacy: () => [tr('rotation', { mode: 'go', cycles: 1 })] },
  { id: 'turntable', name: 'Turntable (3D)', only: 'model', hint: 'Turns the 3D model round like a record player.', kind: 'turn', path: 'data.yaw', cycles: 1, legacy: () => [tr('data.yaw', { mode: 'go', cycles: 1 })] },
  { id: 'axisspin', name: 'Spin on its axis (3D)', only: 'model', hint: 'Spins the 3D model round its own up axis, like a planet: a tilted model stays tilted.', kind: 'turn', path: 'data.axisTurn', cycles: 1, legacy: () => [tr('data.axisTurn', { mode: 'go', cycles: 1 })] },
  { id: 'sway', name: 'Sway', hint: 'Rocks a little left and right.', kind: 'swing', path: 'rotation', size: 10, cycles: 2, legacy: () => [tr('rotation', { mode: 'swing', amount: 20 / 360, cycles: 2 })] },
  { id: 'pulse', name: 'Pulse', hint: 'Grows and shrinks a little, like a heartbeat.', kind: 'scale', size: 0.04, cycles: 3, legacy: () => [tr('scale', { mode: 'swing', amount: 0.08 / 1.5, cycles: 3 })] },
  { id: 'float', name: 'Float', hint: 'Bobs gently up and down.', kind: 'swing', path: 'dy', size: 0.01, cycles: 2, legacy: () => [tr('dy', { mode: 'swing', amount: 0.02, cycles: 2 })] },
  { id: 'drift', name: 'Drift', hint: 'Wanders slowly in a loop.', kind: 'drift', size: 0.02, cycles: 1, legacy: () => [tr('dx', { mode: 'swing', amount: 0.04, cycles: 1 }), tr('dy', { mode: 'swing', amount: 0.02, cycles: 2 })] },
  { id: 'breathe', name: 'Breathe', hint: 'Fades softly out and back in.', kind: 'fade', size: 0.5, cycles: 2, legacy: () => [tr('opacity', { mode: 'swing', amount: 0.5, cycles: 2 })] },
  { id: 'flicker', name: 'Flicker', hint: 'Blinks at random, like a faulty neon sign.', kind: 'flicker', size: 0.4, cycles: 3, legacy: () => [tr('opacity', { mode: 'flicker', amount: 0.4, cycles: 3 })] },
];
export const MOTION_PRESETS = MOTIONS; // older name
export const presetsFor = type => MOTIONS.filter(p => !p.only || p.only === type);
const motionDef = id => MOTIONS.find(m => m.id === id);

/** Ids of the motions on a layer, in the order they were added. Pure. */
export const presetsOn = layer => (layer.motions ?? []).filter(m => motionDef(m.id)).map(m => m.id);

/** Add a motion to a layer (changes it in place). Its own settings start at the motion's defaults; the layer's ∿ settings stay as they are.
 *  Adding one that is already on does nothing. */
export function applyPreset(layer, id) {
  const p = motionDef(id);
  if (!p || (p.only && p.only !== layer.type) || layer.motions?.some(m => m.id === id)) return layer;
  layer.motions = [...(layer.motions ?? []), { id, strength: 1, cycles: p.cycles }];
  return layer;
}
/** Take a motion off a layer (in place). */
export function removeMotion(layer, id) {
  layer.motions = (layer.motions ?? []).filter(m => m.id !== id);
  if (!layer.motions.length) delete layer.motions;
  return layer;
}
export const motionsMove = l => !!l.motions?.some(m => motionDef(m.id) && (m.strength ?? 1) !== 0);

function hash(...v) { // same as anim.js (kept here so this file needs no imports)
  let h = 2166136261;
  for (const x of v) { h ^= Math.floor(x * 1000) | 0; h = Math.imul(h, 16777619); h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); }
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
/** Copy of the layer with its motions added on top of what it is at time t (Move, Size, Rotation, Turn ←→, Opacity). */
export function applyMotions(layer, t, D) {
  if (!motionsMove(layer)) return layer;
  const l = { ...layer, data: { ...layer.data } }, ph = D > 0 ? t / D : 0;
  for (const m of layer.motions) {
    const p = motionDef(m.id);
    if (!p || (p.only && p.only !== layer.type)) continue;
    const c = Math.max(0, m.cycles ?? p.cycles), s = m.strength ?? 1, dir = m.reverse ? -1 : 1, wave = Math.sin(TAU * c * ph);
    const add = (path, v) => { if (path.startsWith('data.')) l.data[path.slice(5)] = (l.data[path.slice(5)] ?? 0) + v; else l[path] = (l[path] ?? 0) + v; };
    if (p.kind === 'turn') add(p.path, dir * 360 * c * ph);
    else if (p.kind === 'swing') add(p.path, dir * p.size * s * wave);
    else if (p.kind === 'scale') l.scale = (l.scale ?? 1) * Math.max(0, 1 + dir * p.size * s * wave);
    else if (p.kind === 'drift') { add('dx', dir * p.size * s * wave); add('dy', dir * p.size / 2 * s * Math.sin(TAU * 2 * c * ph)); }
    else if (p.kind === 'fade') { const dip = m.reverse ? (1 + Math.cos(TAU * c * ph)) / 2 : (1 - Math.cos(TAU * c * ph)) / 2; l.opacity = (l.opacity ?? 1) * Math.max(0, 1 - p.size * s * dip); }
    else if (p.kind === 'flicker') { if (hash(Math.floor(ph * c * 16 + 1e-9), c, 7) < 0.35) l.opacity = (l.opacity ?? 1) * Math.max(0, 1 - p.size * s); }
  }
  return l;
}

/** Stop every animation on a layer: animated settings, reveal, Move/Size, and its effects' animated settings. */
export function resetMotion(layer) {
  delete layer.tracks; delete layer.motions; delete layer.anim; delete layer.dx; delete layer.dy; delete layer.scale;
  for (const s of layer.effects ?? []) { delete s.tracks; delete s.anim; }
  return layer;
}

/** Older flyers: "Keeps moving" (pulse/float) and 3D Turntable/Float become ordinary animated settings. Changes the doc in place. */
export function upgradeDoc(doc) {
  const D = doc?.duration ?? 15;
  for (const l of doc?.layers ?? []) upgradeLayer(l, D);
  return doc;
}
export function upgradeLayer(l, D = 15) {
  const put = (path, t) => { l.tracks = { ...(l.tracks ?? {}), [path]: { ...RANGES[path], ...t } }; };
  const a = l.anim;
  if (a && 'loop' in a) {
    const cycles = Math.max(1, Math.round(a.cycles ?? 2));
    if (a.loop === 'pulse') put('scale', { mode: 'swing', amount: 2 * (a.loopAmount ?? 0.04) / 1.5, cycles });
    if (a.loop === 'float') put('dy', { mode: 'swing', amount: 2 * (a.loopAmount ?? 0.01), cycles });
    delete a.loop; delete a.loopAmount; delete a.cycles;
  }
  const d = l.data;
  if (l.type === 'model' && d) {
    if (d.spin) put('data.yaw', { mode: 'go', cycles: Math.max(1, Math.round(Math.abs(d.spin) * D / 360)), reverse: d.spin < 0 });
    if (d.float) put('dy', { mode: 'swing', amount: 2 * 0.03 * d.float, cycles: Math.max(1, Math.round(1.7 / (2 * Math.PI) * D)) });
    delete d.spin; delete d.float;
  }
  // round 3: "below 0 = the other way" became the "The other way" checkbox (amount is always 0 or more)
  const flip = tracks => { for (const t of Object.values(tracks ?? {})) if (t && t.amount < 0) { t.amount = -t.amount; t.reverse = !t.reverse; } };
  flip(l.tracks);
  for (const s of l.effects ?? []) flip(s.tracks);
  // round 3: ∿ settings exactly as a round-2 preset filled them in become that motion (its own setting, stacked on top)
  for (const p of [...presetsFor(l.type)].sort((a, b) => b.legacy().length - a.legacy().length)) { // Drift before Float (Float is part of Drift)
    const legacy = p.legacy();
    if (!l.tracks || !legacy.every(([path, t]) => { const cur = l.tracks[path]; return cur && Object.entries(t).every(([k, v]) => cur[k] === v) && !cur.reverse; })) continue;
    for (const [path] of legacy) delete l.tracks[path];
    if (!Object.keys(l.tracks).length) delete l.tracks;
    applyPreset(l, p.id);
  }
  return l;
}
