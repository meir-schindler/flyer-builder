// Event fields and text slots: text layers hold strings like "{date}" that fill from the event form.
// Does: lists the event fields and slots, fills slots, cleans events (removed fields dropped), names custom field slots.
// Pure; formatting is uppercase-free (text layers choose their own case).

export const EVENT_FIELDS = [
  ['series', 'Event or series name'], ['date', 'Date'], ['start', 'Start time'], ['end', 'End time'],
  ['venue', 'Venue'], ['address', 'Address'], ['link', 'Link'], ['notes', 'Notes'],
]; // guests are a table (GUEST_COLUMNS), the artist name comes from the brand profile, custom fields from doc.fields

/** Columns of the guests table: [key, label]. */
export const GUEST_COLUMNS = [['name', 'Name'], ['city', 'City'], ['genre', 'Genre'], ['time', 'Time slot']];

/** Slots of feedback round 2 and older that were removed (feedback round 3): they show nothing. */
export const REMOVED_SLOTS = ['presenter', 'episode', 'label', 'number', 'platforms', 'lineup', 'lineup_line', 'tickets'];

export const SLOT_HELP = '{artist} {series} {date} {date_long} {date_short} {weekday} {wd} {month} {mon} {day} {dayth} {year} {time} {start} {end} ' +
  '{venue} {address} {guests} {guests_line} {guests_detail} {link} {link-qr} {notes}';

/** Slot name for a custom field label: "Ticket price" -> "ticket-price". Taken names (built-in or other fields) get -2, -3… */
export function slotName(label, taken = []) {
  const base = String(label ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'field';
  const used = new Set([...BUILT_IN_SLOTS, ...REMOVED_SLOTS, ...taken]);
  let name = base, n = 2;
  while (used.has(name)) name = `${base}-${n++}`;
  return name;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
  'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "17:00" -> "5 PM", "17:30" -> "5:30 PM", "" -> "". */
export function formatTime(t) {
  const m = /^(\d{1,2}):(\d{2})$/.exec((t || '').trim());
  if (!m) return (t || '').trim();
  const h = +m[1], min = m[2];
  const h12 = ((h + 11) % 12) + 1;
  return `${h12}${min === '00' ? '' : ':' + min} ${h < 12 ? 'AM' : 'PM'}`;
}

function parseDate(d) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || '');
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
}

/** 1 -> 1st, 2 -> 2nd, 11 -> 11th, 24 -> 24th. */
export function ordinal(n) {
  const t = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th');
  return `${n}${t}`;
}

const cleanGuests = list => (Array.isArray(list) ? list : []).filter(g => g && typeof g === 'object')
  .map(g => Object.fromEntries(GUEST_COLUMNS.map(([k]) => [k, String(g[k] ?? '')])));

/** All slot values for one event. ev.artist is put in by the app from the active brand profile;
 *  ev.custom holds custom field values by slot name. */
export function slotValues(ev = {}) {
  const d = parseDate(ev.date);
  const start = formatTime(ev.start), end = formatTime(ev.end);
  const guests = cleanGuests(ev.guests).filter(g => g.name.trim() || g.city.trim() || g.genre.trim() || g.time.trim());
  const names = guests.map(g => g.name.trim()).filter(Boolean);
  const v = {
    artist: ev.artist || '', series: ev.series || '',
    date: d ? `${MONTHS[d.getUTCMonth()].slice(0, 3)} ${d.getUTCDate()} ${d.getUTCFullYear()}` : '',
    date_long: d ? `${DAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}` : '',
    date_short: d ? `${MONTHS[d.getUTCMonth()].slice(0, 3)} ${d.getUTCDate()}` : '', wd: d ? DAYS[d.getUTCDay()].slice(0, 3) : '', mon: d ? MONTHS[d.getUTCMonth()].slice(0, 3) : '',
    weekday: d ? DAYS[d.getUTCDay()] : '', day: d ? String(d.getUTCDate()) : '', dayth: d ? ordinal(d.getUTCDate()) : '', month: d ? MONTHS[d.getUTCMonth()] : '', year: d ? String(d.getUTCFullYear()) : '',
    time: [start, end].filter(Boolean).join(' / '), start, end,
    venue: ev.venue || '', address: ev.address || '',
    guests: names.join('\n'), guests_line: names.join(', '),
    guests_detail: guests.map(g => [g.name, g.city, g.genre, formatTime(g.time)].map(x => x.trim()).filter(Boolean).join(' · ')).join('\n'),
    link: ev.link || '', 'link-qr': ev.link || '', notes: ev.notes || '',
  };
  for (const [k, val] of Object.entries(ev.custom ?? {})) if (!(k in v) && /^[a-z0-9-]+$/.test(k)) v[k] = String(val ?? '');
  return v;
}

/** Slot names the app itself fills (custom fields can't use them). */
export const BUILT_IN_SLOTS = Object.keys(slotValues({}));

/** An event as saved from feedback round 3 on: only the fields above, guests as a table, custom values by slot name.
 *  Older events lose their removed fields (presenter, episode, platforms, lineup, tickets): "left blank". */
export function cleanEvent(ev = {}) {
  const out = {};
  for (const [k] of EVENT_FIELDS) out[k] = ev[k] == null ? '' : String(ev[k]);
  out.guests = cleanGuests(ev.guests);
  out.custom = {};
  for (const [k, val] of Object.entries(ev.custom ?? {})) if (/^[a-z0-9-]+$/.test(k)) out.custom[k] = String(val ?? '');
  return out;
}

/** Custom field definitions of a flyer or template: [{ slot, label }], cleaned. */
export const cleanFields = list => (Array.isArray(list) ? list : [])
  .filter(f => f && /^[a-z0-9-]+$/.test(f.slot ?? '') && !BUILT_IN_SLOTS.includes(f.slot))
  .map(f => ({ slot: f.slot, label: String(f.label || f.slot).slice(0, 60) }))
  .filter((f, i, all) => all.findIndex(g => g.slot === f.slot) === i);

/** The doc's events and custom fields brought up to date (run on every doc the app opens). Mutates and returns doc. */
export function upgradeEvents(doc) {
  doc.events = (Array.isArray(doc.events) && doc.events.length ? doc.events : [{}]).map(cleanEvent);
  doc.fields = cleanFields(doc.fields);
  return doc;
}

/** Events with the artist name put in (the active brand profile's, shared by every flyer). */
export const withArtist = (events, artist) => (events ?? []).map(e => ({ ...e, artist: artist ?? '' }));

/** {name} in a text. */
export const SLOT_RE = /\{([a-z0-9_-]+)\}/g;

/** Replace {slot} names; removed ones show nothing, unknown names stay as typed so typos are visible. */
export function fillSlots(text, ev) {
  const v = slotValues(ev);
  return String(text ?? '').replace(SLOT_RE, (all, k) => (k in v ? v[k] : REMOVED_SLOTS.includes(k) ? '' : all));
}

/** Text case transform used by text layers. */
export function applyCase(s, mode) {
  if (mode === 'upper') return s.toUpperCase();
  if (mode === 'lower') return s.toLowerCase();
  return s;
}
