/* Playback. The sound card keeps the time and the picture follows it. */
import { P, scene, srcAt, total, frame, end, clamp, transitionSpan } from './model.js';
import { media, Reader, mode, quiet, worker } from './media.js';
import { Mixer, SR } from './audio.js';
import { Renderer } from './render.js';

const readers = new Map(), hooks = { tick() {}, state() {} };
export const player = { t: 0, playing: false, hooks, crop: null, vol: 1, view: null, soft: false, scale: 1, stats: null };
/* view shows another moment for a while, such as the edge being trimmed, without moving the marker */
const eye = () => { const t = player.view ?? player.t, n = total(); return n && t >= n - 1e-4 ? Math.max(0, n - .5 / P.fps) : t; }; /* at the very end, hold the last frame */
let R, ac, gain, zero, zeroT, token = 0, raf = 0;
export function attach(cv) { R = player.R = new Renderer(cv); player.soft = mode.raw = R.soft; }

function reader(c) {
  const m = media.get(c.media); if (!m?.video) return null; let r = readers.get(c.id);
  if (r && r.m !== m) { r.close(); r = null; } if (!r) { r = new Reader(m); r.key = c.id + Math.random(); readers.set(c.id, r); } return r;
}
/* which clips need a picture at a time, and from where in their files */
export const needs = t => scene(t).flatMap(s => s.clip ? [s.clip] : s.text ? [] : [s.a, s.b].filter(Boolean)).filter(c => c.type === 'video').map(c => [c, c.freeze ? c.in : srcAt(c, t)]);
function ask(t) {
  const want = needs(t); if (player.crop && player.crop.type === 'video' && !want.some(w => w[0] === player.crop)) want.push([player.crop, clamp(srcAt(player.crop, t), player.crop.in, player.crop.in + player.crop.dur * player.crop.speed)]);
  const jobs = want.map(([c, s]) => { const r = reader(c); return r?.go(s); });
  if (player.playing) for (const c of P.clips) if (c.type === 'video') { const at = transitionSpan(c)?.from ?? c.start; if (at > t && at < t + 1.2 && !want.some(w => w[0] === c)) reader(c)?.go(Math.max(0, srcAt(c, at))); }
  for (const [id, r] of readers) { const c = P.clips.find(x => x.id === id); if (!c || (!want.some(w => w[0].id === id) && (c.start > t + 1.6 || end(c) < t - 1.2))) { r.close(); readers.delete(id); } }
  return Promise.all(jobs);
}
export const draw = () => { if (R) R.draw(eye(), readers, { crop: player.crop }); };
let waiting = null;
/* redraw while paused: at once with what is there, then again when the exact frame has been read */
export function refresh() {
  if (player.playing) return; draw(); const t = eye(), me = waiting = ask(t).then(() => { if (me === waiting && !player.playing) draw(); }); return me;
}
export function seek(t, snap = true) { t = clamp(snap ? frame(t) : t, 0, Math.max(0, total())); const was = player.playing; if (was) stop(); player.t = t; hooks.tick(t); if (was) play(); else return refresh(); }

/* ---------- sound comes from a worker, about two seconds ahead, so a slow picture can't interrupt it ---------- */
let ear = null, earReady = null, heard = null; const sent = new Map();
export function warm() {
  earReady ||= new Promise(ok => { try { ear = worker(); ear.onmessage = e => { if (e.data.t === 'ready') ok(true); else heard?.(e.data); }; ear.onerror = e => { console.warn('blip: sound worker', e.message); ok(false); }; } catch (e) { console.warn('blip: sound worker', e); ok(false); } setTimeout(() => ok(false), 5000); });
  if (ear) for (const m of media.values()) if (m.audio.length && sent.get(m.id) !== m.file) { sent.set(m.id, m.file); ear.postMessage({ t: 'file', id: m.id, file: m.file, t0: m.t0, dur: m.dur }); } return earReady;
}
/* gives blocks of sound to put(), staying a couple of seconds ahead of what is playing */
async function feed(me, from, played, put) {
  if (await warm()) { if (me !== token) return () => {}; heard = d => { if (d.token === me && me === token) put([d.l, d.r]); }; ear.postMessage({ t: 'play', token: me, p: P, from }); const t = setInterval(() => ear.postMessage({ t: 'more', upto: played() + 2.5 }), 250); ear.postMessage({ t: 'more', upto: 2.5 }); return () => { clearInterval(t); ear.postMessage({ t: 'stop' }); }; }
  const mx = new Mixer(from); let made = 0, on = true; (async () => { while (on && me === token) { if (made < played() + 1.5) { const b = await mx.pull(9600); made += .2; if (on && me === token) put(b); } else await new Promise(r => setTimeout(r, 60)); } mx.close(); })(); return () => { on = false; };
}
const soon = (p, ms) => Promise.race([p, new Promise(r => setTimeout(r, ms))]);
let hush = null;
export async function play() {
  if (player.playing || !P.clips.length) return; if (player.t >= total() - .5 / P.fps) player.t = 0;
  const me = ++token; player.playing = true; quiet(true); hooks.state(true);
  ac ||= new AudioContext({ sampleRate: SR, latencyHint: 'playback' }); if (!gain) { gain = ac.createGain(); gain.connect(ac.destination); } gain.gain.value = player.vol; const up = ac.resume().catch(() => {});
  const wait = []; let at = 0, going = false, live = false, first; const got = new Promise(r => { first = r; }), now = () => live ? ac.currentTime : performance.now() / 1000;
  const put = ([l, r]) => {
    if (!going) { wait.push([l, r]); first(); return; } const w = zero + at / SR, len = l.length / SR; at += l.length; if (!live || w + len <= ac.currentTime + .005) return;
    const b = ac.createBuffer(2, l.length, SR); b.copyToChannel(l, 0); b.copyToChannel(r, 1); const s = ac.createBufferSource(); s.buffer = b; s.connect(gain); s.start(Math.max(w, ac.currentTime), Math.max(0, ac.currentTime - w)); sounding.add(s); s.onended = () => sounding.delete(s);
  };
  const off = await feed(me, player.t, () => going ? now() - zero : 0, put); if (me !== token) return off(); hush = off;
  await Promise.all([soon(ask(player.t), 2500), soon(got, 2500), soon(up, 2500)]); if (me !== token) return;
  live = ac.state === 'running'; zero = now() + .06; zeroT = player.t; going = true; for (const b of wait) put(b); wait.length = 0;
  let seen = -1, sig = '', prev = performance.now(), slow = 16, n = 0; const began = prev, st = player.stats = { drawn: 0, wanted: 0, secs: 0, worst: 0, busy: 0, scale: 1, live, format: '' }, step = player.soft && P.fps > 30 ? 2 : 1; let told = 0;
  const loop = () => {
    if (me !== token) return; const len = total(), t = zeroT + Math.max(0, now() - zero - (live ? (ac.outputLatency || 0) : 0));
    if (t >= len) { stop(); player.t = Math.max(0, len - 1 / P.fps); refresh(); player.t = len; hooks.tick(len); return; }
    raf = requestAnimationFrame(loop); const k = Math.floor(t * P.fps / step + .01); if (k === seen) return; seen = k; player.t = t; ask(t); const s = stamp(t), b = performance.now(); if (s !== sig) { sig = s; draw(); st.drawn++; } st.busy += performance.now() - b; st.secs = (b - began) / 1000; st.wanted = Math.round(st.secs * P.fps / step); st.scale = player.scale; st.format ||= [...readers.values()].find(r => r.cur)?.cur.format || '';
    /* Moving the marker makes the whole window redraw. Without a graphics card that costs more than the picture, so it moves a few times a second. */
    if (!player.soft || b - told > 240) { told = b; hooks.tick(t); }
    /* on a computer that can't keep up, draw a smaller picture instead of a jerky one */
    const q = performance.now(); slow += (Math.min(200, q - prev) - slow) * .05; if (n > 10) st.worst = Math.max(st.worst, q - prev); prev = q; if (++n > 45 && slow > Math.max(26, 1400 * step / P.fps) && player.scale > .4) { player.scale *= .75; n = 0; hooks.resize?.(); }
  }; loop();
}
/* changes only when there is something new to draw */
const stamp = t => scene(t).map(s => s.clip ? s.clip.id + (readers.get(s.clip.id)?.n ?? '') + (s.clip.vi || s.clip.vo || s.clip.end || s.clip.look || s.clip.c.grain ? t : '') : s.text ? s.text.id + (s.text.anim !== 'none' ? t : '') : t).join();
const sounding = new Set();
export function stop() { if (!player.playing) return; token++; player.playing = false; player.scale = 1; quiet(false); hush?.(); hush = null; cancelAnimationFrame(raf); for (const s of sounding) try { s.stop(); } catch { /* not started yet */ } sounding.clear(); hooks.state(false); }
export function pause() { if (!player.playing) return; stop(); player.t = frame(player.t); hooks.tick(player.t); refresh(); }
export const toggle = () => player.playing ? pause() : play();
/* after an edit: keep playing from the same place with the new sound and picture */
let again = 0; export function changed() { if (player.t > total()) { player.t = total(); hooks.tick(player.t); } if (player.playing) { clearTimeout(again); again = setTimeout(() => { if (player.playing) { stop(); play(); } }, 120); } else refresh(); }
export function volume(v) { player.vol = v; if (gain) gain.gain.value = v; }
export function dropReaders() { for (const r of readers.values()) r.close(); readers.clear(); }
