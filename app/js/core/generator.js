// Generator: builds an on-brand flyer from the event details with a seed (same seed, same flyer). Pure.
// Does: picks a composition for the format and dates (core/compose.js), a hero (own or built-in 3D models and photos,
//       a 3D shape, 3D text, the chrome halo or none), a background (procedural, or a picture darkened or duotoned),
//       a palette (a library one, or the background picture's colors; brand colors win), a font pairing and a Look;
//       then sets the text where the backdrop is calmest, at readable sizes, with scrims, outlines or color changes
//       where it would be hard to read; animates Reels within a budget for older computers; scores and keeps the best.
//       backdrops() and finish() split this so the app can render each backdrop and measure its brightness grid
//       (gridFromPixels) in between; generate() does both with estimateGrid() (tests and the first start).
// Reads: { format, events, brand, catalog, knobs: { wild, gritty, hero }, locks, prev, assets, imageColors,
//          mineImages, composition, slow }, seed. assets = { mineModels [{ src, name }], mineImages ['mine:…'],
//          libModels [{ src, name, credit }], libImages [{ src, credit }], frames [{ src }] }.
// Assumes: palettes are [dark, main, accent, hot, light]; geometry in canvas fractions, sizes in fractions of height.
import { newDoc, newLayer } from './doc.js';
import { rng, contrastRatio, luminance, paletteFromColors } from './color.js';
import { formatSize, safeZones } from './formats.js';
import { LOOKS } from '../render/effects.js';
import { fillSlots, applyCase } from './slots.js';
import { eventCards, cardsLayout, timelineLayout, bigDatesLayout, listLayout, CARD_MODES } from './events.js';
import { motionsMove } from './motion.js';
import { effectsMove, tracksMove } from './anim.js';
import { isAnimated } from './mesh.js';
import { compose, SINGLE, MULTI, NAMES, HERO_KINDS, accepts, emWidth, multiHeroFits } from './compose.js';

/** Title / info font pairings (all built in, SIL OFL). */
export const PAIRINGS = [
  { id: 'retro', name: 'Retro', title: ['Monoton', 400], info: ['Michroma', 400] },
  { id: 'signal', name: 'Signal', title: ['Bebas Neue', 400], info: ['Bebas Neue', 400] },
  { id: 'silk', name: 'Silk', title: ['Bodoni Moda', 700], info: ['Krona One', 400] },
  { id: 'pulse', name: 'Pulse', title: ['Unbounded', 900], info: ['Space Mono', 400] },
  { id: 'cosmic', name: 'Cosmic', title: ['Zen Dots', 400], info: ['Lexend Zetta', 400] },
  { id: 'velvet', name: 'Velvet', title: ['Instrument Serif', 400], info: ['Syne', 400] },
  { id: 'tech', name: 'Tech', title: ['Tektur', 700], info: ['Chakra Petch', 400] },
  { id: 'orbit', name: 'Orbit', title: ['Orbitron', 900], info: ['Exo 2', 400] },
  { id: 'neon', name: 'Neon', title: ['Tilt Neon', 400], info: ['Space Grotesk', 400] },
  { id: 'poster', name: 'Poster', title: ['Anton', 400], info: ['DM Sans', 700] },
  { id: 'gothic', name: 'Gothic', title: ['League Gothic', 400], info: ['Oxanium', 400] },
  { id: 'shoulders', name: 'Shoulders', title: ['Big Shoulders Display', 900], info: ['Rajdhani', 700] },
];

export const SINGLE_LAYOUTS = SINGLE;
export const MULTI_LAYOUTS = MULTI;
export { NAMES as COMPOSITION_NAMES };
export const HERO_SHAPES = ['torusKnot', 'sphere', 'torus', 'crystal', 'blob', 'ribbon', 'helix', 'metaballs', 'arc'];
const ROUND_SHAPES = ['sphere', 'torus', 'blob', 'metaballs'];
export const STEP = 1.5; // each type size is at least 1.5× the next
export const HEAVY = ['glow']; // bloom passes: at most one on slow machines
/** Smallest readable sizes (fractions of the height): other text, and key facts (dates, times). Reel: ~40 / 60 px of
 *  1920; posts the same pixels on 1350; print 11 pt / 18 pt on Letter. */
export const MIN_SIZES = { reel: { small: 0.021, key: 0.031 }, post: { small: 0.03, key: 0.044 }, print: { small: 0.0139, key: 0.0227 } };
/** Hero weights when the Hero knob is Any (own things about 3× the built-in ones). */
export const HERO_WEIGHTS = { mine3d: 3, minephoto: 3, lib3d: 1, shapes: 1, text3d: 0.5, halo: 1, none: 0.5 };
const BUSY = 0.1; // spread of lightness in a grid cell above which text needs help

const pick = (r, list) => list[Math.floor(r() * list.length) % list.length];
const lerp = (a, b, t) => a + (b - a) * t;
const round = (v, n = 4) => Math.round(v * 10 ** n) / 10 ** n;
const aspectOf = format => { const s = formatSize(format); return s.h / s.w; };
const kindOf = format => { const k = formatSize(format).kind; return k === 'custom' ? 'post' : k; };

/** Rectangle where text must stay (fractions): the Reel safe area, print's keep-inside line, or 6% margins. */
export function textZone(format) {
  const z = safeZones(format);
  const keep = z.find(s => /Reel safe|Keep text|6% margin/.test(s.label)) ?? { x: 0.06, y: 0.06, w: 0.88, h: 0.88 };
  return { x0: keep.x, y0: keep.y, x1: keep.x + keep.w, y1: keep.y + keep.h };
}

/** Compositions that suit a format and number of dates. One date: all 11; Reels add one date at a time; the
 *  calendar is for print; the month list with a big hero only up to 4 dates. */
export function layoutsFor(format, nEvents) {
  if (nEvents < 2) return SINGLE;
  const kind = formatSize(format).kind, hero = nEvents <= 4 ? ['month-hero'] : [];
  if (kind === 'reel') return ['sequence', 'cards', 'timeline', 'bigdates', 'month-list', ...hero];
  if (kind === 'print') return ['month-list', ...hero, 'month-grid', 'cards', 'timeline', 'bigdates'];
  return ['cards', 'timeline', 'bigdates', 'month-list', ...hero];
}

/** The asset lists of an input (older inputs only had mineImages). */
function assetsOf(input) {
  const a = input.assets ?? {};
  return { mineModels: a.mineModels ?? [], mineImages: a.mineImages ?? input.mineImages ?? [], libModels: a.libModels ?? [], libImages: a.libImages ?? [], frames: a.frames ?? [] };
}
/** Hero kinds the Hero knob allows, falling back when that pool is empty (older knob values too). */
export function heroKinds(knob = 'any', a, artist = 'x') {
  const have = { mine3d: a.mineModels.length > 0, minephoto: a.mineImages.length > 0, lib3d: a.libModels.length > 0, text3d: !!String(artist).trim() };
  const k = { photo: 'minephoto', '3d': 'shapes', generated: 'halo' }[knob] ?? knob;
  if (k === 'mine3d') return have.mine3d ? ['mine3d'] : have.lib3d ? ['lib3d'] : ['shapes'];
  if (k === 'minephoto') return have.minephoto ? ['minephoto'] : ['shapes'];
  if (k === 'lib3d') return have.lib3d ? ['lib3d'] : ['shapes'];
  if (k === 'shapes' || k === 'halo') return [k];
  if (k === 'type') return ['none'];
  return HERO_KINDS.filter(x => have[x] ?? true);
}
const lockedHero = input => {
  const g = input.prev?.gen ?? {};
  if (!input.locks?.hero || !(g.hero || heroFromDoc(input.prev))) return null;
  return g.hero ?? heroFromDoc(input.prev);
};
/** Compositions for this input: the format's and dates' list, keeping those that can show the allowed heroes. */
export function compositionsFor(input) {
  const n = input.events?.length ?? 1, list = layoutsFor(input.format, n);
  if (n >= 2) return list;
  const locked = lockedHero(input);
  const kinds = locked ? [locked.length ? 'locked' : 'none'] : heroKinds(input.knobs?.hero, assetsOf(input), input.brand?.artist ?? '');
  const ok = list.filter(c => kinds.some(x => accepts(c, x)));
  return ok.length ? ok : list;
}

/** Variations: 6 different compositions, spread by the seed (repeating when fewer suit); all the same when locked. */
export function variationPlan(input, base) {
  const comps = compositionsFor(input), g = input.prev?.gen ?? {};
  if (input.locks?.layout && g.layout && comps.includes(g.layout)) return Array(6).fill(g.layout);
  const r = rng((base * 2654435761) >>> 0), order = [...comps];
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  return Array.from({ length: 6 }, (_, i) => order[i % order.length]);
}

function pickHero(r, kinds, a, comp) {
  if (!kinds.length) kinds = ['none'];
  const total = kinds.reduce((s, x) => s + HERO_WEIGHTS[x], 0);
  let u = r() * total, kind = kinds.at(-1);
  for (const x of kinds) { u -= HERO_WEIGHTS[x]; if (u <= 0) { kind = x; break; } }
  const h = { kind, yaw: Math.round(lerp(-35, 35, r())), pitch: Math.round(lerp(-10, 25, r())), look3d: pick(r, ['chrome', 'chrome', 'iridescent', 'toon']) };
  if (kind === 'minephoto') Object.assign(h, { src: pick(r, a.mineImages), useLook: r() < 0.3, name: 'your photo' });
  else if (kind === 'mine3d') {
    const m = pick(r, a.mineModels);
    Object.assign(h, { src: m.src, name: m.name || 'your 3D model', look3d: /\.(glb|gltf)$/i.test(m.name ?? '') && r() < 0.6 ? 'original' : pick(r, ['chrome', 'iridescent', 'matcap', 'toon']) });
  } else if (kind === 'lib3d') {
    const pool = a.libModels.flatMap(m => (/saturn/i.test(m.src) ? [m, m] : [m])); // Saturn suits the space look: twice as likely
    const m = pick(r, ['orbit', 'window'].includes(comp) && pool.some(x => /saturn/i.test(x.src)) ? pool.filter(x => /saturn/i.test(x.src)) : pool);
    Object.assign(h, { src: m.src, name: m.name || 'a built-in 3D model', look3d: /saturn/i.test(m.src) ? 'original' : pick(r, ['chrome', 'iridescent', 'matcap', 'toon']) }); // only Saturn has colors of its own
  } else if (kind === 'shapes') { h.shape = pick(r, comp === 'orbit' ? ROUND_SHAPES : HERO_SHAPES); h.name = '3D ' + h.shape; }
  else h.name = { text3d: '3D artist name', halo: 'chrome halo', none: 'none' }[kind];
  return h;
}

/** Choices for one flyer; locked choices come from the previous flyer (its `gen` record, or what it shows). */
function choose(input, r) {
  const { format, brand = {}, catalog, knobs = {}, locks = {}, prev } = input;
  const g = prev?.gen ?? {};
  const wild = knobs.wild ?? 0.5, gritty = knobs.gritty ?? 0.3, a = assetsOf(input);
  const comps = compositionsFor(input);
  const layout = input.composition && comps.includes(input.composition) ? input.composition
    : locks.layout && g.layout && comps.includes(g.layout) ? g.layout : pick(r, comps);
  // hero: kept > by the knob's weights among what this composition can show
  const locked = lockedHero(input), n = input.events?.length ?? 1, fk = formatSize(format);
  let hero = locked ? { kind: locked.length ? 'locked' : 'none', locked: locked.length ? locked : null, name: 'kept' }
    : pickHero(r, heroKinds(knobs.hero, a, brand.artist ?? '').filter(x => accepts(layout, x) || n > 1), a, layout); // 3D text only with an artist name
  if (n > 1 && !locked && !multiHeroFits(layout, n, fk.h / fk.w > 1.5 || fk.kind === 'print')) hero = { kind: 'none', name: 'none' }; // no room: no hero (and no credit for one)
  // background: kept > a picture (own pictures 3×; never the hero photo; not where a photo hero covers it) > procedural
  const pics = [...a.mineImages.filter(s => s !== hero.src).map(src => ({ src, w: 3 })), ...a.libImages.map(i => ({ src: i.src, w: 1 }))];
  const hidden = hero.kind === 'minephoto' && ['band', 'split', 'window'].includes(layout);
  let background;
  if (locks.background && g.background) background = structuredClone(g.background);
  else if (pics.length && !hidden && r() < (a.mineImages.length ? 0.6 : 0.4)) {
    let u = r() * pics.reduce((s, p) => s + p.w, 0), src = pics[0].src;
    for (const p of pics) { u -= p.w; if (u <= 0) { src = p.src; break; } }
    background = { kind: 'picture', src, treatment: r() < 0.25 + 0.5 * gritty ? 'duotone' : 'darken', amount: round(lerp(0.15, 0.3, r()), 3), high: r() < 0.5 ? 'light' : 'accent' };
  } else {
    const kinds = wild < 0.3 ? ['gradient', 'solid', 'aura'] : wild < 0.7 ? ['aura', 'stars', 'nebula', 'gradient'] : ['nebula', 'stars', 'aura'];
    background = { kind: pick(r, kinds), variant: Math.floor(r() * 99) };
  }
  // palette: kept > the picture's colors (60 %) > a library pick; the brand profile's colors win
  let palette, paletteFrom = 'library';
  if (locks.palette && (g.palette || prev?.palette?.length)) { palette = [...(g.palette ?? prev.palette)]; paletteFrom = g.paletteFrom ?? 'kept'; }
  else {
    const picSrc = background.kind === 'picture' ? background.src : hero.kind === 'minephoto' ? hero.src : null;
    const cols = picSrc ? input.imageColors?.[picSrc] : null;
    const fromPic = cols?.length && r() < 0.6 ? paletteFromColors(cols) : null;
    if (fromPic) { palette = fromPic; paletteFrom = 'picture'; } else palette = [...pick(r, catalog.palettes).colors];
    if (brand.color1) palette[3] = brand.color1; // primary is the title color (hot), secondary the accent
    if (brand.color2) palette[2] = brand.color2;
  }
  // fonts: locked > brand profile > pairing
  const fonts = new Set(catalog.fonts);
  const okPairs = PAIRINGS.filter(p => fonts.has(p.title[0]) && fonts.has(p.info[0]));
  let pairing = pick(r, okPairs.length ? okPairs : PAIRINGS);
  if (locks.font && (g.pairing || prev)) pairing = g.pairing ?? pairingFromDoc(prev) ?? pairing;
  else if (brand.font1 || brand.font2) pairing = { id: 'brand', name: 'Brand profile', title: [brand.font1 || pairing.title[0], brand.font1 ? 400 : pairing.title[1]], info: [brand.font2 || pairing.info[0], 400] };
  // Look on the hero: grittier = zebra / riso / glitch; cleaner = chrome
  const looks = catalog.looks ?? Object.keys(LOOKS);
  const gritLooks = looks.filter(l => l !== 'chrome-cosmos'), cleanLooks = looks.filter(l => l === 'chrome-cosmos');
  let look = r() < gritty ? pick(r, gritLooks.length ? gritLooks : looks) : pick(r, cleanLooks.length ? cleanLooks : looks);
  if (locks.look && (g.look || lookFromDoc(prev))) look = g.look ?? lookFromDoc(prev);
  const Z = textZone(format), A = aspectOf(format);
  const T = lerp(0.1, 0.16, r()) * Math.min(1, 1.25 / A) * ((Z.y1 - Z.y0) / 0.88);
  const useHot = brand.color1 && !locks.palette ? true : r() < 0.5; // a brand title color is the hot one
  return { layout, palette, paletteFrom, pairing, hero, background, look, wild, gritty, useHot, T };
}

/** Title and info fonts a flyer shows (biggest text vs. the most used other font). */
export function pairingFromDoc(doc) {
  const texts = (doc?.layers ?? []).filter(l => l.type === 'text');
  if (!texts.length) return null;
  const big = texts.reduce((a, b) => ((b.data.size ?? 0) > (a.data.size ?? 0) ? b : a));
  const counts = {};
  for (const l of texts) if (l.data.font !== big.data.font) counts[l.data.font] = (counts[l.data.font] ?? 0) + 1;
  const info = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? big.data.font;
  return { id: 'kept', name: 'Kept', title: [big.data.font, big.data.weight ?? 400], info: [info, 400] };
}
const heroFromDoc = doc => {
  const hs = (doc?.layers ?? []).filter(l => l.role === 'hero' || ((l.type === 'image' || l.type === 'model') && /hero/i.test(l.name)));
  return hs.length ? hs.map(({ id, ...l }) => structuredClone(l)) : null;
};
const lookFromDoc = doc => (doc?.layers ?? []).flatMap(l => l.effects ?? []).find(s => s.look)?.look ?? null;

/** Type scale: title, then each level 1.5× smaller (or more). */
export function typeScale(title, levels = 4) { return Array.from({ length: levels }, (_, i) => round(title / STEP ** i, 5)); }

/** Credit lines the flyer must show for the credited built-in pictures and models it uses. */
function creditsFor(input, c) {
  const a = assetsOf(input), lib = [...a.libImages, ...a.libModels, ...a.frames], out = [];
  const add = (src, label) => { const it = lib.find(x => x.src === src); if (it?.credit && !out.some(o => o.text.endsWith(it.credit))) out.push({ src, text: `${label}: ${it.credit}` }); };
  if (c.background.kind === 'picture') add(c.background.src, 'Photo');
  if (c.hero.kind === 'lib3d') add(c.hero.src, '3D model');
  for (const l of c.hero.locked ?? []) if (l.data?.src) add(l.data.src, l.type === 'model' ? '3D model' : 'Photo');
  return out;
}

const SAMPLE = { date: '2026-12-04', start: '17:00', end: '23:00', venue: 'The Venue', address: '123 Main Street', series: 'Your Series', guests: [{ name: 'Guest One' }, { name: 'Guest Two' }] };
/** Everything the compositions need about this flyer. */
function context(input, c, r) {
  const format = input.format, size = formatSize(format), kind = kindOf(format), A = size.h / size.w;
  const brand = input.brand ?? {}, artist = String(brand.artist ?? '').trim();
  const events = [...(input.events ?? [])].sort((x, y) => (x.date || '9999').localeCompare(y.date || '9999')).map(e => ({ ...e, artist }));
  const ev = events[0] ?? {};
  const [dark, main, accent, hot, light] = c.palette;
  const pal = { dark, main, accent, hot, light, second: c.useHot ? hot : main };
  const min = MIN_SIZES[kind] ?? MIN_SIZES.post;
  const filled = Object.fromEntries(Object.entries(ev).filter(([, v]) => (Array.isArray(v) ? v.some(g => g?.name?.trim()) : !!v)));
  const credits = creditsFor(input, c), creditSize = round(min.small * 0.6, 5);
  const Zfull = textZone(format), reserve = credits.length ? round(creditSize * 1.3 * credits.length + 0.014, 4) : 0;
  const Z = { ...Zfull, y1: round(Zfull.y1 - reserve, 4) };
  const k = { input, c, format, size, kind, A, tall: A > 1.5, Z, Zfull, zw: Z.x1 - Z.x0, zh: Z.y1 - Z.y0, pal, brand, artist, events, ev, n: events.length,
    fonts: { title: c.pairing.title, info: c.pairing.info, logo: [brand.logoFont || c.pairing.title[0], 700] },
    has: { venue: !!ev.venue?.trim(), address: !!ev.address?.trim(), guests: (ev.guests ?? []).some(x => x?.name?.trim()) },
    sample: { ...SAMPLE, ...filled, artist: artist || 'Artist Name' }, min, credits, creditSize,
    wild: c.wild, gritty: c.gritty, frames: assetsOf(input).frames, r };
  /** Type scale for a composition: grown so the smallest step and the key facts stay readable; titleMul makes only the title bigger. */
  k.scale = (titleMul = 1, allMul = 1) => {
    const T = Math.max(c.T * allMul, min.small * STEP ** 3, min.key * STEP ** 2);
    const S = typeScale(T);
    S[0] = round(Math.max(S[0] * titleMul, S[1] * STEP), 5);
    return S;
  };
  return k;
}

function baseDoc(k) {
  const doc = newDoc(k.format.id);
  doc.format = structuredClone(k.format);
  doc.events = (k.input.events ?? []).map(e => ({ ...e }));
  doc.palette = [...k.c.palette];
  doc.background = k.pal.dark;
  doc.template = 'Generated';
  return doc;
}

/** Step 1: candidate backdrops (background, picture, hero, frame, bands; no text yet), each with its plan. */
export function backdrops(input, seed = 1, tries = 4) {
  const out = [];
  for (let i = 0; i < tries; i++) {
    const s = (seed * 7919 + i * 104729) >>> 0, r = rng(s);
    const c = choose(input, r), k = context(input, c, r), plan = compose(k, c.layout);
    const doc = baseDoc(k);
    doc.layers = plan.layers;
    out.push({ k, plan, doc, seed, fseed: (s ^ 0x9e3779b9) >>> 0 });
  }
  return out;
}

// ---------- the brightness grid ----------
/** Grid size for a format: 12 columns, rows to keep cells about square. */
export function gridSize(format) { return { cols: 12, rows: Math.max(4, Math.round(12 * aspectOf(format))) }; }
const LIN = Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });

/** Brightness and busyness per cell from RGBA pixels: { cols, rows, lum, lo, hi, busy } (arrays, row by row). lum =
 *  mean luminance; lo / hi = 10th / 90th percentile; busy = spread (standard deviation) of lightness (cube root of
 *  luminance, about L-star as a share) over the middle 90 % of the cell's pixels, so lone stars don't count. */
export function gridFromPixels(rgba, W, H, cols, rows) {
  const n = cols * rows, lum = new Array(n), lo = new Array(n), hi = new Array(n), busy = new Array(n);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x0 = Math.floor(i * W / cols), x1 = Math.max(x0 + 1, Math.floor((i + 1) * W / cols));
    const y0 = Math.floor(j * H / rows), y1 = Math.max(y0 + 1, Math.floor((j + 1) * H / rows));
    const v = [];
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const p = (y * W + x) * 4; v.push(0.2126 * LIN[rgba[p]] + 0.7152 * LIN[rgba[p + 1]] + 0.0722 * LIN[rgba[p + 2]]); }
    v.sort((a, b) => a - b);
    const c = j * cols + i, m = v.length;
    lum[c] = round(v.reduce((s, x) => s + x, 0) / m, 5);
    lo[c] = round(v[Math.floor(0.1 * (m - 1))], 5); hi[c] = round(v[Math.ceil(0.9 * (m - 1))], 5);
    const mid = v.slice(Math.floor(0.05 * m), Math.max(Math.floor(0.05 * m) + 1, Math.ceil(0.95 * m))).map(Math.cbrt);
    const mean = mid.reduce((s, x) => s + x, 0) / mid.length;
    busy[c] = round(Math.sqrt(mid.reduce((s, x) => s + (x - mean) ** 2, 0) / mid.length), 5);
  }
  return { cols, rows, lum, lo, hi, busy };
}

/** A grid guessed from the layers alone (no pixels): procedural backgrounds by kind, pictures and heroes as busy,
 *  shapes as their fill. Good enough for tests and the very first flyer. */
export function estimateGrid(doc) {
  const { cols, rows } = gridSize(doc.format), A = aspectOf(doc.format), n = cols * rows;
  const L = luminance(doc.background ?? '#000000');
  const g = { cols, rows, lum: Array(n).fill(L), lo: Array(n).fill(L), hi: Array(n).fill(L), busy: Array(n).fill(0) };
  const lumOf = c => (typeof c === 'string' && /^#[0-9a-f]{6}/i.test(c) ? luminance(c.slice(0, 7)) : 0);
  for (const l of doc.layers) {
    if (l.visible === false || l.type === 'text' || l.type === 'events' || l.type === 'qr' || l.name === 'Logo' || l.name === 'Sparkle') continue;
    const d = l.data ?? {}, op = l.opacity ?? 1, rot = (l.rotation ?? 0) * Math.PI / 180;
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const cx = (i + 0.5) / cols, cy = (j + 0.5) / rows;
      // point in the layer's own frame (canvas widths), turned back by its rotation
      const dx = cx - l.x, dy = (cy - l.y) * A, ux = (dx * Math.cos(rot) + dy * Math.sin(rot)) / (l.w || 1e-6) * 2, uy = (-dx * Math.sin(rot) + dy * Math.cos(rot)) / ((l.h || 1e-6) * A) * 2;
      let e = null; // { L, lo, hi, busy }
      if (l.type === 'background') {
        const c1 = lumOf(d.c1), c2 = lumOf(d.c2), c3 = lumOf(d.c3);
        if (d.kind === 'solid') e = { L: c1, lo: c1, hi: c1, busy: 0 };
        else if (d.kind === 'gradient') { const a = (d.angle ?? 90) * Math.PI / 180, t = Math.max(0, Math.min(1, (cx - 0.5) * Math.sin(a) - (0.5 - cy) * Math.cos(a) + 0.5)); const v = c1 + (c2 - c1) * t; e = { L: v, lo: v, hi: v, busy: 0.01 }; }
        else if (d.kind === 'aura') e = { L: c1 * 0.6 + Math.max(c2, c3) * 0.25, lo: c1, hi: Math.max(c2, c3) * 0.8, busy: 0.03 };
        else if (d.kind === 'stars') e = { L: c1 + 0.01, lo: c1, hi: c1 + 0.08 * (d.density ?? 0.5), busy: 0.03 };
        else e = { L: c1 + (c2 - c1) * 0.3 * (d.intensity ?? 1), lo: c1, hi: Math.max(c2, c3) * 0.7 * (d.intensity ?? 1), busy: 0.06 };
      } else if (Math.abs(ux) > 1 || Math.abs(uy) > 1) continue;
      else if (l.type === 'image') {
        if (l.role === 'frame') { // the cockpit: see-through window, a calm screen, busy metal elsewhere
          if (cx > 0.2 && cx < 0.8 && cy > 0.08 && cy < 0.54) continue;
          e = cx > 0.19 && cx < 0.81 && cy > 0.59 && cy < 0.84 ? { L: 0.03, lo: 0.02, hi: 0.05, busy: 0.02 } : { L: 0.04, lo: 0.01, hi: 0.3, busy: 0.12 };
        } else if (l.role === 'backdrop') {
          const duo = (l.effects ?? []).find(s => s.effect === 'duotone');
          e = duo ? { L: 0.12, lo: lumOf(duo.params.shadow), hi: lumOf(duo.params.high) * 0.6, busy: 0.14 } : { L: 0.14, lo: 0.02, hi: 0.5, busy: 0.14 };
        } else e = { L: 0.3, lo: 0.03, hi: 0.85, busy: 0.2 };
      } else if (l.type === 'model') { if (ux * ux + uy * uy > 0.55) continue; e = { L: 0.35, lo: 0.03, hi: 0.9, busy: 0.25 }; }
      else if (l.type === 'shape') {
        const rr = ux * ux + uy * uy, f = lumOf(d.fill);
        if (d.shape === 'ellipse' && rr > 1) continue;
        if (d.shape === 'ring') { const t = 1 - 2 * (d.thickness ?? 0.1); if (rr > 1 || rr < t * t) continue; }
        if (d.shape === 'star4' || d.shape === 'line') continue;
        e = d.gradient ? { L: f * 0.7, lo: 0, hi: f, busy: 0.01 } : { L: f, lo: f, hi: f, busy: d.fill2 ? 0.08 : 0 };
      }
      if (!e) continue;
      const c = j * cols + i, mix = (a, b) => op * b + (1 - op) * a;
      g.lum[c] = mix(g.lum[c], e.L); g.lo[c] = mix(g.lo[c], e.lo); g.hi[c] = mix(g.hi[c], e.hi); g.busy[c] = mix(g.busy[c], e.busy);
    }
  }
  return g;
}

/** Brightness behind a rect (canvas fractions): busy = the busier of the weighted mean and the 75th percentile of the
 *  cells (text crossing a busy patch is hard to read even if the rest is calm); lo / hi = the darkest and brightest
 *  cells it really covers. */
export function gridStats(grid, R) {
  const { cols, rows } = grid;
  let wSum = 0, busy = 0, lum = 0, lo = Infinity, hi = -Infinity;
  const busyCells = [];
  const cells = [];
  for (let j = Math.max(0, Math.floor(R.y0 * rows)); j < Math.min(rows, Math.ceil(R.y1 * rows)); j++) {
    for (let i = Math.max(0, Math.floor(R.x0 * cols)); i < Math.min(cols, Math.ceil(R.x1 * cols)); i++) {
      const w = Math.max(0, Math.min(R.x1, (i + 1) / cols) - Math.max(R.x0, i / cols)) * Math.max(0, Math.min(R.y1, (j + 1) / rows) - Math.max(R.y0, j / rows));
      if (w > 0) cells.push([j * cols + i, w]);
    }
  }
  const top = Math.max(0, ...cells.map(c => c[1]));
  for (const [c, w] of cells) {
    wSum += w; busy += w * grid.busy[c]; lum += w * grid.lum[c];
    if (w >= top * 0.25) { lo = Math.min(lo, grid.lo[c]); hi = Math.max(hi, grid.hi[c]); busyCells.push(grid.busy[c]); }
  }
  if (!wSum) return { busy: 0, lum: 0, lo: 0, hi: 0 };
  busyCells.sort((a, b) => a - b);
  return { busy: Math.max(busy / wSum, busyCells[Math.floor(0.75 * (busyCells.length - 1))] ?? 0), lum: lum / wSum, lo, hi };
}

// ---------- text geometry ----------
/** Where a text layer's letters can go (canvas fractions { x0, y0, x1, y1 }): curved text covers a band round its
 *  circle (not its whole, much bigger box), turned text the box turned. A = canvas height / width. */
export function textRect(l, A) {
  const d = l.data ?? {}, W2 = l.w / 2, H2 = l.h / 2;
  const curve = l.type === 'text' && !d.vertical ? Math.max(-1, Math.min(1, +(d.curve ?? 0))) : 0;
  let pts;
  if (Math.abs(curve) > 0.005) {
    const sign = Math.sign(curve), Rw = l.w / (Math.abs(curve) * 2 * Math.PI), Rh = Rw / A;
    const th = (d.size ?? 0.05) * (d.lineHeight ?? 1.1), n = String(d.text ?? '').split('\n').length, total = n * th, va = d.valign || 'middle';
    const yLine = va === 'top' ? -H2 + th / 2 : va === 'bottom' ? H2 - total + th / 2 : -total / 2 + th / 2;
    const half = Math.PI * Math.abs(curve), sx = (half >= Math.PI / 2 ? Rw : Rw * Math.sin(half)) + th * A / 2;
    const drop = Rh * (1 - Math.cos(Math.min(half, Math.PI)));
    const y0 = sign > 0 ? yLine - th / 2 : yLine - drop - th / 2, y1 = sign > 0 ? yLine + drop + th / 2 + (n - 1) * th : yLine + th / 2 + (n - 1) * th;
    pts = [[-sx, y0], [sx, y0], [sx, y1], [-sx, y1]];
  } else pts = [[-W2, -H2], [W2, -H2], [W2, H2], [-W2, H2]];
  const a = (l.rotation ?? 0) * Math.PI / 180;
  if (a) pts = pts.map(([x, y]) => { const X = x, Y = y * A; return [X * Math.cos(a) - Y * Math.sin(a), (X * Math.sin(a) + Y * Math.cos(a)) / A]; });
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return { x0: l.x + Math.min(...xs), y0: l.y + Math.min(...ys), x1: l.x + Math.max(...xs), y1: l.y + Math.max(...ys) };
}

const TEXTISH = l => l.type === 'text' || l.type === 'events' || (l.type === 'image' && l.name === 'Logo');
const lines = (k, l) => fillSlots(l.data.text ?? '', k.sample).split('\n');
/** Estimated drawn size (fraction of H) of a text layer once its box fit is applied. */
function fittedSize(k, l) {
  const d = l.data;
  if (l.type !== 'text' || d.fit === 'width' || d.vertical) return d.size ?? 0;
  const ls = lines(k, l), em = Math.max(0.01, ...ls.map(t => emWidth(t, d.font, { upper: d.case === 'upper', tracking: d.tracking ?? 0 })));
  return Math.min(d.size, l.w * k.size.w / (em * k.size.h), l.h / (ls.length * (d.lineHeight ?? 1.1)));
}
/** Where an event list's rows, cards or blocks really go inside its box (laid out with estimated letter widths). */
function eventsRect(k, l) {
  const d = l.data, W = k.size.w * l.w, H = k.size.h, h = H * l.h;
  const box = { x0: l.x - l.w / 2, y0: l.y - l.h / 2, x1: l.x + l.w / 2, y1: l.y + l.h / 2 };
  if (d.mode === 'grid') return box;
  const measure = (t, px, role = 'line') => emWidth(applyCase(t, d.case), role === 'big' && d.bigFont ? d.bigFont : d.font, { tracking: role === 'big' ? 0 : d.tracking ?? 0 }) * px;
  const r = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const add = (x0, y0, x1, y1) => { r.x0 = Math.min(r.x0, x0); r.y0 = Math.min(r.y0, y0); r.x1 = Math.max(r.x1, x1); r.y1 = Math.max(r.y1, y1); };
  const text = it => { const w = measure(it.text, it.px, it.role), x = it.align === 'right' ? it.x - w : it.align === 'center' ? it.x - w / 2 : it.x; add(x, it.y - it.px * 0.6, x + w, it.y + it.px * 0.6); };
  if (CARD_MODES.includes(d.mode)) {
    const cards = eventCards(k.events, d);
    if (d.mode === 'timeline') timelineLayout(cards, d, W, h, H, measure).items.forEach(text);
    else if (d.mode === 'bigdates') bigDatesLayout(cards, d, W, h, H, measure).items.forEach(text);
    else for (const c of cardsLayout(cards, d, W, h, H, measure).cards) add(c.x, c.y, c.x + c.w, c.y + c.h);
  } else {
    const L = listLayout(k.events, d, W, h, H, measure), lh = (d.lineHeight ?? 1.7) * L.px;
    for (const row of L.rows) add(0, row.y - lh / 2, W, row.y + lh / 2);
  }
  if (!(r.x1 > r.x0)) return box;
  return { x0: box.x0 + r.x0 / k.size.w, y0: box.y0 + r.y0 / H, x1: box.x0 + r.x1 / k.size.w, y1: box.y0 + r.y1 / H };
}
/** Estimated rect of the letters themselves (hugging the text, not the whole box). */
function drawnRect(k, l) {
  const d = l.data ?? {};
  if (l.type === 'events') return eventsRect(k, l);
  if (l.type !== 'text' || Math.abs(d.curve ?? 0) > 0.005 || l.rotation || d.vertical) return textRect(l, k.A);
  const s = fittedSize(k, l), ls = lines(k, l);
  const w = Math.min(l.w, Math.max(...ls.map(t => emWidth(t, d.font, { upper: d.case === 'upper', tracking: d.tracking ?? 0 }))) * s * k.A);
  const h = Math.min(l.h, ls.length * s * (d.lineHeight ?? 1.1));
  const x0 = d.align === 'left' ? l.x - l.w / 2 : d.align === 'right' ? l.x + l.w / 2 - w : l.x - w / 2;
  const y0 = d.valign === 'top' ? l.y - l.h / 2 : d.valign === 'bottom' ? l.y + l.h / 2 - h : l.y - h / 2;
  return { x0, y0, x1: x0 + w, y1: y0 + h };
}
const union = rs => ({ x0: Math.min(...rs.map(r => r.x0)), y0: Math.min(...rs.map(r => r.y0)), x1: Math.max(...rs.map(r => r.x1)), y1: Math.max(...rs.map(r => r.y1)) });
const overlap = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
const area = r => Math.max(1e-9, (r.x1 - r.x0) * (r.y1 - r.y0));
/** The middle half of the hero (text and scrims keep off it); none for a full-bleed photo. */
const heroMid = plan => { const b = plan.heroBox; return !b || (b.w >= 0.99 && b.h >= 0.99) ? null : { x0: b.x - b.w / 4, y0: b.y - b.h / 4, x1: b.x + b.w / 4, y1: b.y + b.h / 4 }; };
const needOf = l => (l.role === 'title' || (l.data?.size ?? 0) >= 0.06 ? 3 : 4.5);
const worstOf = (color, st) => Math.min(contrastRatio(color, st.lo), contrastRatio(color, st.hi));

// ---------- step 2: text ----------
const colorOf = (k, name) => ({ title: k.c.useHot ? k.pal.hot : k.pal.light, light: k.pal.light, accent: k.pal.accent, second: k.pal.second, dark: k.pal.dark }[name] ?? k.pal.light);
/** The item's text variant that comes out biggest in a box of width w (fraction of the canvas width). */
function chooseText(k, it, w, size, font) {
  let best = null;
  for (const t of it.alts ?? [it.text]) {
    const ls = fillSlots(t, k.sample).split('\n');
    const em = Math.max(0.01, ...ls.map(x => emWidth(x, font, { upper: it.data?.case === 'upper', tracking: it.data?.tracking ?? 0 })));
    const fitted = Math.min(size, w * k.size.w / (em * k.size.h)), v = fitted / (ls.length > 1 ? 1.25 : 1);
    if (!best || v > best.v * 1.03) best = { t, v, n: ls.length };
  }
  return best;
}
function layerFor(k, it, box, align, size, text) {
  if (it.image) return newLayer('image', { name: it.name, ...box, data: { src: it.image, fit: 'contain' } });
  if (it.events) return newLayer('events', { name: it.name, ...box, role: 'events', data: { ...it.data } });
  const [font, weight] = k.fonts[it.font ?? 'info'];
  const { rotation, ...b } = box;
  return newLayer('text', { name: it.name, ...b, rotation: rotation ?? 0, role: it.role,
    data: { text: text ?? it.text, font, weight, size: round(size, 5), color: colorOf(k, it.color), fit: 'box', align, ...it.data } });
}
/** A group's layers: fixed items in their own boxes, the rest stacked in the group's box (squeezed when too tall). */
function setGroup(k, g, S) {
  const out = [], flow = [];
  for (const it of g.items) {
    if (it.box) out.push(layerFor(k, it, it.box, g.align, S[it.level], it.text));
    else if (it.events || it.fill || it.data?.vertical) out.push(layerFor(k, it, g.box, g.align, S[it.level] ?? 0, it.text));
    else flow.push(it);
  }
  if (!flow.length) return out;
  const b = g.box;
  const specs = flow.map(it => {
    const size = S[it.level];
    if (it.image) return { it, size, h: size * 1.4 };
    const ch = chooseText(k, it, b.w, size, k.fonts[it.font ?? 'info'][0]);
    return { it, size, text: ch.t, h: size * (it.data?.lineHeight ?? (it.level === 0 ? 1.05 : 1.2)) * ch.n };
  });
  const gaps = specs.map((s, i) => (i ? Math.max(s.size, specs[i - 1].size) * 0.28 : 0));
  const total = specs.reduce((t, s, i) => t + s.h + gaps[i], 0), q = total > b.h ? b.h / total : 1;
  let y = g.valign === 'top' ? b.y - b.h / 2 : g.valign === 'bottom' ? b.y + b.h / 2 - total * q : b.y - total * q / 2;
  specs.forEach((s, i) => {
    y += gaps[i] * q;
    const h = s.h * q;
    out.push(layerFor(k, s.it, { x: b.x, y: round(y + h / 2, 5), w: b.w, h: round(h, 5) }, g.align, s.size, s.text));
    y += h;
  });
  return out;
}
/** How hard a group is to read where it is: busy background and missing contrast (`read`: the readability pass can
 *  still fix these), and text sitting on the hero's middle or in a spot the composition keeps clear (`clash`). */
function groupCost(k, grid, plan, x) {
  const mid = heroMid(plan), texts = x.layers.filter(l => l.type === 'text' || l.type === 'events');
  let read = 0, clash = 0;
  for (const l of texts) {
    const R = drawnRect(k, l), st = gridStats(grid, R);
    read += st.busy * 4 + (l.type === 'text' ? Math.max(0, needOf(l) - worstOf(l.data.color, st)) / needOf(l) : 0);
    clash += (mid && !x.g.under && l.role !== 'orbit' ? overlap(R, mid) / area(R) : 0) * 3 + (plan.avoid ?? []).reduce((s, a) => s + overlap(R, a) / area(R), 0) * 3;
  }
  const n = Math.max(1, texts.length);
  return { read: read / n, clash: clash / n };
}

const SHADOW = { color: 'rgba(0,0,0,0.85)', blur: 0.08, x: 0.03, y: 0.05 };
/** Letters that stay readable on anything: a dark outline plus a drop shadow (example 2); event lists get their shadow. */
function outlineIt(k, l) {
  if (l.type === 'events') { l.data.shadow = true; return; }
  if (luminance(l.data.color) < 0.3 && !(l.role === 'title' && k.brand.color1)) l.data.color = k.pal.light;
  l.data.outline = { color: k.pal.dark, width: 0.035 }; l.data.shadow = { ...SHADOW };
}
/** The palette color (or white or black) that reads best where the text is; false when none reaches the contrast it needs. */
function switchColor(k, l, st) {
  if (l.role === 'title' && k.brand.color1 && !k.input.locks?.palette) return false; // the brand's title color stays
  const need = needOf(l), cands = [k.pal.light, k.pal.dark, k.pal.second, k.pal.accent, '#ffffff', '#000000'];
  const ok = cands.find(c => worstOf(c, st) >= need), c = ok ?? cands.reduce((a, b) => (worstOf(b, st) > worstOf(a, st) ? b : a));
  l.data.color = c;
  if (l.type === 'events' && worstOf(l.data.accent ?? c, st) < need) l.data.accent = c;
  return !!ok;
}
/** A scrim behind a group on a busy background: a band fading from the near edge, or a soft panel; in the palette's
 *  dark with the layer's opacity (enough for the contrast, 0.35–0.85); never over the hero's middle. */
/** How opaque a dark scrim must be for every text over it to reach its contrast (0.35–0.85; at least 0.45 when busy). */
function alphaFor(k, texts, st) {
  const Ld = luminance(k.pal.dark);
  let a = 0.45;
  for (const l of texts) {
    const Lt = luminance(l.data.color), Lmax = (Lt + 0.05) / needOf(l) - 0.05;
    if (st.hi > Lmax && st.hi > Ld) a = Math.max(a, (st.hi - Lmax) / (st.hi - Ld));
  }
  return round(Math.min(0.85, Math.max(0.35, a)), 2);
}
/** The brightness behind the text once a dark scrim of opacity a is over it. */
const mixed = (k, st, a) => { const Ld = luminance(k.pal.dark), m = v => a * Ld + (1 - a) * v; return { lo: m(st.lo), hi: m(st.hi), lum: m(st.lum), busy: st.busy * (1 - a) }; };
function scrimFor(k, plan, U, texts, st) {
  const dark = k.pal.dark, a = alphaFor(k, texts, st);
  const mid = heroMid(plan), clear = r => !mid || overlap(r, mid) <= 0;
  const clamp01 = r => ({ x0: Math.max(0, r.x0), y0: Math.max(0, r.y0), x1: Math.min(1, r.x1), y1: Math.min(1, r.y1) });
  let rect = null, data = null;
  if (U.y1 > 0.74 || U.y0 < 0.26) { // near an edge: a band from that edge
    const bottom = U.y1 > 0.74, d = bottom ? 1 - U.y0 + 0.02 : U.y1 + 0.02, hb = Math.min(1, d * 1.9);
    const band = bottom ? { x0: 0, y0: 1 - hb, x1: 1, y1: 1 } : { x0: 0, y0: 0, x1: 1, y1: hb };
    if (clear(band)) { rect = band; data = { shape: 'rect', fill: dark, gradient: 'linear', color2: dark, color3: dark + '00', gradAngle: bottom ? 270 : 90 }; }
  }
  if (!rect) {
    const p = clamp01({ x0: U.x0 - 0.035, y0: U.y0 - 0.02, x1: U.x1 + 0.035, y1: U.y1 + 0.02 });
    if (!clear(p)) return null;
    rect = p; data = { shape: 'rect', fill: dark, radius: 0.35, glow: 0.015, glowColor: dark };
  }
  const layer = newLayer('shape', { name: `Scrim (${texts[0].name})`, role: 'scrim', ...ce(rect), opacity: a, data });
  return { layer, after: mixed(k, st, a) };
}
const ce = r => ({ x: round((r.x0 + r.x1) / 2), y: round((r.y0 + r.y1) / 2), w: round(r.x1 - r.x0), h: round(r.y1 - r.y0) });
/** Make a placed group readable; returns its scrims and adds what is still hard to read to notes. */
function readable(k, grid, plan, x, notes) {
  const texts = x.layers.filter(l => l.type === 'text' || l.type === 'events');
  if (!texts.length) return [];
  const U = union(texts.map(l => drawnRect(k, l)));
  let st = gridStats(grid, U);
  const fails = () => texts.filter(l => worstOf(l.data.color, st) < needOf(l));
  const out = [];
  if (st.busy <= BUSY && !fails().some(l => l.type === 'events')) { // calm: only the color may need to change
    for (const l of fails()) if (!switchColor(k, l, st)) outlineIt(k, l);
  } else {
    for (const l of texts) if (l.type === 'text' && luminance(l.data.color) < 0.3 && !(l.role === 'title' && k.brand.color1)) l.data.color = k.pal.light; // a dark scrim needs light letters
    const cards = texts.length === 1 && ['cards', 'sequence'].includes(texts[0].data?.mode);
    if (cards) { // cards carry their own scrim: a dark see-through fill each
      const a = alphaFor(k, texts, st);
      Object.assign(texts[0].data, { cardFill: a, cardColor: k.pal.dark, shadow: true });
      st = mixed(k, st, a);
    } else if (!x.g.under && !x.g.on) { const s = scrimFor(k, plan, U, texts, st); if (s) { out.push(s.layer); st = s.after; } }
    for (const l of fails()) outlineIt(k, l);
  }
  notes.readability += st.busy > BUSY && !out.length ? 0.5 : 0;
  return out;
}

/** Step 2: set the text of a candidate on its measured (or estimated) grid. Returns { doc, score }. */
export function finish(cand, grid) {
  const { k, plan } = cand, r = rng(cand.fseed), S = plan.S, input = k.input;
  // the arrangement whose text sits in the calmest, most readable places (ties: the seed)
  let best = null;
  for (const arr of plan.arrangements) {
    const groups = arr.map(g => ({ g, layers: setGroup(k, g, S) }));
    const costs = groups.map(x => groupCost(k, grid, plan, x));
    const clash = costs.reduce((s, c) => s + c.clash, 0), cost = costs.reduce((s, c) => s + c.read, 0) + clash + r() * 0.02;
    if (!best || cost < best.cost) best = { cost, clash, groups };
  }
  const notes = { readability: 0, small: 0 };
  const scrims = best.groups.flatMap(x => readable(k, grid, plan, x, notes));
  // readable sizes: estimated fitted sizes under the format's minimum count against the candidate
  for (const x of best.groups) for (const l of x.layers) {
    if (l.type !== 'text' || l.role === 'title') continue;
    const min = /^(Date|Time|Date and time)/.test(l.name) ? k.min.key : k.min.small;
    notes.small += Math.max(0, (min - fittedSize(k, l)) / min);
  }
  const under = best.groups.filter(x => x.g.under).flatMap(x => x.layers), text = best.groups.filter(x => !x.g.under).flatMap(x => x.layers);
  const layers = [...plan.layers];
  layers.splice(plan.heroAt ?? layers.length, 0, ...under);
  layers.push(...scrims);
  // credit for the credited built-in pictures and models (the proof step checks it)
  if (k.credits.length) {
    const h = round(k.creditSize * 1.3 * k.credits.length, 5);
    const credit = newLayer('text', { name: 'Credit', x: round((k.Zfull.x0 + k.Zfull.x1) / 2), y: round(k.Zfull.y1 - h / 2, 5), w: round(k.Zfull.x1 - k.Zfull.x0), h, opacity: 0.85,
      data: { text: k.credits.map(c => c.text).join('\n'), font: k.fonts.info[0], weight: k.fonts.info[1], size: k.creditSize, color: k.pal.light, fit: 'box', align: 'center', tracking: 0.03, lineHeight: 1.2 } });
    const st = gridStats(grid, drawnRect(k, credit));
    if (st.busy > BUSY || worstOf(credit.data.color, st) < 4.5) credit.data.shadow = { ...SHADOW, blur: 0.15 };
    text.push(credit);
  }
  // sparkles when wilder (Afrofuturist cosmic vocabulary), clear of the text and the hero's middle
  const allText = [...under, ...text], rects = allText.map(l => drawnRect(k, l)), mid = heroMid(plan);
  const nSpark = Math.round(k.wild * 3 * (plan.heroBox ? 1 : 0.5));
  for (let i = 0; i < nSpark; i++) {
    const s = round(lerp(0.025, 0.05, r())), h = round(s * 1.4 / k.A);
    for (let t = 0; t < 12; t++) {
      const x = round(lerp(0.12, 0.88, r())), y = round(lerp(0.2, 0.8, r())), R = { x0: x - s / 2 - 0.01, y0: y - h / 2 - 0.01, x1: x + s / 2 + 0.01, y1: y + h / 2 + 0.01 };
      if (rects.some(q => overlap(q, R) > 0) || (mid && overlap(mid, R) > 0) || allText.some(l => overlap(textRect(l, k.A), R) > 0)) continue;
      layers.push(newLayer('shape', { name: 'Sparkle', x, y, w: s, h, data: { shape: 'star4', fill: k.pal.light, glow: 0.01, glowColor: k.pal.accent } }));
      break;
    }
  }
  layers.push(...text);
  const doc = baseDoc(k);
  doc.layers = layers;
  doc.globalEffects = [];
  if (k.gritty > 0.15) doc.globalEffects.push({ effect: 'grain', params: { amount: round(lerp(0.04, 0.16, k.gritty)) } });
  if (k.gritty > 0.75) doc.globalEffects.push(k.wild > 0.6 ? { effect: 'scanlines', params: { amount: round(lerp(0.1, 0.3, k.gritty)), spacing: 4 } } : { effect: 'halftone', params: { size: 6, angle: 22, amount: round(lerp(0.15, 0.35, k.gritty)) } });
  if (plan.minDuration) doc.duration = Math.max(doc.duration, plan.minDuration);
  ensurePalette(k, doc, grid);
  clampToZone(doc);
  if (k.kind === 'reel') { animate(doc, k, plan, r); budget(doc, !!input.slow); }
  limitHeavy(doc, input.slow);
  doc.gen = { layout: plan.id, palette: [...k.c.palette], paletteFrom: k.c.paletteFrom, pairing: k.c.pairing, look: k.c.look, background: structuredClone(k.c.background),
    hero: doc.layers.filter(l => l.role === 'hero').map(({ id, ...l }) => structuredClone(l)), ...(doc.layers.some(l => l.role === 'hero') ? { heroKind: k.c.hero.kind, heroName: k.c.hero.name } : { heroKind: 'none', heroName: 'none' }),
    knobs: input.knobs ?? {}, minDuration: plan.minDuration || 0 };
  return { doc, score: round(score(doc) - notes.readability * 2 - notes.small * 3 - best.clash, 4) };
}

/** At least 3 palette colors in view: if the accent went unused, a small text that reads in it takes it, else a thin line. */
function ensurePalette(k, doc, grid) {
  const keys = ['color', 'fill', 'fill2', 'c1', 'c2', 'c3', 'accent', 'tint', 'glowColor'], pal = k.c.palette.map(c => c.toLowerCase());
  const used = new Set([doc.background.toLowerCase()]);
  for (const l of doc.layers) for (const key of keys) if (typeof l.data[key] === 'string' && pal.includes(l.data[key].toLowerCase())) used.add(l.data[key].toLowerCase());
  if (used.size >= 3) return;
  const acc = k.pal.accent;
  const cand = doc.layers.find(l => l.type === 'text' && /^(Time|Venue|Presents|Month|Guests)$/.test(l.name) && worstOf(acc, gridStats(grid, drawnRect(k, l))) >= 4.5);
  if (cand) { cand.data.color = acc; return; }
  const t = doc.layers.find(l => l.role === 'title');
  const R = t ? drawnRect(k, t) : { x0: 0.4, y1: k.Z.y0 };
  doc.layers.push(newLayer('shape', { name: 'Accent line', x: round((R.x0 + (R.x1 ?? 0.6)) / 2), y: round(Math.min(k.Z.y1, R.y1 + 0.012)), w: 0.12, h: 0.004, data: { shape: 'rect', fill: acc } }));
}

/** Reels: the title rises or zooms in, info fades (or types) in after it, curved text turns into place, the hero
 *  turns and floats, pictures zoom in slowly, sparkles pulse; reveals finish inside the first ~3 seconds. */
function animate(doc, k, plan, r) {
  const D = doc.duration ?? 15, typewriter = r() < 0.3, zoom = to => ({ scale: { mode: 'ab', min: 0.5, max: 2, from: 1, to, start: 0, dur: D, ease: 'inout' } });
  const motion = (l, id, cycles) => { (l.motions ??= []).push({ id, strength: 1, cycles }); };
  let i = 0;
  for (const l of doc.layers) {
    if (l.type === 'background') { if (k.wild > 0.6) l.tracks = zoom(1.06); continue; }
    if (l.role === 'backdrop') { l.tracks = zoom(1.08); continue; }
    if (l.role === 'title') l.anim = { in: plan.titleIn ?? (r() < 0.7 ? 'rise' : 'zoom'), delay: 0.2, dur: 0.9 };
    else if (l.role === 'hero') {
      l.anim = { in: 'fade', delay: 0, dur: 1.2 };
      if (l.type === 'model') motion(l, /saturn/i.test(l.data.src ?? '') ? 'axisspin' : 'turntable', 1);
      if (l.type === 'image') l.tracks = zoom(1.06); else motion(l, 'float', 2);
    } else if (l.role === 'orbit') {
      l.anim = { in: 'fade', delay: 0.3, dur: 1.6 };
      l.tracks = { rotation: { mode: 'ab', min: 0, max: 360, wrap: true, from: -35, to: 0, start: 0.3, dur: 1.6, ease: 'out' } };
    } else if (l.role === 'scrim') l.anim = { in: 'fade', delay: 0.4, dur: 0.6 };
    else if (l.type === 'events') { if (l.data.mode !== 'sequence') l.anim = { in: 'fade', delay: round(0.8 + 0.12 * i++, 2), dur: 0.6 }; }
    else if (l.type === 'text' || (l.type === 'image' && l.name === 'Logo')) {
      const tw = typewriter && l.role === 'info';
      l.anim = { in: tw ? 'typewriter' : 'fade', delay: round(0.8 + 0.12 * i++, 2), dur: tw ? 1 : 0.6 };
    } else if (l.name === 'Sparkle' && k.wild > 0.5) motion(l, r() < 0.5 ? 'pulse' : 'flicker', 3);
  }
}

/** Count bloom passes (glow) in the doc's effects and Looks. */
export function heavyCount(doc) {
  const steps = list => (list ?? []).flatMap(s => (s.look ? (LOOKS[s.look]?.build(s.macros ?? [0.6, 0.5], doc.palette) ?? []) : [s]));
  return [...doc.layers.flatMap(l => steps(l.effects)), ...steps(doc.globalEffects)].filter(s => HEAVY.includes(s.effect)).length;
}
const blooms = (list, palette) => (list ?? []).some(s => s.enabled !== false && (s.look ? (LOOKS[s.look]?.build(s.macros ?? [0.6, 0.5], palette) ?? []).some(x => HEAVY.includes(x.effect)) : HEAVY.includes(s.effect)));
const moves = l => l.visible !== false && (motionsMove(l) || tracksMove(l.tracks) || effectsMove(l.effects) || (l.type === 'model' && isAnimated(l.data)));

/** What playing a Reel costs: heavy = moving 3D layers and blooms redrawn every frame; moving = layers that keep
 *  changing (reveals don't count); movingBg = a moving procedural background (medium). */
export function motionCost(doc) {
  let heavy = 0, moving = 0, movingBg = false;
  for (const l of doc.layers) {
    if (!moves(l)) continue;
    moving++;
    if (l.type === 'model' || blooms(l.effects, doc.palette)) heavy++;
    if (l.type === 'background') movingBg = true;
  }
  if (moving && blooms(doc.globalEffects, doc.palette)) heavy++;
  return { heavy, moving, movingBg };
}
/** Older computers (slow): at most 1 heavy item, 3 moving layers and no moving background; others at most 2 heavy and
 *  6 moving. Drops, in order: sparkle motion, background motion, Look motion, extra blooms (the hero's last), the hero's motion. */
export function budget(doc, slow) {
  const lim = slow ? { heavy: 1, moving: 3, bg: false } : { heavy: 2, moving: 6, bg: true };
  const ok = () => { const c = motionCost(doc); return c.heavy <= lim.heavy && c.moving <= lim.moving && (lim.bg || !c.movingBg); };
  const still = l => { delete l.motions; delete l.tracks; };
  const hero = doc.layers.filter(l => l.role === 'hero');
  const steps = [
    () => doc.layers.filter(l => l.name === 'Sparkle').forEach(still),
    () => doc.layers.filter(l => l.type === 'background').forEach(still),
    () => { if (slow || motionCost(doc).moving > lim.moving) doc.layers.filter(l => l.role === 'backdrop').forEach(still); },
    () => doc.layers.forEach(l => (l.effects ?? []).forEach(s => { if (s.look) s.macros = [...(s.macros ?? [0.6, 0.5]).slice(0, 2), 0]; })),
    () => doc.layers.filter(l => !hero.includes(l) && moves(l)).forEach(l => { l.effects = (l.effects ?? []).filter(s => !blooms([s], doc.palette)); }),
    () => hero.forEach(l => { l.effects = (l.effects ?? []).filter(s => !blooms([s], doc.palette)); }),
    () => hero.forEach(still),
  ];
  for (const step of steps) { if (ok()) return true; step(); }
  return ok();
}

/** Slow machines: keep at most one heavy effect (drop the extra Looks that bloom, from the top down). */
function limitHeavy(doc, slow) {
  if (!slow) return;
  for (const l of [...doc.layers].reverse()) {
    if (heavyCount(doc) <= 1) return;
    l.effects = (l.effects ?? []).filter(s => !blooms([s], doc.palette));
  }
}

/** Score: defects only, so every composition has a fair chance (side and split are lopsided on purpose): a title not
 *  clearly biggest, text outside the safe zone, overlapping text. Higher is better; 0 is clean. */
export function score(doc) {
  const Z = textZone(doc.format), A = aspectOf(doc.format);
  const texts = doc.layers.filter(TEXTISH), R = new Map(texts.map(l => [l, textRect(l, A)]));
  let s = 0;
  const title = texts.find(l => l.role === 'title');
  const others = texts.filter(l => l !== title && l.type === 'text').map(l => l.data.size);
  if (title && others.length) s -= Math.max(0, STEP - title.data.size / Math.max(...others)) * 2; // hierarchy
  for (const l of texts) { // safe zone
    const r = R.get(l);
    s -= (Math.max(0, Z.x0 - r.x0) + Math.max(0, r.x1 - Z.x1) + Math.max(0, Z.y0 - r.y0) + Math.max(0, r.y1 - Z.y1)) * 50;
  }
  for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) s -= 40 * overlap(R.get(texts[i]), R.get(texts[j])); // overlaps
  return round(s, 4);
}

/** Keep every text inside the zone: boxes move in (and shrink if wider than the zone); curved and turned text move by
 *  how far their letters stick out. */
export function clampToZone(doc) {
  const Z = textZone(doc.format), A = aspectOf(doc.format);
  for (const l of doc.layers.filter(TEXTISH)) {
    const plain = !(Math.abs(l.data?.curve ?? 0) > 0.005) && !l.rotation;
    if (plain) { l.w = Math.min(l.w, Z.x1 - Z.x0); l.h = Math.min(l.h, Z.y1 - Z.y0); }
    const r = textRect(l, A);
    const dx = r.x1 - r.x0 > Z.x1 - Z.x0 ? (Z.x0 + Z.x1) / 2 - (r.x0 + r.x1) / 2 : Math.max(0, Z.x0 - r.x0) - Math.max(0, r.x1 - Z.x1);
    const dy = r.y1 - r.y0 > Z.y1 - Z.y0 ? (Z.y0 + Z.y1) / 2 - (r.y0 + r.y1) / 2 : Math.max(0, Z.y0 - r.y0) - Math.max(0, r.y1 - Z.y1);
    l.x = round(l.x + dx); l.y = round(l.y + dy);
  }
  return doc;
}

/** The best of finished candidates, stamped with the seed. */
export function pickBest(results, seed) {
  const best = results.reduce((a, b) => (b.score > a.score ? b : a));
  best.doc.seed = seed; best.doc.gen.seed = seed;
  return best.doc;
}

/** Generate a flyer: `tries` candidates from the seed on estimated grids, best score wins. */
export function generate(input, seed = 1, tries = 4) {
  return pickBest(backdrops(input, seed, tries).map(c => finish(c, estimateGrid(c.doc))), seed);
}

/** Contrast repair. sample(layer) -> luminances (0–1) behind that text box. Titles need 3:1, other text 4.5:1.
 *  Tries the palette's light and dark colors; if neither passes over a busy background, adds a dark outline and
 *  a drop shadow (example 2 style). Returns the changed layer names. */
export function fixContrast(doc, sample) {
  const changed = [];
  const [dark, , , , light] = doc.palette?.length >= 5 ? doc.palette : ['#000000', 0, 0, 0, '#ffffff'];
  for (const l of doc.layers) {
    if (l.type !== 'text' && l.type !== 'events') continue;
    if ((l.data.outline?.width ?? 0) >= 0.03 && l.data.shadow) continue; // already outlined and shadowed
    const lums = sample(l);
    if (!lums?.length) continue;
    const big = l.role === 'title' || (l.data.size ?? 0) >= 0.06, need = big ? 3 : 4.5;
    const worst = c => Math.min(...lums.map(v => contrastRatio(c, v)));
    if (worst(l.data.color ?? '#ffffff') >= need) continue;
    const cands = [light, dark, '#ffffff', '#000000'];
    const fits = cands.find(c => worst(c) >= need); // the palette's own colors first
    if (fits) { l.data.color = fits; changed.push(l.name); continue; }
    const best = cands.reduce((a, b) => (worst(b) > worst(a) ? b : a));
    l.data.color = luminance(best) > 0.4 ? best : '#ffffff';
    if (l.type === 'events') l.data.shadow = true;
    else { l.data.outline = { color: '#141218', width: 0.035 }; l.data.shadow = { color: 'rgba(0,0,0,0.85)', blur: 0.08, x: 0.03, y: 0.05 }; }
    changed.push(l.name);
  }
  return changed;
}
