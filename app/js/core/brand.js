// Brand profiles (feedback round 3). Pure (no DOM), so node tests can import it.
// Does: keeps several profiles (artist name, primary/secondary font and color, logo) with one active for all flyers,
//       turns the round-2 brand kit into a first profile, restyles a flyer's texts with a profile, makes the next (empty) event.
// Reads/writes: plain objects; the app keeps { profiles, active } in IndexedDB (brandKit/kit), separate from any one flyer.
// Assumes: dates are "YYYY-MM-DD"; an empty font or color means "let the generator choose".

export const DEFAULT_PROFILE = {
  id: 'p1', name: 'My brand', artist: 'Your Name',
  font1: '', font2: '', color1: '', color2: '', // primary / secondary
  logoImage: '', logoFont: 'Tektur', // logoImage: "mine:<sha>" of an uploaded logo; without one the logo is the artist name in logoFont
};

const PROFILE_KEYS = Object.keys(DEFAULT_PROFILE);
const isColor = c => /^#[0-9a-f]{6}$/i.test(c ?? '');

export function normalizeProfile(p = {}, i = 0) {
  const out = { ...DEFAULT_PROFILE, id: `p${i + 1}` };
  for (const k of PROFILE_KEYS) if (p[k] != null) out[k] = String(p[k]);
  for (const k of ['color1', 'color2']) if (!isColor(out[k])) out[k] = '';
  return out;
}

/** { profiles, active } from what IndexedDB held: the new shape, a round-2 brand kit (presenter, titleFont, palette…), or nothing. */
export function normalizeBrands(stored) {
  if (stored && Array.isArray(stored.profiles) && stored.profiles.length) {
    const profiles = stored.profiles.map(normalizeProfile);
    const seen = new Set();
    profiles.forEach((p, i) => { if (seen.has(p.id)) p.id = `p${i + 1}-${Date.now().toString(36)}`; seen.add(p.id); });
    return { profiles, active: profiles.some(p => p.id === stored.active) ? stored.active : profiles[0].id };
  }
  if (stored && typeof stored === 'object' && ('presenter' in stored || 'titleFont' in stored || 'logoText' in stored)) {
    const pal = Array.isArray(stored.palette) ? stored.palette : []; // round 2: [dark, main, accent, hot, light]
    const p = normalizeProfile({ name: stored.presenter && stored.presenter !== 'Your Name' ? stored.presenter : 'My brand',
      artist: stored.presenter ?? DEFAULT_PROFILE.artist, font1: stored.titleFont ?? '', font2: stored.infoFont ?? '',
      color1: pal[3] ?? '', color2: pal[2] ?? '', logoImage: stored.logoImage ?? '', logoFont: stored.logoFont ?? DEFAULT_PROFILE.logoFont });
    return { profiles: [p], active: p.id };
  }
  return { profiles: [], active: '' }; // no profile until the person makes one (round 4)
}

/** Stand-in while there is no profile: {artist} empty, the generator picks fonts and colors. */
export const NO_PROFILE = Object.freeze({ ...DEFAULT_PROFILE, id: '', name: '', artist: '' });

export const activeProfile = brands => brands.profiles.find(p => p.id === brands.active) ?? brands.profiles[0] ?? null;

/** A new profile (copying `from` when given) with a free id and the name asked for. */
export function addProfile(brands, name, from = null) {
  let n = brands.profiles.length + 1, id;
  do id = `p${n++}`; while (brands.profiles.some(p => p.id === id));
  const p = { ...(from ?? { ...DEFAULT_PROFILE, artist: '' }), id, name: String(name || 'New profile').slice(0, 60) };
  return { profiles: [...brands.profiles, p], active: id };
}

/** Without profile `id` (the last one can go too: then there is no profile). */
export function removeProfile(brands, id) {
  const profiles = brands.profiles.filter(p => p.id !== id);
  return { profiles, active: brands.active === id ? profiles[0]?.id ?? '' : brands.active };
}

/** Profile `id` renamed. */
export function renameProfile(brands, id, name) {
  return { ...brands, profiles: brands.profiles.map(p => (p.id === id ? { ...p, name: String(name || p.name).slice(0, 60) } : p)) };
}

const textSize = l => l.data?.size ?? 0;

/** "Use on this flyer": the title Generate marked (else the biggest text) gets the primary font and color, every other text (and event lists) the secondary.
 *  Empty profile values leave that part alone. Mutates the doc's layers; returns how many layers changed. */
export function restyleWithProfile(doc, profile) {
  const texts = (doc.layers ?? []).filter(l => l.type === 'text');
  const big = texts.find(l => l.role === 'title') ?? texts.reduce((a, l) => (!a || textSize(l) > textSize(a) ? l : a), null); // Generate marks its title
  let n = 0;
  for (const l of doc.layers ?? []) {
    if (l.type !== 'text' && l.type !== 'events') continue;
    const main = l === big, font = main ? profile.font1 : profile.font2, color = main ? profile.color1 : profile.color2;
    const before = JSON.stringify(l.data);
    if (font) { l.data.font = font; l.data.weight = 400; }
    if (color) l.data.color = color;
    if (l.type === 'events' && profile.color1) l.data.accent = profile.color1;
    if (JSON.stringify(l.data) !== before) n++;
  }
  return n;
}

/** "2026-11-28" plus days -> "2026-12-05". */
export function addDays(date, days) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || '');
  if (!m) return '';
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + days));
  return d.toISOString().slice(0, 10);
}

/** The next event after `prev` (+ Date): empty except the event series (shared by every date) on the date picked
 *  (or a week later). Round 4: it no longer copies the last date's details. */
export function nextEvent(prev, date = '') {
  return { series: prev.series ?? '', date: date || addDays(prev.date, 7), start: '', end: '', venue: '', address: '', link: '', notes: '', guests: [], custom: {} };
}
