// Sample-input tests for brand profiles (app/js/core/brand.js): round-2 kit upgrade, add/remove, restyle, next date.
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeBrands, activeProfile, addProfile, removeProfile, renameProfile, restyleWithProfile, addDays, nextEvent, DEFAULT_PROFILE } from '../app/js/core/brand.js';

test('brand: a round-2 brand kit becomes the first profile', () => {
  const b = normalizeBrands({ presenter: 'Artist Name', series: 'SERIES', nextEpisode: 4, titleFont: 'Orbitron', infoFont: 'Michroma',
    palette: ['#000000', '#111111', '#22aa22', '#ff0055', '#ffffff'], logoImage: 'mine:abc', logoFont: 'Tektur' });
  assert.equal(b.profiles.length, 1);
  const p = activeProfile(b);
  assert.deepEqual([p.name, p.artist, p.font1, p.font2, p.color1, p.color2, p.logoImage, p.logoFont],
    ['Artist Name', 'Artist Name', 'Orbitron', 'Michroma', '#ff0055', '#22aa22', 'mine:abc', 'Tektur']);
  assert.ok(!('series' in p) && !('nextEpisode' in p));
  assert.deepEqual(normalizeBrands(null), { profiles: [], active: '' }); // no profile until one is made
  assert.equal(activeProfile(normalizeBrands(null)), null);
  assert.equal(normalizeBrands({ profiles: [{ id: 'a', artist: 'A', color1: 'red' }], active: 'zz' }).active, 'a');
  assert.equal(normalizeBrands({ profiles: [{ id: 'a', color1: 'red' }] }).profiles[0].color1, ''); // not a #rrggbb color
});

test('brand: add, switch, rename and remove profiles (the last one can go)', () => {
  let b = addProfile(normalizeBrands(null), 'Mine');
  assert.equal(activeProfile(b).artist, ''); assert.equal(activeProfile(b).name, 'Mine');
  b = addProfile(b, 'Designer', activeProfile(b));
  assert.equal(b.profiles.length, 2); assert.equal(activeProfile(b).name, 'Designer'); assert.notEqual(b.profiles[0].id, b.profiles[1].id);
  b = removeProfile(b, b.active);
  assert.equal(b.profiles.length, 1); assert.equal(b.active, b.profiles[0].id);
  assert.equal(activeProfile(renameProfile(b, b.active, 'Artist Name')).name, 'Artist Name');
  assert.deepEqual(removeProfile(b, b.active), { profiles: [], active: '' });
});

test('brand: Use on this flyer gives the biggest text the primary font and color', () => {
  const doc = { layers: [
    { type: 'text', data: { text: 'small', size: 0.03, font: 'A', color: '#000000' } },
    { type: 'text', data: { text: 'TITLE', size: 0.12, font: 'A', color: '#000000' } },
    { type: 'events', data: { font: 'A', color: '#000000', accent: '#000000' } },
    { type: 'shape', data: { fill: '#000000' } }] };
  const n = restyleWithProfile(doc, { font1: 'Orbitron', font2: 'Michroma', color1: '#ff0055', color2: '' });
  assert.equal(n, 3);
  assert.deepEqual([doc.layers[1].data.font, doc.layers[1].data.color], ['Orbitron', '#ff0055']);
  assert.deepEqual([doc.layers[0].data.font, doc.layers[0].data.color], ['Michroma', '#000000']); // empty secondary color: left alone
  assert.equal(doc.layers[2].data.accent, '#ff0055');
  assert.equal(doc.layers[3].data.fill, '#000000');
  const gen = { layers: [{ type: 'text', role: 'title', data: { size: 0.05 } }, { type: 'text', data: { size: 0.09 } }] };
  restyleWithProfile(gen, { font1: 'Orbitron', font2: 'Michroma' });
  assert.equal(gen.layers[0].data.font, 'Orbitron'); // the generated title wins over a bigger logo
});

test('brand: dates and next date', () => {
  assert.equal(addDays('2026-11-28', 7), '2026-12-05');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('', 7), '');
  const prev = { series: 'SERIES', date: '2026-12-04', start: '21:00', venue: 'V', notes: 'x', guests: [{ name: 'A' }], custom: { price: '$5' } };
  const n = nextEvent(prev);
  assert.deepEqual([n.series, n.date, n.start, n.venue, n.notes, n.guests.length, n.custom.price], ['SERIES', '2026-12-11', '', '', '', 0, undefined]); // only the series carries over
  assert.equal(nextEvent(prev, '2026-12-25').date, '2026-12-25');
});
