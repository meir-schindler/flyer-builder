// App state: the current doc, the selected layer, undo/redo, and autosave to IndexedDB (projects/current).
import { History } from '../core/history.js';
import { upgradeDoc } from '../core/motion.js';
import { upgradeEvents } from '../core/slots.js';
import { idbPut, idbGet } from './idb.js';

export class Store {
  constructor(doc) {
    this.doc = upgradeEvents(upgradeDoc(doc)); this.selId = null; this.selIds = []; this.eventIndex = 0; this.history = new History(100); this.listeners = []; this.saveTimer = 0;
  }
  on(fn) { this.listeners.push(fn); }
  emit(info = {}) { for (const fn of this.listeners) fn(info); }

  get selected() { return this.doc.layers.find(l => l.id === this.selId) ?? null; }
  get event() { return this.doc.events[Math.min(this.eventIndex, this.doc.events.length - 1)] ?? this.doc.events[0]; }

  /** Change the doc. key merges repeated changes (a drag, a slider) into one undo step; rebuild redraws panels. */
  change(fn, key = null, rebuild = true) {
    const before = JSON.stringify(this.doc);
    fn(this.doc);
    if (JSON.stringify(this.doc) === before) return;
    this.history.commit(before, key);
    this.emit({ rebuild });
    this.autosave();
  }
  seal() { this.history.seal(); }

  /** Pick one layer (or none). selIds holds every selected layer; selId is the one clicked last (its handles show). */
  select(id) { if (this.selId !== id || this.selIds.length > 1) { this.selId = id; this.selIds = id ? [id] : []; this.emit({ rebuild: true, selection: true }); } }
  /** Add a layer to the selection or take it out (⇧-click), to change several layers together. */
  toggleSelect(id) {
    const on = this.selIds.includes(id);
    this.selIds = on ? this.selIds.filter(x => x !== id) : [...this.selIds.filter(x => this.doc.layers.some(l => l.id === x)), id];
    this.selId = on ? (this.selIds.at(-1) ?? null) : id;
    this.emit({ rebuild: true, selection: true });
  }
  selectMany(ids) { this.selIds = [...ids]; this.selId = ids.at(-1) ?? null; this.emit({ rebuild: true, selection: true }); }
  /** Every selected layer, bottom first. */
  get selection() { return this.doc.layers.filter(l => this.selIds.includes(l.id) || l.id === this.selId); }

  replace(doc) { this.history.commit(JSON.stringify(this.doc)); this.doc = upgradeEvents(upgradeDoc(doc)); this.selId = null; this.selIds = []; this.eventIndex = 0; this.emit({ rebuild: true, all: true }); this.autosave(); }

  undo() { const s = this.history.undo(JSON.stringify(this.doc)); if (s) this.restore(s); }
  redo() { const s = this.history.redo(JSON.stringify(this.doc)); if (s) this.restore(s); }
  restore(json) {
    this.doc = JSON.parse(json);
    this.selIds = this.selIds.filter(id => this.doc.layers.some(l => l.id === id));
    if (!this.selected) this.selId = this.selIds.at(-1) ?? null;
    this.emit({ rebuild: true, all: true }); this.autosave();
  }

  autosave() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => idbPut('projects', 'current', JSON.stringify(this.doc)).catch(e => console.warn('Autosave failed', e)), 600);
  }
  static async loadSaved() { try { const s = await idbGet('projects', 'current'); return s ? JSON.parse(s) : null; } catch { return null; } }
}
