// Brand profiles panel: several profiles (artist name, primary/secondary font and color, logo), one active for every
// flyer. Kept in this browser (IndexedDB brandKit/kit as { profiles, active }); {artist} on every flyer reads the active one.
import { idbGet, idbPut } from '../state/idb.js';
import { normalizeBrands, activeProfile, addProfile, removeProfile, renameProfile, restyleWithProfile, NO_PROFILE } from '../core/brand.js';
import { h, fontPickRow } from './panels.js';

const $ = s => document.querySelector(s);

export class BrandPanel {
  constructor(store, library, status) {
    this.store = store; this.lib = library; this.status = status; this.state = normalizeBrands(null);
    this.onChange = () => {}; // main.js: re-render the flyer ({artist} follows the active profile)
  }

  async init() {
    try { this.state = normalizeBrands(await idbGet('brandKit', 'kit')); } catch (e) { console.warn('Brand profiles unavailable', e); }
    this.render();
  }

  /** The active profile (Generate, {artist}, new text boxes use it); a blank stand-in while there is none. */
  get profile() { return activeProfile(this.state) ?? NO_PROFILE; }
  get hasProfile() { return this.state.profiles.length > 0; }

  /** Replace everything (backup restore). */
  setState(state) { this.state = normalizeBrands(state); this.save(); this.render(); }

  save() { idbPut('brandKit', 'kit', this.state).catch(e => console.warn('Brand profiles not saved', e)); this.onChange(); }

  set(key, value) {
    const id = this.state.active;
    this.state = { ...this.state, profiles: this.state.profiles.map(p => (p.id === id ? { ...p, [key]: value } : p)) };
    this.save();
  }

  render() {
    const box = $('#brandForm'); box.replaceChildren();
    const k = this.profile;
    if (!this.hasProfile) { // empty until one is made
      box.append(h('p', { class: 'hint' }, 'No profile yet. A profile keeps your artist name, fonts, colors and logo in this browser; every flyer uses it ({artist} shows the artist name).'),
        h('button', { type: 'button', class: 'primary', onclick: () => this.newProfile() }, '+ New profile'));
      return;
    }
    const text = (key, label) => h('label', {}, label, h('input', { type: 'text', value: k[key] ?? '', spellcheck: 'true',
      onchange: e => this.set(key, e.target.value) }));
    const fontSel = (key, label) => h('div', { class: 'field' }, label, fontPickRow(this.lib.allFonts().map(f => [f.family, f.name]), () => this.profile[key] ?? '',
      v => this.set(key, v), this.openLibrary && ((current, apply) => this.openLibrary('fonts', { label: 'the brand profile', tab: 'fonts', current, apply })), '(generator picks)'));
    const colorSel = (key, label) => {
      const on = !!k[key];
      return h('div', { class: 'field' }, label, h('div', { class: 'inline' },
        h('input', { type: 'color', value: k[key] || '#ffffff', title: 'Pick the color', oninput: e => this.set(key, e.target.value), onchange: () => this.render() }),
        h('span', { class: 'hint' }, on ? k[key] : '(generator picks)'),
        on ? h('button', { type: 'button', title: 'Let the generator pick this color', onclick: () => { this.set(key, ''); this.render(); } }, '✕') : null));
    };
    box.append(
      h('p', { class: 'hint' }, 'Your artist name, fonts, colors and logo, kept in this browser. The profile picked here is used on every flyer: {artist} shows its artist name.'),
      h('label', {}, 'Profile', h('select', { onchange: e => { this.state = { ...this.state, active: e.target.value }; this.save(); this.render(); this.status(`Using the profile "${this.profile.name}".`); } },
        ...this.state.profiles.map(p => h('option', { value: p.id, selected: p.id === this.state.active }, p.name)))),
      h('div', { class: 'inline' },
        h('button', { type: 'button', title: 'Add a profile (it starts as a copy of this one)', onclick: () => this.newProfile() }, '+ Profile'),
        h('button', { type: 'button', title: 'Rename this profile', onclick: () => this.renameProfile() }, 'Rename'),
        h('button', { type: 'button', title: 'Delete this profile', onclick: () => this.deleteProfile() }, 'Delete')),
      text('artist', 'Artist name'),
      h('h3', {}, 'Fonts and colors'),
      fontSel('font1', 'Primary font'), fontSel('font2', 'Secondary font'),
      colorSel('color1', 'Primary color'), colorSel('color2', 'Secondary color'),
      h('button', { type: 'button', title: 'Biggest text gets the primary font and color, every other text the secondary (Undo goes back)', onclick: () => this.useOnFlyer() }, 'Use on this flyer'),
      h('h3', {}, 'Logo'),
      h('label', {}, 'Logo picture', h('select', { onchange: e => this.set('logoImage', e.target.value) },
        h('option', { value: '' }, '(none: the artist name in the logo font)'),
        ...this.lib.mine.filter(a => a.kind === 'image').map(a => h('option', { value: 'mine:' + a.sha, selected: 'mine:' + a.sha === k.logoImage }, a.name)))),
      fontSel('logoFont', 'Logo font'),
      h('p', { class: 'hint' }, 'To put the logo on a flyer: ', h('b', {}, 'Add ▾ → Logo'), '.'));
  }

  newProfile() {
    const first = !this.hasProfile;
    const name = prompt(first ? 'Name of your profile (for example your artist name):' : 'Name of the new profile:', first ? '' : 'New profile');
    if (name == null) return;
    this.state = addProfile(this.state, name.trim() || 'My profile', first ? null : this.profile);
    if (first && !this.profile.artist) this.set('artist', name.trim()); // a first profile is usually named after the artist
    this.save(); this.render(); $('#brandBox').open = true;
    this.status(`Profile "${this.profile.name}" added: change its details below.`);
  }

  renameProfile() {
    const name = prompt('New name for this profile:', this.profile.name);
    if (name == null || !name.trim()) return;
    this.state = renameProfile(this.state, this.state.active, name.trim());
    this.save(); this.render();
  }

  deleteProfile() {
    if (!confirm(`Delete the profile "${this.profile.name}"? This can't be undone.`)) return;
    this.state = removeProfile(this.state, this.state.active);
    this.save(); this.render();
  }

  useOnFlyer() {
    const p = this.profile;
    if (!p.font1 && !p.font2 && !p.color1 && !p.color2) { this.status('This profile has no fonts or colors yet: pick them first.'); return; }
    let n = 0;
    this.store.change(d => { n = restyleWithProfile(d, p); });
    this.status(n ? `${n} text${n > 1 ? 's' : ''} restyled with "${p.name}" (Undo goes back).` : 'The texts already use this profile.');
  }
}
