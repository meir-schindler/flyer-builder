# Flyer Builder

A browser app for designing event flyers, with 3D, effects and looping animation:
- **Instagram Reel 9:16**: MP4 video that loops cleanly, plus a cover image
- **Instagram Post 4:5** (1080×1350, or large 1350×1687) and **Instagram Post 3:4** (1080×1440): PNG or JPEG
- **US Letter print**: PDF at 300 dpi with optional bleed and crop marks
- **Custom size**: any width and height in pixels

A design adapts when you switch sizes: layers keep their place as a share of the flyer.

No build step, no account, no server code: everything runs in the browser, and your own pictures, fonts and templates stay in your browser's storage.

## Run it
1. Get the files: click the green **Code** button at the top of this page → **Download ZIP**, then double-click the ZIP to unpack it (or `git clone` the repository).
2. Install [Node.js](https://nodejs.org) 20 or newer and Python 3.
3. Open a terminal in the unpacked folder and run:
   ```bash
   npm install
   npm run vendor
   ```
   (`npm run vendor` copies three free starter fonts (Michroma, Tektur and Monoton, the ones the first flyer uses) into `app/library/fonts/`. Add more by dropping font files onto the flyer, or list more [Fontsource](https://fontsource.org) fonts in `tools/vendor.mjs` and `package.json`.)
4. Start the local server and open http://localhost:8020:
   ```bash
   python3 -I tools/serve.py app 8020
   ```
   On a Mac you can double-click `Start Flyer Builder.command` instead.

To put it on a website, upload the contents of `app/` (including the hidden `.htaccess` file) to any static web host. MP4 export needs `https://`.

## What's included and what isn't
This repository contains the code only. **No pictures, 3D models, light maps or templates are included.** Procedural backgrounds, built-in 3D shapes, 3D text, effects, QR codes and all animation work out of the box. Add your own files by dropping them onto the flyer, or see `AGENTS.md` → "Adding built-in assets". Only use assets you have the rights to (OFL, MIT, CC0, CC BY or public domain work well) and credit them in `app/library/CREDITS.md`.

An example animated Reel template that needs no assets: `examples/neon-pulse-reel.template.json` (Template menu → **Open a template file…** → **Apply**).

## Using it with an AI agent
`AGENTS.md` explains the flyer format, the animation settings and how to load and export flyers by script, so an agent (Claude Code, Codex, Cursor and others) can design and export on your behalf. `CLAUDE.md` points Claude Code to it.

## Browser support
Chrome or Safari 17+ with WebGL 2. MP4 export uses WebCodecs (best in Chrome).

## Tests
```bash
npm test
```

## Third-party code
Pinned in `app/vendor/` with their licenses: three.js, opentype.js, fflate, qrcode-generator (MIT) and Mediabunny (MPL-2.0). Fonts come from Fontsource under the SIL Open Font License.

## License
GPL-3.0 (see `LICENSE`): anyone may use, change and share Flyer Builder. If you share a changed version, share its code under the same license. The libraries in `app/vendor/` keep their own licenses.
