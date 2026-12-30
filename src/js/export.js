/* Works out file sizes and makes the finished file. */
import { P, total, clamp } from './model.js';
import { Reader, media, MB } from './media.js';
import { Mixer, SR } from './audio.js';
import { Renderer, allFonts } from './render.js';
import { needs } from './player.js';

export const HEIGHTS = [360, 480, 720, 1080, 1440, 2160];
export const NAMES = { 360: '360p', 480: '480p', 720: '720p', 1080: '1080p', 1440: '1440p', 2160: '4K' };
export const QUALITY = { small: .55, normal: 1, high: 1.8 };
const even = v => Math.max(2, Math.round(v / 2) * 2);
export const dims = h => { const k = h / Math.min(P.W, P.H); return [even(P.W * k), even(P.H * k)]; };
/* a bit rate at which game footage looks clean in H.264 */
export const ideal = (w, h, fps) => 7e6 * (w * h / 2073600) ** .85 * Math.sqrt(fps / 30);
const hasSoundAt = () => P.clips.some(c => c.type === 'audio' || (c.type === 'video' && c.at >= 0));

export function plan(h, o) {
  const [w, H] = dims(h), dur = Math.max(.1, total()), fps = o.fps || P.fps, best = ideal(w, H, fps) * (o.format === 'webm' ? .72 : 1), snd = hasSoundAt(); let ab = snd ? 160e3 : 0, vb = best * QUALITY[o.quality];
  if (o.limit) { const all = o.limit * 1e6 * 8 * .94 / dur; if (vb + ab > all) { ab = snd ? clamp(all * .1, 48e3, 160e3) : 0; vb = Math.max(60e3, all - ab); } }
  const bytes = (vb + ab) * dur / 8 * 1.004 + 3000, q = vb / best;
  return { h, w, H, fps, vb, ab, dur, bytes, q, look: q >= .8 ? 'Sharp' : q >= .42 ? 'Good' : q >= .2 ? 'Soft' : 'Blocky' };
}
export const pretty = b => b >= 1e9 ? (b / 1e9).toFixed(2) + ' GB' : b >= 1e8 ? Math.round(b / 1e6) + ' MB' : b >= 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB';
const can = new Map();
export async function able(p, format) { const k = [p.w, p.H, format].join(); if (!can.has(k)) can.set(k, await MB.canEncodeVideo(format === 'webm' ? 'vp9' : 'avc', { width: p.w, height: p.H, bitrate: Math.round(p.vb) }).catch(() => false)); return can.get(k); }

async function soundCodec(webm) {
  if (webm) return 'opus'; const o = { numberOfChannels: 2, sampleRate: SR, bitrate: 128000 };
  if (!await MB.canEncodeAudio('aac', o)) { try { (await import('../lib/aac.js')).registerAacEncoder(); } catch (e) { console.warn('blip: AAC', e); } if (!await MB.canEncodeAudio('aac', o)) return 'opus'; } return 'aac';
}
async function mp3Codec() { if (!await MB.canEncodeAudio('mp3', { numberOfChannels: 2, sampleRate: SR, bitrate: 192000 })) (await import('../lib/mp3.js')).registerMp3Encoder(); return 'mp3'; }
export const SOUND_ONLY = ['mp3', 'm4a'];
export const soundRate = o => o.format === 'mp3' ? { small: 128e3, normal: 192e3, high: 320e3 }[o.quality] : { small: 96e3, normal: 160e3, high: 256e3 }[o.quality];
export class Stopped extends Error {}

/* Makes the file. tell(share done, seconds left) is called along the way; ctl.stop cancels. */
/* sink, in the Windows app, writes a very large file to disk piece by piece instead of keeping it in memory */
export async function make(p, o, tell, ctl, sink) {
  const webm = o.format === 'webm', only = SOUND_ONLY.includes(o.format), mp3 = o.format === 'mp3', big = sink && !only && p.bytes > 9e8; let size = 0;
  const target = big ? new MB.StreamTarget(new WritableStream({ async write(c) { await sink(c.data, c.position); size = Math.max(size, c.position + c.data.byteLength); } }), { chunked: true }) : new MB.BufferTarget(), out = new MB.Output({ format: webm ? new MB.WebMOutputFormat() : mp3 ? new MB.Mp3OutputFormat() : new MB.Mp4OutputFormat({ fastStart: big ? false : 'in-memory' }), target });
  const readers = new Map(), mix = new Mixer(0), dur = p.dur, frames = Math.max(1, Math.round(dur * p.fps)), snd = p.ab > 0; let R, vs, as, at = 0; const t0 = performance.now();
  const sound = async upto => { while (snd && at < upto * SR && at < dur * SR) { const n = Math.min(SR / 2, Math.ceil(dur * SR) - at), [l, r] = await mix.pull(n), d = new Float32Array(n * 2); d.set(l); d.set(r, n); const s = new MB.AudioSample({ data: d, format: 'f32-planar', numberOfChannels: 2, sampleRate: SR, timestamp: at / SR }); await as.add(s); s.close(); at += n; } };
  try {
    if (!only) { await allFonts(); R = new Renderer(new OffscreenCanvas(p.w, p.H)); vs = new MB.VideoSampleSource({ codec: webm ? 'vp9' : 'avc', bitrate: Math.round(p.vb), keyFrameInterval: 2, latencyMode: 'quality' }); out.addVideoTrack(vs, { frameRate: p.fps }); }
    if (snd) { as = new MB.AudioSampleSource({ codec: mp3 ? await mp3Codec() : await soundCodec(webm), bitrate: Math.round(p.ab / 1000) * 1000 }); out.addAudioTrack(as); }
    await out.start(); let last = 0;
    if (only) for (let s = 0; s < dur; s += 1) { if (ctl.stop) throw new Stopped(); await sound(s + 1); tell(s / dur, 0); }
    else for (let i = 0; i < frames; i++) {
      if (ctl.stop) throw new Stopped(); const t = i / p.fps, want = needs(t);
      await Promise.all(want.map(async ([c, s]) => { let r = readers.get(c.id); if (!r) { r = new Reader(media.get(c.media)); r.key = c.id + Math.random(); readers.set(c.id, r); } await r.go(s + 1e-4); }));
      R.draw(t, readers); const f = new MB.VideoSample(R.cv, { timestamp: t, duration: 1 / p.fps }); await vs.add(f); f.close(); await sound(t + 1);
      for (const [id, r] of readers) if (!want.some(w => w[0].id === id)) { r.close(); readers.delete(id); }
      const now = performance.now(); if (now - last > 120) { last = now; const k = (i + 1) / frames; tell(k, (now - t0) / 1000 * (1 - k) / k); await new Promise(r => setTimeout(r)); }
    }
    await sound(dur); vs?.close(); as?.close(); await out.finalize(); if (big) return { size, written: true }; return new Blob([target.buffer], { type: webm ? 'video/webm' : mp3 ? 'audio/mpeg' : only ? 'audio/mp4' : 'video/mp4' });
  } catch (e) { try { await out.cancel(); } catch { /* already ended */ } throw e; } finally { for (const r of readers.values()) r.close(); mix.close(); R?.close(); }
}
