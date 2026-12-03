// Does: packs and unpacks Flyer Builder zip files: a project (.flyer: doc.json + the own files it uses), a template
//   (.flyer with a template inside, so its own pictures travel with it) and a library backup (.zip: everything in "Mine").
// Reads: a doc/template/backup object and the performer's own assets as { sha, kind, name, type, family, bytes }.
// Writes: nothing; returns zip bytes (Uint8Array) or the unpacked object. Pure, so tests run it in Node.
// Assumes: assets are keyed by SHA-256 hex (state/library.js); fflate 0.8 is vendored at app/vendor/fflate.

import { zipSync, unzipSync, strToU8, strFromU8 } from '../../vendor/fflate/fflate.mjs';

export const PROJECT_KIND = 'flyer-builder-project';
export const BACKUP_KIND = 'flyer-builder-backup';
export const PACK_VERSION = 1;
const MAIN = 'doc.json';
const KINDS = ['image', 'font', 'model'];
const SHA = /^[0-9a-f]{64}$/;

/** Own-library references in a doc or template: image/3D files by SHA ("mine:<sha>") and font families by name. */
export function ownRefs(obj) {
  const layers = [...(obj?.layers ?? []), ...(obj?.multi ?? [])];
  const shas = new Set(), fonts = new Set();
  for (const l of layers) {
    const d = l?.data ?? {};
    for (const ref of [d.src, d.logo]) if (typeof ref === 'string' && ref.startsWith('mine:')) shas.add(ref.slice(5)); // logo: a QR code's middle picture
    if (typeof d.font === 'string') fonts.add(d.font);
  }
  for (const s of Object.values(obj?.textStyles ?? {})) if (typeof s?.font === 'string') fonts.add(s.font);
  return { shas, fonts };
}

/** The own-library items a doc or template needs (from the list of all own items). */
export function assetsFor(obj, mine) {
  const { shas, fonts } = ownRefs(obj);
  return mine.filter(a => shas.has(a.sha) || (a.kind === 'font' && fonts.has(a.family)));
}

const meta = ({ sha, kind, name, type, family, added }) => ({ sha, kind, name, type: type ?? '', ...(family ? { family } : {}), ...(added ? { added } : {}) });

/** Zip a manifest (any object with a `kind`) plus asset bytes. Images are stored as they are (already compressed). */
export function pack(manifest, assets = []) {
  const files = { [MAIN]: strToU8(JSON.stringify({ ...manifest, version: PACK_VERSION, assets: assets.map(meta) })) };
  for (const a of assets) files['assets/' + a.sha] = [a.bytes, { level: a.kind === 'image' ? 0 : 6 }];
  return zipSync(files, { level: 6 });
}

/** Unzip bytes made by pack(). Returns { manifest, assets: [{ ...meta, bytes }], missing: [names] }; throws a plain-language Error. */
export function unpack(bytes) {
  if (!(bytes?.[0] === 0x50 && bytes?.[1] === 0x4b)) throw new Error('This is not a Flyer Builder file (it is not a zip).');
  let files;
  try { files = unzipSync(bytes); } catch { throw new Error('This file is damaged (the zip could not be opened).'); }
  if (!files[MAIN]) throw new Error('This zip was not made by Flyer Builder (no doc.json inside).');
  let manifest;
  try { manifest = JSON.parse(strFromU8(files[MAIN])); } catch { throw new Error('This file is damaged (doc.json could not be read).'); }
  const assets = [], missing = [];
  for (const m of Array.isArray(manifest.assets) ? manifest.assets : []) {
    if (!m || !SHA.test(m.sha) || !KINDS.includes(m.kind)) continue;
    const b = files['assets/' + m.sha];
    if (b) assets.push({ ...meta(m), name: String(m.name || m.sha).slice(0, 200), bytes: b }); else missing.push(m.name || m.sha);
  }
  delete manifest.assets;
  return { manifest, assets, missing };
}

/** Which incoming assets are new (by SHA). */
export function newAssets(existingShas, incoming) {
  const have = new Set(existingShas);
  return incoming.filter(a => !have.has(a.sha) && (have.add(a.sha), true));
}

/** Merge backed-up templates into the current ones: new ids are added; for the same id the newer save wins. */
export function mergeTemplates(current, incoming) {
  const byId = new Map(current.map(t => [t.id, t]));
  const added = [], replaced = [];
  for (const t of incoming) {
    if (!t?.id || !Array.isArray(t.layers)) continue;
    const old = byId.get(t.id);
    if (!old) { added.push(t); byId.set(t.id, t); }
    else if ((t.saved ?? '') > (old.saved ?? '')) { replaced.push(t); byId.set(t.id, t); }
  }
  return { added, replaced, all: [...byId.values()] };
}

/** File-name-safe slug ("Series Episode 3" -> "series-episode-3"). */
export const slug = (s, fallback = 'flyer') => (String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || fallback);
