/* Sound: reads clips, changes speed without changing pitch, cleans noise, shapes tone and mixes. All at 48 kHz stereo. */
import { P, end, on, hasSound, prevOf, nextOf, transitionSpan, track, clamp } from './model.js';
import { media, MB } from './media.js';
export const SR = 48000;

/* a growing stereo buffer that can be read from the front */
class Buf {
  constructor() { this.L = new Float32Array(16384); this.R = new Float32Array(16384); this.a = 0; this.b = 0; }
  get len() { return this.b - this.a; }
  room(n) {
    if (this.b + n <= this.L.length) return;
    const k = this.len, z = Math.max(this.L.length, 2 * (k + n)), L = z > this.L.length ? new Float32Array(z) : this.L, R = z > this.R.length ? new Float32Array(z) : this.R;
    if (L === this.L) { L.copyWithin(0, this.a, this.b); R.copyWithin(0, this.a, this.b); } else { L.set(this.L.subarray(this.a, this.b)); R.set(this.R.subarray(this.a, this.b)); }
    this.L = L; this.R = R; this.a = 0; this.b = k;
  }
  add(l, r) { this.room(l.length); this.L.set(l, this.b); this.R.set(r, this.b); this.b += l.length; }
  zeros(n) { this.room(n); this.L.fill(0, this.b, this.b + n); this.R.fill(0, this.b, this.b + n); this.b += n; }
  take(n) { const o = [this.L.slice(this.a, this.a + n), this.R.slice(this.a, this.a + n)]; this.a += n; return o; }
  drop(n) { this.a = Math.min(this.b, this.a + n); }
}

export const plane = (s, i) => { const a = new Float32Array(s.numberOfFrames); s.copyTo(a, { planeIndex: i, format: 'f32-planar' }); return a; };
/* sound straight from a file, from a given time on, optionally played faster or slower like a tape */
class Source {
  constructor(m, i, t, tape = 1) { this.m = m; this.t = Math.max(0, t) + m.t0; this.tape = tape; this.buf = new Buf(); this.pos = 0; this.sr = 0; this.it = new MB.AudioSampleSink(m.audio[i].track).samples(this.t); this.at = this.t; }
  async fill(n) {
    while (this.buf.len < n) {
      let r; try { r = this.done ? { done: true } : await this.it.next(); } catch (e) { console.warn('blip: sound', e); r = { done: true }; }
      if (r.done) { this.done = true; this.buf.zeros(n - this.buf.len + 1024); return; }
      const b = r.value, sr = this.sr ||= b.sampleRate, n0 = b.numberOfChannels, len = b.numberOfFrames, ch = i => plane(b, i); let L = ch(0), R = n0 > 1 ? ch(1) : L;
      if (n0 >= 6) { const C = ch(2), l = ch(4), q = ch(5), a = new Float32Array(L.length), z = new Float32Array(L.length); for (let i = 0; i < L.length; i++) { a[i] = .6 * (L[i] + .7 * C[i] + .5 * l[i]); z[i] = .6 * (R[i] + .7 * C[i] + .5 * q[i]); } L = a; R = z; }
      const stamp = b.timestamp; b.close(); const off = Math.round((stamp - this.at) * sr);
      if (off < 0) { L = L.subarray(Math.min(L.length, -off)); R = R.subarray(Math.min(R.length, -off)); } else if (off > sr * .005) this.buf.zeros(Math.min(off, sr * 30));
      this.buf.add(L, R); this.at = stamp + len / sr;
    }
  }
  async pull(n) {
    if (!this.sr) await this.fill(1); const s = (this.sr || SR) / SR * this.tape;
    if (s === 1) { await this.fill(n); return this.buf.take(n); }
    const need = Math.floor(this.pos + n * s) + 3; await this.fill(need);
    const A = new Float32Array(n), B = new Float32Array(n), { L, R, a } = this.buf;
    for (let i = 0; i < n; i++) { const x = this.pos + i * s, j = x | 0, f = x - j; A[i] = L[a + j] + (L[a + j + 1] - L[a + j]) * f; B[i] = R[a + j] + (R[a + j + 1] - R[a + j]) * f; }
    const e = this.pos + n * s, k = e | 0; this.buf.drop(k); this.pos = e - k; return [A, B];
  }
  close() { this.it.return?.(); }
}

/* faster or slower with the same pitch: overlaps short pieces where they line up best (WSOLA) */
const W = 2048, H = 1024, S = 640, hann = Float32Array.from({ length: W }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / W));
class Stretch {
  constructor(src, speed) { this.src = src; this.v = speed; this.in = new Buf(); this.base = 0; this.p = 0; this.prev = -1; this.out = new Buf(); this.tl = new Float32Array(H); this.tr = new Float32Array(H); }
  async need(e) { const n = e - (this.base + this.in.len); if (n > 0) { const [l, r] = await this.src.pull(Math.max(n, 4096)); this.in.add(l, r); } }
  async pull(n) {
    while (this.out.len < n) {
      const want = Math.round(this.p); await this.need(Math.max(want + S, this.prev + H) + W + 8); const { L, R, a } = this.in, o = a - this.base; let best = want;
      if (this.prev >= 0) {
        const ref = this.prev + H; let top = -Infinity;
        for (let c = Math.max(this.base, want - S); c <= want + S; c += 4) { let s = 0, e = 1e-6; for (let i = 0; i < H; i += 6) { const x = L[o + c + i] + R[o + c + i], y = L[o + ref + i] + R[o + ref + i]; s += x * y; e += x * x; } s /= Math.sqrt(e); if (s > top) { top = s; best = c; } }
      }
      const A = new Float32Array(H), B = new Float32Array(H), first = this.prev < 0;
      for (let i = 0; i < H; i++) { const w = first ? 1 : hann[i]; A[i] = this.tl[i] + L[o + best + i] * w; B[i] = this.tr[i] + R[o + best + i] * w; const u = hann[i + H]; this.tl[i] = L[o + best + H + i] * u; this.tr[i] = R[o + best + H + i] * u; }
      this.out.add(A, B); this.prev = best; this.p += H * this.v;
      const keep = Math.max(0, Math.min(this.prev, Math.round(this.p) - S)) - this.base; if (keep > 0) { this.in.drop(keep); this.base += keep; }
    }
    return this.out.take(n);
  }
  close() { this.src.close(); }
}

/* ---------- noise reduction ---------- */
const N = 1024, HOP = 256, win = Float32Array.from({ length: N }, (_, i) => Math.sqrt(.5 - .5 * Math.cos(2 * Math.PI * i / N)));
const rev = new Uint16Array(N), cs = new Float32Array(N / 2), sn = new Float32Array(N / 2);
for (let i = 0; i < N; i++) { let r = 0; for (let b = 0; b < 10; b++) r |= (i >> b & 1) << 9 - b; rev[i] = r; } for (let i = 0; i < N / 2; i++) { cs[i] = Math.cos(2 * Math.PI * i / N); sn[i] = Math.sin(2 * Math.PI * i / N); }
function fft(x, y, inv) {
  for (let i = 0; i < N; i++) { const j = rev[i]; if (j > i) { let t = x[i]; x[i] = x[j]; x[j] = t; t = y[i]; y[i] = y[j]; y[j] = t; } }
  for (let z = 2; z <= N; z <<= 1) { const h = z >> 1, st = N / z; for (let i = 0; i < N; i += z) for (let k = 0; k < h; k++) { const c = cs[k * st], s = inv ? sn[k * st] : -sn[k * st], p = i + k, q = p + h, a = x[q] * c - y[q] * s, b = x[q] * s + y[q] * c; x[q] = x[p] - a; y[q] = y[p] - b; x[p] += a; y[p] += b; } }
  if (inv) for (let i = 0; i < N; i++) { x[i] /= N; y[i] /= N; }
}
/* listens to short pieces across the clip and learns what the steady background noise sounds like */
const learned = new Map();
async function profile(c, m) {
  const key = [c.media, c.at, c.in.toFixed(1), (c.dur * c.speed).toFixed(1)].join(); if (learned.has(key)) return learned.get(key);
  const bins = Array.from({ length: N / 2 + 1 }, () => []), len = c.dur * c.speed, k = Math.min(8, Math.max(1, Math.floor(len))), x = new Float32Array(N), y = new Float32Array(N);
  for (let p = 0; p < k; p++) {
    const s = new Source(m, c.at, c.in + len * p / k), [L, R] = await s.pull(SR * .75 | 0); s.close(); let run = null;
    for (let i = 0; i + N <= L.length; i += N / 2) { for (let j = 0; j < N; j++) { x[j] = L[i + j] * win[j]; y[j] = R[i + j] * win[j]; } fft(x, y); const now = new Float32Array(N / 2 + 1); for (let b = 0; b <= N / 2; b++) { const q = (N - b) % N; now[b] = x[b] * x[b] + y[b] * y[b] + x[q] * x[q] + y[q] * y[q]; if (run) now[b] = .6 * run[b] + .4 * now[b]; bins[b].push(now[b]); } run = now; }
  }
  const out = Float32Array.from(bins, l => l.sort((a, b) => a - b)[l.length * .15 | 0] * 1.6 || 0); if (learned.size > 40) learned.clear(); learned.set(key, out); return out;
}
class Clean {
  constructor(src, noise, amount) { this.src = src; this.noise = noise; const k = amount / 100; this.floor = 10 ** (-(4 + 30 * k) / 20); this.beta = 1 + 3 * k; this.in = new Buf(); this.out = new Buf(); this.in.zeros(N - HOP); this.skip = N - HOP; this.g = new Float32Array(N / 2 + 1).fill(1); this.pw = new Float32Array(N / 2 + 1); this.ol = new Float32Array(N); this.or = new Float32Array(N); this.x = new Float32Array(N); this.y = new Float32Array(N); }
  async pull(n) {
    while (this.out.len < n) {
      if (this.in.len < N) { const [l, r] = await this.src.pull(4096); this.in.add(l, r); }
      const { x, y, g, pw, ol, or } = this, { L, R, a } = this.in; for (let i = 0; i < N; i++) { x[i] = L[a + i] * win[i]; y[i] = R[a + i] * win[i]; } this.in.drop(HOP); fft(x, y);
      const raw = new Float32Array(N / 2 + 1); for (let b = 0; b <= N / 2; b++) { const q = (N - b) % N, p = x[b] * x[b] + y[b] * y[b] + x[q] * x[q] + y[q] * y[q]; pw[b] = .55 * pw[b] + .45 * p; raw[b] = clamp(1 - this.beta * this.noise[b] / (Math.max(pw[b], p * .6) + 1e-12), this.floor, 1); }
      for (let b = 0; b <= N / 2; b++) { const t = (raw[Math.max(0, b - 1)] + 2 * raw[b] + raw[Math.min(N / 2, b + 1)]) / 4; g[b] = t > g[b] ? .35 * g[b] + .65 * t : .85 * g[b] + .15 * t; x[b] *= g[b]; y[b] *= g[b]; if (b && b < N / 2) { x[N - b] *= g[b]; y[N - b] *= g[b]; } }
      fft(x, y, true); for (let i = 0; i < N; i++) { ol[i] += x[i] * win[i] * .5; or[i] += y[i] * win[i] * .5; }
      let l = ol.slice(0, HOP), r = or.slice(0, HOP); ol.copyWithin(0, HOP); or.copyWithin(0, HOP); ol.fill(0, N - HOP); or.fill(0, N - HOP);
      if (this.skip > 0) { this.skip -= HOP; continue; } this.out.add(l, r);
    }
    return this.out.take(n);
  }
  close() { this.src.close(); }
}

/* ---------- tone, and evening out loud and quiet ---------- */
function filter(type, f, db, q = .8) {
  const A = 10 ** (db / 40), w = 2 * Math.PI * f / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q), s = 2 * Math.sqrt(A) * al; let b0, b1, b2, a0, a1, a2;
  if (type === 'peak') [b0, b1, b2, a0, a1, a2] = [1 + al * A, -2 * c, 1 - al * A, 1 + al / A, -2 * c, 1 - al / A];
  else if (type === 'cut') [b0, b1, b2, a0, a1, a2] = [(1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + al, -2 * c, 1 - al];
  else { const k = type === 'low' ? 1 : -1; [b0, b1, b2, a0, a1, a2] = [A * (A + 1 - k * (A - 1) * c + s), 2 * k * A * (A - 1 - k * (A + 1) * c), A * (A + 1 - k * (A - 1) * c - s), A + 1 + k * (A - 1) * c + s, -2 * k * (A - 1 + k * (A + 1) * c), A + 1 + k * (A - 1) * c - s]; }
  b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0; const z = [[0, 0], [0, 0]];
  return ch => ch.forEach((x, i) => { let [u, v] = z[i]; for (let j = 0; j < x.length; j++) { const o = b0 * x[j] + u; u = b1 * x[j] - a1 * o + v; v = b2 * x[j] - a2 * o; x[j] = o; } z[i] = [u, v]; });
}
function leveler(k) {
  const up = Math.exp(-1 / (SR * .008)), down = Math.exp(-1 / (SR * .18)), ratio = 1 - 1 / (1 + 4 * k), th = -30, make = -th * ratio * .55; let e = 0;
  return ([L, R]) => { for (let i = 0; i < L.length; i++) { const p = L[i] * L[i] + R[i] * R[i], a = p > e ? up : down; e = a * e + (1 - a) * p; const db = 10 * Math.log10(e / 2 + 1e-9), g = 10 ** (((db > th ? (th - db) * ratio : 0) + make * k ** .3) / 20); L[i] *= g; R[i] *= g; } };
}

/* one clip, ready to be mixed */
async function voice(c, from) {
  const m = media.get(c.media); if (!m?.audio[c.at]) return null; const t = c.in + from * c.speed, keep = c.pitch && c.speed !== 1;
  let s = new Source(m, c.at, t, keep ? 1 : c.speed); if (keep) s = new Stretch(s, c.speed); if (c.dn > 0) s = new Clean(s, await profile(c, m), c.dn);
  const f = []; if (c.voice) f.push(filter('cut', 90, 0, .7), filter('peak', 2800, c.voice * .09, .7), filter('low', 220, -c.voice * .04)); if (c.bass) f.push(filter('low', 140, c.bass * .15)); if (c.treble) f.push(filter('high', 5500, c.treble * .15)); if (c.even) f.push(leveler(c.even / 100));
  return { async pull(n) { const o = await s.pull(n); for (const g of f) g(o); return o; }, close() { s.close(); } };
}

/* Everything that sounds in the project, from a moment on. pull(n) gives the next n samples. */
export class Mixer {
  constructor(t) {
    this.n = Math.round(t * SR); this.live = new Map(); this.list = [];
    for (const c of P.clips) {
      if (!hasSound(c) || c.mute || c.vol <= 0 || track(c.track)?.mute) continue; const m = media.get(c.media); if (!m) continue;
      let a = c.start, b = end(c), xi = 0, xo = 0; const s = transitionSpan(c), nx = nextOf(c), z = nx && transitionSpan(nx);
      if (s?.a && hasSound(s.a)) { const h = Math.min(c.start - s.from, c.in / c.speed); a -= h; xi = s.to - a; }
      if (z?.a === c && hasSound(nx)) { const h = Math.min(z.to - nx.start, (m.dur - c.in) / c.speed - c.dur); b += Math.max(0, h); xo = b - z.from; }
      this.list.push({ c, a: Math.round(a * SR), b: Math.round(b * SR), xi: xi * SR, xo: xo * SR });
    }
  }
  async pull(n) {
    const L = new Float32Array(n), R = new Float32Array(n), p = this.n, q = p + n;
    await Promise.all(this.list.map(async v => {
      if (v.a >= q || v.b <= p) { const o = this.live.get(v); if (o && v.b <= p) { o.close(); this.live.delete(v); } return; }
      const s = Math.max(p, v.a), e = Math.min(q, v.b), c = v.c; let o = this.live.get(v);
      if (o === undefined) { o = await voice(c, s / SR - c.start); this.live.set(v, o); } if (!o) return;
      const [l, r] = await o.pull(e - s), g = c.vol / 100, fi = c.fi * SR, fo = c.fo * SR, a0 = c.start * SR, b0 = end(c) * SR;
      for (let i = 0, k = s - p, t = s; i < l.length; i++, k++, t++) { let h = g; if (fi && t < a0 + fi) h *= Math.max(0, (t - a0) / fi); if (fo && t > b0 - fo) h *= Math.max(0, (b0 - t) / fo); if (v.xi && t < v.a + v.xi) h *= Math.sin(Math.PI / 2 * (t - v.a) / v.xi); if (v.xo && t > v.b - v.xo) h *= Math.sin(Math.PI / 2 * (v.b - t) / v.xo); L[k] += l[i] * h; R[k] += r[i] * h; }
    }));
    for (const x of [L, R]) for (let i = 0; i < n; i++) { const v = x[i], a = Math.abs(v); if (a > .85) x[i] = Math.sign(v) * (.85 + .15 * Math.tanh((a - .85) / .15)); }
    this.n = q; return [L, R];
  }
  close() { for (const o of this.live.values()) o?.close(); this.live.clear(); }
}
