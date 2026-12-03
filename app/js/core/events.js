// Multi-event layouts: a month list (rows of date · event · venue · time), a calendar grid, event cards, a timeline,
// huge day numbers down one side, and one date at a time in Reels (then all of them as cards). Pure.
// Does: sorts events, fills each row's cells from a row pattern, drops columns that are empty for every event,
//       picks columns and a font size that fit the box, places events on a month calendar, and times the Reel sequence.
// Reads: events (the event form's objects), the layer's data { mode, row, columns, size, minSize, gap, … },
//        a measure(text, px, role) function (role 'small' | 'big' | 'line'; widths grow in step with px).
// Assumes: dates are "YYYY-MM-DD"; events without a date sort last and are left off the calendar.
import { fillSlots } from './slots.js';

export const DEFAULT_ROW = '{wd} {day}|{venue}|{start}'; // fallback for layers saved without a row
export const LIST_TWO_COLUMNS_AFTER = 8;

export const sortEvents = events => [...events].sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));

/** Cell texts for each event (sorted), with all-empty columns removed. */
export function eventRows(events, row = DEFAULT_ROW) {
  const pattern = String(row || DEFAULT_ROW).split('|');
  const rows = sortEvents(events).map(ev => pattern.map(p => fillSlots(p, ev).trim()));
  const keep = pattern.map((_, i) => rows.some(r => r[i]));
  return rows.map(r => r.filter((_, i) => keep[i]));
}

/** Plain text of the list (for the proof step). Card modes: one line per date, starting with the date, so every
 *  date is listed even when the row pattern has no date part. */
export function eventListText(events, data = {}) {
  if (CARD_MODES.includes(data.mode)) {
    const cards = eventCards(events, data);
    return sortEvents(events).map((ev, i) => [fillSlots('{wd} {mon} {day}', ev).trim(), ...cards[i].lines].filter(Boolean).join(' · ')).join('\n');
  }
  return eventRows(events, data.row).map(r => r.filter(Boolean).join(' · ')).join('\n');
}

/** Layout of a list in a w×h box: { px, cols, rows:[{ x, y, cells:[{ text, x, align }] }] } in box pixels (top left 0,0).
 *  measure(text, px) gives the drawn width. Size starts at data.size*H (H = canvas height) and only shrinks to fit. */
export function listLayout(events, data, w, h, H, measure) {
  const rows = eventRows(events, data.row);
  const n = rows.length;
  if (!n) return { px: 0, cols: 1, rows: [] };
  const cols = data.columns === 2 || (data.columns !== 1 && n > LIST_TWO_COLUMNS_AFTER) ? 2 : 1;
  const perCol = Math.ceil(n / cols), lh = data.lineHeight ?? 1.7, gapCol = 0.06 * w;
  const colW = (w - gapCol * (cols - 1)) / cols;
  const ncell = Math.max(...rows.map(r => r.length));
  const widths = px => { // widest text per cell index at size px
    const ws = Array(ncell).fill(0);
    for (const r of rows) r.forEach((t, i) => { ws[i] = Math.max(ws[i], measure(t, px)); });
    return ws;
  };
  const gapFrac = data.gap ?? 1.2; // space between cells, in font sizes
  let px = Math.max(1, (data.size ?? 0.035) * H);
  const need = p => widths(p).reduce((a, b) => a + b, 0) + gapFrac * p * (ncell - 1);
  px = Math.min(px, h / (perCol * lh)); // fit the height
  const at100 = need(100) / 100; // width scales with size
  if (at100 * px > colW) px = colW / at100;
  px = Math.max(1, px);
  const ws = widths(px), spare = Math.max(0, colW - need(px));
  const out = [];
  rows.forEach((r, k) => {
    const c = Math.floor(k / perCol), i = k % perCol;
    const x0 = c * (colW + gapCol), y = (i + 0.5) * px * lh + (h - perCol * px * lh) / 2;
    let x = x0;
    const cells = r.map((text, j) => {
      const last = j === ncell - 1 && ncell > 1;
      const cell = { text, x: last ? x0 + colW : x, align: last ? 'right' : 'left' };
      x += ws[j] + gapFrac * px + (j === 0 ? spare : 0); // the spare room goes after the date, so names line up
      return cell;
    });
    out.push({ x: x0, y, cells });
  });
  return { px, cols, rows: out };
}

/** Month calendar for the first dated event's month: { year, month (0–11), weeks, cells:[{ day, col, row, events }] }.
 *  Weeks start on Sunday (US). */
export function calendarCells(events, startOnMonday = false) {
  const dated = sortEvents(events).filter(e => /^\d{4}-\d{2}-\d{2}$/.test(e.date || ''));
  if (!dated.length) return null;
  const [y, m] = dated[0].date.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const offset = startOnMonday ? (first + 6) % 7 : first;
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = [];
  for (let d = 1; d <= days; d++) {
    const k = offset + d - 1;
    const key = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    cells.push({ day: d, col: k % 7, row: Math.floor(k / 7), events: dated.filter(e => e.date === key) });
  }
  return { year: y, month: m - 1, weeks: Math.ceil((offset + days) / 7), cells };
}

export const WEEKDAYS_SUN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// ---------- event cards, timeline, big day numbers, one date at a time (2026-12-01) ----------
/** Event-list modes that show each date as a block: a header (weekday · month, big day number) and the date's lines. */
export const CARD_MODES = ['cards', 'timeline', 'bigdates', 'sequence'];
/** Row pattern the generator gives these modes: every part after the date becomes a line of its own. */
export const CARD_ROW = '{wd} {day}|{venue}|{time}|{address}|{guests_line}';
/** Sizes in units of the detail-line size p: small header, big day number, line heights. */
export const CARD = { small: 0.85, big: 2.8, line: 1.35, smallLine: 1.3, bigLine: 1.0 };
const DATE_SLOT = /\{(wd|day|dayth|mon|month|weekday|date|date_short|date_long|year)\}/g;
const tidy = s => s.replace(/^[\s·,|–-]+|[\s·,|–-]+$/g, '').replace(/\s{2,}/g, ' ');
const dateOnly = part => part.replace(DATE_SLOT, '') !== part && !part.replace(DATE_SLOT, '').replace(/[\s·,.|/–-]/g, '');

/** Per date (sorted): { small: weekday · month, big: day number, lines: the row pattern's other parts, filled }.
 *  Parts made only of date slots are left out (the header shows the date), and so are empty ones. */
export function eventCards(events, data = {}) {
  const parts = String(data.row || CARD_ROW).split('|').filter(p => !dateOnly(p));
  return sortEvents(events).map(ev => ({
    small: tidy(fillSlots(data.small ?? '{wd} · {mon}', ev)),
    big: tidy(fillSlots(data.big ?? '{day}', ev)),
    lines: parts.map(p => tidy(fillSlots(p, ev))).filter(Boolean),
  }));
}

/** One line as two, broken at ", " or " · " (preferred) or a space, so the longer half is as short as possible.
 *  unit(text) = drawn width per px of size. null when it can't break. */
export function splitLine(t, unit) {
  const cands = [];
  for (const [sep, keep, pref] of [[', ', ',', 0.92], [' · ', '', 0.92], [' / ', ' /', 0.95], [' ', '', 1]]) {
    for (let i = t.indexOf(sep); i > 0; i = t.indexOf(sep, i + 1)) {
      const a = (t.slice(0, i) + keep).trim(), b = t.slice(i + sep.length).trim();
      if (a && b) cands.push({ a, b, k: Math.max(unit(a), unit(b)) * pref });
    }
  }
  if (!cands.length) return null;
  const best = cands.reduce((x, y) => (y.k < x.k - 1e-9 ? y : x));
  return [best.a, best.b];
}

/** Width per px of size, remembered: measure(text, 100, role) / 100. */
function unitOf(measure) {
  const memo = new Map();
  return (t, role = 'line') => {
    if (!t) return 0;
    const k = role + '|' + t;
    let v = memo.get(k);
    if (v == null) memo.set(k, v = measure(t, 100, role) / 100);
    return v;
  };
}

/** fit(lineSets) with no wrapping and with every wrap threshold (lines at least that wide break in two);
 *  the biggest size wins, and a wrap must give at least 2 % more. Returns fit's result plus the lines used. */
function bestWrap(cards, unit, fit) {
  const splits = new Map();
  const widths = [...new Set(cards.flatMap(c => c.lines.map(t => unit(t))))].sort((a, b) => b - a);
  let best = null;
  for (const T of [Infinity, ...widths]) {
    const lines = cards.map(c => c.lines.flatMap(t => {
      if (unit(t) < T - 1e-9) return [t];
      if (!splits.has(t)) splits.set(t, splitLine(t, unit));
      return splits.get(t) ?? [t];
    }));
    const f = fit(lines);
    if (!best || f.p > best.p * 1.02) best = { ...f, lines };
  }
  return best;
}

/** Text items of one date block stacked from y: small header, big day, then the lines (each item's y is its middle). */
function blockItems(c, lines, x, y, p, align, hasSmall, hasBig, big = CARD.big) {
  const items = [];
  const row = (text, k, lhK, role) => { const hh = k * lhK * p; if (text) items.push({ text, x, y: y + hh / 2, px: k * p, role, align }); y += hh; };
  if (hasSmall) row(c.small, CARD.small, CARD.smallLine, 'small');
  if (hasBig) row(c.big, big, CARD.bigLine, 'big');
  for (const t of lines) row(t, 1, CARD.line, 'line');
  return items;
}

/** Cards in a w×h box: { px, cols, rows, cards: [{ x, y, w, h, items: [{ text, x, y, px, role, align }] }] } in box
 *  pixels (top left 0,0). p (px) = detail-line size: as big as fits, at most data.size·H. Columns 1–3 (biggest p, ties
 *  to fewer); under data.minSize·H 4–5 columns are tried too; data.columns 1–5 fixes the count. Cards share one height,
 *  content from the top, the last row centered, the grid centered in the box. data.cardFill: padding for a filled card. */
export function cardsLayout(cards, data, w, h, H, measure) {
  const n = cards.length;
  if (!n) return { px: 0, cols: 1, rows: 0, cards: [] };
  const unit = unitOf(measure);
  const maxP = Math.max(1, (data.size ?? 0.035) * H), minP = (data.minSize ?? 0) * H;
  const padK = data.cardFill ? 0.7 : 0.3, gap = 0.035 * Math.min(w, h);
  const hasSmall = cards.some(c => c.small), hasBig = cards.some(c => c.big);
  const headK = (hasSmall ? CARD.small * CARD.smallLine : 0) + (hasBig ? CARD.big * CARD.bigLine : 0);
  const headW = Math.max(...cards.map(c => Math.max(CARD.small * unit(c.small, 'small'), CARD.big * unit(c.big, 'big'))));
  const fitCols = cols => {
    const rows = Math.ceil(n / cols), cardW = (w - (cols - 1) * gap) / cols;
    return bestWrap(cards, unit, lines => {
      const cardK = 2 * padK + headK + Math.max(0, ...lines.map(ls => ls.length)) * CARD.line;
      const widest = Math.max(headW, ...lines.flat().map(t => unit(t)));
      const p = Math.max(0.5, Math.min(maxP, (h - (rows - 1) * gap) / (rows * cardK), cardW / (2 * padK + widest)));
      return { p, cols, rows, cardW, cardK };
    });
  };
  const fixed = +data.columns >= 1 ? Math.min(n, Math.round(+data.columns)) : 0;
  let best = null;
  for (const c of fixed ? [fixed] : [1, 2, 3].filter(c => c <= n)) { const f = fitCols(c); if (!best || f.p > best.p * 1.001) best = f; }
  if (!fixed && best.p < minP) for (let c = 4; c <= Math.min(5, n); c++) { const f = fitCols(c); if (f.p > best.p * 1.001) best = f; }
  const { p, cols, rows, cardW, cardK, lines } = best;
  const cardH = cardK * p, pad = padK * p, align = data.align === 'left' ? 'left' : 'center';
  const top = Math.max(0, (h - (rows * cardH + (rows - 1) * gap)) / 2);
  return { px: p, cols, rows, cards: cards.map((c, k) => {
    const r = Math.floor(k / cols), i = k % cols, inRow = r === rows - 1 ? n - r * cols : cols;
    const x = (w - (inRow * cardW + (inRow - 1) * gap)) / 2 + i * (cardW + gap), y = top + r * (cardH + gap);
    return { x, y, w: cardW, h: cardH, items: blockItems(c, lines[k], align === 'left' ? x + pad : x + cardW / 2, y + pad, p, align, hasSmall, hasBig) };
  }) };
}

/** Timeline sizes in units of p. */
export const TIMELINE = { big: 2.4, gutter: 1.3, rowGap: 0.7, stagger: 0.55, marker: 0.32 };

/** Timeline in a w×h box: { px, mode 'one'|'alt', line: { x, y0, y1 }, markers: [{ x, y, r }], items }.
 *  'one': a line after the date column; the date (big day over weekday · month) on its left, the details on its right,
 *  a row per date. 'alt': the line in the middle, each date's block (date, then details) on alternate sides, staggered
 *  by 55 % of a block's height so blocks on the same side never overlap. data.sides 'auto' (bigger text wins; 'alt' only
 *  for 3+ dates) | 'one' | 'alt'. */
export function timelineLayout(cards, data, w, h, H, measure) {
  const n = cards.length;
  if (!n) return { px: 0, mode: 'one', line: null, markers: [], items: [] };
  const unit = unitOf(measure), maxP = Math.max(1, (data.size ?? 0.035) * H);
  const { big: B, gutter: G, rowGap, stagger, marker } = TIMELINE;
  const hasSmall = cards.some(c => c.small);
  const smallK = hasSmall ? CARD.small * CARD.smallLine : 0;
  const dateW = Math.max(...cards.map(c => Math.max(B * unit(c.big, 'big'), CARD.small * unit(c.small, 'small'))));
  const dateK = B * CARD.bigLine + smallK;
  const one = bestWrap(cards, unit, lines => {
    const rowK = lines.map(ls => Math.max(dateK, ls.length * CARD.line));
    const totalK = rowK.reduce((a, b) => a + b, 0) + (n - 1) * rowGap;
    const detailW = Math.max(0, ...lines.flat().map(t => unit(t)));
    return { p: Math.max(0.5, Math.min(maxP, h / totalK, w / (dateW + 2 * G + detailW))), rowK, detailW };
  });
  const alt = n >= 3 || data.sides === 'alt' ? bestWrap(cards, unit, lines => {
    const blockK = smallK + B * CARD.bigLine + Math.max(0, ...lines.map(ls => ls.length)) * CARD.line;
    const sideW = Math.max(dateW, ...lines.flat().map(t => unit(t)));
    return { p: Math.max(0.5, Math.min(maxP, h / (blockK * (1 + (n - 1) * stagger)), (w / 2) / (sideW + G))), blockK };
  }) : null;
  const useAlt = data.sides === 'alt' ? !!alt : data.sides === 'one' ? false : !!alt && alt.p > one.p * 1.001;
  const items = [], markers = [];
  if (useAlt) {
    const { p, blockK, lines } = alt, bh = blockK * p, step = stagger * bh, cx = w / 2;
    const top = Math.max(0, (h - (bh + (n - 1) * step)) / 2);
    cards.forEach((c, k) => {
      const left = k % 2 === 0, y = top + k * step;
      items.push(...blockItems(c, lines[k], left ? cx - G * p : cx + G * p, y, p, left ? 'right' : 'left', hasSmall, true, B));
      markers.push({ x: cx, y: y + smallK * p + B * p / 2, r: marker * p });
    });
    return { px: p, mode: 'alt', line: { x: cx, y0: markers[0].y - p, y1: markers.at(-1).y + p }, markers, items };
  }
  const { p, rowK, detailW, lines } = one;
  const contentW = (dateW + 2 * G + detailW) * p, x0 = Math.max(0, (w - contentW) / 2);
  const dateX = x0 + dateW * p, lineX = dateX + G * p, detX = lineX + G * p;
  let y = Math.max(0, (h - (rowK.reduce((a, b) => a + b, 0) + (n - 1) * rowGap) * p) / 2);
  cards.forEach((c, k) => {
    const rh = rowK[k] * p, dTop = y + (rh - dateK * p) / 2, lTop = y + (rh - lines[k].length * CARD.line * p) / 2;
    if (c.big) items.push({ text: c.big, x: dateX, y: dTop + B * p / 2, px: B * p, role: 'big', align: 'right' });
    if (c.small) items.push({ text: c.small, x: dateX, y: dTop + B * p + smallK * p / 2, px: CARD.small * p, role: 'small', align: 'right' });
    items.push(...blockItems({ lines: [] }, lines[k], detX, lTop, p, 'left', false, false));
    markers.push({ x: lineX, y: dTop + B * p / 2, r: marker * p });
    y += rh + rowGap * p;
  });
  return { px: p, mode: 'one', line: { x: lineX, y0: markers[0].y - p, y1: markers.at(-1).y + p }, markers, items };
}

/** Big-day-number sizes: number = ratio × p, ratio from maxRatio down to minRatio before p shrinks. */
export const BIGDATES = { maxRatio: 4, minRatio: 2.5, numH: 0.8, gutter: 0.55, rowGap: 0.35 };

/** Huge day numbers down one side (data.side 'left' | 'right') with each date's details beside its number (weekday ·
 *  month small on top, then the lines), the block centered on the number. The numbers line up on the edge next to the
 *  details, so 1- and 2-digit days align. Rows are tight. Two columns of pairs when one column would go under
 *  data.minSize·H (data.columns 1 | 2 fixes it). → { px, bigPx, ratio, side, cols, items } in box pixels. */
export function bigDatesLayout(cards, data, w, h, H, measure) {
  const n = cards.length, side = data.side === 'right' ? 'right' : 'left';
  if (!n) return { px: 0, bigPx: 0, ratio: BIGDATES.maxRatio, side, cols: 1, items: [] };
  const unit = unitOf(measure), maxP = Math.max(1, (data.size ?? 0.035) * H), minP = (data.minSize ?? 0) * H;
  const { numH, gutter, rowGap } = BIGDATES;
  const hasSmall = cards.some(c => c.small), smallK = hasSmall ? CARD.small * CARD.smallLine : 0;
  const numU = Math.max(...cards.map(c => unit(c.big, 'big')));
  const smallW = Math.max(...cards.map(c => CARD.small * unit(c.small, 'small')));
  const fitFor = (ratio, cols) => {
    const per = Math.ceil(n / cols), colGap = cols > 1 ? 0.06 * w : 0, colW = (w - colGap * (cols - 1)) / cols;
    return bestWrap(cards, unit, lines => {
      const rowK = lines.map(ls => Math.max(numH * ratio, smallK + ls.length * CARD.line));
      let tallest = 0;
      for (let c = 0; c < cols; c++) {
        const rs = rowK.slice(c * per, (c + 1) * per);
        if (rs.length) tallest = Math.max(tallest, rs.reduce((a, b) => a + b, 0) + (rs.length - 1) * rowGap);
      }
      const detailW = Math.max(smallW, ...lines.flat().map(t => unit(t)));
      return { p: Math.max(0.5, Math.min(maxP, h / tallest, colW / (ratio * numU + gutter + detailW))), ratio, cols, per, colW, colGap, rowK };
    });
  };
  const pick = cols => { // the biggest numbers that keep the details within 3 % of their best size
    const fits = [];
    for (let r = BIGDATES.maxRatio; r >= BIGDATES.minRatio - 1e-9; r -= 0.25) fits.push(fitFor(r, cols));
    const top = Math.max(...fits.map(f => f.p));
    return fits.find(f => f.p >= top * 0.97);
  };
  let best = pick(+data.columns === 2 && n >= 2 ? 2 : 1);
  if (best.cols === 1 && n >= 4 && data.columns !== 1 && +data.columns !== 1 && best.p < minP) { const two = pick(2); if (two.p > best.p * 1.001) best = two; }
  const { p, ratio, cols, per, colW, colGap, rowK, lines } = best;
  const numW = ratio * numU * p, gut = gutter * p, items = [];
  for (let c = 0; c < cols; c++) {
    const idx = [...Array(n).keys()].slice(c * per, (c + 1) * per);
    if (!idx.length) continue;
    const colH = idx.reduce((s, k) => s + rowK[k] * p, 0) + (idx.length - 1) * rowGap * p;
    const detailW = Math.max(...idx.map(k => Math.max(CARD.small * unit(cards[k].small, 'small'), ...lines[k].map(t => unit(t))))) * p;
    const cw = numW + gut + detailW, x0 = c * (colW + colGap);
    const left = side === 'left' ? x0 : x0 + Math.max(0, colW - cw);
    const numX = side === 'left' ? left + numW : left + cw - numW, detX = side === 'left' ? numX + gut : numX - gut;
    let y = Math.max(0, (h - colH) / 2);
    for (const k of idx) {
      const rh = rowK[k] * p, mid = y + rh / 2, blockH = smallK * p + lines[k].length * CARD.line * p;
      if (cards[k].big) items.push({ text: cards[k].big, x: numX, y: mid, px: ratio * p, role: 'big', align: side === 'left' ? 'right' : 'left' });
      items.push(...blockItems(cards[k], lines[k], detX, mid - blockH / 2, p, side === 'left' ? 'left' : 'right', hasSmall, false));
      y += rh + rowGap * p;
    }
  }
  return { px: p, bigPx: ratio * p, ratio, side, cols, items };
}

// ---------- one date at a time (Reels), then all of them ----------
/** Sequence timing (seconds; shift = share of the box width a date slides). */
export const SEQ = { start: 0.6, per: 2.75, slide: 0.35, summary: 3.5, minSummary: 3, fadeIn: 0.5, shift: 0.25 };
const LENGTHS = [6, 8, 10, 15, 20, 30, 45, 60, 90]; // = DURATIONS in core/anim.js (not imported: anim.js imports this file)

/** Reel length (s) a sequence of n dates needs: the title first, ~2.75 s per date, then ≥ 3.5 s with all dates. */
export function sequenceDuration(n) {
  const need = SEQ.start + n * SEQ.per + SEQ.summary;
  return LENGTHS.find(d => d >= need - 1e-9) ?? LENGTHS.at(-1);
}

/** When things happen in a Reel of D seconds: { start, per, slide, summaryAt }. A short Reel shortens the time per date
 *  (down to 1 s) rather than lose the closing summary of all dates (≥ 3 s when it fits). */
export function sequenceTiming(n, D) {
  const start = Math.min(SEQ.start, D * 0.1), avail = Math.max(0, D - start);
  let per = n ? Math.min(SEQ.per, (avail - SEQ.minSummary) / n) : 0;
  if (n && per < 1) per = Math.max(0.3, Math.min(1, (avail - 1) / n));
  per = Math.max(0, per);
  return { start, per, slide: Math.min(SEQ.slide, per / 3), summaryAt: Math.min(D, start + n * per) };
}

/** What a sequence shows at time t: { phase 'none' | 'one' | 'all', index, alpha, shift }. 'one': date `index` alone,
 *  sliding in from the right and out to the left, fading (half the slide each way); 'all': every date, fading in. */
export function sequenceAt(n, t, D) {
  const r3 = v => Math.round(v * 1000) / 1000 + 0; // + 0 turns -0 into 0
  const T = sequenceTiming(n, D);
  if (!n || t < T.start) return { phase: 'none', index: -1, alpha: 0, shift: 0 };
  if (t >= T.summaryAt) return { phase: 'all', index: -1, alpha: r3(Math.min(1, (t - T.summaryAt) / SEQ.fadeIn)), shift: 0 };
  const k = Math.min(n - 1, Math.floor((t - T.start) / T.per + 1e-9)), local = t - T.start - k * T.per, half = T.slide / 2;
  let a = 1, s = 0;
  if (local < half) { a = local / half; s = (1 - a) * SEQ.shift; }
  else if (local > T.per - half) { const e = (local - (T.per - half)) / half; a = 1 - e; s = -e * SEQ.shift; }
  return { phase: 'one', index: k, alpha: r3(Math.max(0, a)), shift: r3(s) };
}
