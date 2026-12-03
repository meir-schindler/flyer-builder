// The flyer document: format, layers (bottom first), global effects, palette and the event it shows. Pure.
// Geometry is in canvas fractions and font size in fractions of canvas height, so a template fits every format.

import { upgradeDoc } from './motion.js';
import { DEFAULT_DURATION, DEFAULT_FPS } from './anim.js';
import { pruneSets } from './sets.js';
import { upgradeEvents, cleanEvent, cleanFields } from './slots.js';

export const DOC_VERSION = 1;

let counter = 0;
export const uid = () => `l${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export const DEFAULT_EVENT = {
  series: 'Your Series', date: '', start: '17:00', end: '23:00', venue: '', address: '', link: '', notes: '', guests: [], custom: {},
};

export function newDoc(formatId = 'post-4x5') {
  return { version: DOC_VERSION, format: { id: formatId, bleed: false }, background: '#000000', palette: [],
    layers: [], sets: [], globalEffects: [], events: [structuredClone(DEFAULT_EVENT)], fields: [], seed: 1, duration: DEFAULT_DURATION, fps: DEFAULT_FPS };
}

const LAYER_DEFAULTS = {
  text: { name: 'Text', w: 0.6, h: 0.1, data: { text: 'New text', font: 'Bebas Neue', weight: 400, size: 0.06, color: '#ffffff', align: 'center', fit: 'box' } },
  image: { name: 'Image', w: 0.6, h: 0.45, data: { src: '', fit: 'contain' } }, // new pictures show whole (feedback round 3)
  shape: { name: 'Shape', w: 0.3, h: 0.3, data: { shape: 'rect', fill: '#6a63e8' } },
  model: { name: '3D', w: 0.6, h: 0.5, data: { source: 'shape', shape: 'torusKnot', src: '', text: '{series}', font: 'Orbitron',
    weight: 700, depth: 0.25, bevel: 0.03, tracking: 0.05, look: 'chrome', tint: '#ffffff', roughness: 0.12, envPreset: 'neon',
    yaw: 20, pitch: 10, roll: 0, zoom: 1, exposure: 1 } },
  events: { name: 'Event list', x: 0.5, y: 0.72, w: 0.88, h: 0.36, data: { mode: 'list', row: '{wd} {day}|{venue}|{start}', cell: '{start}',
    font: 'Michroma', weight: 400, size: 0.03, case: 'upper', tracking: 0.08, lineHeight: 1.7, color: '#ffffff', accent: '#c7aee6', columns: 'auto', rules: false } }, // no dividing lines or episode by default (feedback round 2)
  qr: { name: 'QR code', x: 0.82, y: 0.84, w: 0.24, h: 0.24, data: { text: '{link}', dots: 'rounded', eyes: 'rounded', color: '#111111', color2: '#6a63e8',
    gradient: 'none', eyeColor: '', bgColor: '#ffffff', bg: true, bgRadius: 0.12, margin: 2, level: 'M', logo: '', logoSize: 0.22 } },
  background: { name: 'Background', x: 0.5, y: 0.5, w: 1, h: 1, data: { kind: 'nebula' } },
};

export function newLayer(type, props = {}) {
  const d = LAYER_DEFAULTS[type];
  return { id: uid(), type, name: d.name, visible: true, locked: false, x: 0.5, y: 0.5, w: d.w, h: d.h, rotation: 0,
    opacity: 1, blend: 'normal', effects: [], ...('x' in d ? { x: d.x, y: d.y } : {}), ...props,
    data: { ...structuredClone(d.data), ...(props.data ?? {}) } };
}

/** The events a template brings: all of them (feedback round 3) or, for older templates, the one it kept. */
export const templateEvents = tpl => (Array.isArray(tpl.events) && tpl.events.length ? tpl.events : [{ ...DEFAULT_EVENT, ...(tpl.event ?? {}) }]).map(cleanEvent);

/** Build a doc from a template file for a format; the template's shared text styles are merged into each layer.
 *  keepEvents: the events to keep (one event object or a list), or null for the template's own events.
 *  keepFields: the custom fields on screen, kept along with the events; the template's own fields are added to them.
 *  With 2+ events the template's multi-event layout (tpl.multi) is used when it has one. */
export function fromTemplate(tpl, formatId, keepEvents, keepFields = []) {
  const doc = newDoc(tpl.format ?? formatId);
  if (tpl.duration) doc.duration = tpl.duration;
  if (tpl.cover != null) doc.cover = tpl.cover;
  doc.background = tpl.background ?? '#000000';
  doc.palette = [...(tpl.palette ?? [])];
  doc.globalEffects = structuredClone(tpl.globalEffects ?? []);
  const keep = keepEvents == null ? [] : Array.isArray(keepEvents) ? keepEvents : [keepEvents];
  doc.events = keep.length ? keep.map(e => structuredClone(e)) : templateEvents(tpl);
  const own = keep.length ? cleanFields(keepFields) : [];
  doc.fields = [...own, ...cleanFields(tpl.fields).filter(f => !own.some(o => o.slot === f.slot))];
  doc.template = tpl.name;
  const layers = doc.events.length > 1 && tpl.multi ? tpl.multi : tpl.layers;
  doc.layers = layers.map(l => {
    const { style, ...data } = l.data ?? {};
    const merged = { ...structuredClone(tpl.textStyles?.[style] ?? {}), ...data };
    return newLayer(l.type, { ...structuredClone(l), data: merged });
  });
  // Place on surface: a ball riding on a 3D layer names it by its place in the list ("@2") in templates; give it the new id
  for (const l of doc.layers) {
    const f = l.surface?.follow, i = typeof f === 'string' && f.startsWith('@') ? +f.slice(1) : -1;
    if (i >= 0) l.surface.follow = doc.layers[i]?.id;
  }
  doc.sets = structuredClone(Array.isArray(tpl.sets) ? tpl.sets : []);
  return upgradeEvents(upgradeDoc(pruneSets(doc)));
}

export const TEMPLATE_KIND = 'flyer-builder-template';

/** Template file from a doc (Save as template). Reels keep their 9:16 format; other templates fit any format.
 *  It keeps every event and the custom fields (feedback round 3). A flyer with 2+ events is saved as the multi-event layout too. */
export function toTemplate(doc, name) {
  const layers = doc.layers.map(({ id, ...l }) => structuredClone(l));
  for (const l of layers) if (l.surface?.follow) { // layer ids don't survive a template: point at the 3D layer by its place
    const i = doc.layers.findIndex(x => x.id === l.surface.follow);
    if (i >= 0) l.surface.follow = '@' + i; else delete l.surface.follow;
  }
  const t = { kind: TEMPLATE_KIND, version: DOC_VERSION, name, duration: doc.duration, cover: doc.cover, background: doc.background,
    palette: [...(doc.palette ?? [])], events: doc.events.map(cleanEvent), fields: cleanFields(doc.fields), globalEffects: structuredClone(doc.globalEffects ?? []), layers };
  if (doc.sets?.length) t.sets = structuredClone(doc.sets); // named sets (layers point at them by set id)
  if (doc.format?.id === 'reel') t.format = 'reel';
  if (doc.events.length > 1) t.multi = structuredClone(layers);
  return t;
}

const LAYER_TYPES = ['text', 'image', 'shape', 'background', 'model', 'events', 'qr'];

/** Check an imported template file. Returns { ok, error, template }; unknown layer types are dropped. */
export function checkTemplate(obj) {
  if (!obj || typeof obj !== 'object' || !Array.isArray(obj.layers)) return { ok: false, error: 'This file is not a Flyer Builder template (no layers).' };
  const clean = list => list.filter(l => l && LAYER_TYPES.includes(l.type)).map(l => ({ ...l, data: l.data && typeof l.data === 'object' ? l.data : {} }));
  const t = { ...obj, name: String(obj.name || 'Imported template').slice(0, 80), layers: clean(obj.layers) };
  t.sets = Array.isArray(obj.sets) ? obj.sets.filter(x => x && typeof x.id === 'string').map(x => ({ id: x.id, name: String(x.name || 'Set').slice(0, 60), color: String(x.color || '#c9c9c9') })) : [];
  if (Array.isArray(obj.multi)) t.multi = clean(obj.multi); else delete t.multi;
  if (Array.isArray(obj.events)) t.events = obj.events.filter(e => e && typeof e === 'object').map(cleanEvent); else delete t.events;
  t.fields = cleanFields(obj.fields);
  if (!t.layers.length) return { ok: false, error: 'This template has no layers the app knows.' };
  return { ok: true, template: t };
}

/** Image and 3D files from the performer's own library that a template uses (they don't travel in the file). */
export const ownAssets = tpl => [...new Set([...(tpl.layers ?? []), ...(tpl.multi ?? [])].flatMap(l => [l.data?.src, l.data?.logo]).filter(s => s?.startsWith('mine:')))];
