// Does: copies the pinned libraries from node_modules into app/vendor/ (three.js build + chosen addons, opentype.js,
//       fflate, qrcode-generator, plus Mediabunny unmodified from a local Mediabunny build ) and the Fontsource fonts (latin subset, 1-3
//       weights, woff2 + woff) into app/library/fonts/, writing app/library/fonts/fonts.json and app/vendor/VERSIONS.md.
// Reads: node_modules/ (after `npm install`), ../mediabunny/.
// Writes: app/vendor/, app/library/fonts/, app/library/CREDITS.md (fonts section; other sections such as 3D models are kept).
// Assumes: Node 20+; run from anywhere: `npm run vendor`. Test: node --test tests/ (vendor.test.mjs covers pickWeights).
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NM = join(ROOT, 'node_modules');
const MEDIABUNNY = join(ROOT, '..', 'mediabunny');

// three.js addons copied as needed per milestone (paths under three/examples/jsm/).
export const THREE_ADDONS = [
  'loaders/GLTFLoader.js', 'loaders/DRACOLoader.js', 'loaders/STLLoader.js', 'loaders/OBJLoader.js', 'loaders/PLYLoader.js', 'loaders/HDRLoader.js',
  'utils/BufferGeometryUtils.js', 'utils/SkeletonUtils.js', 'objects/MarchingCubes.js', 'math/MeshSurfaceSampler.js',
  'libs/draco/gltf', // Draco decoder (js + wasm) for compressed GLB and .drc files
];

// Font id -> tags (PLAN.md "Fonts"). Syncopate is left out: Apache-2.0 is not on the allowed license list.
export const FONTS = {
  condensed: ['bebas-neue', 'anton', 'oswald', 'league-gothic', 'big-shoulders-display', 'antonio', 'teko'],
  wide: ['michroma', 'krona-one', 'lexend-zetta', 'unbounded', 'syne'],
  techno: ['orbitron', 'audiowide', 'zen-dots', 'tektur', 'oxanium', 'chakra-petch', 'turret-road',
    'major-mono-display', 'wallpoet', 'exo-2', 'rajdhani'],
  lines: ['monoton', 'bungee-outline', 'bungee-hairline', 'tilt-neon', 'sixtyfour', 'workbench', 'rubik-glitch'],
  elegant: ['italiana', 'bodoni-moda', 'cormorant-garamond', 'instrument-serif', 'gloock', 'pinyon-script',
    'monsieur-la-doulaise'],
  body: ['space-grotesk', 'space-mono', 'dm-sans'],
};
const ITALIC = new Set(['bodoni-moda', 'cormorant-garamond', 'instrument-serif']);
const ALLOWED = new Set(['OFL-1.1', 'MIT', 'CC0-1.0']);

/** Weights to ship: 400 and 700 when present, else the available weight nearest each (at most 3, no repeats). */
export function pickWeights(available) {
  const ws = [...available].sort((a, b) => a - b);
  if (!ws.length) return [];
  const near = t => ws.reduce((best, w) => (Math.abs(w - t) < Math.abs(best - t) ? w : best), ws[0]);
  const out = [...new Set([near(400), near(700), ws.includes(900) && ws.length > 4 ? 900 : near(700)])];
  return out.slice(0, 3);
}

/** Sections of CREDITS.md after the fonts section (models etc.), kept when the fonts section is rewritten. */
export function otherCredits(path) {
  if (!existsSync(path)) return '';
  const text = readFileSync(path, 'utf8');
  const m = /\n## (?!Fonts)/.exec(text);
  return m ? text.slice(m.index + 1) : '';
}

function copy(from, to) {
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to, { recursive: true });
}

function version(pkg) {
  return JSON.parse(readFileSync(join(NM, pkg, 'package.json'), 'utf8')).version;
}

function vendorLibs() {
  const V = join(ROOT, 'app', 'vendor');
  // Mediabunny is kept when its source can't be read (the sandbox hides the sibling project).
  for (const d of ['three', 'opentype', 'fflate', 'qrcode']) rmSync(join(V, d), { recursive: true, force: true });
  copy(join(NM, 'three/build/three.module.js'), join(V, 'three/three.module.js'));
  copy(join(NM, 'three/build/three.core.js'), join(V, 'three/three.core.js'));
  copy(join(NM, 'three/LICENSE'), join(V, 'three/LICENSE'));
  for (const a of THREE_ADDONS) copy(join(NM, 'three/examples/jsm', a), join(V, 'three/addons', a));
  copy(join(NM, 'opentype.js/dist/opentype.min.mjs'), join(V, 'opentype/opentype.min.mjs'));
  copy(join(NM, 'opentype.js/LICENSE'), join(V, 'opentype/LICENSE'));
  copy(join(NM, 'fflate/esm/browser.js'), join(V, 'fflate/fflate.mjs'));
  copy(join(NM, 'fflate/LICENSE'), join(V, 'fflate/LICENSE'));
  copy(join(NM, 'qrcode-generator/dist/qrcode.mjs'), join(V, 'qrcode/qrcode.mjs')); // MIT license text is in the file's header
  // Mediabunny is needed from M3 (MP4). The sandbox may hide the sibling project: then copy it in by hand later.
  try {
    for (const f of ['mediabunny.min.mjs', 'mediabunny.d.ts', 'MEDIABUNNY-LICENSE']) {
      copy(join(MEDIABUNNY, f), join(V, 'mediabunny', f));
    }
  } catch (e) {
    console.warn(`Mediabunny not copied (${e.code}); kept the existing copy in app/vendor/mediabunny if there is one.`);
  }
  writeFileSync(join(V, 'VERSIONS.md'), [
    '# Vendored libraries (written by tools/vendor.mjs; do not edit by hand)',
    `- three.js ${version('three')} (MIT) from npm: build/three.module.js + three.core.js` +
      (THREE_ADDONS.length ? `; addons: ${THREE_ADDONS.join(', ')}` : ''),
    `- opentype.js ${version('opentype.js')} (MIT) from npm: dist/opentype.min.mjs`,
    `- fflate ${version('fflate')} (MIT) from npm: esm/browser.js`,
    `- qrcode-generator ${version('qrcode-generator')} (MIT) from npm: dist/qrcode.mjs`,
    '- Mediabunny 1.65.1 (MPL-2.0), copied unmodified from a local Mediabunny build ',
    '',
  ].join('\n'));
}

function vendorFonts() {
  const F = join(ROOT, 'app', 'library', 'fonts');
  rmSync(F, { recursive: true, force: true });
  const list = [];
  for (const [tag, ids] of Object.entries(FONTS)) {
    for (const id of ids) {
      const pkg = join(NM, '@fontsource', id);
      const meta = JSON.parse(readFileSync(join(pkg, 'metadata.json'), 'utf8'));
      if (!ALLOWED.has(meta.license.type)) throw new Error(`${id}: license ${meta.license.type} not allowed`);
      const styles = ITALIC.has(id) && meta.styles.includes('italic') ? ['normal', 'italic'] : ['normal'];
      const faces = [];
      for (const weight of pickWeights(meta.weights)) {
        for (const style of styles) {
          if (style === 'italic' && weight !== pickWeights(meta.weights)[0]) continue; // one italic is enough
          const base = `${id}-latin-${weight}-${style}`;
          if (!existsSync(join(pkg, 'files', `${base}.woff2`))) continue;
          for (const ext of ['woff2', 'woff']) copy(join(pkg, 'files', `${base}.${ext}`), join(F, id, `${base}.${ext}`));
          faces.push({ weight, style, woff2: `fonts/${id}/${base}.woff2`, woff: `fonts/${id}/${base}.woff` });
        }
      }
      copy(join(pkg, 'LICENSE'), join(F, id, 'LICENSE'));
      list.push({
        id: `font-${id}`, type: 'font', name: meta.family, family: meta.family, tags: [tag, meta.category], faces,
        license: meta.license.type, source: `Fontsource @fontsource/${id} ${version(`@fontsource/${id}`)}`,
        credit: meta.license.attribution,
      });
    }
  }
  writeFileSync(join(F, 'fonts.json'), JSON.stringify(list, null, 1) + '\n');
  const CREDITS = join(ROOT, 'app', 'library', 'CREDITS.md');
  writeFileSync(CREDITS, [
    '# Credits',
    'Every built-in asset, its license and its source. The font section is written by tools/vendor.mjs.',
    '',
    '## Fonts (SIL Open Font License 1.1, via Fontsource; license text in each font folder)',
    ...list.map(f => `- **${f.name}**: ${f.credit} (${f.source})`),
    '',
  ].join('\n') + otherCredits(CREDITS));
  return list;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  vendorLibs();
  const fonts = vendorFonts();
  const faces = fonts.reduce((n, f) => n + f.faces.length, 0);
  console.log(`vendored libraries; ${fonts.length} fonts, ${faces} faces`);
}
