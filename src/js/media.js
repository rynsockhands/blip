/* Files the person has added: opening them, reading pictures and sound out of them, thumbnails and sound shapes. */
import * as MB from '../lib/mediabunny.js';
export { MB };
export const media = new Map();
const listeners = new Set(); export const onMedia = f => listeners.add(f); const tell = m => { for (const f of listeners) f(m); };

/* A file is either one the browser handed over, or, in the Windows app, one read straight from disk through an address. */
export const source = (f, mb) => f.url ? new MB.CustomSource({ getSize: () => f.size, maxCacheSize: mb * 2 ** 20, prefetchProfile: 'fileSystem', read: async (a, b) => { const r = await fetch(f.url, { headers: { range: `bytes=${a}-${b - 1}` } }); if (!r.ok) throw new Error('The recording can\u2019t be read. Was it moved?'); return new Uint8Array(await r.arrayBuffer()); } }) : new MB.BlobSource(f, { maxCacheSize: mb * 2 ** 20 });
export const blobOf = async f => f.url ? (await fetch(f.url)).blob() : f;

export const KINDS = 'video/*,audio/*,image/*,.mkv,.mov,.webm,.mp4,.ts,.m4a,.flac,.srt,.vtt';
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };

export async function open(file, id) {
  const m = { id, name: file.name.replace(/\.[^.]+$/, ''), file, size: file.size, kind: '', dur: 0, w: 0, h: 0, rot: 0, fps: 0, audio: [], t0: 0, peaks: [], thumbs: new Map(), poster: null, note: '' };
  if (/^image\//.test(file.type) || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(file.name)) {
    m.img = await createImageBitmap(await blobOf(file)); m.kind = 'image'; m.w = m.img.width; m.h = m.img.height; m.dur = 5;
    const k = 240 / Math.max(m.w, m.h), c = canvas(m.w * k, m.h * k); c.getContext('2d').drawImage(m.img, 0, 0, c.width, c.height); m.poster = c;
    media.set(id, m); return m;
  }
  const input = new MB.Input({ formats: MB.ALL_FORMATS, source: source(file, 64) });
  if (!await input.canRead()) throw new Error('This file type can\u2019t be opened');
  const v = (await input.getVideoTracks())[0], auds = await input.getAudioTracks();
  if (v && await v.canDecode()) {
    m.video = v; m.kind = 'video'; m.codec = await v.getCodecParameterString().catch(() => '') || ''; m.rot = await v.getRotation(); m.w = await v.getDisplayWidth(); m.h = await v.getDisplayHeight();
    try { const f = await v.computeFrameRateMetrics({ targetPacketCount: 120 }); m.fps = f.bestGuessFrameRate || 0; } catch { /* below */ }
    if (!(m.fps > 0)) m.fps = await rate(v);
  } else if (v) m.note = 'The picture uses a format this computer can\u2019t play (' + ((await v.getCodec()) || 'unknown') + ').';
  for (const a of auds) if (await a.canDecode()) m.audio.push({ track: a, name: (await a.getName()) || '' });
  if (!m.video && !m.audio.length) throw new Error(m.note || 'No picture or sound could be read from it');
  if (!m.video) m.kind = 'audio';
  const tracks = [m.video, ...m.audio.map(a => a.track)].filter(Boolean);
  m.t0 = Math.max(0, await (m.video || m.audio[0].track).getFirstTimestamp()); m.dur = 0;
  for (const t of m.video ? [m.video] : tracks) m.dur = Math.max(m.dur, await t.computeDuration() - m.t0);
  media.set(id, m);
  if (m.video) { const v2 = (await new MB.Input({ formats: MB.ALL_FORMATS, source: source(file, 16) }).getVideoTracks())[0]; m.keys = new MB.EncodedPacketSink(v2); m.sink = new MB.CanvasSink(v2, m.w > m.h ? { width: 192, height: Math.round(192 * m.h / m.w), fit: 'fill' } : { height: 160, width: Math.max(2, Math.round(160 * m.w / m.h)), fit: 'fill' }); nearKey(m, Math.min(.5, m.dur / 3)).then(r => { if (r) { m.poster = r.canvas; tell(m); } }).catch(() => {}); }
  shapes(m); return m;
}
async function rate(v) {
  let n = 0, a = 0, b = 0; for await (const p of new MB.EncodedPacketSink(v).packets()) { if (!n) a = p.timestamp; b = Math.max(b, p.timestamp); if (++n > 90) break; }
  return n > 1 && b > a ? (n - 1) / (b - a) : 30;
}

/* ---------- moving pictures ---------- */
/* Without a graphics card, handing whole frames to WebGL is far too slow. Then the raw brightness and color planes are used instead. */
export const mode = { raw: false };
const PLANES = { I420: 3, NV12: 2 };
/* Keeps one frame ready for one clip. Ask for a time with go(); the newest request always wins. */
export class Reader {
  constructor(m) { this.m = m; this.sink = new MB.VideoSampleSink(m.video); this.keys = new MB.EncodedPacketSink(m.video); this.cur = null; this.next = null; this.it = null; this.n = 0; this.raw = null; this.bufs = [null, null]; }
  go(t) { this.target = clampT(t, this.m); return this.work ??= this.run().catch(e => { if (!this.dead) console.warn('blip: could not read a frame', e); }).finally(() => { this.work = null; }); }
  async run() { let t; do { t = this.target; await this.step(t + this.m.t0); } while (t !== this.target && !this.dead); }
  /* a frame becomes the current one; its planes are copied out first when there is no graphics card */
  async show(s, copy = true) {
    let raw = null;
    if (mode.raw && PLANES[s.format]) {
      if (!copy) { this.cur?.close(); this.cur = s; return; }
      const z = s.allocationSize(), k = this.n & 1; if (this.bufs[k]?.byteLength !== z) this.bufs[k] = new Uint8Array(z);
      try { const planes = await s.copyTo(this.bufs[k]); if (this.dead) return s.close(); raw = { buf: this.bufs[k], planes, w: s.visibleRect.width, h: s.visibleRect.height, format: s.format, space: s.colorSpace }; } catch (e) { console.warn('blip: raw frame', e); }
    }
    this.cur?.close(); this.cur = s; this.raw = raw; this.n++;
  }
  async pull() { const r = await this.it.next(); if (this.dead) { r.value?.close?.(); return null; } return r.done ? null : r.value; }
  /* true when starting again from a later key frame gets there sooner than reading on */
  async leap(t, at) { const k = await this.keys.getKeyPacket(t, { metadataOnly: true }).catch(() => null); return !!k && k.timestamp > at + .05; }
  async step(t) {
    const e = 1e-4, at = this.cur?.timestamp, last = this.next?.timestamp ?? at;
    if (!this.it || at === undefined || t < at - e || (!this.over && t > last + .5 && await this.leap(t, last))) {
      if (this.dead) return; this.it?.return?.(); this.next?.close(); this.next = null; this.over = false; this.it = this.sink.samples(t);
      let f = await this.pull(); if (this.dead) return f?.close();
      if (!f) { f = await this.sink.getSample(t); this.over = true; if (this.dead) return f?.close(); if (!f) return; }
      await this.show(f); if (!this.over && !this.dead) { this.next = await this.pull(); this.over = !this.next; }
    }
    let skipped = 0;
    while (this.next && this.next.timestamp <= t + e && !this.dead) {
      const n = this.next; this.next = await this.pull(); this.over = !this.next; if (this.dead) return n.close();
      const w = this.target + this.m.t0; if (w > t) t = w;
      /* running late: pass over frames that are already out of date, but show one now and then */
      const stale = this.next && this.next.timestamp <= t + e && ++skipped < 6; if (!stale) skipped = 0; await this.show(n, !stale); if (w < t - .05) break;
    }
  }
  close() { this.dead = true; this.it?.return?.(); this.cur?.close(); this.next?.close(); this.cur = this.next = this.raw = null; }
}
const clampT = (t, m) => Math.min(Math.max(0, t), Math.max(0, m.dur - .001));

/* The picture at the key frame just before a time. Only one frame has to be decoded, however far apart key frames are. */
async function nearKey(m, t) { const k = await m.keys.getKeyPacket(m.t0 + t, { metadataOnly: true }).catch(() => null), at = k ? Math.max(k.timestamp, m.t0) : m.t0 + t; if (m.last?.at !== at) m.last = { at, r: await m.sink.getCanvas(at) }; return m.last.r; }

/* ---------- thumbnails along the timeline ---------- */
let queue = [], running = false; export const strip = { hold: false };
export function thumb(m, t, step) {
  const key = Math.round(clampT(t, m) / step) * step, hit = m.thumbs.get(key); if (hit) return hit;
  if (hit === undefined) { m.thumbs.set(key, null); queue.push([m, key]); work(); }
  let best = m.poster, d = Infinity; for (const [k, c] of m.thumbs) if (c && Math.abs(k - key) < d) { d = Math.abs(k - key); best = c; }
  return best;
}
async function work() {
  if (running) return; running = true;
  while (queue.length) {
    if (strip.hold) { await new Promise(r => setTimeout(r, 200)); continue; }
    if (queue.length > 80) for (const [m, k] of queue.splice(0, queue.length - 80)) m.thumbs.delete(k);
    const [m, k] = queue.pop(); try { const r = await nearKey(m, clampT(k, m)); if (r) { m.thumbs.set(k, r.canvas); tell(m); } } catch { /* leave the nearest one showing */ }
  }
  running = false;
}

/* ---------- the shape of the sound, 100 points a second, worked out in the background ---------- */
export const RATE = 100;
let shaper = null;
function shapes(m) {
  if (!m.audio.length) return; for (let i = 0; i < m.audio.length; i++) m.peaks[i] = new Float32Array(Math.ceil(m.dur * RATE) + 2);
  if (!shaper) { try { shaper = worker(); shaper.onmessage = e => { const d = e.data, m = media.get(d.id); if (!m || d.t !== 'shape') return; if (d.data) m.peaks[d.i]?.set(d.data.subarray(0, Math.max(0, m.peaks[d.i].length - d.from)), d.from); if (d.rms) m.audio[d.i].rms = d.rms; tell(m); }; shaper.onerror = e => console.warn('blip: sound shapes', e.message); } catch (e) { console.warn('blip: sound shapes', e); return; } }
  shaper.postMessage({ t: 'shape', id: m.id, file: m.file, t0: m.t0, dur: m.dur });
}
export const worker = () => new Worker(new URL('./sound-worker.js', import.meta.url), { type: 'module' });
export const quiet = on => { strip.hold = on; shaper?.postMessage({ t: 'hold', on }); };
