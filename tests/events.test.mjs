// Multi-date layouts with known answers (app/js/core/events.js): event cards, timeline, big day numbers, and the
// Reel sequence (one date at a time, then all). A fake measure makes widths easy to work out by hand: 0.6 em per letter.
import test from 'node:test';
import assert from 'node:assert/strict';
import { eventCards, splitLine, cardsLayout, timelineLayout, bigDatesLayout, sequenceAt, sequenceDuration, sequenceTiming,
  eventListText, CARD_ROW } from '../app/js/core/events.js';
import { DURATIONS, coverTime, docMoves } from '../app/js/core/anim.js';

const measure = (t, px) => t.length * px * 0.6;
const near = (a, b, eps = 0.01) => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`);
const ev = { series: 'Series', date: '2026-12-04', start: '17:00', end: '23:00', venue: 'Club Nova', address: '12 Main St, Brooklyn',
  guests: [{ name: 'DJ A' }, { name: 'DJ B' }] };
const dates = ['2026-12-04', '2026-12-11', '2026-12-18', '2026-12-25', '2027-01-01', '2027-01-08', '2027-01-15'];
const many = k => dates.slice(0, k).map(date => ({ ...ev, date }));

test('event cards: header from the date, one line per row part, date-only and empty parts left out', () => {
  const [c] = eventCards([ev], { row: CARD_ROW });
  assert.equal(c.small, 'Fri · Dec'); assert.equal(c.big, '4');
  assert.deepEqual(c.lines, ['Club Nova', '5 PM / 11 PM', '12 Main St, Brooklyn', 'DJ A, DJ B']);
  assert.deepEqual(eventCards([ev], { row: '{wd} {day}|{series}|{start}|{notes}' })[0].lines, ['Series', '5 PM']);
  const undated = eventCards([{ ...ev, date: '' }], { row: CARD_ROW })[0];
  assert.equal(undated.small, ''); assert.equal(undated.big, '');
  assert.deepEqual(eventCards(many(3).reverse(), {}).map(x => x.big), ['4', '11', '18']); // sorted by date
  const unit = t => t.length * 0.6;
  assert.deepEqual(splitLine('12 Main St, Brooklyn', unit), ['12 Main St,', 'Brooklyn']); // a comma beats a middle space
  assert.deepEqual(splitLine('5 PM / 11 PM', unit), ['5 PM /', '11 PM']);
  assert.equal(splitLine('Brooklyn', unit), null);
});

test('cards: columns and size for 1, 3 and 7 dates in a 900 × 600 box', () => {
  const data = { row: CARD_ROW, size: 0.05 };
  // 1 date: one card, limited by the height: 600 / (0.6 padding + 3.905 header + 4 × 1.35 lines) = 60.58
  const one = cardsLayout(eventCards([ev], data), data, 900, 600, 1350, measure);
  assert.equal(one.cols, 1); near(one.px, 600 / 9.905);
  assert.deepEqual(one.cards[0].items.map(i => i.role), ['small', 'big', 'line', 'line', 'line', 'line']);
  near(one.cards[0].items[0].px, 0.85 * 600 / 9.905); assert.equal(one.cards[0].items[0].x, 450);
  // 3 dates: three cards side by side, the address and the times wrapped: 286 / (0.6 + 6.6) = 39.72
  const three = cardsLayout(eventCards(many(3), data), data, 900, 600, 1350, measure);
  assert.equal(three.cols, 3); near(three.px, 286 / 7.2);
  assert.deepEqual(three.cards[0].items.filter(i => i.role === 'line').map(i => i.text), ['Club Nova', '5 PM /', '11 PM', '12 Main St,', 'Brooklyn', 'DJ A, DJ B']);
  // 7 dates: 3 columns (18.78 px); under a 0.03 minimum (40.5 px) a 4th column gives bigger text (25.72 px)
  const seven = cardsLayout(eventCards(many(7), data), data, 900, 600, 1350, measure);
  assert.equal(seven.cols, 3); near(seven.px, 558 / 29.715);
  const sevenMin = cardsLayout(eventCards(many(7), data), { ...data, minSize: 0.03 }, 900, 600, 1350, measure);
  assert.equal(sevenMin.cols, 4); assert.equal(sevenMin.rows, 2); near(sevenMin.px, 579 / 22.51);
  // the last row is centered: 3 cards under 4
  const last = sevenMin.cards.slice(4), w = sevenMin.cards[0].w;
  near(last[0].x, (900 - (3 * w + 2 * 21)) / 2);
  assert.equal(cardsLayout(eventCards(many(7), data), { ...data, columns: 2 }, 900, 600, 1350, measure).cols, 2);
});

test('timeline: one side for 3 dates, alternating sides for 7; sides can be fixed', () => {
  const data = { row: CARD_ROW, size: 0.05 };
  const three = timelineLayout(eventCards(many(3), data), data, 900, 600, 1350, measure);
  assert.equal(three.mode, 'one'); near(three.px, 600 / 17.6);
  assert.equal(three.markers.length, 3);
  assert.ok(three.items.filter(i => i.role === 'big').every(i => i.align === 'right' && i.x < three.line.x));
  assert.ok(three.items.filter(i => i.role === 'line').every(i => i.align === 'left' && i.x > three.line.x));
  const seven = timelineLayout(eventCards(many(7), data), data, 900, 600, 1350, measure);
  assert.equal(seven.mode, 'alt'); near(seven.px, 600 / (8.905 * 4.3));
  near(seven.line.x, 450);
  const bigs = seven.items.filter(i => i.role === 'big');
  assert.deepEqual(bigs.map(i => i.align), ['right', 'left', 'right', 'left', 'right', 'left', 'right']);
  assert.equal(timelineLayout(eventCards(many(7), data), { ...data, sides: 'one' }, 900, 600, 1350, measure).mode, 'one');
  assert.equal(timelineLayout(eventCards(many(3), data), { ...data, sides: 'alt' }, 900, 600, 1350, measure).mode, 'alt');
});

test('big day numbers: 4 × the detail size when there is room, giving way to 2.75 × in a narrow box; side and columns', () => {
  const data = { row: CARD_ROW, size: 0.05 };
  const wide = bigDatesLayout(eventCards(many(3), data), data, 900, 600, 1350, measure);
  assert.equal(wide.ratio, 4); near(wide.px, 600 / 20.215); near(wide.bigPx, 4 * 600 / 20.215);
  const nums = wide.items.filter(i => i.role === 'big');
  assert.deepEqual(nums.map(i => i.text), ['4', '11', '18']);
  assert.ok(nums.every(i => i.align === 'right' && i.x === nums[0].x), 'numbers line up on their right edge');
  const narrow = bigDatesLayout(eventCards(many(3), data), data, 400, 900, 1350, measure);
  assert.equal(narrow.ratio, 2.75); near(narrow.px, 400 / 11.05);
  const right = bigDatesLayout(eventCards(many(3), data), { ...data, side: 'right' }, 900, 600, 1350, measure);
  assert.ok(right.items.filter(i => i.role === 'big').every(i => i.align === 'left'));
  assert.ok(right.items.filter(i => i.role === 'line').every(i => i.align === 'right'));
  assert.equal(bigDatesLayout(eventCards(many(7), data), data, 900, 600, 1350, measure).cols, 1);
  const two = bigDatesLayout(eventCards(many(7), data), { ...data, minSize: 0.03 }, 900, 600, 1350, measure);
  assert.equal(two.cols, 2); near(two.px, 600 / 27.07);
});

test('sequence: title first, ~2.75 s per date with a quick slide, then all dates to the end', () => {
  assert.equal(sequenceDuration(3), 15); assert.equal(sequenceDuration(7), 30); assert.equal(sequenceDuration(1), 8);
  assert.ok(DURATIONS.includes(sequenceDuration(12)));
  const T = sequenceTiming(3, 15);
  near(T.start, 0.6); near(T.per, 2.75); near(T.slide, 0.35); near(T.summaryAt, 8.85);
  assert.deepEqual(sequenceAt(3, 0.3, 15), { phase: 'none', index: -1, alpha: 0, shift: 0 });
  assert.deepEqual(sequenceAt(3, 2, 15), { phase: 'one', index: 0, alpha: 1, shift: 0 });
  assert.deepEqual(sequenceAt(3, 0.6 + 2.75 - 0.0875, 15), { phase: 'one', index: 0, alpha: 0.5, shift: -0.125 }); // leaving
  assert.deepEqual(sequenceAt(3, 0.6 + 2.75 + 0.0875, 15), { phase: 'one', index: 1, alpha: 0.5, shift: 0.125 }); // arriving
  assert.deepEqual(sequenceAt(3, 9.1, 15), { phase: 'all', index: -1, alpha: 0.5, shift: 0 });
  assert.deepEqual(sequenceAt(3, 14, 15), { phase: 'all', index: -1, alpha: 1, shift: 0 });
  const short = sequenceTiming(7, 15); // too short for 2.75 s each: the dates go faster, the summary keeps 3 s
  near(short.summaryAt, 12); near(15 - short.summaryAt, 3);
});

test('proof text lists every date in the new modes, even when the row has no date part', () => {
  for (const mode of ['cards', 'timeline', 'bigdates', 'sequence']) {
    assert.equal(eventListText(many(3), { mode, row: '{wd} {day}|{venue}|{start}' }), 'Fri Dec 4 · Club Nova · 5 PM\nFri Dec 11 · Club Nova · 5 PM\nFri Dec 18 · Club Nova · 5 PM');
    assert.equal(eventListText(many(2), { mode, row: '{venue}' }).split('\n').length, 2);
  }
  assert.equal(eventListText(many(1), { mode: 'list', row: '{wd} {day}|{venue}' }), 'Fri 4 · Club Nova');
});

test('a sequence Reel moves, and its cover falls in the closing summary (posts: just after the reveals)', () => {
  const seqLayer = { type: 'events', visible: true, data: { mode: 'sequence' } };
  const doc = { format: { id: 'reel' }, duration: 15, events: many(3), layers: [seqLayer, { type: 'text', visible: true, anim: { in: 'rise', delay: 0.2, dur: 0.9 }, data: {} }] };
  const t = coverTime(doc);
  near(t, 8.85 + 0.5 + 0.3);
  assert.deepEqual(sequenceAt(3, t, 15), { phase: 'all', index: -1, alpha: 1, shift: 0 });
  assert.ok(docMoves({ ...doc, layers: [seqLayer] }));
  assert.ok(!docMoves({ ...doc, format: { id: 'post-4x5' }, layers: [seqLayer] }));
  near(coverTime({ ...doc, format: { id: 'post-4x5' } }), 1.4);
});
