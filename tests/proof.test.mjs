// Sample-input tests for the proof step (app/js/core/proof.js) and month layouts (app/js/core/events.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { proofItems, textWarnings, editDistance } from '../app/js/core/proof.js';
import { eventRows, listLayout, calendarCells, eventListText } from '../app/js/core/events.js';

const ev = { series: 'Series', artist: 'Artist Name', date: '2026-08-28', start: '17:00', end: '23:00', venue: '', custom: { platform: 'Twitch' } };
const T = (text, extra = {}) => ({ id: text, name: text, type: 'text', visible: true, data: { text, ...extra } });

test('proof: example 1 typo "Steaming on Twitch" is caught', () => {
  const r = proofItems({ events: [ev], layers: [T('Steaming on\n{platform}', { case: 'upper' })] });
  assert.equal(r.items[0].text, 'STEAMING ON\nTWITCH');
  assert.match(r.items[0].warnings[0], /streaming/);
  assert.equal(r.count, 1);
});

test('proof: unknown and empty slots, brand near-misses, doubled words', () => {
  const r = proofItems({ events: [ev], layers: [T('{venu}'), T('At {venue}'), T('Artst Name presents Serie'), T('the the end')] }, { brandWords: ['Artist', 'Name', 'Series'] });
  const w = Object.fromEntries(r.items.map(i => [i.name, i.warnings.join(' | ')]));
  assert.match(w['{venu}'], /not a slot name/);
  assert.match(w['At {venue}'], /\{venue\} is empty/);
  assert.match(w['Artst Name presents Serie'], /Artist/); assert.match(w['Artst Name presents Serie'], /Series/);
  assert.match(w['the the end'], /twice/);
  assert.deepEqual(textWarnings('Artist Name presents SERIES', ['Artist', 'Name', 'Series']), []);
  assert.equal(editDistance('serie', 'series'), 1);
});

test('proof: hidden layers skipped; past and duplicate dates noted', () => {
  const r = proofItems({ events: [ev, { ...ev }], layers: [{ ...T('x'), visible: false }] }, { today: '2026-11-28' });
  assert.equal(r.items.length, 0);
  assert.deepEqual(r.notes, ['An event date is in the past.', 'Two events have the same date.']);
});

test('proof: a built-in photo needs its credit until a text layer shows it', () => {
  const photo = { type: 'image', visible: true, data: { src: 'lib:images/a.jpg' } };
  const creditOf = s => (s === 'lib:images/a.jpg' ? 'NASA, ESA, CSA, and STScI' : null);
  const without = proofItems({ events: [ev], layers: [photo] }, { creditOf });
  assert.deepEqual(without.notes, ['Credit needed on the flyer (small text is fine): "NASA, ESA, CSA, and STScI"']);
  const withIt = proofItems({ events: [ev], layers: [photo, T('Image: NASA, ESA, CSA,  and STScI')] }, { creditOf });
  assert.deepEqual(withIt.notes, []);
});

const month = [
  { ...ev, date: '2026-12-18', episodeNumber: 5, venue: '' },
  { ...ev, date: '2026-12-04', episodeNumber: 3, venue: '' },
  { ...ev, date: '2026-12-11', episodeNumber: 4, venue: '' },
];

test('events: rows sorted by date, empty venue column dropped', () => {
  assert.deepEqual(eventRows(month), [['Fri 4', '5 PM'], ['Fri 11', '5 PM'], ['Fri 18', '5 PM']]);
  assert.equal(eventListText(month, { row: '{wd} {day}|{series}|{venue}|{start}' }).split('\n')[0], 'Fri 4 · Series · 5 PM');
  const r = proofItems({ events: [ev], layers: [T('{presenter} live')] });
  assert.match(r.items[0].warnings.join(' '), /\{presenter\} was removed/);
});

test('events: list fits the box; two columns past 8 events', () => {
  const measure = (t, px) => t.length * px * 0.6;
  const L = listLayout(month, { size: 0.04 }, 900, 300, 1350, measure);
  assert.equal(L.cols, 1); assert.equal(L.rows.length, 3);
  assert.ok(L.px <= 0.04 * 1350 && L.px * 1.7 * 3 <= 300 + 1e-9);
  const right = L.rows[0].cells.at(-1);
  assert.equal(right.align, 'right'); assert.equal(right.x, 900);
  assert.ok(L.rows[1].y > L.rows[0].y);
  const many = Array.from({ length: 10 }, (_, i) => ({ ...ev, date: `2026-12-${String(i + 1).padStart(2, '0')}` }));
  assert.equal(listLayout(many, {}, 900, 600, 1350, measure).cols, 2);
  assert.equal(listLayout(many, { columns: 1 }, 900, 600, 1350, measure).cols, 1);
});

test('events: December 2026 calendar starts on Tuesday, 5 weeks', () => {
  const c = calendarCells(month);
  assert.equal(c.month, 11); assert.equal(c.weeks, 5);
  assert.deepEqual([c.cells[0].col, c.cells[0].row], [2, 0]);
  const d4 = c.cells.find(x => x.day === 4);
  assert.equal(d4.events.length, 1); assert.equal(d4.col, 5);
  assert.equal(calendarCells([{ date: '' }]), null);
  assert.equal(calendarCells(month, true).cells[0].col, 1);
});

test('proof: letters the font lacks are flagged (Mende Kikakui pasted into a Latin font)', () => {
  const latin = (family, weight, text) => [...new Set([...text].filter(c => c.codePointAt(0) > 0x24f && !/\s/.test(c)))];
  const mende = '\u{1E800}\u{1E801}\u{1E802}';
  const r = proofItems({ events: [ev], layers: [T('Hello ' + mende, { font: 'Bebas Neue' }), T('Plain', { font: 'Bebas Neue' }),
    { id: 'm', name: '3D', type: 'model', visible: true, data: { source: 'text', text: 'Ω!' } }] },
  { missingLetters: (f, w, t) => (f === 'Orbitron' ? [...t].filter(c => c === 'Ω') : latin(f, w, t)) });
  const [c, b, a] = r.items; // front layer first
  assert.equal(a.warnings.length, 1);
  assert.match(a.warnings[0], /^The font "Bebas Neue" has no \u{1E800} \u{1E801} \u{1E802}\. They show in a stand-in font/u);
  assert.deepEqual(b.warnings, []);
  assert.match(c.warnings[0], /"Orbitron" has no Ω\. 3D text can't show them/);
  // unknown yet (font still loading) or no font: no warning
  assert.deepEqual(proofItems({ events: [ev], layers: [T('x' + mende, { font: 'A' })] }).items[0].warnings, []);
});
