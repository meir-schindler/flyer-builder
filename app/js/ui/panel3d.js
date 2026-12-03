// Inspector section for 3D layers: what to show (shape, model file or 3D text), look, light, pose, motion, overlays.
import { h } from './panels.js';
import { SHAPES, SHAPE_PARAMS } from '../render/shapes3d.js';
import { LOOKS3D, ENV_PRESETS, SURFACE_LOOKS, FILE_LOOKS, OVERLAY_DEFAULTS } from '../render/materials3d.js';
import { modelStatus, originalStatus } from '../render/models.js';
import { textStatus } from '../render/text3d.js';

export function inspector3d(form, sel, { range, color, select, check, set, seal, fontRows, lib, actions, rebuild }) {
  const D = sel.data;
  // structural choices redraw the inspector (different settings appear)
  const choose = (label, opts, get, put) => {
    const el = select(label, opts, get, (l, v) => put(l, v));
    el.querySelector('select').addEventListener('change', () => { seal(); setTimeout(rebuild); });
    return el;
  };
  const toggle = (label, get, put) => {
    const el = check(label, get, put);
    el.querySelector('input').addEventListener('change', () => { seal(); setTimeout(rebuild); });
    return el;
  };
  const sub = (key, defaults) => (l, k, v) => { l.data[key] = { ...defaults, ...l.data[key], [k]: v }; };

  form.append(h('h3', {}, 'Object'),
    choose('Show', [['shape', 'Shape'], ['file', 'Model file'], ['text', '3D text']], () => D.source ?? 'shape', (l, v) => { l.data.source = v; }));
  if ((D.source ?? 'shape') === 'shape') {
    form.append(choose('Shape', Object.entries(SHAPES), () => D.shape ?? 'sphere', (l, v) => { l.data.shape = v; }));
    for (const p of SHAPE_PARAMS[D.shape] ?? []) form.append(range(p.label, () => D[p.key] ?? p.default, (l, v) => { l.data[p.key] = v; }, p.min, p.max, p.step, p.key));
  } else if (D.source === 'file') {
    const name = !D.src ? 'pick one…' : D.src.startsWith('mine:') ? (lib.mine.find(a => 'mine:' + a.sha === D.src)?.name ?? 'your model') : (lib.builtIn(D.src)?.name ?? D.src);
    form.append(h('div', { class: 'param' }, 'Model', h('button', { class: 'chooser', title: 'Pick from the library (built-in and your own)',
      onclick: () => actions.openLibrary('models', { label: 'this 3D layer', tab: 'models', current: D.src, apply: v => { set(l => { l.data.src = v; }); seal(); setTimeout(rebuild); } }) }, D.src ? name + ' — change…' : name), h('span')),
      h('p', { class: 'hint' }, D.src ? 'Model ' + modelStatus(D.src) : 'Or drop an STL, GLB, OBJ, PLY or DRC file on the flyer: it goes into your library.'));
  } else {
    form.append(h('label', {}, 'Text (slots like {series} fill from the event)', h('textarea', { spellcheck: 'true', oninput: e => set(l => { l.data.text = e.target.value; }, 'text3d'), onchange: seal }, D.text ?? '')),
      ...fontRows(),
      range('Depth', () => D.depth ?? 0.25, (l, v) => { l.data.depth = v; }, 0.02, 1, 0.01),
      range('Bevel', () => D.bevel ?? 0.03, (l, v) => { l.data.bevel = v; }, 0, 0.08, 0.002),
      range('Tracking', () => D.tracking ?? 0.05, (l, v) => { l.data.tracking = v; }, -0.1, 0.8, 0.005),
      range('Curve', () => D.curve ?? 0, (l, v) => { l.data.curve = v; }, -1, 1, 0.01),
      h('p', { class: 'hint' }, 'Curve bends the text round a circle, like on flat text: right arches it up, left bends it down, all the way wraps a full ring.'));
    const status = textStatus(D);
    if (status) form.append(h('p', { class: 'hint' }, status));
  }

  const isFile = D.source === 'file', look = D.look ?? 'chrome';
  // Original colors only for model files (a shape or 3D text has no colors of its own); kept in the list if already chosen
  const looks = Object.entries(LOOKS3D).filter(([k]) => isFile || !FILE_LOOKS.includes(k) || k === look);
  form.append(h('h3', {}, 'Look'),
    choose('Look', looks, () => look, (l, v) => { l.data.look = v; }));
  if (look === 'original') {
    const status = isFile && D.src ? originalStatus(D.src) : '';
    form.append(h('p', { class: 'hint' }, isFile ? 'Shows the model as the file has it: its own colors, textures and materials (best for textured GLB/glTF scans, for example from 3d.si.edu). Files of tens of MB take a few seconds to load; very large textures are shrunk to what the graphics card can hold.' : 'A shape or 3D text has no colors of its own: shown in plain clay.'),
      ...(status ? [h('p', { class: 'hint' }, status)] : []),
      choose('Light', [...Object.entries(ENV_PRESETS), ...(lib.envs ?? []).map(e => ['lib:' + e.file, e.name])], () => D.envPreset ?? 'studio', (l, v) => { l.data.envPreset = v; }));
    if (!isFile || /plain clay/.test(status)) form.append(color('Tint', () => D.tint ?? '#ffffff', (l, v) => { l.data.tint = v; }, 'tint'));
  } else form.append(color('Tint', () => D.tint ?? '#ffffff', (l, v) => { l.data.tint = v; }, 'tint'));
  if (SURFACE_LOOKS.includes(look)) {
    if (look !== 'matcap' && look !== 'toon') form.append(choose('Reflections', [...Object.entries(ENV_PRESETS), ...(lib.envs ?? []).map(e => ['lib:' + e.file, e.name])], () => D.envPreset ?? 'neon', (l, v) => { l.data.envPreset = v; }),
      range('Roughness', () => D.roughness ?? 0.12, (l, v) => { l.data.roughness = v; }, 0, 1, 0.01));
    if (look === 'toon') form.append(range('Bands', () => D.bands ?? 5, (l, v) => { l.data.bands = v; }, 2, 10, 1));
  }
  if (look === 'points') form.append(range('Points', () => D.pointDensity ?? 0.5, (l, v) => { l.data.pointDensity = v; }, 0.05, 1, 0.01),
    range('Point size', () => D.pointSize ?? 2, (l, v) => { l.data.pointSize = v; }, 0.5, 8, 0.1));
  if (look === 'wireframe') form.append(range('Line width', () => D.lineWidth ?? 1.2, (l, v) => { l.data.lineWidth = v; }, 0.3, 5, 0.1));
  form.append(range('Brightness', () => D.exposure ?? 1, (l, v) => { l.data.exposure = v; }, 0.2, 3, 0.01));

  form.append(h('h3', {}, 'Pose'),
    range('Turn ←→', () => D.yaw ?? 0, (l, v) => { l.data.yaw = v; }, -180, 180, 1),
    range('Tilt ↑↓', () => D.pitch ?? 0, (l, v) => { l.data.pitch = v; }, -90, 90, 1),
    range('Roll', () => D.roll ?? 0, (l, v) => { l.data.roll = v; }, -180, 180, 1),
    range('Spin on its axis', () => D.axisTurn ?? 0, (l, v) => { l.data.axisTurn = v; }, -180, 180, 1),
    toggle(' Mirror (a right hand becomes a left hand)', () => !!D.mirror, (l, v) => { l.data.mirror = v; }),
    range('Zoom', () => D.zoom ?? 1, (l, v) => { l.data.zoom = v; }, 0.3, 3, 0.01),
    h('p', { class: 'hint' }, 'Spin on its axis turns the model round its own up axis, so a tilted planet keeps its tilt; Turn ←→ turns it like a record player. Text placed on a ball that rides on this layer turns with it. To turn or bob the model in Reels, pick Spin on its axis, Turntable or Float under Motion (Reels) → Add a motion, or click ∿ next to a slider.'));

  if (SURFACE_LOOKS.includes(look)) {
    form.append(h('h3', {}, 'Light overlays'));
    const S = OVERLAY_DEFAULTS.stripes;
    const st = sub('stripes', S), sv = k => D.stripes?.[k] ?? S[k];
    form.append(toggle(' Structured light (projected stripes)', () => sv('on'), (l, v) => st(l, 'on', v)));
    if (sv('on')) form.append(range('Stripes', () => sv('freq'), (l, v) => st(l, 'freq', v), 2, 40, 0.5, 'sf'),
      range('Stripe width', () => sv('width'), (l, v) => st(l, 'width', v), 0.1, 0.9, 0.01, 'sw'),
      range('Stripe angle', () => sv('angle'), (l, v) => st(l, 'angle', v), -90, 90, 1, 'sa'),
      range('Projector side', () => sv('yaw'), (l, v) => st(l, 'yaw', v), -80, 80, 1, 'sy'),
      range('Drift', () => sv('speed'), (l, v) => st(l, 'speed', v), -2, 2, 0.05, 'ss'),
      range('Strength', () => sv('strength'), (l, v) => st(l, 'strength', v), 0, 1, 0.01, 'sst'));
    const L = OVERLAY_DEFAULTS.laser;
    const lt = sub('laser', L), lv = k => D.laser?.[k] ?? L[k];
    form.append(toggle(' Laser slice', () => lv('on'), (l, v) => lt(l, 'on', v)));
    if (lv('on')) form.append(range('Height', () => lv('pos'), (l, v) => lt(l, 'pos', v), -1, 1, 0.01, 'lp'),
      range('Slice angle', () => lv('angle'), (l, v) => lt(l, 'angle', v), -90, 90, 1, 'la'),
      range('Line width', () => lv('width'), (l, v) => lt(l, 'width', v), 0.003, 0.1, 0.001, 'lw'),
      range('Sweep speed', () => lv('speed'), (l, v) => lt(l, 'speed', v), 0, 2, 0.05, 'ls'),
      color('Laser color', () => lv('color'), (l, v) => lt(l, 'color', v), 'lc'),
      check(' Cut away above the line', () => lv('cut'), (l, v) => lt(l, 'cut', v)));
    const C = OVERLAY_DEFAULTS.contour;
    const ct = sub('contour', C), cv = k => D.contour?.[k] ?? C[k];
    form.append(toggle(' Contour lines', () => cv('on'), (l, v) => ct(l, 'on', v)));
    if (cv('on')) form.append(range('Lines', () => cv('freq'), (l, v) => ct(l, 'freq', v), 3, 60, 1, 'cf'),
      range('Line angle', () => cv('angle'), (l, v) => ct(l, 'angle', v), -90, 90, 1, 'ca'),
      range('Line width', () => cv('width'), (l, v) => ct(l, 'width', v), 0.3, 4, 0.1, 'cw'),
      color('Line color', () => cv('color'), (l, v) => ct(l, 'color', v), 'cc'));
  }
}
