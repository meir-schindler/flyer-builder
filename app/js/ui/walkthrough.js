// Walkthrough overlay: dims the screen, lights up the control a step is about, and shows a card with the step.
// Does: runs a tour (a list of steps from tours.js). The person moves on when they're ready (Next); nothing is checked
//       or done for them. The card can be dragged out of the way or minimized to a small button in the bottom-right
//       corner (the screen un-dims) and opened again for the next step. Leaving with ✕ remembers the step (in this
//       browser, localStorage 'flyer.wtAt'): starting that walkthrough again picks up there, with a "Start over" link.
// Reads: steps = { title, text (HTML), target (selector or ctx => element), enter?, wide? }.
// Assumes: ctx carries the app (store, library, actions…); ctx.vars is scratch space for a tour's enter() hooks.

const DIM = 'wt-dim', AT = 'flyer.wtAt';
function readAt() { try { return JSON.parse(localStorage.getItem(AT) ?? '{}') || {}; } catch { return {}; } }
/** The step (0-based) a walkthrough was left at with ✕, or 0. */
export function savedStep(id) { return Number.isInteger(readAt()[id]) ? readAt()[id] : 0; }
function saveStep(id, i) {
  const at = readAt(); if (i > 0) at[id] = i; else delete at[id];
  try { localStorage.setItem(AT, JSON.stringify(at)); } catch { /* private window: not remembered */ }
}

export class Walkthrough {
  constructor(ctx) {
    this.ctx = ctx; this.tour = null; this.timer = 0; this.events = [];
    ctx.happened = name => this.events.some(e => e.name === name && e.at >= this.enteredAt);
    window.addEventListener('flyer:did', e => this.events.push({ name: e.detail, at: performance.now() }));
    this.hole = el('div', 'wtHole');
    this.card = el('div', 'wtCard');
    this.card.setAttribute('role', 'dialog');
    this.card.setAttribute('aria-live', 'polite');
    this.card.addEventListener('pointerdown', e => this.dragStart(e));
    this.pill = el('button', 'wtPill');
    this.pill.title = 'Open the walkthrough again';
    this.pill.onclick = () => this.restore();
  }

  get running() { return !!this.tour; }

  start(tour, from = savedStep(tour.id)) {
    this.stop();
    this.tour = tour; this.ctx.vars = {}; this.ctx.tour = tour; this.mini = false;
    document.body.append(this.hole, this.card);
    document.body.classList.add(DIM);
    this.resumed = from > 0;
    this.enter(from);
    this.timer = setInterval(() => this.tick(), 250);
    window.addEventListener('keydown', this.onKey = e => { if (e.key === 'Escape' && !this.mini && !document.querySelector('dialog[open]') && document.querySelector('#libDrawer')?.hidden !== false) this.minimize(); });
  }

  /** Leave the walkthrough; unless it was finished, remember the step so starting it again picks up there. */
  stop(finished = false) {
    if (this.tour) saveStep(this.tour.id, finished ? 0 : this.i);
    clearInterval(this.timer);
    this.hole.remove(); this.card.remove(); this.pill.remove(); this.mini = false;
    document.body.classList.remove(DIM);
    if (this.onKey) window.removeEventListener('keydown', this.onKey);
    this.tour = null;
  }

  enter(i) {
    const steps = this.tour.steps;
    this.i = Math.max(0, Math.min(steps.length - 1, i));
    this.step = steps[this.i];
    this.lastTarget = null; this.moved = null;
    try { this.step.enter?.(this.ctx); } catch (e) { console.warn('Walkthrough step setup failed', e); }
    this.renderCard();
    this.tick();
  }

  next() { if (this.i >= this.tour.steps.length - 1) this.stop(true); else { this.resumed = false; this.enter(this.i + 1); } }
  back() { this.enter(this.i - 1); }

  /** Tuck the walkthrough into a small button in the bottom-right corner; the screen works normally meanwhile. */
  minimize() {
    if (!this.tour) return;
    this.mini = true;
    this.hole.remove(); this.card.remove(); document.body.classList.remove(DIM);
    this.pill.innerHTML = `<b>Walkthrough</b> <span>Step ${this.i + 1} of ${this.tour.steps.length}</span> <i>Open ▴</i>`;
    document.body.append(this.pill);
  }
  /** Open the card again on the same step (the person clicks Next when they have done it). */
  restore(advance = false) {
    if (!this.tour) return;
    this.mini = false; this.pill.remove();
    document.body.append(this.hole, this.card);
    if (advance) this.next(); else { this.renderCard(); this.tick(); }
  }

  renderCard() {
    const s = this.step, n = this.tour.steps.length, last = this.i === n - 1;
    this.card.classList.toggle('wide', !!s.wide);
    this.card.innerHTML = `
      <header><span class="wtTour">${esc(this.tour.title)}</span><span class="wtCount">Step ${this.i + 1} of ${n}</span>
        <button class="wtMin" title="Minimize: tuck it into the corner while you work (Esc)">–</button>
        <button class="wtX" title="Leave the walkthrough">✕</button></header>
      <div class="wtBar"><i style="width:${((this.i + 1) / n) * 100}%"></i></div>
      ${this.resumed ? '<p class="wtResume">Picked up where you left off. <button class="linkish wtRestart">Start over</button></p>' : ''}
      <h3>${s.title}</h3>
      <div class="wtText">${s.text}</div>
      <footer>
        <button class="wtBack" ${this.i ? '' : 'disabled'}>← Back</button>
        <button class="wtHide" title="Tuck it into the corner while you do this step">Minimize</button>
        <button class="wtNext primary">${last ? 'Finish' : 'Next →'}</button>
      </footer>`;
    this.card.querySelector('.wtX').onclick = () => this.stop();
    this.card.querySelector('.wtMin').onclick = this.card.querySelector('.wtHide').onclick = () => this.minimize();
    this.card.querySelector('.wtBack').onclick = () => this.back();
    this.card.querySelector('.wtNext').onclick = () => this.next();
    const restart = this.card.querySelector('.wtRestart');
    if (restart) restart.onclick = () => this.start(this.tour, 0);
  }

  /** Find the element to light up; a control inside a closed menu lights up the menu's title instead. */
  resolve() {
    let t = this.step.target;
    if (!t) return null;
    let node = null;
    try { node = typeof t === 'function' ? t(this.ctx) : document.querySelector(t); } catch { node = null; }
    if (!node) return null;
    if (node.tagName === 'OPTION' || node.tagName === 'OPTGROUP') node = node.closest('select');
    const closed = node.parentElement?.closest('details:not([open])');
    if (closed) node = closed.querySelector(':scope > summary');
    return node && node.getClientRects().length ? node : null;
  }

  tick() {
    if (!this.tour || this.mini) return;
    // A modal dialog (Export) sits above the page, so the overlay moves inside it while it is open.
    const host = document.querySelector('dialog[open]') ?? document.body;
    if (this.card.parentElement !== host) host.append(this.hole, this.card);
    const target = this.resolve();
    if (target && target !== this.lastTarget) {
      this.lastTarget = target;
      if (!inView(target)) target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    if (target) {
      const r = target.getBoundingClientRect(), pad = 4;
      Object.assign(this.hole.style, { display: 'block', left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px' });
    } else this.hole.style.display = 'none';
    document.body.classList.toggle(DIM, !!target);
    this.place(target);
  }

  /** Put the card beside the lit control without covering it; a card the user dragged stays where they put it. */
  place(target) {
    const c = this.card, W = innerWidth, H = innerHeight, m = 12;
    const cw = c.offsetWidth, ch = c.offsetHeight;
    let x, y;
    if (this.moved) [x, y] = this.moved;
    else if (!target) { x = (W - cw) / 2; y = H - ch - 70; }
    else {
      const r = target.getBoundingClientRect();
      const spots = [
        [r.right + m, r.top], [r.left - cw - m, r.top], [r.left, r.bottom + m], [r.left, r.top - ch - m],
      ];
      const fits = ([a, b]) => a >= m && b >= m && a + cw <= W - m && b + ch <= H - m;
      const clampY = ([a, b]) => [a, Math.max(m, Math.min(H - ch - m, b))];
      const pick = spots.map(clampY).find(p => fits(p) && !overlaps(p, cw, ch, r)) ?? [W - cw - m, H - ch - m];
      [x, y] = pick;
    }
    c.style.left = Math.max(m, Math.min(W - cw - m, x)) + 'px';
    c.style.top = Math.max(m, Math.min(H - ch - m, y)) + 'px';
  }

  dragStart(e) {
    if (e.target.closest('button, a, input, select, textarea')) return;
    const r = this.card.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top;
    const move = ev => { this.moved = [ev.clientX - ox, ev.clientY - oy]; this.place(this.lastTarget); };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  }
}

function el(tag, cls) { const n = document.createElement(tag); n.className = cls; return n; }
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const overlaps = ([x, y], w, h, r) => x < r.right && x + w > r.left && y < r.bottom && y + h > r.top;
function inView(node) {
  const r = node.getBoundingClientRect();
  let p = node.parentElement;
  while (p && p !== document.body) {
    const s = getComputedStyle(p);
    if (/(auto|scroll)/.test(s.overflowY + s.overflowX)) {
      const q = p.getBoundingClientRect();
      if (r.top < q.top || r.bottom > q.bottom || r.left < q.left || r.right > q.right) return false;
    }
    p = p.parentElement;
  }
  return r.top >= 0 && r.bottom <= innerHeight;
}
