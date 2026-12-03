// Named sets: a name and a color dot that tie layers together so one click selects them all. Pure.
// Does: make, rename, recolor and remove sets on a doc; list a set's layers; drop sets nobody uses.
// Reads/writes: doc.sets = [{ id, name, color }] and layer.set = a set id. Sets never change layer order or nesting.
// Assumes: a layer is in at most one set; docs and templates without sets are fine (no sets).

export const SET_COLORS = ['#ff5fa2', '#ffb13d', '#ffe156', '#5ee38a', '#4fd0ff', '#8f7bff', '#ff6b5e', '#c9c9c9'];

let n = 0;
const setId = () => `s${Date.now().toString(36)}${(n++).toString(36)}`;

/** The first color no set uses yet (cycles when all are taken). */
export function nextSetColor(doc) {
  const used = new Set((doc.sets ?? []).map(s => s.color));
  return SET_COLORS.find(c => !used.has(c)) ?? SET_COLORS[(doc.sets?.length ?? 0) % SET_COLORS.length];
}

/** Put the layers with these ids into a new set (they leave any set they were in). Returns the new set. */
export function makeSet(doc, ids, name, color = nextSetColor(doc)) {
  const set = { id: setId(), name: String(name || 'Set').trim().slice(0, 60) || 'Set', color };
  doc.sets = [...(doc.sets ?? []), set];
  for (const l of doc.layers) if (ids.includes(l.id)) l.set = set.id;
  pruneSets(doc);
  return set;
}

/** Take the set apart: its layers stay where they are, just without the set. */
export function removeSet(doc, id) {
  for (const l of doc.layers) if (l.set === id) delete l.set;
  doc.sets = (doc.sets ?? []).filter(s => s.id !== id);
}

/** Change a set's name and/or color. */
export function editSet(doc, id, { name, color } = {}) {
  const s = (doc.sets ?? []).find(x => x.id === id);
  if (!s) return;
  if (name != null && String(name).trim()) s.name = String(name).trim().slice(0, 60);
  if (color) s.color = color;
}

/** Take layers out of whatever set they're in. */
export function leaveSet(doc, ids) {
  for (const l of doc.layers) if (ids.includes(l.id)) delete l.set;
  pruneSets(doc);
}

/** Ids of the layers in a set (bottom first). */
export const setLayerIds = (doc, id) => doc.layers.filter(l => l.set === id).map(l => l.id);

/** The set a layer is in, or null. */
export const setOf = (doc, layer) => (layer?.set && (doc.sets ?? []).find(s => s.id === layer.set)) || null;

/** Drop sets with no layers and set ids that point at no set (after deleting layers, undo, loading old files). */
export function pruneSets(doc) {
  const sets = Array.isArray(doc.sets) ? doc.sets.filter(s => s && s.id) : [];
  const ids = new Set(sets.map(s => s.id));
  for (const l of doc.layers) if (l.set && !ids.has(l.set)) delete l.set;
  const used = new Set(doc.layers.map(l => l.set).filter(Boolean));
  doc.sets = sets.filter(s => used.has(s.id));
  return doc;
}
