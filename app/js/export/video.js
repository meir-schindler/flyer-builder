// MP4 export for Reels: renders the loop frame by frame (t = i / fps, so the result never depends on the Mac's speed),
// encodes H.264 with WebCodecs and writes an MP4 with Mediabunny. No audio (the music is added in Instagram).
// Reads: doc.duration, doc.fps, doc.cover. Writes: nothing; returns { blob, name, ... } for the caller to download.
// Assumes: WebCodecs VideoEncoder (Safari 16.4+, Chrome 94+); it checks isConfigSupported first and reports
//          'no-encoder' when no H.264 profile works, so the caller can fall back to the cover PNG.
import { Output, Mp4OutputFormat, BufferTarget, CanvasSource } from 'mediabunny';
import { formatSize } from '../core/formats.js';
import { DEFAULT_DURATION, DEFAULT_FPS, coverTime } from '../core/anim.js';
import { exportFlyer, fileBase, waitForAssets } from './export.js';

export const VIDEO_BITRATE = 10e6; // ~10 Mbps, as PLAN.md says; Instagram re-encodes anyway
// H.264 level 4.0 fits 1080×1920 at 30 fps; 60 fps needs level 4.2. Tried in order: High, Main, Baseline (constrained).
const CODECS = [['avc1.640028', 'High'], ['avc1.4D4028', 'Main'], ['avc1.42E028', 'Baseline']];
const CODECS_60 = [['avc1.64002A', 'High'], ['avc1.4D402A', 'Main'], ['avc1.42E02A', 'Baseline'], ...CODECS];

/** First H.264 profile this browser can encode at W×H, or null. */
export async function pickCodec(W, H, fps = DEFAULT_FPS, bitrate = VIDEO_BITRATE) {
  if (typeof VideoEncoder === 'undefined') return null;
  for (const [codec, name] of fps > 30 ? CODECS_60 : CODECS) {
    try {
      const r = await VideoEncoder.isConfigSupported({ codec, width: W, height: H, bitrate, framerate: fps });
      if (r.supported) return { codec, name };
    } catch { /* try the next profile */ }
  }
  return null;
}

/** The cover image: the frame at doc.cover (or just after the last reveal), as a PNG. */
export async function exportCover(pipeline, doc, env, library) {
  const r = await exportFlyer(pipeline, doc, { ...env, time: coverTime(doc) }, library, { kind: 'png' });
  return { ...r, name: r.name.replace(/\.png$/, '-cover.png') };
}

/** Render and encode the whole loop. opts: { onProgress(fraction), isCanceled() }. Returns null when canceled. */
export async function exportVideo(pipeline, doc, env, library, opts = {}) {
  await waitForAssets(doc, library);
  const size = formatSize(doc.format);
  const W = size.w & ~1, H = size.h & ~1; // H.264 needs even sizes
  const fps = doc.fps ?? DEFAULT_FPS, D = doc.duration ?? DEFAULT_DURATION, frames = Math.round(D * fps);
  const pick = await pickCodec(W, H, fps);
  if (!pick) throw Object.assign(new Error('This browser has no H.264 video encoder for this size.'), { code: 'no-encoder' });
  if (W > pipeline.maxTexture || H > pipeline.maxTexture) throw new Error(`This graphics card handles at most ${pipeline.maxTexture} px per side.`);

  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  // The frames are drawn on the app's own WebGL canvas (preserveDrawingBuffer is on), so the capture reads them directly.
  const source = new CanvasSource(pipeline.renderer.domElement, { codec: 'avc', bitrate: VIDEO_BITRATE, fullCodecString: pick.codec,
    keyFrameInterval: 1, latencyMode: 'quality' });
  output.addVideoTrack(source, { frameRate: fps });
  await output.start();
  pipeline.clearCache();
  const t0 = performance.now();
  try {
    for (let i = 0; i < frames; i++) {
      if (opts.isCanceled?.()) { await output.cancel(); return null; }
      pipeline.preview(doc, W, H, { ...env, time: i / fps, placeholders: false }); // static layers stay cached at full size
      await source.add(i / fps, 1 / fps);
      opts.onProgress?.((i + 1) / frames);
      if (i % 15 === 14) await new Promise(r => setTimeout(r, 0)); // let the page show progress
    }
    await output.finalize();
  } finally {
    pipeline.clearCache();
  }
  const blob = new Blob([output.target.buffer], { type: 'video/mp4' });
  return { blob, name: `${fileBase(doc)}.mp4`, w: W, h: H, codec: pick.name, frames, seconds: D, ms: performance.now() - t0 };
}
