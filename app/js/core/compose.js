// Compositions for Generate (v2). Pure. Each lays out a flyer for one date (11 designs) or several (7 designs): the
// backdrop (background, picture, hero, frame, bands) and the places its text groups may go ("arrangements").
// generator.finish() then takes the arrangement whose text areas are calmest on the measured brightness grid and
// sets the text in it at readable sizes.
// Reads: k = the generator's context (generator.js context()): format, text zone, palette, fonts, choices, event, rng.
// Writes: { layers, heroBox, heroAt, arrangements: [[group, …], …], S } in canvas fractions (y down); a group is
//         { id, items, box, align, valign, under?, on? }, an item { name, text | alts, level, font, color, key?, box? }.
// Assumes: type sizes are fractions of the canvas height; at most one hero; group boxes lie inside the text zone.
import { newLayer } from './doc.js';
import { applyCase, fillSlots } from './slots.js';
import { eventCards, cardsLayout, timelineLayout, bigDatesLayout, CARD_ROW, sequenceDuration } from './events.js';

/** One-date designs and several-date designs (ids are what doc.gen.layout records). */
export const SINGLE = ['poster', 'sandwich', 'split', 'window', 'orbit', 'side', 'corners', 'band', 'diagonal', 'minimal', 'type'];
export const MULTI = ['month-list', 'month-hero', 'month-grid', 'cards', 'timeline', 'bigdates', 'sequence'];
export const NAMES = { poster: 'big-type poster', sandwich: 'title behind the hero', split: 'split', window: 'window', orbit: 'orbit (curved text)',
  side: 'side title', corners: 'corner info', band: 'picture with a band', diagonal: 'diagonal band', minimal: 'minimal', type: 'type only',
  'month-list': 'month list', 'month-hero': 'month list with hero', 'month-grid': 'calendar', cards: 'event cards', timeline: 'timeline',
  bigdates: 'big day numbers', sequence: 'one date at a time' };
/** Hero kinds: own 3D model, own photo, built-in model, 3D shape, 3D text, the 2D chrome halo, none. */
export const HERO_KINDS = ['mine3d', 'minephoto', 'lib3d', 'shapes', 'text3d', 'halo', 'none'];
const ACCEPTS = { sandwich: ['mine3d', 'lib3d', 'shapes', 'halo'], split: ['mine3d', 'minephoto', 'lib3d', 'shapes', 'text3d', 'halo'],
  window: ['mine3d', 'minephoto', 'lib3d', 'shapes', 'halo', 'none'], orbit: ['mine3d', 'lib3d', 'shapes', 'halo'], type: ['none', 'text3d'] };
/** Can this composition show this kind of hero? ('locked': a hero kept from the last flyer needs a hero spot.) */
export const accepts = (comp, kind) => (kind === 'locked' ? comp !== 'type' : (ACCEPTS[comp] ?? HERO_KINDS).includes(kind));
/** Rough average width of an upper-case letter per font (in font sizes), for estimates; 0.65 when unknown. */
const CHAR_W = { Monoton: 1.05, 'Lexend Zetta': 1.0, Michroma: 0.95, 'Krona One': 0.9, Unbounded: 0.85, 'Zen Dots': 0.85, Orbitron: 0.82,
  Syne: 0.7, 'Bodoni Moda': 0.7, Tektur: 0.65, Oxanium: 0.65, 'DM Sans': 0.64, 'Chakra Petch': 0.62, 'Exo 2': 0.62, 'Space Grotesk': 0.62,
  'Space Mono': 0.6, 'Tilt Neon': 0.6, 'Instrument Serif': 0.55, Rajdhani: 0.5, Anton: 0.48, 'Big Shoulders Display': 0.45,
  'Bebas Neue': 0.42, 'League Gothic': 0.38 };
/** Estimated width of one line in font sizes (upper case unless told otherwise). */
export function emWidth(t, font, { upper = true, tracking = 0 } = {}) {
  const n = [...String(t)].length;
  return n * (CHAR_W[font] ?? 0.65) * (upper ? 1 : 0.88) + tracking * Math.max(0, n - 1);
}
const ECHO = { count: 2, x: 0.035, y: 0.035, width: 0.03, solid: false, mode: 'one', fade: 0.45 };
const round = (v, n = 4) => Math.round(v * 10 ** n) / 10 ** n;
const lerp = (a, b, t) => a + (b - a) * t;
const pick = (r, list) => list[Math.floor(r() * list.length) % list.length];
/** Box in canvas fractions from zone fractions given by edges (x0, y0, x1, y1). */
const ze = (k, x0, y0, x1, y1) => ({ x: round(k.Z.x0 + (x0 + x1) / 2 * k.zw), y: round(k.Z.y0 + (y0 + y1) / 2 * k.zh), w: round((x1 - x0) * k.zw), h: round((y1 - y0) * k.zh) });
/** Box in canvas fractions from canvas edges. */
const ce = (x0, y0, x1, y1) => ({ x: round((x0 + x1) / 2), y: round((y0 + y1) / 2), w: round(x1 - x0), h: round(y1 - y0) });
const G = (id, items, box, align = 'center', valign = 'middle', extra = {}) => ({ id, items, box, align, valign, ...extra });

// ---------- text items ----------
/** The artist line ('{artist}' in the logo face, or the logo picture) and "presents" under it (only with an artist name). */
export function head(k, { level = 2, presents = true } = {}) {
  const items = [k.brand.logoImage ? { name: 'Logo', image: k.brand.logoImage, level: 1 }
    : { name: 'Logo', text: '{artist}', level, font: 'logo', color: 'light', data: { case: 'upper', tracking: 0.06 } }];
  if (k.artist && presents) items.push({ name: 'Presents', text: 'presents', level: 3, color: 'light', data: { case: 'upper', tracking: 0.12 } });
  return items;
}
export const titleItem = (k, data = {}, extra = {}) => ({ name: 'Title', text: '{series}', level: 0, font: 'title', color: 'title', role: 'title', data: { case: 'upper', ...data }, ...extra });
/** Date, time, venue, address, guests: each on its own line (date and time are key facts). narrow: date over two lines. */
export function info(k, { narrow = false, oneLine = false, address = false, guests = true, venue = true } = {}) {
  const items = [];
  const up = (t, extra = 0.06) => ({ case: 'upper', tracking: extra });
  const dated = !!k.ev.date; // without a date yet, no ' · ' that would be left alone on the flyer
  if (oneLine) items.push({ name: 'Date and time', alts: dated ? ['{weekday} {date_short} · {time}', '{wd} {date_short} · {time}', '{wd} {date_short}\n{time}'] : ['{wd} {date_short}\n{time}'], level: 2, key: true, color: 'light', role: 'info', data: up() });
  else {
    items.push({ name: 'Date', alts: narrow ? ['{weekday}\n{month} {dayth}', '{wd}\n{date_short}'] : ['{weekday} {date_short}', '{wd} {date_short}', '{wd}\n{date_short}'], level: 2, key: true, color: 'light', role: 'info', data: up() });
    items.push({ name: 'Time', alts: narrow ? ['{start}\n{end}', '{time}'] : ['{time}', '{start} – {end}', '{start}\n{end}'], level: 2, key: true, color: k.has.venue && venue ? 'light' : 'accent', role: 'info', data: up() });
  }
  if (k.has.venue && venue) items.push({ name: 'Venue', text: '{venue}', level: 3, color: 'accent', role: 'info', data: up(0, 0.1) });
  if (k.has.address && address) items.push({ name: 'Address', text: '{address}', level: 3, color: 'light', role: 'info', data: up() });
  if (k.has.guests && guests) items.push({ name: 'Guests', alts: ['{guests_line}', '{guests}'], level: 3, color: 'light', role: 'info', data: up() });
  return items;
}
const month = () => ({ name: 'Month', text: '{month} {year}', level: 2, color: 'accent', data: { case: 'upper', tracking: 0.2 } });

// ---------- backdrop pieces ----------
/** Background layers: a procedural background, or a picture with a darkening or duotone treatment. */
export function backgroundLayers(k, clip = null) {
  const b = k.c.background, { dark, second, accent, light } = k.pal;
  if (b.kind === 'picture') {
    const fx = b.treatment === 'duotone'
      ? { effect: 'duotone', params: { shadow: dark, mid: second, high: b.high === 'accent' ? accent : light, contrast: 1.1, amount: round(b.amount ?? 0.85, 2) } }
      : { effect: 'adjust', params: { brightness: round(-(b.amount ?? 0.22), 3), contrast: 1, saturation: 0.9 } };
    return [newLayer('background', { name: 'Background', locked: true, data: { kind: 'solid', c1: dark } }),
      newLayer('image', { name: 'Background picture', role: 'backdrop', ...(clip ?? { x: 0.5, y: 0.5, w: 1, h: 1 }), data: { src: b.src, fit: 'cover' }, effects: [fx] })];
  }
  const data = { kind: b.kind, c1: dark, c2: b.kind === 'stars' ? light : second, c3: accent, variant: b.variant,
    density: round(lerp(0.2, 0.7, k.wild)), glints: round(lerp(0.1, 0.6, k.wild)), intensity: round(lerp(0.6, 1.3, k.wild)), spread: 0.7,
    grain: round(0.04 + 0.12 * k.gritty), angle: b.angle ?? 90 };
  return [newLayer('background', { name: 'Background', locked: true, data })];
}

/** The hero in a box (canvas fractions). A hero kept from the last flyer is moved into the box, keeping its shape. */
export function heroLayers(k, box, { cover = false } = {}) {
  const h = k.c.hero;
  if (!box || !h) return [];
  if (h.locked) return h.locked.map(l => {
    const out = newLayer(l.type, structuredClone(l));
    if (l.type === 'image' && l.w >= 0.99 && l.h >= 0.99) return out; // a full-bleed photo stays full-bleed
    const s = Math.min(box.w / (l.w || 1), box.h / (l.h || 1));
    return Object.assign(out, { x: box.x, y: box.y, w: round(l.w * s), h: round(l.h * s) });
  });
  const { dark, light, second } = k.pal;
  const macros = [round(lerp(0.4, 0.95, k.wild)), round(lerp(0.3, 0.8, k.gritty)), 0.5];
  const lookStep = { look: k.c.look, macros };
  if (h.kind === 'minephoto') return [newLayer('image', { name: 'Hero photo', role: 'hero', ...box, data: { src: h.src, fit: 'cover' }, effects: h.useLook ? [lookStep] : [] })];
  if (h.kind === 'mine3d' || h.kind === 'lib3d') {
    const saturn = /saturn/i.test(h.src);
    const data = saturn ? { source: 'file', src: h.src, look: 'original', tint: light, roughness: 0.85, envPreset: 'studio', yaw: 0, pitch: -33.9, roll: -9.5, zoom: 1.45, exposure: 0.55 }
      : { source: 'file', src: h.src, look: h.look3d, tint: light, roughness: h.look3d === 'original' ? 0.6 : 0.12, envPreset: h.look3d === 'original' ? 'studio' : 'neon', yaw: h.yaw, pitch: h.pitch, roll: 0, zoom: 1, exposure: h.look3d === 'original' ? 0.9 : 1 };
    const effects = saturn ? [{ effect: 'glow', params: { threshold: 0.75, radius: 22, strength: 0.25, tint: '#ffd9a8' } }]
      : h.look3d === 'original' || k.c.look === 'chrome-cosmos' ? [] : [{ ...lookStep, macros: [round(macros[0] * 0.6), macros[1], 0.5] }];
    return [newLayer('model', { name: h.kind === 'mine3d' ? 'Hero 3D (yours)' : 'Hero 3D', role: 'hero', ...box, data, effects })];
  }
  if (h.kind === 'shapes' || h.kind === 'text3d') {
    const data = h.kind === 'text3d' ? { source: 'text', text: '{artist}', font: k.fonts.title[0], weight: k.fonts.title[1], look: h.look3d, tint: light, envPreset: 'neon', yaw: Math.round(h.yaw / 2), pitch: Math.round(h.pitch / 2), zoom: 1 }
      : { source: 'shape', shape: h.shape, look: h.look3d, tint: light, envPreset: 'neon', yaw: h.yaw, pitch: h.pitch, zoom: 1 };
    return [newLayer('model', { name: h.kind === 'text3d' ? 'Hero 3D text' : 'Hero 3D', role: 'hero', ...box, data,
      effects: k.c.look === 'chrome-cosmos' ? [] : [{ ...lookStep, macros: [round(macros[0] * 0.6), macros[1], 0.5] }] })];
  }
  if (h.kind === 'halo') { // a chrome halo ring (sun / ring motif), round in pixels
    const d = Math.min(box.w, box.h / k.A) * (cover ? 1 : 0.9);
    return [newLayer('shape', { name: 'Hero halo', role: 'hero', x: box.x, y: box.y, w: round(d), h: round(d / k.A),
      data: { shape: 'ring', fill: second, fill2: dark, bands: 3, thickness: round(lerp(0.05, 0.12, k.wild)) },
      effects: [{ effect: 'warp', params: { amount: 0.012, scale: 2.5 } }, { look: 'chrome-cosmos', macros }] })];
  }
  return [];
}
const hasHero = k => !!k.c.hero && (k.c.hero.locked ? k.c.hero.locked.length > 0 : k.c.hero.kind !== 'none');
/** Plan pieces shared by every composition. */
const plan = (k, layers, heroBox, arrangements, S, extra = {}) => ({ layers, heroBox: hasHero(k) ? heroBox : null, arrangements, S, ...extra });
/** Background, then the hero (heroAt = where text that goes under the hero is put). */
function backdrop(k, heroBox, opts) {
  const layers = backgroundLayers(k);
  const heroAt = layers.length;
  layers.push(...heroLayers(k, heroBox, opts));
  return { layers, heroAt };
}

// ---------- one date ----------
const COMPOSE = {
  /** Big-type poster: a huge title (sometimes with echo copies), the hero in the middle, info at the other end. */
  poster(k) {
    const S = k.scale(1.35), heroBox = ze(k, 0.08, 0.31, 0.92, 0.71);
    const { layers, heroAt } = backdrop(k, heroBox);
    const t = titleItem(k, k.r() < 0.4 ? { echo: { ...ECHO, color: k.pal.accent } } : {});
    return plan(k, layers, heroBox, [
      [G('head', head(k), ze(k, 0, 0, 1, 0.09), 'center', 'top'), G('title', [t], ze(k, 0, 0.1, 1, 0.3)), G('info', info(k), ze(k, 0, 0.72, 1, 1), 'center', 'bottom')],
      [G('head', head(k), ze(k, 0, 0, 1, 0.09), 'center', 'top'), G('info', info(k), ze(k, 0, 0.1, 1, 0.3), 'center', 'top'), G('title', [t], ze(k, 0, 0.72, 1, 0.97))],
    ], S, { heroAt, titleIn: 'zoom' });
  },
  /** Depth sandwich: a huge title drawn under the hero, which covers the lower part of the letters. */
  sandwich(k) {
    const S = k.scale(1.4), heroBox = ze(k, 0.14, 0.27, 0.86, 0.77); // models fill the middle of their box: its middle is just under the title's
    const { layers, heroAt } = backdrop(k, heroBox);
    const t = G('title', [titleItem(k)], ze(k, 0, 0.27, 1, 0.5), 'center', 'middle', { under: true });
    return plan(k, layers, heroBox, [
      [G('head', head(k), ze(k, 0, 0, 1, 0.1), 'center', 'top'), t, G('info', info(k), ze(k, 0, 0.8, 1, 1), 'center', 'bottom')],
      [G('info', info(k, { oneLine: true }), ze(k, 0, 0, 1, 0.12), 'center', 'top'), t, G('head', [...head(k), ...info(k).filter(i => i.level === 3)], ze(k, 0, 0.8, 1, 1), 'center', 'bottom')],
    ], S, { heroAt });
  },
  /** Split: picture (or hero) on one half, text on a solid panel on the other; top/bottom on tall formats. */
  split(k) {
    const S = k.scale(1), tall = k.tall, flip = k.r() < 0.35;
    const cut = tall ? 0.5 : 0.48;
    const pic = tall ? (flip ? ce(0, cut, 1, 1) : ce(0, 0, 1, cut)) : (flip ? ce(1 - cut, 0, 1, 1) : ce(0, 0, cut, 1));
    const panel = tall ? (flip ? ce(0, 0, 1, cut) : ce(0, cut, 1, 1)) : (flip ? ce(0, 0, 1 - cut, 1) : ce(cut, 0, 1, 1));
    const lightPanel = k.r() < 0.5, on = lightPanel ? k.pal.light : k.pal.dark;
    const photo = k.c.hero.kind === 'minephoto';
    const heroBox = photo ? pic : { x: pic.x, y: pic.y, w: round(pic.w * 0.82), h: round(pic.h * 0.78) };
    const layers = backgroundLayers(k), heroAt = layers.length;
    layers.push(...heroLayers(k, heroBox));
    layers.push(newLayer('shape', { name: 'Panel', role: 'band', ...panel, data: { shape: 'rect', fill: on } }));
    layers.push(newLayer('shape', { name: 'Split line', role: 'band', ...(tall ? { x: 0.5, y: cut, w: 1, h: 0.005 } : { x: flip ? 1 - cut : cut, y: 0.5, w: 0.007, h: 1 }), data: { shape: 'rect', fill: k.pal.accent } }));
    // text area: the panel inside the zone, with a margin
    const m = 0.035, x0 = Math.max(k.Z.x0, panel.x - panel.w / 2 + m), x1 = Math.min(k.Z.x1, panel.x + panel.w / 2 - m);
    const y0 = Math.max(k.Z.y0, panel.y - panel.h / 2 + m), y1 = Math.min(k.Z.y1, panel.y + panel.h / 2 - m), hh = y1 - y0;
    const box = (a, b) => ce(x0, y0 + a * hh, x1, y0 + b * hh), al = tall ? 'center' : 'left';
    const narrow = !tall;
    return plan(k, layers, heroBox, [
      [G('head', head(k), box(0, 0.16), al, 'top', { on }), G('title', [titleItem(k)], box(0.18, 0.5), al, 'middle', { on }), G('info', info(k, { narrow }), box(0.54, 1), al, 'bottom', { on })],
      [G('title', [titleItem(k)], box(0, 0.32), al, 'top', { on }), G('head', head(k), box(0.34, 0.5), al, 'top', { on }), G('info', info(k, { narrow }), box(0.54, 1), al, 'bottom', { on })],
    ], S, { heroAt });
  },
  /** Window: a porthole (a ring wall with a round hole and a glowing rim), or on Reels the cockpit frame; the hero is
   *  seen through it and the text sits on the solid wall or the cockpit's screen. */
  window(k) {
    const S = k.scale(1);
    if (k.kind === 'reel' && k.frames.length && k.r() < 0.7) return cockpit(k, S);
    const hole = Math.min(0.74, (k.tall ? 0.46 : 0.5) * k.zh * k.A); // hole diameter in canvas widths (a share of the zone's height)
    const cy = round(k.Z.y0 + (k.tall ? 0.36 : 0.44) * k.zh), cx = 0.5;
    const holeH = hole / k.A; // in canvas heights
    const far = Math.max(...[[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => Math.hypot(x - cx, (y - cy) * k.A)));
    const D = far * 2 + 0.1, t = round((1 - hole / D) / 2, 5);
    const view = ce(cx - hole / 2, cy - holeH / 2, cx + hole / 2, cy + holeH / 2);
    const photo = k.c.hero.kind === 'minephoto';
    const heroBox = photo ? view : { x: cx, y: cy, w: round(hole * 0.78), h: round(holeH * 0.78) };
    const { layers, heroAt } = backdrop(k, heroBox, { cover: false });
    layers.push(newLayer('shape', { name: 'Window wall', role: 'band', x: cx, y: cy, w: round(D), h: round(D / k.A), data: { shape: 'ring', fill: k.pal.dark, thickness: t } }));
    layers.push(newLayer('shape', { name: 'Window rim', role: 'band', x: cx, y: cy, w: round(hole * 1.06), h: round(holeH * 1.06),
      data: { shape: 'ring', fill: k.pal.light, fill2: k.pal.dark, bands: 2, thickness: 0.03, glow: 0.012, glowColor: k.pal.accent } }));
    const top = (view.y - view.h / 2 - 0.02 - k.Z.y0) / k.zh, bottom = (view.y + view.h / 2 + 0.03 - k.Z.y0) / k.zh;
    const on = k.pal.dark, avoid = [{ x0: view.x - view.w / 2, y0: view.y - view.h / 2, x1: view.x + view.w / 2, y1: view.y + view.h / 2 }];
    return plan(k, layers, heroBox, [
      [G('head', head(k), ze(k, 0, 0, 1, Math.max(0.05, top)), 'center', 'middle', { on }), G('title', [titleItem(k)], ze(k, 0, bottom, 1, bottom + 0.16), 'center', 'middle', { on }), G('info', info(k), ze(k, 0, bottom + 0.17, 1, 1), 'center', 'top', { on })],
      [G('title', [titleItem(k)], ze(k, 0, 0, 1, Math.max(0.05, top)), 'center', 'middle', { on }), G('head', head(k), ze(k, 0, bottom, 1, bottom + 0.1), 'center', 'top', { on }), G('info', info(k), ze(k, 0, bottom + 0.11, 1, 1), 'center', 'top', { on })],
    ], S, { heroAt, avoid });
  },
  /** Orbit: the artist and the date set on curved text round a round hero; the title above or below. The title gets
   *  its full height first; the circle shrinks until it and the rest of the info fit. */
  orbit(k) {
    const S = k.scale(1), titleTop = k.r() < 0.6;
    const rest = info(k).filter(i => i.name !== 'Date' && (k.artist || i.name !== 'Time')); // the date (and without an artist, the time) is on the arcs
    const titleH = S[0] * 1.15, restH = rest.reduce((t, it) => t + S[it.level] * 1.48, 0), gap = 0.02;
    let dW = Math.min(0.56, 0.34 * k.zh * k.A), arcs = null; // hero diameter in canvas widths
    for (let i = 0; i < 12; i++) {
      arcs = orbitItems(k, S, 0.5, 0, dW / 2 * 1.14);
      if (titleH + restH + 2 * arcs.reach + 3 * gap <= k.zh || dW < 0.18) break;
      dW *= 0.92;
    }
    const firstH = titleTop ? titleH : restH, spare = Math.max(0, k.zh - (titleH + restH + 2 * arcs.reach + 3 * gap));
    const cy = round(k.Z.y0 + firstH + gap + spare * 0.4 + arcs.reach, 4), cx = 0.5;
    const heroBox = { x: cx, y: cy, w: round(dW), h: round(dW / k.A) };
    const { layers, heroAt } = backdrop(k, heroBox, { cover: true });
    arcs = orbitItems(k, S, cx, cy, dW / 2 * 1.14);
    const above = (cy - arcs.reach - gap - k.Z.y0) / k.zh, below = (cy + arcs.reach + gap - k.Z.y0) / k.zh;
    const top = titleTop ? G('title', [titleItem(k)], ze(k, 0, 0, 1, above), 'center', 'bottom') : G('info', rest, ze(k, 0, 0, 1, above), 'center', 'bottom');
    const bottom = titleTop ? G('info', rest, ze(k, 0, below, 1, 1), 'center', 'top') : G('title', [titleItem(k)], ze(k, 0, below, 1, 1), 'center', 'top');
    return plan(k, layers, heroBox, [[top, G('arcs', arcs.items, null), bottom]], S, { heroAt });
  },
  /** Side title: the title set vertically down one side, the hero and the info on the other side. */
  side(k) {
    const S = k.scale(1.1), left = k.r() < 0.6;
    const tx = left ? [0, 0.17] : [0.83, 1], rest = left ? [0.21, 1] : [0, 0.79];
    const heroBox = ze(k, rest[0] + 0.02, 0.16, rest[1] - 0.02, 0.62);
    const { layers, heroAt } = backdrop(k, heroBox);
    const t = G('title', [titleItem(k, { vertical: true, lineHeight: 1.0 })], ze(k, tx[0], 0, tx[1], 1));
    const al = left ? 'right' : 'left';
    return plan(k, layers, heroBox, [
      [t, G('head', head(k), ze(k, rest[0], 0, rest[1], 0.14), al, 'top'), G('info', info(k), ze(k, rest[0], 0.64, rest[1], 1), al, 'bottom')],
      [t, G('info', info(k, { oneLine: true }), ze(k, rest[0], 0, rest[1], 0.14), al, 'top'), G('head', [...head(k), ...info(k).filter(i => i.level === 3)], ze(k, rest[0], 0.64, rest[1], 1), al, 'bottom')],
    ], S, { heroAt });
  },
  /** Corner info (example 1): date and time in the top corners, the logo between, the hero in the middle, the title at the bottom. */
  corners(k) {
    const S = k.scale(1.1), heroBox = ze(k, 0.06, 0.24, 0.94, 0.72);
    const { layers, heroAt } = backdrop(k, heroBox);
    const date = { name: 'Date', alts: ['{month} {day}\n{year}', '{mon} {day}\n{year}', '{mon} {day}'], level: 2, key: true, color: 'light', role: 'info', data: { case: 'upper', tracking: 0.12, lineHeight: 1.35 } };
    const time = { name: 'Time', alts: ['{start}\n{end}', '{start}'], level: 2, key: true, color: k.has.venue ? 'light' : 'accent', role: 'info', data: { case: 'upper', tracking: 0.12, lineHeight: 1.35 } };
    const rest = info(k).filter(i => i.level === 3);
    return plan(k, layers, heroBox, [
      [G('date', [date], ze(k, 0, 0, 0.42, 0.13), 'left', 'top'), G('time', [time], ze(k, 0.58, 0, 1, 0.13), 'right', 'top'), G('head', head(k), ze(k, 0, 0.14, 1, 0.23), 'center', 'top'),
        G('title', [titleItem(k, { tracking: 0.04 })], ze(k, 0, 0.73, 1, rest.length ? 0.88 : 0.98)), ...(rest.length ? [G('rest', rest, ze(k, 0, 0.89, 1, 1), 'center', 'bottom')] : [])],
      [G('head', head(k), ze(k, 0, 0, 1, 0.09), 'center', 'top'), G('title', [titleItem(k, { tracking: 0.04 })], ze(k, 0, 0.09, 1, 0.23)),
        G('date', [date], ze(k, 0, 0.84, 0.42, 1), 'left', 'bottom'), G('time', [time], ze(k, 0.58, 0.84, 1, 1), 'right', 'bottom'), ...(rest.length ? [G('rest', rest, ze(k, 0, 0.74, 1, 0.83), 'center', 'bottom')] : [])],
    ], S, { heroAt });
  },
  /** Picture with a band (example 2): a full-bleed picture, a solid band at the bottom with the info, the title on the band's edge. */
  band(k) {
    const S = k.scale(1.15), bandTop = k.tall ? 0.66 : 0.68;
    const photo = k.c.hero.kind === 'minephoto';
    const heroBox = photo ? { x: 0.5, y: 0.5, w: 1, h: 1 } : ce(0.12, k.Z.y0 + 0.1 * k.zh, 0.88, bandTop - 0.03);
    const { layers, heroAt } = backdrop(k, heroBox);
    const on = k.pal.dark;
    layers.push(newLayer('shape', { name: 'Band', role: 'band', ...ce(0, bandTop, 1, 1), data: { shape: 'rect', fill: on } }));
    const b0 = (bandTop + 0.02 - k.Z.y0) / k.zh;
    const outlined = { outline: { color: k.pal.dark, width: 0.035 }, shadow: { color: 'rgba(0,0,0,0.85)', blur: 0.08, x: 0.03, y: 0.05 } };
    return plan(k, layers, heroBox, [
      [G('head', head(k), ze(k, 0, 0, 1, 0.1), 'center', 'top'), G('title', [titleItem(k, outlined)], ze(k, 0, b0 - 0.2, 1, b0 - 0.02), 'center', 'bottom'), G('info', info(k), ze(k, 0, b0, 1, 1), 'center', 'top', { on })],
      [G('head', head(k), ze(k, 0, 0, 1, 0.1), 'center', 'top'), G('title', [titleItem(k)], ze(k, 0, b0, 1, b0 + 0.13), 'center', 'top', { on }), G('info', info(k), ze(k, 0, b0 + 0.14, 1, 1), 'center', 'top', { on })],
    ], S, { heroAt });
  },
  /** Diagonal band: a turned band of color across the flyer with the title in it; head on top, info at the bottom. */
  diagonal(k) {
    const S = k.scale(1.2), angle = round((k.r() < 0.5 ? -1 : 1) * lerp(7, 12, k.r()), 1);
    const cy = round(k.Z.y0 + (k.r() < 0.5 ? 0.6 : 0.42) * k.zh), bandH = round(S[0] * 1.9, 4);
    const heroBox = cy > k.Z.y0 + 0.5 * k.zh ? ze(k, 0.1, 0.12, 0.9, 0.48) : ze(k, 0.1, 0.52, 0.9, 0.82);
    const { layers, heroAt } = backdrop(k, heroBox);
    const fill = k.c.useHot ? k.pal.hot : k.pal.accent;
    layers.push(newLayer('shape', { name: 'Diagonal band', role: 'band', x: 0.5, y: cy, w: 1.7, h: bandH, rotation: (angle + 360) % 360, data: { shape: 'rect', fill } }));
    const tw = round(Math.min(k.zw, 0.86) - Math.abs(Math.sin(angle * Math.PI / 180)) * bandH * k.A * 0.8, 4);
    const t = G('title', [titleItem(k, {}, { box: { x: 0.5, y: cy, w: tw, h: round(bandH * 0.72, 4), rotation: (angle + 360) % 360 } })], null, 'center', 'middle', { on: fill });
    const topBand = cy < k.Z.y0 + 0.5 * k.zh;
    return plan(k, layers, heroBox, [
      [G('head', head(k), ze(k, 0, 0, 1, 0.1), 'center', 'top'), t, G('info', info(k), topBand ? ze(k, 0, 0.84, 1, 1) : ze(k, 0, 0.8, 1, 1), 'center', 'bottom')],
      [G('info', info(k, { oneLine: true }), ze(k, 0, 0, 1, 0.1), 'center', 'top'), t, G('head', [...head(k), ...info(k).filter(i => i.level === 3)], ze(k, 0, 0.82, 1, 1), 'center', 'bottom')],
    ], S, { heroAt, fill });
  },
  /** Minimal: a smaller hero, the title and info set left in a quiet corner, a thin accent line. */
  minimal(k) {
    const S = k.scale(1, 0.85), right = k.r() < 0.5;
    const heroBox = right ? ze(k, 0.42, 0.04, 1, 0.42) : ze(k, 0.18, 0.06, 0.82, 0.46);
    const { layers, heroAt } = backdrop(k, heroBox);
    layers.push(newLayer('shape', { name: 'Accent line', role: 'band', ...ze(k, 0, 0.555, 0.18, 0.56), data: { shape: 'rect', fill: k.pal.accent } }));
    return plan(k, layers, heroBox, [
      [G('title', [titleItem(k)], ze(k, 0, 0.58, 1, 0.74), 'left', 'top'), G('info', info(k), ze(k, 0, 0.75, 1, 1), 'left', 'top'), G('head', head(k), right ? ze(k, 0, 0, 0.4, 0.14) : ze(k, 0, 0.47, 1, 0.54), 'left', 'top')],
    ], S, { heroAt });
  },
  /** Type only: no picture hero; a huge title with echo copies, a double outline or a color blend. */
  type(k) {
    const style = pick(k.r, ['echo', 'double', 'blend']), S = k.scale(style === 'echo' ? 1.2 : 1.5);
    const heroBox = k.c.hero.kind === 'text3d' ? ze(k, 0.05, 0.12, 0.95, 0.3) : null;
    const { layers, heroAt } = backdrop(k, heroBox);
    const data = style === 'echo' ? { echo: { ...ECHO, count: 2, x: 0, y: 0.92, mode: 'one', fade: 0.6, color: k.pal.accent }, valign: 'top' }
      : style === 'double' ? { fill: false, outline: { color: k.c.useHot ? k.pal.hot : k.pal.light, width: 0.025, double: true } }
        : { gradient: 'linear', color2: k.pal.accent, gradAngle: 90 };
    const titleBox = style === 'echo' ? ze(k, 0, 0.3, 1, 0.78) : ze(k, 0, 0.34, 1, 0.62);
    return plan(k, layers, heroBox, [
      [G('head', head(k, { level: 1 }), ze(k, 0, 0, 1, 0.12), 'center', 'top'), G('title', [titleItem(k, data, style === 'echo' ? { fill: true } : {})], titleBox, 'center', style === 'echo' ? 'top' : 'middle'), G('info', info(k), ze(k, 0, 0.79, 1, 1), 'center', 'bottom')],
    ], S, { heroAt, titleIn: 'zoom', typeStyle: style });
  },
};

/** The cockpit frame (Reels): the hero seen through the big window, the text on the console's screen. */
function cockpit(k, S) {
  const win = ce(0.2, 0.12, 0.8, 0.5), screen = ce(0.19, 0.6, 0.81, Math.min(0.835, k.Z.y1));
  const heroBox = k.c.hero.kind === 'minephoto' ? win : { x: 0.5, y: 0.31, w: 0.56, h: 0.34 };
  const { layers, heroAt } = backdrop(k, heroBox);
  layers.push(newLayer('image', { name: 'Cockpit (see-through windows)', role: 'frame', x: 0.5, y: 0.5, w: 1, h: 1, data: { src: k.frames[0].src, fit: 'cover' } }));
  const hh = screen.h, at = (a, b) => ({ x: screen.x, y: round(screen.y - hh / 2 + (a + b) / 2 * hh), w: round(screen.w - 0.04), h: round((b - a) * hh) });
  const on = k.pal.dark;
  return plan(k, layers, heroBox, [
    [G('head', head(k, { presents: false }), at(0.03, 0.17), 'center', 'top', { on }), G('title', [titleItem(k)], at(0.19, 0.5), 'center', 'middle', { on }),
      G('info', info(k, { oneLine: true, guests: false }), at(0.53, 0.97), 'center', 'top', { on })],
  ], S, { heroAt, frame: true });
}

/** Curved text round a circle at (cx, cy) of radius rW (canvas widths): the artist (or the time) arching over the top,
 *  the date bending under the bottom. Box = circle centre, height 2R + text, width = the arc's length; fit 'width'
 *  makes the text exactly that long, so curve = width / (2πR) puts it on the circle. */
function orbitItems(k, S, cx, cy, rW) {
  const items = [];
  const font = k.fonts.info[0], tracking = 0.18;
  let reach = rW / k.A;
  const arc = (name, text, level, valign, sign, color) => {
    const size = S[level], th = size * 1.1; // line height, canvas heights
    const R = rW + th * k.A / 2; // text's middle line, canvas widths
    const est = emWidth(fillSlots(text, k.sample), font, { tracking }) * size * k.A; // drawn width at `size`, canvas widths
    const len = Math.min(est, R * 2.6); // at most ~150° of arc
    const box = { x: cx, y: cy, w: round(len), h: round(2 * R / k.A + th, 4) };
    items.push({ name, text, level, color, role: 'orbit', box, data: { case: 'upper', tracking, fit: 'width', valign, curve: round(sign * len / (2 * Math.PI * R), 4), lineHeight: 1.1 } });
    reach = Math.max(reach, R / k.A + th / 2);
  };
  arc(k.artist ? 'Artist (curved)' : 'Time (curved)', k.artist ? '{artist}' : '{time}', 1, 'top', 1, 'light');
  arc('Date (curved)', k.ev.date ? '{weekday} · {date_short}' : '{weekday} {date_short}', 2, 'bottom', -1, 'accent');
  return { items, reach };
}

// ---------- several dates ----------
/** Row for the card modes that keeps the text at the format's minimum when it can: drop the address, then the guests. */
function cardRow(k, mode, box, S) {
  const rows = [CARD_ROW, '{wd} {day}|{venue}|{time}|{guests_line}', '{wd} {day}|{venue}|{time}']; // the venue and time always stay
  const W = k.size.w * box.w, H = k.size.h, h = H * box.h;
  const fontOf = role => (role === 'big' ? k.fonts.title[0] : k.fonts.info[0]);
  const measure = (t, px, role) => emWidth(applyCase(t, 'upper'), fontOf(role), { tracking: role === 'big' ? 0 : 0.04 }) * px;
  const layout = mode === 'timeline' ? timelineLayout : mode === 'bigdates' ? bigDatesLayout : cardsLayout;
  let best = null;
  for (const row of rows) {
    const data = { row, size: S[2], minSize: k.min.small, columns: 'auto', sides: 'auto' };
    const p = layout(eventCards(k.events, data), data, W, h, H, measure).px / H;
    if (!best || p > best.p * 1.05) best = { row, p };
    if (p >= k.min.small) return { row, p };
  }
  return best;
}

/** Does a several-date layout have room for a hero? Posts need the room for the dates (a kept hero always gets a spot). */
export const multiHeroFits = (mode, n, roomy, locked = false) => mode === 'month-hero' || mode === 'sequence' || mode === 'month-list' || (roomy && n <= 5) || locked;

function multi(k, mode) {
  const S = k.scale(1), n = k.n;
  const withHero = hasHero(k) && multiHeroFits(mode, n, k.tall || k.kind === 'print', !!k.c.hero.locked);
  const top = [G('head', head(k), ze(k, 0, 0, 1, 0.07), 'center', 'top')];
  let heroBox = null, evBox, titleBox, monthBox;
  if (mode === 'month-hero') { heroBox = ze(k, 0.05, 0.08, 0.95, 0.44); titleBox = ze(k, 0, 0.45, 1, 0.58); monthBox = ze(k, 0, 0.58, 1, 0.64); evBox = ze(k, 0, 0.66, 1, 1); }
  else if (mode === 'month-grid') { titleBox = ze(k, 0, 0.07, 1, 0.17); monthBox = ze(k, 0, 0.18, 1, 0.22); evBox = ze(k, 0, 0.24, 1, 0.94); }
  else if (mode === 'sequence') { titleBox = ze(k, 0, 0.07, 1, 0.19); monthBox = ze(k, 0, 0.19, 1, 0.24); heroBox = ze(k, 0.1, 0.25, 0.9, 0.5); evBox = ze(k, 0, 0.52, 1, 1); }
  else {
    titleBox = ze(k, 0, 0.08, 1, 0.21); monthBox = ze(k, 0, 0.21, 1, 0.26);
    if (withHero) { heroBox = ze(k, 0.12, 0.27, 0.88, mode === 'month-list' ? 0.46 : 0.44); evBox = ze(k, 0, mode === 'month-list' ? 0.48 : 0.46, 1, 1); }
    else evBox = ze(k, 0, 0.29, 1, 1);
  }
  if (!withHero && mode !== 'month-hero') heroBox = null;
  const { layers, heroAt } = backdrop(k, heroBox);
  const info = k.fonts.info, shadow = k.c.background.kind !== 'solid';
  let data;
  if (mode === 'month-grid') {
    data = { mode: 'grid', cell: '{start}', font: info[0], weight: info[1], size: round(S[2], 5), case: 'upper', tracking: 0.02, color: k.pal.light, accent: k.pal.accent };
  } else if (mode === 'month-list' || mode === 'month-hero') {
    data = { mode: 'list', font: info[0], weight: info[1], size: round(S[2], 5), case: 'upper', tracking: 0.06, lineHeight: 1.8, color: k.pal.light, accent: k.pal.accent, columns: 'auto', rules: true, shadow };
  } else {
    const { row } = cardRow(k, mode === 'sequence' ? 'cards' : mode, evBox, S);
    data = { mode, row, font: info[0], weight: info[1], size: round(S[2], 5), minSize: k.min.small, case: 'upper', tracking: 0.04, color: k.pal.light, accent: k.pal.accent,
      bigFont: k.fonts.title[0], bigWeight: k.fonts.title[1], columns: 'auto', shadow };
    if (mode === 'cards' || mode === 'sequence') data.cardFill = k.r() < 0.6 ? 0.14 : 0;
    if (mode === 'timeline') data.sides = 'auto';
    if (mode === 'bigdates') { data.side = k.r() < 0.6 ? 'left' : 'right'; data.bigOutline = k.r() < 0.25; }
    if (mode === 'sequence') data.oneSize = round(S[1], 5);
  }
  const groups = [...top, G('title', [titleItem(k)], titleBox), G('month', [month()], monthBox, 'center', 'middle'),
    G('events', [{ name: mode === 'month-grid' ? 'Calendar' : 'Event list', events: true, data, role: 'events' }], evBox)];
  if (mode === 'month-grid') groups.push(G('time', [{ name: 'Time', text: '{start} – {end}', level: 3, color: 'light', data: { case: 'upper', tracking: 0.12 } }], ze(k, 0, 0.95, 1, 1)));
  return plan(k, layers, heroBox, [groups], S, { heroAt, minDuration: mode === 'sequence' ? sequenceDuration(n) : 0 });
}

/** The plan for a composition id. */
export function compose(k, id) {
  if (COMPOSE[id]) return { id, ...COMPOSE[id](k) };
  if (MULTI.includes(id)) return { id, ...multi(k, id) };
  return { id: 'poster', ...COMPOSE.poster(k) };
}
