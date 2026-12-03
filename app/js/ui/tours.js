// The five walkthroughs shown by walkthrough.js (Help → Walkthroughs): 0 Set up, 1 month post, 2 month Reel,
// 3 single event, 4 printed flyer.
// Does: lists each walkthrough's steps: a short goal, where the control is, and what to light up (target).
//       The person decides the details and clicks Next when ready; nothing is checked or done for them.
// Reads: ctx = { store, library, actions, panels, ui, … } (targets only look at ctx.store to find layers).
// Assumes: the controls in index.html, panels.js, panel3d.js, brand.js and media.js keep their ids and labels;
//          tests/tours.test.mjs checks the shape and the ids. Examples stay neutral (no real performer or series).

export const SOURCES = {
  images: { name: 'NASA Image and Video Library', url: 'https://images.nasa.gov/', license: 'public domain, no credit needed' },
  models: { name: 'NASA 3D Resources', url: 'https://science.nasa.gov/3d-resources/', license: 'free to use (NASA media guidelines)' },
  fonts: { name: 'Google Fonts', url: 'https://fonts.google.com/', license: 'SIL Open Font License, free for any use' },
};

// ---------- small helpers (DOM lookups run only in the browser, inside target functions) ----------
const $ = s => document.querySelector(s);
const link = k => `<a href="${SOURCES[k].url}" target="_blank" rel="noopener" title="Opens in a new tab">${SOURCES[k].name}</a>`;
const btn = (root, text) => () => [...document.querySelectorAll(root + ' button')].find(b => b.textContent.trim().startsWith(text)) ?? null;
/** An inspector setting by its label ("Opacity", "Add a motion", "Reveal"). */
const param = label => () => [...document.querySelectorAll('#inspector .param, #inspector label')]
  .find(n => (n.firstChild?.textContent ?? '').trim().startsWith(label)) ?? null;
const section = title => () => [...document.querySelectorAll('#inspector h2, #inspector h3')].find(n => n.textContent.trim().startsWith(title)) ?? null;
/** A brand profile field by its label; while Brand profiles is closed this lights up its title. */
const brandField = label => () => [...document.querySelectorAll('#brandForm label, #brandForm .field')]
  .find(n => (n.firstChild?.textContent ?? '').trim().startsWith(label)) ?? $('#brandBox');
/** One slot in the Event details slot list ("{artist}"), or the whole list. */
const slot = name => () => [...document.querySelectorAll('#slotHelp *')].find(n => n.children.length === 0 && n.textContent.trim() === name) ?? $('#slotHelp');
/** A layer of a kind (optionally one whose text contains a slot such as "{artist}"): the newest, or the first. */
function layer(c, type, has, first = false) {
  const ls = c.store.doc.layers.filter(l => l.type === type && (!has || (l.data?.text ?? '').includes(has)));
  return first ? ls[0] : ls.at(-1);
}
/** Light up that layer's row in the Layers list (or the whole list if it isn't there yet). */
const row = (type, has, first) => c => { const l = layer(c, type, has, first); return (l && $(`#layers li[data-id="${l.id}"]`)) ?? $('#layers'); };

// ---------- step makers ----------
const info = (title, text, target = null, extra = {}) => ({ title, text, target, ...extra });
const MINIMIZE = '<p>Each walkthrough step lights up where to look. Do it your way, then click <b>Next</b>. Tuck this card into the corner with <b>Minimize</b> while you work; click it to come back. You can also drag the card out of the way.</p>';
const EXPLORE = '<p>Take your time along the way: open each setting you meet and try its other choices. Every slider and list shows its effect on the flyer at once, and <b>↶ Undo</b> (⌘Z) takes anything back.</p>';

const pick = (name, type, has, first) => ({
  title: `Select "${name}"`,
  text: `Click the <b>${name}</b> layer in the <b>Layers</b> list on the right (it's lit up), or click it on the flyer. Its settings open below the list.`,
  target: row(type, has, first),
});
const format = (label, extra = '') => ({
  title: `Choose ${label}`,
  text: `At the top left, set <b>Format</b> to <b>${label}</b>. The dashed lines on the flyer are the <b>safe zones</b>: keep words inside them${extra || ' so Instagram\'s buttons and the profile grid don\'t cut them off'}.`,
  target: '#format',
});
const blank = {
  title: 'Start a blank flyer',
  text: 'Open the <b>File</b> menu (top bar) and click <b>Start a blank flyer</b>. It clears every layer but keeps the event details. Nothing is lost: <b>↶ Undo</b> brings the old flyer back.',
  target: '#fileBlank',
};
const getPhoto = idea => ({
  title: 'Put a background photo on',
  text: `Click <b>Library</b> at the top of the right-hand panel, open <b>Images</b> and click any picture you like${idea ? ` (${idea} work well)` : ''}. Want something new? Download one from ${link('images')} (${SOURCES.images.license}) and drop the file anywhere on the window.`,
  target: '#openLib',
});
const fillFlyer = (extra = '') => ({
  title: 'Make the photo fill the flyer',
  text: `Hold <b>⇧</b> (Shift) and drag the photo's corner handles out past the flyer's corners: with ⇧ held the picture keeps its proportions instead of stretching. Drag the middle to move it; pink lines show when it lines up with the flyer's middle or edges. In its settings, <b>Zoom</b> and <b>Focus</b> choose which part of the picture shows.${extra}`,
  target: '#canvasWrap',
});
const toBack = {
  title: 'Send the photo to the back',
  text: 'A new layer always goes on top. Click <b>↓</b> (Send back) next to the layer name until the photo is at the <b>bottom</b> of the Layers list: the bottom of the list is the back of the flyer.',
  target: btn('#inspector', '↓'),
};
const getModel = {
  title: 'Add a 3D model',
  text: `Open <b>Library</b> (right-hand panel) → <b>3D models</b>: each model shows a small picture. Click one. For something of your own, download a <b>.glb</b> or <b>.stl</b> from ${link('models')} (${SOURCES.models.license}; under about 20 MB is best) and drop it on the window.`,
  target: '#openLib',
};
const pose3d = {
  title: 'Pose and shine the 3D model',
  text: 'With the 3D layer selected, try a <b>Look</b> (chrome, hologram…), then pose it with <b>Turn</b>, <b>Tilt</b> and <b>Roll</b>. On the flyer, drag it to move it and drag its corners to resize it.',
  target: section('Pose'),
};
const addMenu = what => `Open <b>Add ▾</b> in the top bar and click <b>${what}</b>.`;
// One slot: copy it from the slot list and paste it (no typing). Several slots with words between: type them.
const textLayer = (title, slotText, extra = '') => ({
  title,
  text: /^\{[a-z_-]+\}$/.test(slotText)
    ? `${addMenu('Text')} Under <b>Event details</b>, click <code>${slotText}</code> in the slot list to copy it. Then click into the <b>Text</b> box on the right, select what's there and paste with <b>⌘V</b>. It fills in from the details, so the flyer keeps up when they change.${extra} Drag the text into place.`
    : `${addMenu('Text')} In the <b>Text</b> box on the right, replace what's there by typing <code>${slotText.replace(/\n/g, '⏎')}</code>. Words in curly brackets fill in from the event details, so the flyer keeps up when they change.${extra} Drag the text into place.`,
  target: c => (c.store.selected?.type === 'text' ? param('Text')() : $('[data-add="text"]')),
});
const tryFonts = (what, extra = '') => ({
  title: `Try fonts for ${what}`,
  text: `Next to <b>Font</b>, click <b>‹</b> and <b>›</b> to step through the fonts: the flyer changes at once. Or click <b>Aa</b> to see them all with previews in the Library. Keep the one that feels right. A ⚠ under Font means the font lacks some of your letters: pick another one.${extra}`,
  target: param('Font'),
});
const exportOpen = { title: 'Open Export', text: 'Click <b>Export…</b> at the top right. The export window opens.', target: '#export' };
const exportGo = (label, extra = '') => ({
  title: 'Proofread and save',
  text: `Choose <b>${label}</b>. Read the <b>Proofread</b> list: it shows every word on the flyer and flags typos, empty details, past dates and letters a font can't show. Fix anything, check the <b>File name</b> (suggested from the series and date), then click <b>Export</b>. The file lands in your browser's download folder.${extra}`,
  target: '#exportDialog form',
});
const waitExport = {
  title: 'Wait for the video',
  text: 'While the video is made, the <b>Export</b> button shows <b>Stop (…%)</b>. On an older Mac this takes a few minutes; clicking it stops the export. When it\'s done, the MP4 (and a cover picture) are in your download folder.',
  target: '#export',
};
const saveTpl = (asNew = false) => (asNew ? {
  title: 'Save it as a new template',
  text: `Open the <b>Templates</b> menu (top bar) and click <b>Save as a new template…</b>, so the one you started from stays as it was. Give it a name you'll recognize. It then appears under <b>Template → Mine</b>.`,
  target: '#tplSave',
} : {
  title: 'Save the design as a template',
  text: `Open the <b>Templates</b> menu (top bar) and click <b>Save</b> (or press <b>⌘S</b>). The first time, it asks for a name: pick one you'll recognize. It then appears under <b>Template → Mine</b>, and every later ⌘S updates it, like saving in a word processor.`,
  target: '#tplSaveOver',
});
const tplFile = {
  title: 'Save the template as a file',
  text: 'Open <b>Templates</b> again and click <b>Save this flyer as a template file (.flyer)…</b>. Type a file name. The <code>.flyer</code> file lands in your download folder with your photo and 3D model packed inside: a backup, or a way to take the design to another computer.',
  target: '#tplExport',
};
const tplImport = {
  title: 'Open the template file',
  text: 'Now bring it back in, the way you would on another computer: <b>Templates</b> → <b>Open a template file…</b>, and pick the <code>.flyer</code> file. Dropping the file anywhere on the window works too. As the name is already in use, the app asks <b>Replace it?</b>: Cancel keeps both.',
  target: '#tplImport',
};
const tplApply = {
  title: 'Use the opened template',
  text: 'The opened template is now chosen in the <b>Template</b> list (top bar, under <b>Mine</b>). Click <b>Apply</b>. The app asks about the event details: click <b>Keep the ones on screen</b>.',
  target: '#applyTemplate',
};
const play = {
  title: 'Watch it move',
  text: 'Click <b>▶</b> under the flyer (or press the space bar). Everything loops smoothly; <b>Length</b> sets how many seconds one loop lasts. Click again to pause.',
  target: '#play',
};
const qrAdd = {
  title: 'Add a QR code',
  text: `${addMenu('QR code')} It links to the event's <b>Link</b> by itself. Put it somewhere tidy, such as a bottom corner.`,
  target: '[data-add="qr"]',
};
const qrCheck = extra => ({
  title: 'Check and style the QR code',
  text: `Under <b>Link or text</b>, check the <b>Opens:</b> line shows the right address and fix any ⚠ warning. Then choose dots, corners and colors you like (keep dark on light, with good contrast). ${extra}`,
  target: param('Link or text'),
});

// ---------- 0 · set up: brand profile and slots ----------
const tour0 = {
  id: 'setup', title: 'Walkthrough 0 · Set up',
  summary: 'Five minutes, once: type your artist name, fonts, colors and logo into a brand profile, and learn the {slots} that put details on every flyer.',
  steps: [
    info('What you\'ll set up', `${MINIMIZE}<p>You'll set up a <b>brand profile</b>: what stays the same on every flyer (the artist name, fonts, colors, logo). Then the <b>{slots}</b> that put details on a flyer.</p>
      <p>About 5 minutes, and you only do it once.</p>`, null, { wide: true }),
    info('Make your profile', 'At the bottom of the left-hand column, click <b>Brand profiles</b> to open it, then click <b>+ New profile</b> and give it a name. The name only shows in the <b>Profile</b> list. Everything in the profile is kept in this browser, ready for every flyer.', () => $('#brandForm button.primary') ?? brandField('Profile')()),
    info('Your artist name', 'Check the <b>Artist name</b> box: type the name exactly as it should appear on flyers. It is saved as soon as you leave the box. (Working under more than one name? <b>+ Profile</b> adds another profile; the one picked under <b>Profile</b> is used on every flyer, and <b>Rename</b> changes its name.)', brandField('Artist name')),
    info('Fonts and colors (optional)', 'Choose a <b>Primary font</b> and <b>Primary color</b> (for the big title) and a <b>Secondary</b> pair (for everything else). <b>Generate</b> and new text boxes use them; <b>Use on this flyer</b> restyles the flyer on screen. Leave them on "(generator picks)" if you like surprises.', brandField('Primary font')),
    info('Your logo', 'Have a logo picture? Drop it on the window first, then choose it under <b>Logo picture</b>. Without one, your artist name in the <b>Logo font</b> is the logo. To put it on a flyer: <b>Add ▾ → Logo</b> (Generate adds it by itself).', brandField('Logo picture')),
    info('Slots: type it once, every flyer follows', 'Under <b>Event details</b> is the list of <b>slots</b>: words in curly brackets such as <code>{artist}</code> or <code>{date}</code>. Type a slot into any text on the flyer and it shows that detail. Change the detail once and the flyer follows: no retyping, no typos.', '#slotHelp'),
    info('Click a slot to copy it', 'Click <code>{artist}</code> in the list. A small <b>Copied</b> note appears: the slot is now ready to paste. (If your browser doesn\'t allow copying, the slot is selected instead: press <b>⌘C</b>.)', slot('{artist}')),
    info('Paste it into a text', `${addMenu('Text')} Click into the <b>Text</b> box on the right, select what's there and press <b>⌘V</b> to paste <code>{artist}</code>. The flyer shows your artist name.`, c => (c.store.selected?.type === 'text' ? param('Text')() : $('[data-add="text"]'))),
    info('See it follow', 'In <b>Brand profiles</b>, change the <b>Artist name</b> (add a letter, say) and click outside the box. The text on the flyer changes with it. Then put it back the way it was.', brandField('Artist name')),
    info('Your own fields', 'Need a detail the form doesn\'t have, like a ticket price? At the bottom of <b>Event details</b>, type a label under <b>My own fields</b> and click <b>+ Field</b>. It gets its own slot, such as <code>{ticket-price}</code>, and is saved with the flyer and its templates.', '#eventForm'),
    info('Done!', 'Your brand profile is ready and you know how slots work.<p><b>Walkthrough 1</b> makes a month flyer with a list of events. The full manual is under <b>?</b> → <b>Manual</b>.</p>', null, { wide: true }),
  ],
};

// ---------- 1 · multi-event Instagram post ----------
const tour1 = {
  id: 'month-post', title: 'Walkthrough 1 · Month flyer (Instagram post)',
  summary: 'A 4:5 post for four events: background photo, the artist name and month, a 3D shape, an event list with shapes between the rows, a 3D model, fonts, colors and effects. Then export it, save it as a template, apply it to a blank flyer, and open it from a file.',
  steps: [
    info('What you\'ll make', `An Instagram post for <b>four events in one month</b>: a background photo, the artist name and the month at the top, a 3D shape, a list of the events with thin shapes between them, and a 3D model.
      ${MINIMIZE}${EXPLORE}<p>About 30 minutes. The look is up to you.</p>`, null, { wide: true }),
    format('Instagram Post 4:5'),
    blank,
    info('Type the first event', 'In <b>Event details</b> on the left, fill in the <b>Event series</b> at the top (it is shared by every date), then the <b>Date</b>, <b>Start</b>, <b>End</b> and <b>Venue</b> of the first event. Your artist name comes from your brand profile (haven\'t set it up yet? <b>Walkthrough 0 · Set up</b> shows how in 5 minutes).', () => $('#seriesBox')?.closest('section')),
    info('Add the other events', 'Click <b>+ Date</b> once for each extra event and pick the day on the calendar. Each new date starts empty, apart from the event series. With two or more dates, the flyer gets an <b>Event list</b> that shows them all.', btn('#eventTabs', '+ Date')),
    info('Give each event its place and time', 'Click each date tab above the form and fill in its details: the times, the venue, the guests. <b>✕</b> removes the date shown.', '#eventTabs'),
    getPhoto(),
    fillFlyer(),
    toBack,
    info('Darken the photo a little', 'Words read better on a darker picture. Pull <b>Opacity</b> down until the photo sits back (the flyer behind it is black). You can also type an exact number in the box next to the slider.', param('Opacity')),
    textLayer('Add the artist name', '{artist}'),
    tryFonts('the artist name'),
    info('Color and glow', 'Scroll the settings on the right. Pick a <b>Color</b>, then under <b>Shadow and glow</b> try a glow or an outline until the artist name stands out.', section('Shadow and glow')),
    textLayer('Add the month', '{month}', ' It shows the first event\'s month.'),
    info('Get a font of your own', `<ol><li>Open ${link('fonts')} (new tab), find a font you like and download it. Check its license says Open Font License.</li>
      <li>Unpack the downloaded .zip: double-click it on a Mac, or right-click → <b>Extract All…</b> on Windows. Drop the font file itself, not the .zip.</li>
      <li>Drop the <b>.ttf</b> file anywhere on the window. It joins your library with a <b>Mine</b> badge.</li>
      <li>With the month selected, pick it under <b>Font</b> (or with <b>Aa</b>).</li></ol>
      <b>Case</b> and <b>Tracking</b> are worth a try too.`, param('Font')),
    info('Add a 3D shape', `${addMenu('3D')} It starts as a 3D <b>Shape</b>: pick another one in the <b>Shape</b> list (a ring, a crystal, a helix…). <b>Show</b> also offers <b>3D text</b>, which turns any words or slots, such as <code>{year}</code>, into 3D letters.`,
      c => (c.store.selected?.type === 'model' ? (param('Shape')() ?? param('Show')()) : $('[data-add="model"]'))),
    info('Shine and pose the 3D shape', 'Try a <b>Look</b> (chrome, hologram…), then a little <b>Turn</b> or <b>Tilt</b> so the 3D shows. Drag it next to the month and drag its corners to size it.', param('Look')),
    info('Style both texts at once', 'In the <b>Layers</b> list, click the artist name, then <b>⇧-click</b> the month. (Tip: double-click a name in the Layers list to rename the layer, so it\'s easy to find.) The settings now say <b>2 layers selected</b> and every change applies to both: try a shared color or glow. Click <b>Just one</b> to go back to a single layer.', '#layers'),
    pick('Event list', 'events'),
    info('Choose what each row shows', 'In <b>Each row</b>, type the details each line should show, using slots such as <code>{weekday}</code>, <code>{day}</code>, <code>{venue}</code> and <code>{time}</code>. Each <code>|</code> starts a new column. Then drag the list into place.', param('Each row')),
    tryFonts('the list', ' Then choose a text color and an accent color for the dates.'),
    info('Practice with shapes: a divider', `This part is an exercise in shapes. The event list has plain lines of its own (<b>Lines between rows</b> in its settings), but shapes give you far more freedom: any shape, color, glow or size, and each can move on its own in a Reel. ${addMenu('Shape')} In its settings, pick a <b>Shape</b> (a rectangle for a clean line, or a sparkle, an ellipse…) and give it a <b>Fill</b> color.`, c => (c.store.selected?.type === 'shape' ? param('Shape')() : $('[data-add="shape"]'))),
    info('Size and place it', 'On the flyer, drag the shape\'s corner handles (without ⇧ it can change its proportions) until it sits nicely between two rows, for example as wide as the event list and only a few pixels tall. The pink lines show when it lines up with the list\'s edges.', '#canvasWrap'),
    info('One shape per event', 'Press <b>⌘D</b> to duplicate the shape, and drag the copy under the next row (hold <b>⌘</b> while dragging to stop it snapping). For fine moves, the <b>arrow keys</b> move the selection 1 pixel, <b>⇧+arrow</b> 10. Repeat until each event has one.', '#canvasWrap'),
    info('Tie the shapes together as a set', 'Click the first shape in the <b>Layers</b> list and <b>⇧-click</b> the others. In the settings, open <b>Make a set…</b>, name it "Dividers", pick a color dot and click <b>Make set</b>. From now on one click on the set\'s chip (above the Layers list) or its dot selects all of them again. Walkthrough 2 uses this to animate them together.',
      () => $('#inspector details.setForm > summary') ?? $('#layers')),
    getModel,
    pose3d,
    info('Add an effect to the 3D model', 'With the 3D model selected, open <b>Library</b> → <b>Looks &amp; effects</b> and click one, such as a sparkle or a glow. Effects stack: each shows as a card at the bottom of the layer\'s settings, with its own sliders and an on/off box.', '#openLib'),
    info('Check the safe zones', 'Look at the dashed lines. On a post the outer strips are cut off in the profile grid, so keep the artist name and the dates inside. Open <b>Safe zones</b> in the top bar and untick a guide to hide it.', '#canvasWrap'),
    exportOpen,
    exportGo('PNG (Instagram)'),
    saveTpl(),
    tplFile,
    { ...blank, title: 'Clear the flyer', text: 'Now see the template at work. Open the <b>File</b> menu and click <b>Start a blank flyer</b>: the layers disappear, the event details stay.' },
    { ...tplApply, title: 'Apply your template', text: 'In the <b>Template</b> list (top bar), pick your template under <b>Mine</b> and click <b>Apply</b>. The app asks about the event details: click <b>Keep the ones on screen</b>. Your design comes back, filled with the details on screen.', target: '#template' },
    { ...tplImport, text: 'Now open the file, the way you would on another computer: <b>Templates</b> → <b>Open a template file…</b>, and pick the <code>.flyer</code> file (dropping it on the window works too). As the name is already in use, the app asks <b>Replace it?</b>: click <b>Cancel</b>. That keeps both, so you now have a copy with "(2)" after its name.' },
    info('Delete the copy', 'The copy is now chosen in the <b>Template</b> list. Open the <b>Templates</b> menu and click <b>Delete the chosen template</b>, then confirm. Your original template stays. (On another computer you wouldn\'t have the original, and opening the file is all it takes.)', '#tplDelete'),
    info('Done!', 'You made a month flyer, saved it as a picture to post, saved the design as a template and as a file, applied it to a blank flyer, and opened it from the file.<p><b>Walkthrough 2</b> turns this design into an animated Reel. The full manual is under <b>?</b> → <b>Manual</b>.</p>', null, { wide: true }),
  ],
};

// ---------- 2 · the same design as a Reel ----------
const tour2 = {
  id: 'month-reel', title: 'Walkthrough 2 · Month flyer as a Reel',
  summary: 'Turn the multi-event template into a 9:16 Reel: make the 3D model and the texts move, animate all the dividers at once, pick the cover, export the MP4 and save it as a Reel template.',
  steps: [
    info('What you\'ll make', `The month flyer from Walkthrough 1 as an <b>animated Instagram Reel</b>: the 3D model moves, the texts appear one after another, the dividers slide in together, and the photo comes alive. Then export the MP4 and save it as a Reel template.
      ${MINIMIZE}<p>If you haven't done Walkthrough 1, any multi-event template of yours works.</p>`, null, { wide: true }),
    info('Open your multi-event template', 'In the <b>Template</b> list (top bar), pick your multi-event template under <b>Mine</b> and click <b>Apply</b>. If it\'s already on screen, just click Next.', '#template'),
    format('Instagram Reel 9:16'),
    info('Fit everything into the Reel', 'The flyer stretched to the taller shape. Drag each layer back into place, keeping words inside the dashed <b>Reel safe area</b>: Instagram covers the top, the bottom (caption) and a strip on the right (the like and share buttons). Hold ⇧ while dragging a corner to fix anything squashed.', '#canvasWrap'),
    pick('3D model', 'model'),
    info('Set the 3D model moving', 'Scroll down to <b>Motion (Reels)</b>. Under <b>Add a motion</b>, try <b>Turntable</b> (spins the model), <b>Float</b> or <b>Sway</b>. Each motion appears as a small card with its own <b>Strength</b> and <b>Times per loop</b>; several can be on at once. Press <b>▶</b> under the flyer to watch (and again to pause).', param('Add a motion')),
    info('Give it an entrance', 'Scroll down to <b>Motion (Reels)</b> and choose a <b>Reveal</b>, such as a zoom or a rise. <b>Starts at</b> and <b>Takes</b> set when it begins and how long it lasts, in seconds.', section('Motion (Reels)')),
    info('Make its effect pulse', 'At the bottom, in an effect card (add one from <b>Browse Looks and effects…</b> if there isn\'t one), click <b>∿</b> next to one of its sliders and choose <b>Swing back and forth</b>. The ∿ turns orange: that setting now moves as the Reel plays.', section('Effects and Looks')),
    pick('Artist name', 'text', '{artist}'),
    info('Bring the artist name in', 'In <b>Motion (Reels)</b>, choose a <b>Reveal</b> for the artist name (typewriter and glitch spell text out). Tick <b>Hide again at the end</b> so the loop starts over cleanly.', param('Reveal')),
    pick('Month', 'text', '{month}'),
    info('Bring the month in after the artist name', 'Choose a <b>Reveal</b> for the month and set <b>Starts at</b> a little later than the artist name, so they arrive one after the other. Type an exact time in the box next to the slider if that\'s easier.', param('Reveal')),
    info('Keep the texts gently moving', 'In the <b>Layers</b> list, ⇧-click the artist name and the month (or click <b>Select all … text layers</b> in the settings). Under <b>Add a motion</b>, pick one for both at once, such as <b>Float</b> or <b>Drift</b>. <b>Just one</b> goes back to a single layer.', '#layers'),
    info('Select all the dividers', 'Click the <b>Dividers</b> chip above the Layers list (or the color dot next to any of them). All the dividers are selected, and the settings say how many.', () => $('#setChips .setChip') ?? $('#layers')),
    info('Animate them all at once', 'Every change now goes to every divider. In <b>Motion (Reels)</b>, choose a <b>Reveal</b> such as a wipe, and set <b>Starts at</b> just after the month. Or click <b>∿</b> next to <b>Opacity</b>, choose <b>Go from A to B</b> and set <b>From</b> and <b>To</b>. Press ▶ to watch them arrive together.', param('Reveal')),
    info('Let them arrive one after another', 'Want a ripple instead? Click one divider in the Layers list and move its <b>Starts at</b> a little later; do the same for the next one, a little later again. Changed your mind? <b>↺</b> next to Animate resets one setting; <b>Reset all motion</b> under Motion (Reels) clears the layer (or all the selected ones).', '#layers'),
    pick('Background photo', 'image', null, true),
    info('Bring the photo to life', 'Open <b>Library</b> → <b>Looks &amp; effects</b> and add an effect that moves by itself, such as a shimmer. Its card at the bottom of the settings has sliders to tune it.', '#openLib'),
    play,
    info('Pick the cover frame', 'The cover is the still Instagram shows in your grid. Pause, drag the time slider to a moment where everything is showing, then click <b>Cover = this frame</b>.', '#setCover'),
    exportOpen,
    exportGo('MP4 video (Reel, loops)'),
    waitExport,
    saveTpl(true),
    info('Done!', 'Your Reel is in your download folder. Add the music in Instagram when you post. Reel templates remember the 9:16 shape, so applying this one later opens it as a Reel straight away.<p><b>Walkthrough 3</b> builds a single-event flyer from scratch and reuses it for the next event.</p>', null, { wide: true }),
  ],
};

// ---------- 3 · single event, reused for the next one ----------
const tour3 = {
  id: 'single-event', title: 'Walkthrough 3 · Single-event flyer, reused',
  summary: 'One event: background photo, two design elements, a 3D model, the artist name and event name, a QR code for the link. Save it as a template, open it again, then edit it for the next event with a new 3D model and movement.',
  steps: [
    info('What you\'ll make', `A flyer for <b>one event</b>: a photo, two design elements, a 3D model, the artist name, the event name and a QR code for the event link. You save it as a template, then reuse it for the <b>next</b> event with a new model and some movement.
      ${MINIMIZE}<p>It's made as a Reel so the movement shows. For a still post, pick Instagram Post instead; everything else is the same.</p>`, null, { wide: true }),
    format('Instagram Reel 9:16'),
    blank,
    info('Type the event', 'In <b>Event details</b>, fill in the <b>Event or series name</b>, date, times and venue. Put the ticket or info page in <b>Link</b>: the QR code uses it later.', '#eventForm'),
    getPhoto('galaxies or nebulas'),
    fillFlyer(),
    toBack,
    info('Design element 1', `${addMenu('Shape')} Make it your own: a <b>Shape</b> such as a ring, a color and some glow. Put it where it frames the 3D model.`, '[data-add="shape"]'),
    info('Design element 2', 'Add another <b>Shape</b> in a different style, a small sparkle for example. Press <b>⌘D</b> to duplicate it and scatter a few copies; hold ⇧ on a corner to resize one without squashing it.', '[data-add="shape"]'),
    getModel,
    pose3d,
    textLayer('Add the artist name', '{artist}'),
    tryFonts('the artist name', ' Then give it a color, and a glow under <b>Shadow and glow</b>.'),
    textLayer('Add the event name', '{series}'),
    info('Style the event name', 'Use a different font from the artist name (‹ ›, or <b>Aa</b>), then try an <b>Outline</b>, a <b>Color blend</b>, or an <b>Echo</b> (copies stepping away behind the text) for a bolder look.', section('Outline')),
    info('Bend or turn a text', 'Under <b>Direction</b>, drag <b>Curve</b> to the right to arch the text like a rainbow, or left to bend it like a smile. The <b>Turn</b> buttons under Rotation stand a text on its side. Use as much or as little as you like.', param('Curve')),
    qrAdd,
    qrCheck('<b>Test-scan it with your phone before posting.</b>'),
    saveTpl(),
    tplFile, tplImport, tplApply,
    info('Edit it for the next event', 'Now reuse the design for next week. In <b>Event details</b>, change the <b>Date</b>. Every text on the flyer (and the QR code) updates by itself.', '#eventForm'),
    pick('3D model', 'model'),
    info('Swap in a new 3D model', `Click the <b>Model</b> button in the settings (it says "… change…") and pick another model in the Library. Or drop a new file from ${link('models')} on the flyer while the layer is selected: it keeps the pose and look.`, param('Model')),
    info('Animate the new model', 'In <b>Motion (Reels)</b>, pick <b>Turntable</b> under <b>Add a motion</b> for a spin, or click <b>∿</b> next to any slider (such as <b>Tilt</b>) to make that setting move. Then choose a <b>Reveal</b> just above it.', param('Add a motion')),
    pick('Event name', 'text', '{series}'),
    info('Animate the event name', 'Choose a <b>Reveal</b> in <b>Motion (Reels)</b> and a <b>Starts at</b> time so it arrives after the model. Tick <b>Hide again at the end</b> for a clean loop.', param('Reveal')),
    play,
    exportOpen,
    exportGo('MP4 video (Reel, loops)'),
    waitExport,
    info('Done!', 'You built a single-event flyer with a QR code, saved and reopened it as a template, and reused it for the next event with a new model and movement. Next week, apply your template, keep the event details on screen or change the date, and export.<p><b>Walkthrough 4</b> makes a printed flyer. Everything else is in the manual: <b>?</b> → <b>Manual</b>.</p>', null, { wide: true }),
  ],
};

// ---------- 4 · printed flyer (US Letter PDF) with a QR code ----------
const tour4 = {
  id: 'print', title: 'Walkthrough 4 · Printed flyer',
  summary: 'A US Letter flyer to print or hand to a print shop: photo to the edges, artist name, event, date and venue, and a QR code people can scan from the paper. Export a PDF and test-print it.',
  steps: [
    info('What you\'ll make', `A <b>printed flyer</b> on US Letter paper (8.5 × 11 in): a photo to the edges, the artist name, the event, date, time and venue, and a <b>QR code</b> people scan with their phone to get the link. You export a PDF and print a test copy.
      ${MINIMIZE}<p>About 20 minutes.</p>`, null, { wide: true }),
    format('US Letter print', ' so the printer\'s margins and the trim don\'t cut them off'),
    info('Bleed for a print shop', 'Printing at a shop that trims the paper? Open <b>Safe zones ▾</b> and tick <b>Bleed 0.125"</b>: the flyer gets an extra eighth of an inch on every side that is cut away, so no white edge shows. Printing at home? Leave it off.', '#safeMenu'),
    blank,
    info('Type the event', 'In <b>Event details</b>, fill in the date, times, venue and address. Put the ticket or info page in <b>Link</b>: the QR code uses it.', '#eventForm'),
    getPhoto('bright, simple pictures'),
    fillFlyer(' With bleed on, pull the photo past the outer dashed line so it reaches the cut edge.'),
    toBack,
    textLayer('Add the artist name', '{artist}'),
    tryFonts('the artist name'),
    textLayer('Add the event name', '{series}'),
    textLayer('Add the date and time', '{weekday}, {month} {dayth}\n{start} – {end}', ' Press Return for the second line.'),
    textLayer('Add the venue', '{venue}\n{address}'),
    info('Make it readable on paper', 'On paper, people read from further away than on a phone. Make the date and venue big enough, give light text a dark <b>Outline</b> or a shadow over a busy photo, and keep everything inside the inner dashed line. Line texts up by dragging until the pink guides show.', section('Outline')),
    qrAdd,
    qrCheck('On paper, make it at least about 1 inch (2.5 cm) wide so phones can read it from arm\'s length.'),
    exportOpen,
    exportGo('PDF (print)', ' With bleed on, tick <b>Crop marks</b> so the print shop sees where to cut.'),
    info('Print a test copy', 'Open the PDF and print it at <b>Actual size</b> (or 100 %), not "Fit to page". Check the colors (paper prints darker than a screen shows) and scan the QR code from the paper with your phone. Fix anything and export again.', null),
    saveTpl(),
    info('Done!', 'You made a printed flyer with a QR code, exported it as a PDF and checked it on paper. Next time, apply your print template, change the event details and export.<p>Everything else is in the manual: <b>?</b> → <b>Manual</b>.</p>', null, { wide: true }),
  ],
};

export const TOURS = [tour0, tour1, tour2, tour3, tour4];
