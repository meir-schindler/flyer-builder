// The flyer shown on the very first start (nothing saved yet): the built-in Deep Space Console Reel;
// a generated 4:5 post from the Generate logic if that template is missing.
// Pure: same input -> same flyer. Reads: generator.js, doc.js, brand.js. Writes: nothing. Assumes catalog = { palettes, fonts: [family] }.
import { generate } from './generator.js';
import { DEFAULT_EVENT, fromTemplate } from './doc.js';
import { NO_PROFILE } from './brand.js';

export const FIRST_START_SEED = 3;
export const FIRST_START_TEMPLATE = 'tpl-deep-space-reel';

/** The first-start flyer from a built-in template, with the template's own event details (as "Use the template's" gives). */
export function firstStartFromTemplate(tpl, id = FIRST_START_TEMPLATE) {
  const doc = fromTemplate(tpl, tpl.format ?? 'post-4x5', null);
  doc.templateId = id;
  return doc;
}

export function firstStartDoc(catalog, seed = FIRST_START_SEED) {
  return generate({
    format: { id: 'post-4x5', bleed: false }, events: [structuredClone(DEFAULT_EVENT)], brand: NO_PROFILE, catalog,
    knobs: { wild: 0.5, gritty: 0.3, hero: 'generated' }, locks: {}, prev: null, mineImages: [], slow: false,
    composition: 'poster', // the starting event has only a title and a time: the big-type poster balances them best
  }, seed);
}
