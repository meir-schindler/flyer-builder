// Does: the word-processor rules for the performer's own templates (Save overwrites the one being worked on,
//   Save as new / Rename / Open ask "Replace it?" on a name already in use) and the file names offered at export.
// Reads: the list of own templates ({ id: "mine:…", name }) and a doc's events. Writes: nothing. Pure, so tests run it in Node.
// Assumes: own template ids start with "mine:"; names compare without regard to case or surrounding spaces.

const norm = s => String(s ?? '').trim().toLowerCase();

/** The own template with this name (case and spaces ignored), leaving out exceptId; or null. */
export const findByName = (list, name, exceptId = null) => list.find(t => t.id !== exceptId && norm(t.name) === norm(name)) ?? null;

/** What "Save" (⌘S) does: { overwrite: template } when the flyer came from one of the own templates, else { ask: true } (Save as new). */
export function saveTarget(list, currentId) {
  const t = currentId?.startsWith('mine:') ? list.find(x => x.id === currentId) : null;
  return t ? { overwrite: t } : { ask: true };
}

/** What saving under `name` does: { id, replaces } — replaces is the same-named template that would be overwritten (ask first), or null. */
export function saveAsPlan(list, name, newId) {
  const clash = findByName(list, name);
  return { id: clash?.id ?? newId, replaces: clash };
}

/** Renaming template `id` to `name`: { ok, clash } — clash is another template with that name (ask, then delete it). */
export function renamePlan(list, id, name) {
  if (!String(name ?? '').trim()) return { ok: false, clash: null };
  return { ok: true, clash: findByName(list, name, id) };
}

const EXTS = /\.(png|jpe?g|pdf|mp4|flyer|zip)$/i;

/** A file name the person typed, made safe for every computer: no slashes or other forbidden marks, our extension added. */
export function safeFileName(typed, ext, fallback = 'flyer') {
  let s = String(typed ?? '').trim().replace(EXTS, '').replace(/[\/\\:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').replace(/^[.\s-]+|[.\s-]+$/g, '').slice(0, 100);
  return (s || fallback) + '.' + ext;
}

const slug = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** The file name offered at export, without extension: series + date ("series-2026-12-05"); a month of events gets "series-2026-12".
 *  Events without a date use today (YYYY-MM-DD, given so tests are repeatable). */
export function defaultFileName(doc, today) {
  const evs = doc?.events ?? [];
  const series = slug(evs[0]?.series) || 'flyer';
  const dates = evs.map(e => e?.date).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d ?? '')).sort();
  let when = dates[0] ?? today;
  if (dates.length > 1) when = dates[0].slice(0, 7) === dates.at(-1).slice(0, 7) ? dates[0].slice(0, 7) : `${dates[0]}-to-${dates.at(-1)}`;
  return when ? `${series}-${when}` : series;
}

/** `name`, or "name (2)", "name (3)"… — the first one no own template uses yet (Open a file, keep both). */
export function uniqueName(list, name) {
  if (!findByName(list, name)) return name;
  for (let i = 2; ; i++) if (!findByName(list, `${name} (${i})`)) return `${name} (${i})`;
}
