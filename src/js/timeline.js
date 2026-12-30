/* The timeline: tracks, clips, the marker, snapping, dragging and marking a section. */
import * as M from './model.js';
import { P, end, total, get, on, frame, clamp } from './model.js';
import { media, thumb, onMedia, RATE } from './media.js';
import { player, seek, refresh } from './player.js';
import { $, S, bus, icon, esc, clock, follow, openAt } from './ui.js';

const v = $('tlv'), box = $('tlc'), lanes = $('lanes'), rul = $('rul').querySelector('canvas'), ph = $('ph'), guide = $('guide');
const LH = { text: 34, video: 66, audio: 50 }, els = new Map(); let HEAD = 104, last = '', zones = {};
const xOf = t => HEAD + t * S.pps, tAt = cx => (cx - v.getBoundingClientRect().left + v.scrollLeft - HEAD) / S.pps;
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n);

/* what a track is called: its own name, or its kind and a number counted from the first one */
export function title(t) { if (t.name) return t.name; const l = P.tracks.filter(o => o.kind === t.kind); if (t.kind === 'video') l.reverse(); const n = { video: 'Video', audio: 'Audio', text: 'Text' }[t.kind]; return l.length > 1 ? n + ' ' + (l.indexOf(t) + 1) : n; }
export const headOf = id => lanes.querySelector(`[data-t="${id}"] .lh`);

/* ---------- drawing ---------- */
export function render() {
  HEAD = parseFloat(getComputedStyle(box).getPropertyValue('--h')) || 104; const n = total(); box.style.width = Math.max(v.clientWidth, HEAD + n * S.pps + v.clientWidth * .45) + 'px';
  const sig = P.tracks.map(t => t.id + t.kind + t.name + !!t.mute + !!t.hide + !on(t.id).length).join() + (P.clips.length ? 1 : 0);
  if (sig !== last) {
    last = sig; els.clear(); lanes.textContent = ''; zones = {}; let up = false;
    const zone = (k, t) => { const z = document.createElement('div'); z.className = 'lane new'; z.innerHTML = `<div class="lh"></div><div class="lc"><span>${t}</span></div>`; lanes.append(z); zones[k] = z; };
    for (const t of P.tracks) {
      if (t.kind === 'video' && !up) { up = true; zone('video', 'Drop here to show it on top'); }
      const l = document.createElement('div'), name = title(t);
      l.className = `lane ${t.kind}${t.id === 'main' ? ' main' : ''}${(t.kind === 'audio' ? t.mute : t.hide) ? ' off' : ''}`; l.dataset.t = t.id; l.style.setProperty('--lh', LH[t.kind] + 'px');
      l.innerHTML = `<div class="lh"><button data-tn title="${esc(name)}: rename, move or delete"><span>${esc(name)}</span></button>${t.kind !== 'text' ? `<button data-tk="mute" aria-pressed="${!!t.mute}" title="${t.mute ? 'Turn this track\u2019s sound on' : 'Mute this track'}">${icon(t.mute ? 'mute' : 'vol')}</button>` : ''}${t.kind !== 'audio' ? `<button data-tk="hide" aria-pressed="${!!t.hide}" title="${t.hide ? 'Show this track' : 'Hide this track'}">${icon(t.hide ? 'noeye' : 'eye')}</button>` : ''}</div><div class="lc">${t.id === 'main' && !P.clips.length ? '<span class="hintL">Your clips go here</span>' : !on(t.id).length ? '<span class="hintL">Drag a clip here</span>' : ''}</div>`; lanes.append(l);
    }
    zone('audio', 'Drop here for a new audio track');
  }
  for (const l of lanes.children) l.classList.toggle('act', !!l.dataset.t && l.dataset.t === S.track);
  const seen = new Set();
  for (const c of P.clips) {
    seen.add(c.id); let e = els.get(c.id); const lc = lanes.querySelector(`[data-t="${c.track}"] .lc`); if (!lc) continue;
    if (!e) { e = document.createElement('div'); e.dataset.c = c.id; e.innerHTML = '<canvas></canvas><span class="nm"></span><i class="l"></i><i class="r"></i>'; els.set(c.id, e); } if (e.parentNode !== lc) lc.append(e);
    const cls = `cl ${c.type}${S.sel.has(c.id) ? ' on' : ''}${c.media && !media.has(c.media) ? ' lost' : ''}${e.dragging ? ' drag' : ''}`; if (e.className !== cls) e.className = cls;
    e.style.left = c.start * S.pps + 'px'; e.style.width = Math.max(3, c.dur * S.pps - 1) + 'px';
    const nm = (c.type === 'text' ? c.text.replace(/\n/g, ' ') : c.name || 'Clip') + (c.speed && c.speed !== 1 ? ` · ${+c.speed.toFixed(2)}×` : '') + (c.mute ? ' · muted' : ''); if (e.children[1].textContent !== nm) { e.children[1].textContent = nm; e.title = nm; } e.children[1].hidden = c.dur * S.pps < 34;
  }
  for (const [id, e] of els) if (!seen.has(id)) { e.remove(); els.delete(id); }
  for (const e of lanes.querySelectorAll('.tr,.trb,.gap')) e.remove();
  for (const c of P.clips) { const s = M.transitionSpan(c); if (!s) continue; const lc = lanes.querySelector(`[data-t="${c.track}"] .lc`), a = document.createElement('div'); a.className = 'trb'; a.style.cssText = `left:${s.from * S.pps}px;width:${(s.to - s.from) * S.pps}px`; const b = document.createElement('button'); b.className = 'tr' + (S.tr === c.id ? ' on' : ''); b.dataset.tr = c.id; b.title = 'Transition'; b.innerHTML = icon('trans'); b.style.left = (s.a ? c.start * S.pps : (s.from + s.to) / 2 * S.pps) + 'px'; lc?.append(a, b); }
  if (S.gap) { const g = S.gap, lc = lanes.querySelector(`[data-t="${g.t}"] .lc`); if (lc) { const d = document.createElement('div'); d.className = 'gap'; d.style.cssText = `left:${g.a * S.pps}px;width:${(g.b - g.a) * S.pps}px`; d.innerHTML = '<button data-gap>Close gap</button>'; lc.append(d); } }
  const r = $('rng'), has = S.a !== null && S.b !== null && S.b > S.a; r.hidden = !has; if (has) { r.style.left = xOf(S.a) + 'px'; r.style.width = (S.b - S.a) * S.pps + 'px'; }
  marker(); paint();
}
let raf = 0; export const paint = () => { raf ||= requestAnimationFrame(() => { raf = 0; ruler(); for (const c of P.clips) strip(c); }); };
function ruler() {
  const w = v.clientWidth - HEAD, d = devicePixelRatio || 1; if (w < 10) return; if (rul.width !== Math.round(w * d)) { rul.width = Math.round(w * d); rul.height = 28 * d; rul.style.width = w + 'px'; } const x = rul.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, w, 28);
  const steps = [1 / P.fps, .1, .2, .5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600], big = steps.find(s => s * S.pps >= 74) || 3600, n = big >= 1 ? (big === 15 ? 3 : big % 10 ? big === 2 ? 4 : 5 : 10) : big === .5 ? 5 : 2, sm = big / n, t0 = v.scrollLeft / S.pps;
  x.font = '500 12px Figtree,sans-serif'; x.fillStyle = css('--mute').includes('light-dark') ? getComputedStyle($('rul').firstElementChild).color : css('--mute'); x.textBaseline = 'middle';
  for (let i = Math.floor(t0 / sm); ; i++) { const t = i * sm, px = t * S.pps - v.scrollLeft; if (px > w) break; if (px < -60 || i < 0) continue; const b = i % n === 0; x.globalAlpha = b ? .8 : .35; x.fillRect(px, b ? 16 : 21, 1, b ? 12 : 7); if (b) { x.globalAlpha = 1; x.fillText(clock(t, big < 1), px + 5, 13); } }
}
function strip(c) {
  const e = els.get(c.id), cv = e?.firstChild; if (!cv) return; const L = v.scrollLeft - 40, R = L + v.clientWidth + 80, x0 = c.start * S.pps, w = c.dur * S.pps, a = Math.max(0, L - x0), b = Math.min(w, R - x0); if (b <= a || c.type === 'text') { cv.width = 0; return; }
  const h = LH[M.kindOf(c)], d = Math.min(2, devicePixelRatio || 1), W = Math.ceil(b - a); cv.style.left = a + 'px'; cv.style.width = W + 'px'; if (cv.width !== Math.round(W * d) || cv.height !== h * d) { cv.width = Math.round(W * d); cv.height = h * d; } const x = cv.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, W, h); const m = media.get(c.media); if (!m) return;
  const wave = M.hasSound(c) && m.audio.length, sh = c.type === 'audio' ? 0 : wave ? h - 18 : h;
  if (c.type !== 'audio') { const tw = Math.max(16, sh * m.w / m.h), sec = tw / S.pps * c.speed, step = m.img ? 1 : Math.max(.125, 2 ** Math.round(Math.log2(sec || 1))); for (let i = Math.floor(a / tw); i * tw < b; i++) { const im = m.img ? m.poster : thumb(m, c.freeze ? c.in : c.in + (i + .3) * sec, step); if (im) x.drawImage(im, i * tw - a, 0, tw, sh); } x.fillStyle = '#0003'; for (let i = Math.ceil(a / tw); i * tw < b; i++) x.fillRect(i * tw - a, 0, 1, sh); }
  if (wave) {
    const p = m.peaks[c.at], y0 = c.type === 'audio' ? h - 3 : h - 1, H = c.type === 'audio' ? h - 24 : 16; if (!p) return; x.fillStyle = getComputedStyle(e).color; x.fillStyle = wcol; const k = RATE / S.pps * c.speed, g = c.mute ? 0 : c.vol / 100; x.beginPath();
    for (let i = 0; i < W; i += 2) { const s = c.in * RATE + (a + i) * k, q = Math.max(s + 1, s + 2 * k); let z = 0; const st = Math.max(1, (q - s) / 24 | 0); for (let j = s | 0; j < q; j += st) if (p[j] > z) z = p[j]; const t = (a + i) / S.pps; let f = g; if (c.fi && t < c.fi) f *= t / c.fi; if (c.fo && t > c.dur - c.fo) f *= Math.max(0, (c.dur - t) / c.fo); const y = Math.min(1, z * f) * H; x.rect(i, y0 - Math.max(1, y), 1.4, Math.max(1, y)); } x.fill();
  }
  if (c.fi || c.fo || c.vi || c.vo) { x.fillStyle = '#0007'; const f1 = Math.max(c.fi || 0, c.vi || 0) * S.pps, f2 = Math.max(c.fo || 0, c.vo || 0) * S.pps; x.beginPath(); if (f1) { x.moveTo(-a, 0); x.lineTo(f1 - a, 0); x.lineTo(-a, h); } if (f2) { x.moveTo(w - a, 0); x.lineTo(w - f2 - a, 0); x.lineTo(w - a, h); } x.fill(); }
}
let wcol = '#1c8a60'; export function theme() { const s = document.createElement('i'); s.style.color = 'var(--caw)'; document.body.append(s); wcol = getComputedStyle(s).color; s.remove(); paint(); }
onMedia(paint); v.addEventListener('scroll', paint, { passive: true }); new ResizeObserver(() => render()).observe(v);

export function marker(t = player.t) {
  const x = xOf(t); ph.style.transform = `translateX(${x}px)`; if (player.playing && !held) { const a = v.scrollLeft + HEAD, b = v.scrollLeft + v.clientWidth; if (x > b - 40 || x < a) v.scrollLeft = x - HEAD - 60; }
}
let held = false;
export function reveal(t = player.t) { const x = xOf(t), a = v.scrollLeft + HEAD, b = v.scrollLeft + v.clientWidth - 30; if (x < a || x > b) v.scrollLeft = x - v.clientWidth / 2; }

/* ---------- zoom ---------- */
const LO = () => Math.min(20, (v.clientWidth - HEAD - 60) / Math.max(1, total())) * .8, HI = 900;
export function zoom(p, cx) { const r = v.getBoundingClientRect(); cx ??= clamp(xOf(player.t) - v.scrollLeft, HEAD, v.clientWidth) + r.left; const t = tAt(cx); S.pps = clamp(p, LO(), HI); render(); v.scrollLeft = t * S.pps + HEAD - (cx - r.left); slide(); }
export function fit() { S.pps = clamp((v.clientWidth - HEAD - 40) / Math.max(2, total()), .05, 200); render(); v.scrollLeft = 0; slide(); }
const slide = () => { const z = $('zR'); z.value = Math.log(S.pps / LO()) / Math.log(HI / LO()) * 100; z.style.setProperty('--b', z.value / 100); z.style.setProperty('--a', -1); };
$('zR').oninput = e => zoom(LO() * (HI / LO()) ** (e.target.value / 100)); $('zIn').onclick = () => zoom(S.pps * 1.5); $('zOut').onclick = () => zoom(S.pps / 1.5); $('zFit').onclick = fit;
v.addEventListener('wheel', e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(S.pps * Math.exp(-e.deltaY * .0022), e.clientX); } else if (!e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX) && v.scrollHeight <= v.clientHeight + 1) { e.preventDefault(); v.scrollLeft += e.deltaY; } }, { passive: false });

/* ---------- snapping ---------- */
function points(skip, keep = player.t) { const p = [0, keep]; for (const c of P.clips) if (!skip.includes(c.id)) p.push(c.start, end(c)); if (S.a !== null) p.push(S.a); if (S.b !== null) p.push(S.b); return p; }
/* moves t to the closest point within reach; edges are other offsets that may stick too (the end of a clip, for example) */
function snap(t, pts, edges = [0], off) { guide.hidden = true; if (!S.snap || off) return frame(t); let best = 9 / S.pps, r = null, g = 0; for (const e of edges) for (const p of pts) { const d = Math.abs(t + e - p); if (d < best) { best = d; r = p - e; g = p; } } if (r === null) return frame(t); guide.hidden = false; guide.style.left = xOf(g) + 'px'; return r; }
const edge = e => { const r = v.getBoundingClientRect(); if (e.clientX > r.right - 34) v.scrollLeft += 14; else if (e.clientX < r.left + HEAD + 14 && v.scrollLeft > 0) v.scrollLeft -= 14; };

/* which track is under the pointer for something of a kind */
function laneAt(y, kind) {
  const list = P.tracks.filter(t => t.kind === kind).map(t => [t.id, lanes.querySelector(`[data-t="${t.id}"]`).getBoundingClientRect()]); if (!list.length) return 'new';
  if (kind === 'video' && y < list[0][1].top - 2) return 'new'; if (kind === 'audio' && y > list.at(-1)[1].bottom + 2) return 'new';
  return list.reduce((a, b) => Math.abs((a[1].top + a[1].bottom) / 2 - y) <= Math.abs((b[1].top + b[1].bottom) / 2 - y) ? a : b)[0];
}
function hot(id, kind) { for (const l of lanes.children) l.classList.toggle('hot', l.dataset.t === id); for (const k of ['video', 'audio']) if (zones[k]) { zones[k].style.height = id === 'new' && kind === k ? '28px' : ''; zones[k].style.marginBottom = id === 'new' && kind === k ? '4px' : ''; } }
const cool = () => { hot(null); guide.hidden = true; };

/* a file dragged from the library */
export function over(x, y, kind, dur) { const r = v.getBoundingClientRect(); if (x < r.left || x > r.right || y < r.top || y > r.bottom) { cool(); return null; } const t = laneAt(y, kind), s = Math.max(0, snap(tAt(x), points([]), [0, dur])); hot(t, kind); return { track: t, start: s }; }
export const leave = cool;

/* ---------- the pointer ---------- */
box.addEventListener('pointerdown', e => {
  if (e.button || !$('numEd').hidden) return; const at = e.target, cl = at.closest('.cl');
  if (at.closest('[data-g]')) return; const rb = at.closest('[data-tk]'); if (rb) return;
  if (at.dataset.r) return range(e, at.dataset.r);
  if (at.closest('.tr')) { S.sel.clear(); S.gap = null; S.tr = at.closest('.tr').dataset.tr; bus.pick(); return; }
  if (at.closest('[data-gap]')) return; const ln = at.closest('.lane')?.dataset.t; if (ln && M.track(ln).kind !== 'text') S.track = ln;
  if (at.closest('#rul') || at.closest('#ph')) return at.closest('.lh') ? 0 : e.shiftKey ? sweep(e) : scrub(e);
  if (cl) { if (at.matches('.l,.r')) return trim(e, cl.dataset.c, at.className); return move(e, cl.dataset.c); }
  if (at.closest('.lh')) return; if (e.pointerType === 'touch') { seek(tAt(e.clientX)); return; } lasso(e);
});
function scrub(e) { held = true; e.preventDefault(); const go = q => { edge(q); seek(snap(Math.max(0, tAt(q.clientX)), points([], -9), [0], q.altKey)); }; go(e); follow(e, go, () => { held = false; guide.hidden = true; }, 0); }
function sweep(e) { const t = snap(tAt(e.clientX), points([])); follow(e, q => { edge(q); const u = Math.max(0, snap(tAt(q.clientX), points([]))); S.a = Math.min(t, u); S.b = Math.max(t, u); render(); }, () => { guide.hidden = true; bus.pick(); }); }
function range(e, k) { e.preventDefault(); const o = k === 'a' ? 'b' : 'a'; follow(e, q => { edge(q); const t = clamp(snap(tAt(q.clientX), points([]).filter(p => p !== S[k])), 0, total()); S[k] = k === 'a' ? Math.min(t, S[o] - 1 / P.fps) : Math.max(t, S[o] + 1 / P.fps); render(); }, () => { guide.hidden = true; }, 0); }
function lasso(e) {
  const r = box.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, m = $('marq'), base = e.shiftKey || e.ctrlKey ? [...S.sel] : [];
  follow(e, q => { const R = box.getBoundingClientRect(), a = q.clientX - R.left, b = q.clientY - R.top; m.hidden = false; m.style.cssText = `left:${Math.min(x, a)}px;top:${Math.min(y, b)}px;width:${Math.abs(a - x)}px;height:${Math.abs(b - y)}px`; const k = m.getBoundingClientRect(); S.sel = new Set(base); S.tr = S.gap = null; for (const [id, el] of els) { const c = el.getBoundingClientRect(); if (c.left < k.right && c.right > k.left && c.top < k.bottom && c.bottom > k.top) S.sel.add(id); } render(); },
    (q, moved) => { m.hidden = true; if (!moved) { const t = tAt(e.clientX), l = e.target.closest('.lane')?.dataset.t; S.sel.clear(); S.tr = S.gap = null; if (l && t > 0) { const row = on(l), nx = row.find(c => c.start > t), pv = row.filter(c => end(c) <= t).pop(), a = pv ? end(pv) : 0; if (nx && nx.start - a > .02) S.gap = { t: l, a, b: nx.start }; } seek(clamp(snap(t, points([], -9)), 0, total())); guide.hidden = true; } bus.pick(); }, 4);
}
function trim(e, id, side) {
  e.preventDefault(); S.sel = new Set([id]); S.tr = S.gap = null; bus.pick(); const c0 = get(id), pts = points([id]), mdur = media.get(c0.media)?.dur ?? c0.in + c0.dur * c0.speed, base = side === 'l' ? c0.start : end(c0), grab = tAt(e.clientX) - base; let res = null;
  follow(e, q => { edge(q); M.rewind(); const c = get(id), t = snap(tAt(q.clientX) - grab, pts, [0], q.altKey); if (side === 'l') res = M.trimStart(c, t, mdur, S.ripple); else M.trimEnd(c, t, mdur, S.ripple); if (!player.playing) { player.view = side === 'l' ? c.start : end(c) - 1 / P.fps; refresh(); } render(); },
    (q, moved) => { guide.hidden = true; player.view = null; if (!moved) return refresh(); if (res?.gap) M.shut(...res.gap); bus.done(); });
}
function move(e, id) {
  const add = e.shiftKey || e.ctrlKey || e.metaKey, was = S.sel.has(id); S.tr = S.gap = null; if (add) { if (!was) S.sel.add(id); } else if (!was) S.sel = new Set([id]); bus.pick();
  const c = get(id), grab = tAt(e.clientX) - c.start, ids = [...S.sel], kind = M.kindOf(c), one = ids.length === 1; let to = null, start = c.start;
  if (e.pointerType === 'touch' && !was) return;
  follow(e, q => {
    edge(q); const want = tAt(q.clientX) - grab; if (one) { start = Math.max(0, snap(want, points(ids), [0, c.dur], q.altKey)); to = laneAt(q.clientY, kind); hot(to, kind); }
    else { const first = Math.min(...ids.map(i => get(i).start)), d = Math.max(-first, snap(want, points(ids), [0, c.dur], q.altKey) - c.start); start = c.start + d; }
    for (const i of ids) { const el = els.get(i); if (!el) continue; el.dragging = true; el.classList.add('drag'); const dy = one && to !== 'new' ? lanes.querySelector(`[data-t="${to}"]`).getBoundingClientRect().top - lanes.querySelector(`[data-t="${c.track}"]`).getBoundingClientRect().top : 0; el.style.transform = `translate(${(start - c.start) * S.pps}px,${dy}px)`; }
    if (one) { const l = els.get(id).parentNode.parentNode; l.style.zIndex = 4; l.style.position = 'relative'; }
  }, (q, moved) => {
    cool(); for (const i of ids) { const el = els.get(i); if (el) { el.dragging = false; el.style.transform = ''; const l = el.parentNode.parentNode; l.style.zIndex = l.style.position = ''; } }
    if (!moved) { if (add && was) { S.sel.delete(id); bus.pick(); } else if (!add && ids.length > 1) { S.sel = new Set([id]); bus.pick(); } return; }
    const k = get(id); if (one) M.place(k, to === 'new' ? M.addTrack(kind).id : to, start, S.ripple);
    else { const d = start - c.start, set = ids.map(get); const ok = set.every(o => M.free(o.track, o.start + d, o.dur, ids)); if (ok) for (const o of set) o.start += d; else { bus.act('say', 'There isn\u2019t room for them there'); return render(); } }
    bus.done();
  });
}
box.addEventListener('click', e => {
  const g = e.target.closest('[data-g]')?.dataset.g; if (g) return bus.act('range', g); if (e.target.closest('[data-gap]')) return bus.act('delete');
  const n = e.target.closest('[data-tn]'); if (n) { render(); const r = n.getBoundingClientRect(); return bus.act('track', [n.closest('.lane').dataset.t, r.left, r.bottom + 4]); }
  const b = e.target.closest('[data-tk]'); if (b) { const t = M.track(b.closest('.lane').dataset.t); t[b.dataset.tk] = !t[b.dataset.tk]; bus.done(); }
});
box.addEventListener('contextmenu', e => { const cl = e.target.closest('.cl'); if (!cl) return; e.preventDefault(); if (!S.sel.has(cl.dataset.c)) { S.sel = new Set([cl.dataset.c]); S.tr = S.gap = null; bus.pick(); } bus.act('menu', [e.clientX, e.clientY]); });
box.addEventListener('dblclick', e => { const cl = e.target.closest('.cl.text'); if (cl) { S.sel = new Set([cl.dataset.c]); bus.pick(); document.getElementById('txt')?.select(); } });
