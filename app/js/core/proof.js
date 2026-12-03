// Proof step: every piece of text on the flyer, as it will print, with things worth a second look. Pure.
// Does: fills slots, then flags unknown slots, empty slots, known flyer typos, near-misses of the brand's own
//       names ("Serie" for "Series"), doubled words, past dates, two events on one day, and credit lines that
//       built-in photos or models need but the flyer doesn't show yet, QR codes that may not scan, and letters a
//       text's font doesn't have (they'd show in a stand-in font from this computer, or not at all elsewhere).
// Reads: a doc (layers, events) and optional { today: "YYYY-MM-DD", brandWords: [...], creditOf: src -> credit|null,
//        missingLetters: (family, weight, text) -> [letters] | null while unknown }.
//        Writes nothing.
// Assumes: text layers keep their text in layer.data.text; the browser's spell-checker does the rest.
import { fillSlots, applyCase, slotValues, REMOVED_SLOTS } from './slots.js';
import { eventListText } from './events.js';
import { qrWarnings } from './qr.js';

/** Common misspellings on event flyers -> the right word (lowercase). */
export const TYPOS = {
  steaming: 'streaming', streming: 'streaming', straming: 'streaming', presnets: 'presents', presnts: 'presents', preents: 'presents',
  twich: 'twitch', twtich: 'twitch',
  youtbe: 'youtube', yotube: 'youtube', tommorow: 'tomorrow', tomorow: 'tomorrow', wednsday: 'wednesday', wendesday: 'wednesday',
  thrusday: 'thursday', saturaday: 'saturday', febuary: 'february', feburary: 'february', januray: 'january', agust: 'august',
  septmber: 'september', calender: 'calendar', untill: 'until', recieve: 'receive', seperate: 'separate', ticktes: 'tickets',
  tickts: 'tickets', adress: 'address', venu: 'venue', lineupp: 'lineup', specail: 'special', guset: 'guest',
};

/** Levenshtein distance, stopping early past `max`. */
export function editDistance(a, b, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

const words = s => (s.match(/[A-Za-zÀ-ÿ']+/g) ?? []);

/** Warnings for one finished piece of text. */
export function textWarnings(text, brandWords = []) {
  const out = [], seen = new Set();
  const brand = brandWords.filter(w => w.length >= 4).map(w => w.toLowerCase());
  for (const w of words(text)) {
    const lw = w.toLowerCase();
    if (seen.has(lw)) continue;
    seen.add(lw);
    if (TYPOS[lw]) { out.push(`"${w}" — did you mean "${TYPOS[lw]}"?`); continue; }
    if (lw.length >= 4 && !brand.includes(lw)) {
      const near = brand.find(b => editDistance(lw, b, 1) === 1);
      if (near) out.push(`"${w}" — did you mean "${brandWords.find(b => b.toLowerCase() === near)}"?`);
    }
  }
  const dbl = /\b([A-Za-z]+)\s+\1\b/i.exec(text);
  if (dbl) out.push(`"${dbl[1]} ${dbl[1]}" — the word appears twice`);
  if (/ {2,}/.test(text.replace(/\n/g, ''))) out.push('Two spaces in a row');
  return out;
}

/** Every visible text layer, front first: { id, name, text, warnings }, plus flyer-wide notes. */
export function proofItems(doc, { today = '', brandWords = [], creditOf = () => null, missingLetters = () => null } = {}) {
  const ev = doc.events?.[0] ?? {};
  const values = slotValues(ev);
  const items = [];
  for (const l of [...(doc.layers ?? [])].reverse()) {
    if (!l.visible) continue;
    let raw, filled;
    if (l.type === 'text') { raw = String(l.data.text ?? ''); filled = applyCase(fillSlots(raw, ev), l.data.case); }
    else if (l.type === 'events') { raw = ''; filled = eventListText(doc.events, l.data); }
    else if (l.type === 'model' && l.data.source === 'text') { raw = String(l.data.text ?? ''); filled = fillSlots(raw, ev); }
    else if (l.type === 'qr') { // a QR code: the address it opens, and anything that could stop a phone reading it
      const link = fillSlots(String(l.data.text ?? '{link}'), ev).trim();
      items.push({ id: l.id, name: l.name, text: link ? 'QR opens: ' + link : '(empty QR code)', warnings: [...qrWarnings(l.data, link), 'Scan it with your phone before you print or post']});
      continue;
    } else continue;
    const warnings = [];
    for (const [, k] of raw.matchAll(/\{([a-z0-9_-]+)\}/g)) {
      if (REMOVED_SLOTS.includes(k) && !(k in values)) warnings.push(`{${k}} was removed from the event details, so it shows nothing: delete it or type the words`);
      else if (!(k in values)) warnings.push(`{${k}} is not a slot name, so it shows as typed`);
      else if (!values[k]) warnings.push(`{${k}} is empty — fill it in the event details`);
    }
    if (!filled.trim()) warnings.push('This text is empty');
    warnings.push(...textWarnings(filled, brandWords));
    const is3d = l.type === 'model', family = l.data.font ?? (is3d ? 'Orbitron' : null);
    const lack = family ? missingLetters(family, l.data.weight ?? 400, filled) : null;
    if (lack?.length) warnings.push(lackWarning(family, lack, is3d));
    items.push({ id: l.id, name: l.name, text: filled, warnings: [...new Set(warnings)] });
  }
  const notes = [];
  const dates = (doc.events ?? []).map(e => e.date).filter(Boolean);
  if (today && dates.some(d => d < today)) notes.push('An event date is in the past.');
  if (new Set(dates).size < dates.length) notes.push('Two events have the same date.');
  notes.push(...missingCredits(doc, items, creditOf).map(c => `Credit needed on the flyer (small text is fine): "${c}"`));
  return { items, notes, count: notes.length + items.reduce((n, i) => n + i.warnings.length, 0) };
}

/** The warning for letters a font doesn't have (at most 8 shown). */
export function lackWarning(family, lack, is3d = false) {
  const shown = lack.slice(0, 8).join(' ') + (lack.length > 8 ? ` and ${lack.length - 8} more` : '');
  return `The font "${family}" has no ${shown}. ` + (is3d ? '3D text can\'t show them: pick a font that has them.'
    : 'They show in a stand-in font from this computer, so on another computer, or in print, they may look different or be missing. Pick a font that has them.');
}

/** Credit lines of the visible images and 3D models that no text on the flyer contains yet. */
export function missingCredits(doc, items, creditOf) {
  const shown = items.map(i => i.text).join('\n').toLowerCase().replace(/\s+/g, ' ');
  const need = new Set();
  for (const l of doc.layers ?? []) {
    if (!l.visible || !l.data?.src || (l.type === 'model' && l.data.source !== 'file') || !['image', 'model'].includes(l.type)) continue;
    const c = creditOf(l.data.src);
    if (c && !shown.includes(c.toLowerCase().replace(/\s+/g, ' '))) need.add(c);
  }
  return [...need];
}
