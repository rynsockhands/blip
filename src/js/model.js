/* The project and every edit that can be made to it. Nothing here touches the page. Times are in seconds. */
export const EPS = 1e-4;
export const ASPECTS = [['16:9', 'Wide'], ['9:16', 'Tall'], ['1:1', 'Square'], ['4:5', 'Portrait'], ['4:3', 'Classic'], ['21:9', 'Ultrawide']];
export const uid = () => Math.random().toString(36).slice(2, 9);
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export const fresh = () => ({
  v: 1, name: 'My video', W: 1920, H: 1080, fps: 60, bg: '#000000',
  tracks: [{ id: 'main', kind: 'video' }], clips: [],
});

export const VISUAL = { fit: 'fit', x: 0, y: 0, z: 100, rot: 0, fh: false, fv: false, op: 100, vi: 0, vo: 0, crop: null, end: null, c: {}, look: '', la: 100, tr: null };
export const SOUND = { vol: 100, mute: false, at: 0, fi: 0, fo: 0, dn: 0, bass: 0, treble: 0, voice: 0, even: 0 };
export const TEXT = { font: 'Figtree', size: 72, color: '#ffffff', bold: true, italic: false, caps: false, align: 'center', out: 0, outc: '#000000', sh: 40, box: 0, boxc: '#000000', gap: 120, wide: 86, hi: '#ffd83d' };

export let P = fresh();
export const setProject = p => { P = p; };
export const end = c => c.start + c.dur;
export const total = () => P.clips.reduce((m, c) => Math.max(m, end(c)), 0);
export const frame = t => Math.max(0, Math.round(t * P.fps) / P.fps);
export const get = id => P.clips.find(c => c.id === id);
export const track = id => P.tracks.find(t => t.id === id);
export const on = id => P.clips.filter(c => c.track === id).sort((a, b) => a.start - b.start);
export const kindOf = c => c.type === 'text' ? 'text' : c.type === 'audio' ? 'audio' : 'video';
export const hasSound = c => (c.type === 'video' && c.at >= 0) || c.type === 'audio';
export const prevOf = c => P.clips.find(o => o !== c && o.track === c.track && Math.abs(end(o) - c.start) < .01);
export const nextOf = c => P.clips.find(o => o !== c && o.track === c.track && Math.abs(o.start - end(c)) < .01);
export const srcAt = (c, t) => c.in + (t - c.start) * c.speed;

/* ---------- undo ---------- */
let past = [], future = [], last = '';
export const mark = () => { last = JSON.stringify(P); past = []; future = []; };
export const commit = () => {
  tidy(); const s = JSON.stringify(P); if (s === last) return false;
  past.push(last); if (past.length > 200) past.shift(); future = []; last = s; return true;
};
export const undo = () => { if (!past.length) return false; future.push(last); last = past.pop(); P = JSON.parse(last); return true; };
export const redo = () => { if (!future.length) return false; past.push(last); last = future.pop(); P = JSON.parse(last); return true; };
/* each tab has its own undo steps */
export const history = () => ({ past, future, last }); export const setHistory = h => { ({ past, future, last } = h); };
export const canUndo = () => past.length > 0, canRedo = () => future.length > 0;
/* go back to how things were at the last commit, used while dragging */
export const rewind = () => { P = JSON.parse(last); };

/* ---------- tracks ---------- */
function tidy() {
  P.clips = P.clips.filter(c => c.dur > .5 / P.fps);
  P.tracks = P.tracks.filter(t => t.id === 'main' || t.keep || P.clips.some(c => c.track === t.id));
}
export function addTrack(kind, below) {
  const t = { id: uid(), kind };
  const i = kind === 'audio' ? (below === 'first' ? P.tracks.findIndex(x => x.id === 'main') + 1 : P.tracks.length)
    : kind === 'text' ? 0 : P.tracks.findIndex(x => x.kind === 'video');
  P.tracks.splice(i, 0, t); return t;
}
/* tracks the person adds stay until they delete them, even when empty */
export const newTrack = kind => Object.assign(addTrack(kind), { keep: true });
export function dropTrack(id) { P.tracks = P.tracks.filter(t => t.id !== id); P.clips = P.clips.filter(c => c.track !== id); }
export const beside = (id, d) => { const i = P.tracks.findIndex(t => t.id === id), o = P.tracks[i + d]; return o && o.kind === P.tracks[i].kind ? i + d : -1; };
export function shift(id, d) { const j = beside(id, d); if (j < 0) return; const i = P.tracks.findIndex(t => t.id === id); [P.tracks[i], P.tracks[j]] = [P.tracks[j], P.tracks[i]]; }
export const free = (tid, start, dur, skip = []) => !P.clips.some(c => c.track === tid && !skip.includes(c.id) && c.start < start + dur - EPS && end(c) > start + EPS);
/* the closest track of a kind with room, or a new one */
export function roomOn(kind, start, dur, skip) {
  const list = P.tracks.filter(t => t.kind === kind && t.id !== 'main'); if (kind !== 'audio') list.reverse();
  return list.find(t => free(t.id, start, dur, skip)) || addTrack(kind);
}

/* ---------- making clips ---------- */
export function make(type, props) {
  const c = { id: uid(), type, start: 0, dur: 5, name: '' };
  if (type !== 'text') Object.assign(c, { media: '', in: 0, speed: 1, pitch: true });
  if (type === 'video' || type === 'image') Object.assign(c, structuredClone(VISUAL));
  if (type === 'video' || type === 'audio') Object.assign(c, SOUND);
  if (type === 'text') Object.assign(c, { text: 'Your text', x: 0, y: 0, rot: 0, op: 100, anim: 'none', st: { ...TEXT } });
  return Object.assign(c, props);
}

/* Moves everything from b back to a. Something that is still playing across the gap (such as music) keeps its place. */
export function close(a, b, only) {
  const d = b - a; if (d < EPS) return;
  for (const t of P.tracks) {
    if (only && t.id !== only) continue;
    const list = on(t.id), move = list.filter(c => c.start >= b - .002), stay = list.filter(c => c.start < b - .002);
    const wall = Math.max(0, ...stay.map(end));
    if (move.length && move[0].start - d >= wall - .002) for (const c of move) c.start = Math.max(0, c.start - d);
  }
}
/* Closes a gap the way "Close gaps" does. The first video track carries everything after it along. On other video tracks only the clips that were touching move up, and sound and text stay put. */
export function shut(id, a, b) {
  if (id === 'main') return close(a, b); if (track(id)?.kind !== 'video') return;
  let e = b; for (const c of on(id)) if (Math.abs(c.start - e) < .002) { e = end(c); c.start = a + c.start - b; }
}
const rolls = (c, ripple) => ripple && track(c.track)?.kind === 'video';
/* makes room: everything from t on moves later */
export function push(t, d, only, skip = []) { for (const c of P.clips) if ((!only || c.track === only) && !skip.includes(c.id) && c.start >= t - .002) c.start += d; }

/* ---------- cutting ---------- */
const view = (c, k) => { const e = c.end || c; return { x: c.x + (e.x - c.x) * k, y: c.y + (e.y - c.y) * k, z: c.z + (e.z - c.z) * k }; };
export { view };
export function cut(c, t) {
  if (t <= c.start + .5 / P.fps || t >= end(c) - .5 / P.fps) return null;
  const k = (t - c.start) / c.dur, r = structuredClone(c); r.id = uid(); r.start = t; r.dur = end(c) - t; c.dur = t - c.start;
  if (r.in !== undefined && c.type !== 'image') r.in = c.in + c.dur * c.speed;
  if (c.end) { const m = view(c, k); c.end = m; Object.assign(r, m); }
  if ('vo' in c) { c.vo = 0; r.vi = 0; r.tr = null; } if ('fo' in c) { c.fo = 0; r.fi = 0; }
  P.clips.push(r); return r;
}
export function split(t, ids) {
  const list = P.clips.filter(c => (!ids.length || ids.includes(c.id)) && c.start < t - EPS && end(c) > t + EPS);
  return list.map(c => cut(c, t)).filter(Boolean);
}
export function remove(ids, ripple) {
  const gone = P.clips.filter(c => ids.includes(c.id)), spans = gone.map(c => [c.start, end(c), c.track]).sort((a, b) => b[0] - a[0]);
  P.clips = P.clips.filter(c => !ids.includes(c.id));
  if (ripple) for (const [a, b, t] of spans) shut(t, a, b);
}
/* takes a stretch of time out of every track */
export function removeRange(a, b) {
  for (const c of [...P.clips]) if (c.start < b - EPS && end(c) > a + EPS) { let r = c; if (c.start < a - EPS) r = cut(c, a) || c; if (r.start >= a - EPS && end(r) > b + EPS) cut(r, b); }
  P.clips = P.clips.filter(c => !(c.start >= a - .002 && end(c) <= b + .002));
  for (const c of P.clips) if (c.start >= b - .002) c.start -= b - a;
}
export function keepRange(a, b) { const n = total(); if (b < n) removeRange(b, n + 1); if (a > 0) removeRange(0, a); }

/* ---------- trimming ---------- */
const longest = (c, mdur) => c.type === 'image' || c.type === 'text' || c.freeze ? Infinity : (mdur - c.in) / c.speed;
export function trimEnd(c, t, mdur, ripple) {
  const was = end(c), nx = on(c.track).find(o => o.start >= was - .002 && o !== c), rip = rolls(c, ripple);
  let d = clamp(t - c.start, 1 / P.fps, longest(c, mdur)); if (!rip && nx) d = Math.min(d, nx.start - c.start);
  c.dur = d; const now = end(c);
  if (rip) { if (now < was) shut(c.track, now, was); else if (now > was) push(was, now - was, c.track === 'main' ? null : c.track, [c.id]); }
}
export function trimStart(c, t, mdur, ripple) {
  const was = c.start, e = end(c), pv = on(c.track).filter(o => o !== c && end(o) <= was + .002).pop(), wall = pv ? end(pv) : 0, rip = rolls(c, ripple) && (c.track === 'main' || (pv && wall > was - .002));
  let s = Math.min(t, e - 1 / P.fps); if (c.type === 'video' || c.type === 'audio') if (!c.freeze) s = Math.max(s, was - c.in / c.speed);
  let over = 0; if (s < wall) { over = rip ? wall - s : 0; s = wall; }
  if (c.in !== undefined && c.type !== 'image' && !c.freeze) c.in = Math.max(0, c.in + (s - over - was) * c.speed);
  c.start = s; c.dur = e - s + over;
  if (over) push(e, over, c.track === 'main' ? null : c.track, [c.id]);
  return { gap: s > was + EPS && rip ? [c.track, was, s] : null };
}

/* ---------- joining ---------- */
/* Puts clips back to back. Two halves of one recording that still line up become a single clip again. */
export function join(ids) {
  const list = P.clips.filter(c => ids.includes(c.id)), out = { joined: 0, moved: 0 };
  for (const tid of new Set(list.map(c => c.track))) {
    const row = on(tid).filter(c => ids.includes(c.id));
    for (let i = 1; i < row.length; i++) { const a = row[i - 1], b = row[i], g = b.start - end(a); if (g > EPS) { close(end(a), b.start, tid === 'main' ? null : tid); if (b.start > end(a) + EPS) b.start = end(a); out.moved++; } }
    for (let i = 1; i < row.length; i++) {
      const a = row[i - 1], b = row[i];
      if (a.media && a.media === b.media && a.speed === b.speed && a.type !== 'image' && !a.freeze && !b.freeze && Math.abs(a.in + a.dur * a.speed - b.in) < .02) {
        a.dur = end(b) - a.start; if ('fo' in a) a.fo = b.fo; if ('vo' in a) a.vo = b.vo; if (a.end || b.end) a.end = view(b, 1);
        P.clips = P.clips.filter(c => c !== b); row.splice(i--, 1); out.joined++;
      }
    }
  }
  return out;
}

/* ---------- sound ---------- */
/* Lifts the sound off a video clip onto its own track. Recordings with several sound tracks (game, mic) give one clip each. */
export function separate(c, count) {
  if (c.type !== 'video' || c.at < 0) return [];
  const made = [], list = count > 1 ? [...Array(count).keys()] : [c.at];
  for (const i of list) {
    const a = make('audio', { media: c.media, in: c.in, speed: c.speed, pitch: c.pitch, start: c.start, dur: c.dur, name: c.name });
    for (const k of Object.keys(SOUND)) a[k] = c[k]; a.at = i; a.lane = i;
    const t = P.tracks.filter(x => x.kind === 'audio').find(x => free(x.id, a.start, a.dur) && on(x.id).some(o => (o.lane ?? -1) === i)) || P.tracks.filter(x => x.kind === 'audio').find(x => free(x.id, a.start, a.dur) && !made.some(m => m.track === x.id) && !on(x.id).some(o => o.lane !== undefined && o.lane !== i)) || addTrack('audio');
    a.track = t.id; P.clips.push(a); made.push(a);
  }
  c.at = -1; return made;
}

/* ---------- speed and still frames ---------- */
export function speed(c, v, ripple) {
  const was = end(c), d = frame(c.dur * c.speed / v) || 1 / P.fps; c.speed = v; c.dur = d; const now = end(c), rip = rolls(c, ripple);
  if (now > was) { const nx = on(c.track).find(o => o !== c && o.start >= was - .002); if (rip) push(was, now - was, c.track === 'main' ? null : c.track, [c.id]); else if (nx && nx.start < now) push(was, now - nx.start, c.track, [c.id]); }
  else if (rip) shut(c.track, now, was);
}
export function still(c, t, dur = 2) {
  const at = srcAt(c, t), r = cut(c, t), s = r ? r.start : (t <= c.start + .5 / P.fps ? c.start : end(c));
  push(s, dur, c.track === 'main' ? null : c.track);
  const f = structuredClone(c); Object.assign(f, { id: uid(), start: s, dur, in: at, freeze: true, at: -1, speed: 1, tr: null, vi: 0, vo: 0, end: null, fi: 0, fo: 0, name: 'Still frame' });
  P.clips.push(f); return f;
}

/* ---------- moving ---------- */
/* Drops a clip on a track. If something is already there, the clip goes in front of it or behind it and the rest makes room. */
export function place(c, tid, start, ripple) {
  const from = c.track, old = { start: c.start, dur: c.dur }; c.track = tid; c.start = Math.max(0, start);
  if (free(tid, c.start, c.dur, [c.id])) return;
  const others = on(tid).filter(o => o !== c), mid = c.start + c.dur / 2;
  let hit = others.find(o => o.start < end(c) - EPS && end(o) > c.start + EPS && mid < end(o)) || others.filter(o => o.start < end(c) - EPS).pop();
  const before = mid < hit.start + hit.dur / 2;
  if (ripple && from === tid && track(tid).kind === 'video') for (const o of others) if (o.start >= old.start + old.dur - .002) o.start -= old.dur;
  c.start = before ? hit.start : end(hit);
  let wall = end(c); for (const o of others.sort((a, b) => a.start - b.start)) if (o.start >= c.start - .002) { if (o.start < wall) o.start = wall; else break; wall = end(o); }
}
export const transitionSpan = c => {
  if (!c.tr) return null; const a = prevOf(c), d = a ? Math.min(c.tr.dur, a.dur * 1.8, c.dur * 1.8) : Math.min(c.tr.dur, c.dur);
  return a ? { a, from: c.start - d / 2, to: c.start + d / 2 } : { a: null, from: c.start, to: c.start + d };
};

/* What is on screen at a moment, from the back to the front. The preview and the export both draw from this. */
export function scene(t) {
  const out = [];
  for (const tr of [...P.tracks].reverse()) {
    if (tr.kind === 'audio' || tr.hide) continue;
    const list = on(tr.id);
    if (tr.kind === 'text') { for (const c of list) if (t >= c.start - EPS && t < end(c) - EPS) out.push({ text: c, lt: t - c.start }); continue; }
    let done = false;
    for (const c of list) { const s = transitionSpan(c); if (s && t >= s.from && t < s.to) { out.push({ a: s.a, b: c, k: (t - s.from) / (s.to - s.from), type: c.tr.type }); done = true; break; } }
    if (!done) { const c = list.find(c => t >= c.start - EPS && t < end(c) - EPS); if (c) out.push({ clip: c }); }
  }
  return out;
}
