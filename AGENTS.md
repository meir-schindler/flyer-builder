# AGENTS.md: how an AI agent makes flyers and animations with Flyer Builder

Read this first if you are an AI coding or browser agent asked to design a flyer, a moving Instagram Reel, or a print poster with this project. (Claude Code reads `CLAUDE.md`, which points here; Codex, Cursor, Copilot and others read this file directly.)

## What this is
A browser app with no build step and no server code. `app/` is the whole site: plain ES modules, libraries pinned in `app/vendor/`. A flyer is a JSON **document** made of **layers**; the app renders it with Canvas 2D and WebGL 2 (three.js) and exports:
- **PNG / JPEG**: Instagram Post 4:5 (1080×1350) and others
- **MP4**: Instagram Reel 9:16 (1080×1920), loops cleanly (WebCodecs H.264 via Mediabunny; Chrome works best)
- **PDF**: US Letter print, 300 dpi, optional bleed and crop marks

Nothing leaves the browser: the user's own pictures, fonts and templates live in the browser's IndexedDB.

## Set up (once)
```bash
npm install          # pinned fonts and libraries (devDependencies only)
npm run vendor       # copies the fonts into app/library/fonts/ (the repo ships without fonts)
npm test             # 160+ unit tests, Node 20+
```
Run: `python3 -I tools/serve.py app 8020`, then open http://localhost:8020 (macOS: double-click `Start Flyer Builder.command`). It must be served over http(s), not opened as a file. MP4 export needs `localhost` or `https://`.

The repository ships **without pictures, 3D models, light maps or templates**. Everything procedural works without them: backgrounds (stars, nebula, aura, gradient), 11 built-in 3D shapes, 3D text, chrome/hologram/wireframe looks, effects, QR codes and all animation. Add your own files by dropping them on the flyer (they go into the "Mine" library), or put them in `app/library/` and list them in `app/library/manifest.json` (see "Adding built-in assets" below).

## The fastest route: write a template JSON
A template is one JSON file. Start from `examples/neon-pulse-reel.template.json` (asset-free, animated, verified to render). Then either:
- **By hand in the app:** Template menu → **Open a template file…** → pick the .json → **Apply** → **Export…**; or
- **By script in the page** (browser agents, DevTools console, Playwright `page.evaluate`):
```js
const { checkTemplate, fromTemplate } = await import('./js/core/doc.js');
const c = checkTemplate(templateObject);            // { ok, error, template }
if (!c.ok) throw new Error(c.error);
flyer.store.replace(fromTemplate(c.template, 'reel')); // format id: see Formats; the preview redraws, Undo works
```
`window.flyer` = `{ store, pipeline, library, … }`. Read the current flyer with `flyer.store.doc`; change it with `flyer.store.change(doc => { … })` or replace it with `flyer.store.replace(doc)`. Note: the app autosaves the open flyer, so `replace` overwrites the user's current work; keep `JSON.stringify(flyer.store.doc)` first if it matters.

### Exporting by script
```js
const { exportFlyer } = await import('./js/export/export.js');
const { exportVideo } = await import('./js/export/video.js');
const d = flyer.store.doc;
const env = time => ({ event: d.events[0], events: d.events, version: flyer.library.version, palette: d.palette,
  time, seed: d.seed ?? 1, duration: d.duration, fps: d.fps, getImage: s => flyer.library.getImage(s),
  placeholders: false, library: flyer.library });
const png = await exportFlyer(flyer.pipeline, d, env(6), flyer.library, { kind: 'png' }); // { blob, name, w, h }; kind: png | jpeg | pdf
const mp4 = await exportVideo(flyer.pipeline, d, env(0), flyer.library, { onProgress: p => {} }); // { blob, name, … }, Reels
```
Or click **Export…** in the top bar and pick the kind; downloads are ordinary browser downloads.

**Check motion by comparing frames**: render at two different `time` values and compare the pixels. A layer that has motion settings but renders the same at both times is not moving.

## The document format (cheat sheet)
Source of truth: `app/js/core/doc.js` (layer defaults, `fromTemplate`, `checkTemplate`), `app/js/core/anim.js` (reveals, tracks), `app/js/core/motion.js` (motions), `app/js/render/effects.js` (effects, background kinds), `app/js/render/shapes3d.js`, `app/js/render/materials3d.js`.

**Geometry is resolution-free:** `x, y` = centre, `w, h` = size, all as fractions of the canvas (0–1); text `size` is a fraction of canvas height. So one template fits every format. Layers are listed bottom first.

Template top level: `kind: "flyer-builder-template"`, `version: 1`, `name`, `format` (`"reel"` keeps 9:16, omit to fit any format), `duration` (seconds per loop, Reels), `cover` (second used as the Reel cover), `background` (hex), `palette` (5 hex: dark, main, accent, hot, light), `events` (see below), `fields` (custom fields), `globalEffects`, `layers`, optional `multi` (layout used when there are 2+ events) and `textStyles`.

Every layer: `type`, `name`, `x`, `y`, `w`, `h`, `rotation` (degrees), `opacity`, `blend`, `visible`, `locked`, `effects: [{ effect, params }]`, `data: { … }`, plus optional motion (below).

| type | key `data` fields |
|---|---|
| `text` | `text` (with slots like `{series}`), `font`, `weight`, `size`, `color`, `align`, `fit: "box"`, `case: "upper"`, `tracking`, `lineHeight`, `glow`, `shadow` |
| `shape` | `shape`: rect, ellipse, ring, line, `fill`, `glow`, `glowColor` |
| `image` | `src: "lib:images/x.png"` (built-in) or `"mine:<sha256>"` (user's own), `fit: contain / cover` |
| `model` (3D) | `source: shape / text / file`; `shape`: sphere, arc, torus, torusKnot, capsule, icosahedron, crystal, blob, ribbon, helix, metaballs; `text`, `font` (3D text); `src` (file); `look`: chrome, iridescent, matcap, toon, hologram, xray, wireframe, points, original; `envPreset`: neon, studio, horizon; `yaw`, `pitch`, `roll`, `zoom`, `roughness`, `exposure`, `tint` |
| `background` | `kind`: stars, nebula, aura, gradient, solid; colors `c1`, `c2`, `c3` |
| `events` | an event list or month grid: `mode: list / grid`, `row: "{wd} {day}\|{venue}\|{start}"`, `font`, `size`, `color`, `accent` |
| `qr` | `text: "{link}"`, `dots`, `eyes`, `color`, `color2`, `bgColor`, `bg`, `logo` |

**Event slots** (filled from the event form): `{artist} {series} {date} {date_long} {date_short} {weekday} {wd} {month} {mon} {day} {dayth} {year} {time} {start} {end} {venue} {address} {guests} {guests_line} {guests_detail} {link} {link-qr} {notes}`, plus custom fields by their slot name. An event: `{ series, date: "YYYY-MM-DD", start: "21:00", end, venue, address, link, notes, guests: [{ name }], custom: {} }`.

**Formats** (`app/js/core/formats.js`): `post-4x5`, `post-4x5-lg`, `post-3x4`, `reel`, `letter` (print, `bleed: true` adds 0.125″), `custom`.

**Effects** (`effects: [{ effect: "glow", params: {…} }]`): glow, glints, duotone, chrome, stripes, laser, rgbsplit, scanlines, glitch, jitter, halftone, grain, warp, mirror, adjust, shimmer, leds, linegrow, fillgrow, neontrace, cutout. Parameter names and ranges: `EFFECTS` in `app/js/render/effects.js`.

### Animation (Reels): three layers of control
1. **Reveal** `anim: { in, delay, dur, out, amount }`: `in` = fade, rise, zoom, typewriter (text only), flicker, glitch, wipe. Seconds.
2. **Motions** (looping presets) `motions: [{ id }]`: spin, turntable (3D), axisspin (3D), sway, pulse, float, drift, breathe, flicker. Optional `strength`, `cycles`.
3. **Tracks** (animate any number or color setting) `tracks: { "<setting path>": track }`, e.g. `"rotation"`, `"dx"`, `"dy"`, `"scale"`, `"opacity"`, `"data.yaw"`, `"data.color"`:
   - number: `{ mode: "swing" | "go" | "ab" | "flicker", min, max, amount, cycles, reverse, from, to, start, dur, ease: "inout" | "out" | "in" | "steady" }`
   - color: `{ kind: "color", mode: "hue" | "swing" | "ab", from, to, cycles }`
   Whole-number `cycles` loop seamlessly at `duration`. `dx`, `dy` are shares of the flyer; `scale` 1 = as drawn.

**Place on surface**: `surface: { mode: "sphere", cx, cy, r, turn, tilt, lean, follow: "@<layer index>" }` wraps a flat layer onto a 3D sphere that a model layer carries (see `app/js/core/surface.js`).

## Rules that keep output good
- Keep text inside the platform safe zones (`safeZones()` in `formats.js`); the app's **Proof** step checks typos, missing slot values and contrast. Text at least `MIN_SIZES` in `app/js/core/generator.js`.
- At most one heavy bloom (`glow`) effect on slow machines; the generator's `budget()` shows the cost.
- Assets you add must be OFL, MIT, CC0, CC BY or public domain, credited in `app/library/CREDITS.md`; CC BY items need a visible credit line on the flyer.
- Target browsers: Safari 17+ and Chrome on macOS 12 with WebGL 2 (no WebGPU, no File System Access API). Check `VideoEncoder.isConfigSupported` before MP4 export (`pickCodec` in `video.js` does).

## Adding built-in assets
Put files in `app/library/images/`, `models/` (glb, gltf, stl, obj, ply, drc) or `env/` (.hdr), then list them in `app/library/manifest.json` under `images`, `models` or `environments` as `{ "id", "name", "file": "images/x.png", "license", "source", "credit" }`. Templates go in `app/library/templates/` and under `templates` as `{ "id", "name", "file": "templates/x.json" }`; a template with id `tpl-deep-space-reel` opens on first visit (`FIRST_START_TEMPLATE` in `app/js/core/start.js`); without it a generated flyer opens.

## Changing the code
- No bundler: edit files in `app/`, reload. Pure logic lives in `app/js/core/` and is unit-tested in Node (`tests/*.test.mjs`); rendering is in `app/js/render/`, UI in `app/js/ui/`, entry point `app/js/main.js`.
- Add or update a test with every change and run `npm test`. Five tests are skipped in this public copy because they need the original built-in library.
- Libraries are pinned in `package.json` and copied by `npm run vendor`; don't edit `app/vendor/` by hand.
