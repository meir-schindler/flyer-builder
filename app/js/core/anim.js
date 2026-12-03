// Motion for Reels. Pure (no DOM), so node tests can import it.
import { mixColor, shiftHue } from './paint.js';
import { applyMotions, motionsMove } from './motion.js';
import { sequenceTiming, SEQ } from './events.js';
import { formatSize } from './formats.js';
// Does: loop-safe rates, layer reveals (fade, rise, zoom, typewriter, flicker, glitch, wipe), animated settings (tracks),
//       the Move and Size settings (dx, dy, scale), animated effect parameters, and the default cover time.
// Reads: a layer's `anim` = { in, delay, dur, out, amount }, `dx`, `dy` (share of the flyer), `scale` (1 = as drawn),
//        an effect step's `anim` = { key, amount, cycles } (older flyers)
//        and `tracks` on layers and effect steps: { [setting path]: track } (see trackValue) for any animated setting.
// Assumes: time t in seconds inside a loop of D seconds; whatever moves repeats exactly at t = D, so videos loop cleanly.

export const DEFAULT_DURATION = 15;
export const DEFAULT_FPS = 30;
export const DURATIONS = [6, 8, 10, 15, 20, 30, 45, 60, 90];
export const FPS_CHOICES = [30, 60];
export const REVEALS = [['none', 'None'], ['fade', 'Fade in'], ['rise', 'Rise'], ['zoom', 'Zoom'], ['typewriter', 'Typewriter'],
  ['flicker', 'Flicker'], ['glitch', 'Glitch'], ['wipe', 'Wipe']];
const TEXT_ONLY = ['typewriter'];

// ---------- animated settings ("tracks"): any number or color setting can move ----------
// number track = { mode: 'swing' | 'go' | 'ab' | 'flicker', min, max (the setting's slider range), wrap (angles: no edges, goes round),
//   amount (swing, flicker: share of the range, 0 or more; older flyers' negative values count as reverse),
//   cycles (swings, turns or flicker bursts per loop; any number, whole numbers loop cleanly), reverse (the other way: swing and
//   flicker start/jump the other way, go and hue turn backwards), from, to, start, dur (seconds), back,
//   ease (A to B: 'inout' smooth start and end (also when missing), 'out', 'in', 'steady'; see EASES) }
// color track = { kind: 'color', mode: 'hue' | 'swing' | 'ab', to, from, cycles, reverse, start, dur, back, ease }
export const TRACK_MODES = [['swing', 'Swing back and forth'], ['go', 'Keep going'], ['ab', 'Go from A to B'], ['flicker', 'Flicker at random']];
export const COLOR_MODES = [['hue', 'Shift the hue round'], ['swing', 'Swing to another color'], ['ab', 'Go from A to B']];
const easeInOut = p => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);
/** How an A-to-B track speeds up and slows down: share of the way (0 … 1) at share of its time p. */
export const EASES = { inout: easeInOut, out: p => 1 - (1 - p) ** 3, in: p => p * p * p, steady: p => p };
export const EASE_CHOICES = [['inout', 'Smooth start and end'], ['out', 'Fast start, slow end'], ['in', 'Slow start, fast end'], ['steady', 'Steady speed']];
/** How far an A-to-B track has got at time t (0 … 1, eased). */
export function abProgress(tr, t, D) {
  const dur = Math.max(0.01, tr.dur ?? 1);
  let p = clamp01((t - (tr.start ?? 0)) / dur);
  if (tr.back && D > 0) p = Math.min(p, clamp01((D - t) / dur));
  return (EASES[tr.ease] ?? easeInOut)(p);
}

/** The value of a setting at time t (seconds) in a loop of D seconds; base is its value without animation. */
export function trackValue(base, tr, t, D) {
  if (!tr?.mode) return base;
  if (tr.kind === 'color') return colorTrackValue(base, tr, t, D);
  const lo = tr.min ?? 0, hi = tr.max ?? 1, span = hi - lo || 1, ph = D > 0 ? t / D : 0;
  const cycles = Math.max(0, tr.cycles ?? 1);
  const clamp = v => (tr.wrap ? v : Math.max(lo, Math.min(hi, v)));
  if (tr.mode === 'swing' || tr.mode === 'flicker') {
    const amt = tr.amount ?? 0.25, a = Math.abs(amt) * span / 2, dir = (Math.sign(amt) || 1) * (tr.reverse ? -1 : 1);
    // keep the whole swing inside the range: at an edge (opacity 1, rotation 0 without wrap) it swings away from the edge
    const c = tr.wrap ? base : a * 2 >= span ? lo + span / 2 : Math.max(lo + a, Math.min(hi - a, base));
    if (tr.mode === 'swing') return clamp(c + dir * a * Math.sin(TAU * cycles * ph));
    // flicker: jumps to the far side (16 chances per cycle, about a third of them), otherwise rests at the slider value
    const k = Math.floor(ph * cycles * 16 + 1e-9);
    const rest = tr.wrap ? base : Math.max(lo, Math.min(hi, base));
    return hash(k, cycles, 7) < 0.35 ? clamp(rest - dir * 2 * a) : rest;
  }
  if (tr.mode === 'go') { // whole trips across the range per loop; past the end it comes round from the start (a full turn for angles)
    const v = base + (tr.reverse ? -1 : 1) * span * cycles * ph;
    return lo + (((v - lo) % span) + span) % span;
  }
  if (tr.mode === 'ab') {
    const from = tr.from ?? base, to = tr.to ?? base;
    return from + (to - from) * abProgress(tr, t, D);
  }
  return base;
}

/** A color setting at time t: hue turning round, swinging to another color, or going from A to B. */
export function colorTrackValue(base, tr, t, D) {
  if (typeof base !== 'string' || !/^#[0-9a-f]{3,6}$/i.test(base)) base = '#ffffff';
  const ph = D > 0 ? t / D : 0, cycles = Math.max(0, tr.cycles ?? 1);
  if (tr.mode === 'hue') return shiftHue(base, (tr.reverse ? -360 : 360) * cycles * ph);
  if (tr.mode === 'swing') return mixColor(base, tr.to ?? '#ffffff', (1 - Math.cos(TAU * cycles * ph)) / 2);
  if (tr.mode === 'ab') return mixColor(tr.from ?? base, tr.to ?? base, abProgress(tr, t, D));
  return base;
}
const FLASHY = /opacity|bright|exposure|flash|strobe|glow|intensity|light/i; // settings whose fast changes flash
const SEIZURE = 'Flashes more than 3 times a second: this can set off seizures in people with photosensitive epilepsy. Slower is safer.';
/** Plain-language notices for an animation's speed and count (never a block): [{ kind: 'loop' | 'fast' | 'flash', text }].
 *  `perLoop` = swings, turns or bursts per loop; `flick` = flicker (16 chances per burst, about a third of them flash);
 *  `flashes` = the setting is one whose changes flash (opacity, brightness…). */
export function speedNotices(perLoop, { D = DEFAULT_DURATION, fps = DEFAULT_FPS, flick = false, flashes = false } = {}) {
  const out = [], n = Math.abs(perLoop ?? 0);
  if (!(n > 0) || !(D > 0)) return out;
  if (Math.abs(n - Math.round(n)) > 1e-6) out.push({ kind: 'loop', text: 'Won’t loop cleanly: there’ll be a jump when the Reel restarts. Use a whole number to fix.' });
  const steps = flick ? n * 16 / D : n / D, limit = flick ? fps : fps / 2; // a swing needs 2 frames; a flicker step needs 1
  if (steps > limit) out.push({ kind: 'fast', text: `Faster than the video can show at ${fps} fps; it will look slower or random.` + (fps < 60 ? ' Choosing 60 fps (next to Length) shows twice as much.' : '') });
  const perSecond = flick ? n * 16 * 0.35 / D : n / D;
  if (flashes && perSecond > 3) out.push({ kind: 'flash', text: SEIZURE });
  return out;
}
/** Notices for an animated setting (track) on `path` (or an effect setting's key). */
export function trackNotices(tr, path, D, fps) {
  if (!tr?.mode || tr.mode === 'ab') return [];
  const flashes = tr.kind !== 'color' && FLASHY.test(path ?? '') && tr.mode !== 'go';
  return speedNotices(tr.cycles ?? 1, { D, fps, flick: tr.mode === 'flicker', flashes });
}
/** Notices for a Keeps-moving motion. */
export function motionNotices(m, def, D, fps) {
  return speedNotices(m.cycles ?? def?.cycles ?? 1, { D, fps, flick: def?.kind === 'flicker', flashes: def?.kind === 'flicker' || def?.kind === 'fade' });
}
// layer settings that are often not stored until someone changes them
const UNSET = { dx: 0, dy: 0, scale: 1, opacity: 1, rotation: 0 };
const getPath = (o, path) => path.split('.').reduce((x, k) => x?.[k], o);
/** Copy of obj with each tracked setting moved to its value at time t (nested objects and lists on the way are copied). */
export function applyTracks(obj, tracks, t, D) {
  if (!tracks) return obj;
  let out = obj;
  for (const [path, tr] of Object.entries(tracks)) {
    if (!tr?.mode) continue;
    const base = getPath(obj, path) ?? UNSET[path];
    if (typeof base !== 'number' && tr.mode !== 'ab' && tr.kind !== 'color') continue;
    if (out === obj) out = { ...obj };
    const keys = path.split('.');
    let o = out;
    for (const k of keys.slice(0, -1)) { o[k] = Array.isArray(o[k]) ? [...o[k]] : { ...(o[k] ?? {}) }; o = o[k]; }
    o[keys.at(-1)] = tr.kind === 'color' ? colorTrackValue(base, tr, t, D) : trackValue(typeof base === 'number' ? base : (tr.from ?? 0), tr, t, D);
  }
  return out;
}
export const tracksMove = tracks => !!tracks && Object.values(tracks).some(tr => tr?.mode);
const TAU = Math.PI * 2;
const clamp01 = v => Math.max(0, Math.min(1, v));
export const easeOut = p => 1 - (1 - p) ** 3;

/** A rate in cycles per second, snapped so a whole number of cycles fits in the loop (never snapped to zero). */
export function loopRate(rate, D) {
  if (!rate || !(D > 0)) return rate || 0;
  const n = Math.round(rate * D);
  return (n === 0 ? Math.sign(rate) : n) / D;
}

/** Repeatable pseudo-random number in [0,1) from a few numbers. */
export function hash(...v) {
  let h = 2166136261;
  for (const x of v) { h ^= Math.floor(x * 1000) | 0; h = Math.imul(h, 16777619); h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); }
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
const strSeed = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h % 9973); };

/** How far a layer's reveal has got (0 hidden … 1 fully shown). With `out`, it plays backwards to 0 at the loop's end. */
export function revealProgress(anim, t, D) {
  if (!anim?.in || anim.in === 'none') return 1;
  const dur = Math.max(0.01, anim.dur ?? 0.8);
  let p = clamp01((t - (anim.delay ?? 0)) / dur);
  if (anim.out && D > 0) p = Math.min(p, clamp01((D - t) / dur));
  return p;
}

/** The layer as it looks at time t: a changed copy (same id), or the layer itself when it has no animation. */
export function animateLayer(layer, t, D, fps = DEFAULT_FPS) {
  if (tracksMove(layer.tracks) || motionsMove(layer)) { // rest angle: image focus/mirror follow it
    layer = { ...applyMotions(applyTracks(layer, layer.tracks, t, D), t, D), restRotation: layer.rotation || 0 };
  }
  const a = layer.anim, isText = layer.type === 'text';
  const moved = !!layer.dx || !!layer.dy || (layer.scale != null && layer.scale !== 1);
  const reveals = !!a?.in && a.in !== 'none';
  if (!moved && !reveals) return layer;
  const l = { ...layer, data: { ...layer.data }, opacity: layer.opacity ?? 1 };
  const scale = s => { l.w *= s; l.h *= s; if (isText && l.data.size) l.data.size *= s; };
  if (moved) { l.x += l.dx || 0; l.y += l.dy || 0; if (l.scale != null && l.scale !== 1) scale(Math.max(0, l.scale)); }
  if (!reveals) return l;
  const frame = Math.floor(t * fps + 1e-6), seed = strSeed(layer.id);
  const p = revealProgress(a, t, D), e = easeOut(p);
  let kind = a.in;
  const typed = isText || layer.type === 'events' || (layer.type === 'model' && layer.data.source === 'text'); // typewriter and glitch letters work on these
  if (TEXT_ONLY.includes(kind) && !typed) kind = 'fade';
  if (kind === 'wipe' && (layer.type === 'model' || layer.type === 'background')) kind = 'fade';
  switch (kind) {
    case 'fade': l.opacity *= e; break;
    case 'rise': l.opacity *= e; l.y += (1 - e) * (a.amount ?? 0.05); break;
    case 'zoom': l.opacity *= e; scale(0.75 + 0.25 * e); break;
    case 'typewriter': l.data.reveal = p; break;
    case 'wipe': l.data.wipe = e; break;
    case 'flicker': // random on/off, more often on as it settles (changes every 2 frames)
      if (p < 1) l.opacity *= p > 0 && hash(Math.floor(frame / 2), seed) < 0.15 + 0.85 * p * p ? 1 : 0;
      break;
    case 'glitch':
      if (p <= 0) l.opacity = 0;
      else if (p < 1) {
        const k = Math.floor(frame / 2);
        l.x += (hash(k, seed, 1) - 0.5) * 0.06 * (1 - p) * (hash(k, seed, 2) < 0.6 ? 1 : 0);
        if (isText || layer.type === 'events') { l.data.scramble = 1 - p; l.data.frame = frame; } else if (hash(k, seed, 3) > 0.3 + 0.7 * p) l.opacity *= 0.3;
      }
      break;
  }
  return l;
}

const GLYPHS = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#%&*+/<>=';
/** Text lines with a typewriter cut (reveal 0–1 of the characters) and glitch scramble (share still scrambled, settling left to right). */
export function revealText(lines, reveal = 1, scramble = 0, frame = 0) {
  if (reveal >= 1 && !(scramble > 0)) return lines;
  const total = lines.reduce((n, s) => n + [...s].length, 0);
  let shown = reveal >= 1 ? total : Math.floor(reveal * total + 1e-9), i = 0;
  return lines.map(line => [...line].map(ch => {
    const k = i++;
    if (k >= shown) return '';
    if (scramble > 0 && ch.trim() && k / Math.max(1, total) >= 1 - scramble) return GLYPHS[Math.floor(hash(k, Math.floor(frame / 2)) * GLYPHS.length)];
    return ch;
  }).join(''));
}

/** Effect params with the step's animated parameter swung around its value (whole waves per loop), kept inside its range. */
export function animateParams(params, anim, defs, phase, tracks = null, t = 0, D = 0) {
  if (tracksMove(tracks)) params = applyTracks(params, tracks, t, D);
  if (!anim?.key || !anim.amount) return params;
  const def = defs.find(p => p.key === anim.key);
  if (!def || def.type === 'color') return params;
  const cycles = Math.max(1, Math.round(anim.cycles ?? 1));
  const v = params[anim.key] + anim.amount * (def.max - def.min) / 2 * Math.sin(TAU * cycles * phase);
  return { ...params, [anim.key]: Math.max(def.min, Math.min(def.max, v)) };
}

/** Does anything in this effect list change over time? (decides whether the layer's cached image can be reused) */
// Image-aware effects move by themselves when their "Cycles" is above 0 (default 1).
export const SELF_MOVING = { shimmer: 1, leds: 1, linegrow: 1, fillgrow: 1, neontrace: 1 };
export function effectsMove(list = []) {
  return list.some(s => s.enabled !== false && ((s.anim?.key && s.anim.amount) || tracksMove(s.tracks) || (s.look && (s.macros?.[2] ?? 0.5) > 0)
    || (s.effect in SELF_MOVING && (s.params?.cycles ?? SELF_MOVING[s.effect]) > 0)));
}

/** A Reel whose event list shows one date at a time (then all of them): it changes over time. */
export const hasSequence = doc => !!doc.format && formatSize(doc.format).kind === 'reel'
  && (doc.layers ?? []).some(l => l.visible && l.type === 'events' && l.data?.mode === 'sequence');

/** Does the doc move at all? */
export function docMoves(doc, isAnimated3d = () => false) {
  const reveals = a => !!a?.in && a.in !== 'none';
  return effectsMove(doc.globalEffects) || hasSequence(doc) || doc.layers.some(l => l.visible && (tracksMove(l.tracks) || motionsMove(l) || reveals(l.anim)
    || effectsMove(l.effects) || (l.type === 'model' && isAnimated3d(l.data))));
}

/** Default cover frame: just after the last reveal finishes (0 when nothing is revealed). A Reel that shows one date
 *  at a time gets its cover inside the closing summary, where every date shows. */
export function coverTime(doc) {
  const D = doc.duration ?? DEFAULT_DURATION;
  if (doc.cover != null) return Math.max(0, Math.min(D, doc.cover));
  let end = 0;
  for (const l of doc.layers) if (l.visible && l.anim?.in && l.anim.in !== 'none') end = Math.max(end, (l.anim.delay ?? 0) + (l.anim.dur ?? 0.8));
  if (hasSequence(doc)) {
    const T = sequenceTiming(doc.events?.length ?? 0, D);
    return Math.min(D, Math.max(end + 0.3, T.summaryAt + SEQ.fadeIn + 0.3));
  }
  return end ? Math.min(D * 0.9, end + 0.3) : 0;
}
