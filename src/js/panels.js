/* The panels on both sides: library on the left, settings for what is selected on the right. */
import * as M from './model.js';
import { P, get, end, clamp } from './model.js';
import { media, thumb } from './media.js';
import { player } from './player.js';
import { COLOR, DETAIL, LOOKS, TRANS, FONTS, Renderer, grade, needFont } from './render.js';
import { $, S, bus, icon, esc, clock, follow, fill, typeIn } from './ui.js';

const side = $('side'); let tab = 'frame', openCurve = 'start';
export const setTab = t => { tab = t; };
const picked = () => [...S.sel].map(get).filter(Boolean);

/* ---------- building blocks ---------- */
let syncs = [];
const H = (t, btn, fn) => { const h = document.createElement('h2'); h.textContent = t; if (btn) { const b = document.createElement('button'); b.textContent = btn; b.onclick = fn; h.append(b); } side.append(h); return h; };
const add = (html, cls, to = side) => { const d = document.createElement('div'); if (cls) d.className = cls; d.innerHTML = html; to.append(d); return d; };
/* a slider with a number that can be typed. get() reads the value, set(v) changes it, def is where a double-click returns to. */
function slider(name, a, b, get, set, o = {}) {
  const d = add(`<span>${name}</span><input type="range" min="${a}" max="${b}" step="${o.step || 1}" aria-label="${name}"><output tabindex="0" role="button" title="Click to type a number"></output>`, 'f'), r = d.children[1], out = d.children[2], show = o.show || (v => Math.round(v * 100) / 100 + (o.unit || ''));
  const sync = () => { const v = get(); r.value = v; fill(r); out.textContent = show(v); }; syncs.push(sync); sync();
  let held = false; r.onpointerdown = () => { held = true; }; r.onkeydown = () => { held = false; };
  r.oninput = () => { let v = +r.value; if (held && o.stick !== undefined && Math.abs(v - o.stick) < (b - a) * .018) v = o.stick; set(v); fill(r); out.textContent = show(get()); bus.live(o.sound); }; r.onchange = () => bus.done(); if (o.def !== undefined) r.ondblclick = () => { set(o.def); sync(); bus.done(); };
  out.onclick = () => typeIn(out, Math.round(get() * 1000) / 1000, v => { set(clamp(v, o.min ?? a, o.max ?? b)); sync(); bus.done(); }); out.onkeydown = e => { if (e.key === 'Enter') out.click(); }; return d;
}
function choice(name, opts, get, set) { const d = add(`<span>${name}</span><select aria-label="${name}">${opts.map(o => `<option value="${esc(o[0])}">${esc(o[1])}</option>`).join('')}</select>`, 'f'), s = d.children[1]; s.value = get(); s.onchange = () => { set(s.value); bus.done(); }; return s; }
function toggle(name, get, set) { const d = add(`<span style="white-space:nowrap">${name}</span><input type="checkbox" aria-label="${name}">`, 'f'), s = d.children[1]; s.checked = get(); s.onchange = () => { set(s.checked); bus.done(); }; }
function color(name, get, set) { const d = add(`<span style="white-space:nowrap">${name}</span><input type="color" aria-label="${name}">`, 'f'), s = d.children[1]; s.value = get(); s.oninput = () => { set(s.value); bus.live(); }; s.onchange = () => bus.done(); }
function seg(opts, get, set, cls = 'm') { const d = add(opts.map(o => `<button data-v="${o[0]}">${o[1]}</button>`).join(''), 'seg ' + cls); d.style.setProperty('--n', opts.length); const show = () => { const v = get(); [...d.children].forEach((b, i) => { const on = b.dataset.v === String(v); b.setAttribute('aria-selected', on); if (on) d.style.setProperty('--i', i); }); }; d.onclick = e => { const b = e.target.closest('button'); if (b) { set(b.dataset.v); show(); } }; show(); return d; }
function chips(opts, get, set, cls = 'chips') { const d = add(opts.map(o => `<button data-v="${o[0]}" ${o[2] ? `title="${o[2]}" aria-label="${o[2]}"` : ''}>${o[1]}</button>`).join(''), cls), show = () => { const v = get?.(); for (const b of d.children) if (get) b.setAttribute('aria-pressed', b.dataset.v === String(v)); }; d.onclick = e => { const b = e.target.closest('button'); if (b) { set(b.dataset.v); show(); } }; syncs.push(show); show(); return d; }
const buttons = list => { const d = add('', 'ord'); for (const [n, fn, dis] of list) { const b = document.createElement('button'); b.textContent = n; b.onclick = fn; b.disabled = !!dis; d.append(b); } return d; };

/* ---------- the right side ---------- */
export function render() {
  const keep = side.scrollTop, was = document.activeElement, all = () => [...side.querySelectorAll('button,input,select,textarea,output,.wh')], at = side.contains(was) ? all().indexOf(was) : -1, same = last === key(), caret = was?.id === 'txt' ? [was.selectionStart, was.selectionEnd] : null; side.textContent = ''; syncs = [];
  const x = document.createElement('button'); x.className = 'sideX'; x.textContent = 'Close'; x.onclick = () => side.classList.remove('open'); side.append(x);
  const list = picked(), c = list[0];
  if (S.tr && get(S.tr)?.tr) transition(get(S.tr)); else if (!c) nothing(); else if (c.type === 'text') text(list.filter(o => o.type === 'text')); else clip(list.filter(o => o.type !== 'text'));
  side.scrollTop = keep; if (same && at >= 0) { const n = all()[at]; n?.focus({ preventScroll: true }); if (caret && n?.id === 'txt') n.setSelectionRange(...caret); } last = key();
}
let last = ''; function key() { return [...S.sel, S.tr, tab].join(); }
/* numbers on screen follow undo and dragging without rebuilding the panel */
export const sync = () => { if (!side.contains(document.activeElement) || document.activeElement.type !== 'range') for (const f of syncs) f(); };
export const update = () => { render(); captions(); };

function nothing() {
  add('<b>Nothing selected</b>Click a clip in the timeline to change its picture, color, sound or speed.', 'none'); const u = document.createElement('ul'); u.className = 'tips';
  u.innerHTML = '<li><b>S</b> splits at the marker. Then click a part and press <b>Delete</b>.</li><li><b>I</b> and <b>O</b> mark the start and end of a section to cut out in one go.</li><li><b>Q</b> and <b>W</b> trim everything before or after the marker.</li><li>Hold <b>Ctrl</b> and scroll to zoom the timeline.</li>'; side.append(u);
}
function clip(list) {
  const c = list[0], see = c.type !== 'audio', snd = list.some(M.hasSound), tabs = [...(see ? [['frame', 'Frame'], ['color', 'Color']] : []), ...(snd ? [['sound', 'Sound']] : []), ['speed', c.type === 'image' || c.freeze ? 'Length' : 'Speed']]; if (!tabs.some(t => t[0] === tab)) tab = tabs[0][0];
  const d = seg(tabs, () => tab, v => { tab = v; side.scrollTop = 0; render(); }, ''); d.id = 'sideT'; const all = f => { for (const o of list) f(o); };
  if (list.length > 1) add(`Changes apply to all ${list.length} selected clips.`, 'note'); ({ frame: frameTab, color: colorTab, sound: soundTab, speed: speedTab })[tab](c, list.filter(o => tab === 'sound' ? M.hasSound(o) : tab === 'speed' ? true : o.type !== 'audio'), all);
}
function frameTab(c, list) {
  const set = (k, v) => { for (const o of list) { const t = c.end && openCurve === 'end' && 'xyz'.includes(k) && o.end ? o.end : o; t[k] = v; keepIn(o); } }, val = k => (c.end && openCurve === 'end' && 'xyz'.includes(k) ? c.end : c)[k];
  seg([['fit', 'Show all'], ['fill', 'Fill'], ['blur', 'Blur sides']], () => c.fit, v => { set('fit', v); bus.done(); });
  if (c.end) seg([['start', 'Start of clip'], ['end', 'End of clip']], () => openCurve, v => { openCurve = v; player.playing || bus.act('goto', v === 'end' ? end(c) - 1 / P.fps : c.start); render(); });
  slider('Zoom', 10, 400, () => val('z'), v => set('z', v), { unit: '%', def: 100, stick: 100, max: 1000 }); slider('Across', -100, 100, () => val('x') * 100, v => set('x', v / 100), { def: 0, stick: 0, show: v => Math.round(v), min: -200, max: 200 }); slider('Down', -100, 100, () => val('y') * 100, v => set('y', v / 100), { def: 0, stick: 0, show: v => Math.round(v), min: -200, max: 200 });
  toggle('Move slowly during the clip', () => !!c.end, v => { for (const o of list) o.end = v ? { x: o.x, y: o.y, z: Math.round(o.z * 1.25) } : null; openCurve = v ? 'end' : 'start'; });
  if (c.end) add('Set how the picture sits at the start and at the end. It glides from one to the other.', 'note');
  H('Crop and turn'); chips([['crop', icon('crop'), 'Crop'], ['turn', icon('turn'), 'Turn a quarter'], ['fh', icon('fh'), 'Flip sideways'], ['fv', icon('fv'), 'Flip upside down']], null, v => { if (v === 'crop') return bus.act('crop'); for (const o of list) if (v === 'turn') o.rot = (Math.round(o.rot / 90) * 90 + 90) % 360; else o[v] = !o[v]; bus.done(); });
  slider('Angle', -180, 180, () => c.rot > 180 ? c.rot - 360 : c.rot, v => set('rot', v), { unit: '°', def: 0, stick: 0 });
  H('Fade'); slider('Opacity', 0, 100, () => c.op, v => set('op', v), { unit: '%', def: 100 }); slider('Fade in', 0, 5, () => c.vi, v => set('vi', Math.min(v, c.dur)), { step: .1, unit: 's', def: 0 }); slider('Fade out', 0, 5, () => c.vo, v => set('vo', Math.min(v, c.dur)), { step: .1, unit: 's', def: 0 });
  if (c.track !== 'main') buttons([['Small in the corner', () => { for (const o of list) Object.assign(o, { fit: 'fit', z: 38, x: .28, y: -.28, end: null }); bus.done(); }], ['Full size', () => { for (const o of list) Object.assign(o, { z: 100, x: 0, y: 0, end: null }); bus.done(); }]]).style.marginBottom = '6px';
  buttons([['Reset frame', () => { for (const o of list) Object.assign(o, { fit: 'fit', x: 0, y: 0, z: 100, rot: 0, fh: false, fv: false, crop: null, end: null }); bus.done(); }], ['Same for all clips', () => { for (const o of P.clips) if (o.type === 'video' && o.track === c.track) Object.assign(o, structuredClone({ fit: c.fit, x: c.x, y: c.y, z: c.z, rot: c.rot, fh: c.fh, fv: c.fv, crop: c.crop })); bus.done(); bus.act('say', 'Every clip on this track now has the same frame'); }]]);
}
/* a clip that fills the frame can't be dragged off its edge */
export function keepIn(o) { if (o.fit !== 'fill') return; const m = media.get(o.media); if (!m || o.rot % 90) return; for (const g of [o, o.end].filter(Boolean)) { const b = bus.box(o, m, g), a = Math.max(0, (b.w / P.W - 1) / 2), d = Math.max(0, (b.h / P.H - 1) / 2); if (g.z >= 100) { g.x = clamp(g.x, -a, a); g.y = clamp(g.y, -d, d); } } }

/* ---------- color ---------- */
let mini; const tiles = () => mini ||= new Renderer(new OffscreenCanvas(128, 72));
function sample(c) { const m = media.get(c.media); if (!m) return null; if (m.img) return m.poster; const s = clamp(M.srcAt(c, player.t), c.in, c.in + c.dur * c.speed); return thumb(m, s, 1) || m.poster; }
export function lookTile(cv, src, c, look, amount = 100) {
  const r = tiles(), gl = r.gl; r.tick = (r.tick || 0) + 1; cv.width = 128; cv.height = 72; r.into(null); const t = r.load('look', src, src); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t.tex); const a = src.width / src.height, k = 16 / 9, u = a > k ? [k / a, 1] : [1, a / k];
  r.use('color', { yuv: 0, U: 2, V: 3, F: [1, 1], C: [.5, .5], S: [1, 1], A: 0, O: [(1 - u[0]) / 2, (1 - u[1]) / 2], X: [u[0], 0], Y: [0, u[1]], px: [1 / 640, 1 / 360], op: 1, plain: false, seed: 1, ...grade({ ...c, look, la: amount }) }); r.quad(); cv.getContext('2d').drawImage(r.cv, 0, 0);
}
function colorTab(c, list) {
  const src = sample(c), g = add(LOOKS.map(l => `<button data-v="${l[0]}" aria-pressed="${c.look === l[0]}"><canvas></canvas>${l[1]}</button>`).join(''), 'looks'); if (src) LOOKS.forEach((l, i) => lookTile(g.children[i].firstChild, src, c, l[0]));
  g.onclick = e => { const b = e.target.closest('button'); if (!b) return; for (const o of list) { o.look = b.dataset.v; if (!o.la) o.la = 100; } bus.done(); };
  if (c.look) slider('Strength', 0, 100, () => c.la, v => { for (const o of list) o.la = v; }, { unit: '%', def: 100 });
  const S1 = ([k, n, a]) => slider(n, a, 100, () => c.c[k] || 0, v => { for (const o of list) o.c[k] = v; }, { def: 0, stick: a ? 0 : undefined });
  H('Correct', 'Auto fix', () => { const v = auto(c); if (v) { for (const o of list) Object.assign(o.c, v); bus.done(); } else bus.act('say', 'Play or move to a moment inside the clip first'); }); COLOR.forEach(S1);
  H('Grade', 'Reset', () => { for (const o of list) { delete o.c.w0; delete o.c.w1; delete o.c.w2; } bus.done(); }); const w = add('', 'whs');
  [['w0', 'Shadows'], ['w1', 'Midtones'], ['w2', 'Highlights']].forEach(([k, n]) => {
    const d = add(`<div class="wh" role="slider" tabindex="0" aria-label="${n} color" aria-valuenow="0" title="Drag to tint. Double-click to reset."><i></i></div>${n}<input type="range" min="-100" max="100" aria-label="${n} brightness" title="${n} brightness">`, '', w), q = d.firstChild, r = d.lastChild, put = () => { const v = c.c[k] || [0, 0, 0]; q.firstChild.style.left = 50 + v[0] * 50 + '%'; q.firstChild.style.top = 50 + v[1] * 50 + '%'; r.value = (v[2] || 0) * 100; fill(r); }, set = (x, y) => { const m = Math.max(1, Math.hypot(x, y)); for (const o of list) o.c[k] = [x / m, y / m, o.c[k]?.[2] || 0]; put(); bus.live(); }; syncs.push(put); put();
    q.onpointerdown = e => { const mv = p => { const b = q.getBoundingClientRect(); set((p.clientX - b.left) / b.width * 2 - 1, (p.clientY - b.top) / b.height * 2 - 1); }; mv(e); follow(e, mv, () => bus.done(), 0); }; q.ondblclick = () => { for (const o of list) o.c[k] = [0, 0, o.c[k]?.[2] || 0]; bus.done(); };
    q.onkeydown = e => { const a = { ArrowLeft: [-.05, 0], ArrowRight: [.05, 0], ArrowUp: [0, -.05], ArrowDown: [0, .05] }[e.key]; if (a) { e.preventDefault(); e.stopPropagation(); const v = c.c[k] || [0, 0, 0]; set(v[0] + a[0], v[1] + a[1]); bus.done(); } };
    r.oninput = () => { for (const o of list) { const v = o.c[k] || [0, 0, 0]; o.c[k] = [v[0], v[1], r.value / 100]; } fill(r); bus.live(); }; r.onchange = () => bus.done();
  });
  H('Detail and effects'); DETAIL.forEach(S1);
  buttons([['Reset color', () => { for (const o of list) { o.c = {}; o.look = ''; o.la = 100; } bus.done(); }], ['Same for all clips', () => { for (const o of P.clips) if (o.c) { o.c = structuredClone(c.c); o.look = c.look; o.la = c.la; } bus.done(); bus.act('say', 'Every clip now has these colors'); }]]);
}
/* reads the picture under the marker and evens out brightness, contrast and color cast */
function auto(c) {
  const s = sample(c); if (!s) return null; const cv = document.createElement('canvas'); cv.width = 96; cv.height = 54; const x = cv.getContext('2d', { willReadFrequently: true }); x.drawImage(s, 0, 0, 96, 54); const d = x.getImageData(0, 0, 96, 54).data, l = []; let r = 0, g = 0, b = 0, n = 0, sat = 0;
  for (let i = 0; i < d.length; i += 4) { const m = Math.max(d[i], d[i + 1], d[i + 2]), k = Math.min(d[i], d[i + 1], d[i + 2]); l.push(.2126 * d[i] + .7152 * d[i + 1] + .0722 * d[i + 2]); sat += m ? (m - k) / m : 0; if (m - k < 70 && m > 30) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; } }
  l.sort((a, q) => a - q); const lo = l[l.length * .02 | 0], mid = l[l.length >> 1], hi = l[l.length * .98 | 0], R = v => Math.round(v), y = (r + g + b) / 3 || 1, warm = n > 200 ? clamp((b - r) / y * 100, -30, 30) : 0, tint = n > 200 ? clamp((g - (r + b) / 2) / y * 80, -20, 20) : 0;
  return { exp: R(clamp((112 - mid) * .28, -25, 35)), con: R(clamp((205 - (hi - lo)) * .22, -5, 35)), lo: R(clamp((26 - lo) * .5, 0, 18)), hi: R(clamp((225 - hi) * .15, -15, 12)), temp: R(warm), tint: R(tint), vib: R(clamp(30 - sat / l.length * 60, 0, 25)) };
}

/* ---------- sound ---------- */
function soundTab(c, list) {
  const m = media.get(c.media), set = k => v => { for (const o of list) o[k] = v; }, sl = (n, k, a, b, o = {}) => slider(n, a, b, () => c[k], set(k), { sound: true, def: 0, ...o });
  sl('Volume', 'vol', 0, 200, { unit: '%', def: 100, stick: 100, max: 800 }); toggle('Mute', () => c.mute, set('mute')); if (m?.audio.length > 1) choice('Sound track', m.audio.map((a, i) => [i, a.name || 'Track ' + (i + 1)]), () => c.at, v => { for (const o of list) if (media.get(o.media)?.audio[v]) o.at = +v; });
  buttons([['Set a good volume', () => { for (const o of list) { const a = media.get(o.media)?.audio[o.at]; if (a?.rms) o.vol = Math.round(clamp(.13 / a.rms * 100, 20, 400)); } bus.done(); }], ['Separate audio', () => bus.act('separate'), c.type !== 'video']]);
  H('Fade'); sl('Fade in', 'fi', 0, 5, { step: .1, unit: 's' }); sl('Fade out', 'fo', 0, 5, { step: .1, unit: 's' });
  H('Clean up'); sl('Noise reduction', 'dn', 0, 100); add('Takes out steady noise such as fans, hiss and hum.', 'note'); sl('Even out', 'even', 0, 100); add('Brings quiet parts up and loud parts down.', 'note');
  H('Tone'); sl('Voice clarity', 'voice', 0, 100); sl('Bass', 'bass', -100, 100, { stick: 0 }); sl('Treble', 'treble', -100, 100, { stick: 0 });
  buttons([['Reset sound', () => { for (const o of list) { const a = o.at; Object.assign(o, M.SOUND); o.at = a; } bus.done(); }], ['Same for all clips', () => { for (const o of P.clips) if (o.type === c.type && M.hasSound(o)) for (const k of Object.keys(M.SOUND)) if (k !== 'at') o[k] = c[k]; bus.done(); bus.act('say', 'Done. Every clip like this one now sounds the same'); }]]);
}

/* ---------- speed and length ---------- */
function speedTab(c, list) {
  const still = c.type === 'image' || c.freeze;
  if (!still) {
    const go = v => { const ids = list.map(o => o.id); M.rewind(); for (const id of ids) { const o = get(id); if (o && o.speed && o.type !== 'image' && !o.freeze) M.speed(o, v, S.ripple); } };
    chips([[.25, '¼×'], [.5, '½×'], [.75, '¾×'], [1, 'Normal'], [1.5, '1.5×'], [2, '2×'], [4, '4×'], [8, '8×']], () => get(c.id)?.speed, v => { go(+v); bus.done(); });
    const at = () => Math.log2(get(c.id)?.speed || 1); slider('Speed', -3.33, 3.33, at, v => go(2 ** v), { step: .01, stick: 0, def: 0, sound: true, show: v => (2 ** v).toFixed(2) + '×' }).lastChild.onclick = e => typeIn(e.target, +(2 ** at()).toFixed(3), v => { go(clamp(v, .1, 10)); bus.done(); });
    toggle('Keep the natural pitch', () => c.pitch, v => { for (const o of list) o.pitch = v; });
  }
  const len = add(`<span>Length</span><input type="number" min=".1" step=".1" style="grid-column:2/4;color:var(--ink);justify-self:end;width:100px" aria-label="Length in seconds">`, 'f').lastChild; const show = () => { const o = get(c.id); if (o) len.value = +o.dur.toFixed(2); }; syncs.push(show); show();
  len.onchange = () => { const v = +len.value; if (!(v > 0)) return show(); if (still) for (const o of list) M.trimEnd(o, o.start + v, Infinity, S.ripple); else M.speed(c, clamp(c.dur * c.speed / v, .1, 10), S.ripple); bus.done(); }; add(still ? 'In seconds.' : 'In seconds. Typing a length changes the speed to match.', 'note');
  if (c.type === 'video' && !c.freeze) buttons([['Add a still frame', () => bus.act('still')], ['Normal speed', () => { M.speed(c, 1, S.ripple); bus.done(); }]]);
}

/* ---------- transitions ---------- */
let pics; const cards = () => pics ||= ['#2f86ff,#0d2f7a', '#ffb347,#d6433b'].map((g, i) => { const c = new OffscreenCanvas(128, 72), x = c.getContext('2d'), [a, b] = g.split(','), l = x.createLinearGradient(0, 0, 128, 72); l.addColorStop(0, a); l.addColorStop(1, b); x.fillStyle = l; x.fillRect(0, 0, 128, 72); x.fillStyle = '#ffffffd0'; if (i) { x.beginPath(); x.moveTo(20, 72); x.lineTo(60, 26); x.lineTo(100, 72); x.fill(); x.beginPath(); x.arc(98, 20, 9, 0, 7); x.fill(); } else { x.beginPath(); x.roundRect(34, 20, 60, 34, 14); x.fill(); x.fillStyle = b; x.fillRect(48, 33, 12, 4); x.fillRect(52, 29, 4, 12); x.beginPath(); x.arc(78, 35, 5, 0, 7); x.fill(); } return c; });
export function transTile(cv, type, k) { const r = tiles(), gl = r.gl, [a, b] = cards(); cv.width = 128; cv.height = 72; r.tick = (r.tick || 0) + 1; r.into(null); r.fl ||= 0; const A = r.target('ta', 128, 72), B = r.target('tb', 128, 72); for (const [n, f, s] of [['ca', A, a], ['cb', B, b]]) { const t = r.load(n, s, 1); r.into(f); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t.tex); r.use('copy', { ...r.full(false), op: 1 }); r.quad(); } r.into(null); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, B.t.tex); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, A.t.tex); r.trans(type, k, 16 / 9); cv.getContext('2d').drawImage(r.cv, 0, 0); }
function transGrid(d, now, pick) {
  d.innerHTML = TRANS.map(t => `<button data-v="${t[0]}" ${now ? `aria-pressed="${now === t[0]}"` : ''}><canvas></canvas>${t[1]}</button>`).join('');
  for (const b of d.children) { const cv = b.firstChild, ty = b.dataset.v; transTile(cv, ty, ty === 'black' ? .3 : .45); let r = 0; b.onpointerenter = () => { const t0 = performance.now(); const f = n => { transTile(cv, ty, Math.min(1, ((n - t0) / 900) % 1.35)); r = requestAnimationFrame(f); }; r = requestAnimationFrame(f); }; b.onpointerleave = () => { cancelAnimationFrame(r); transTile(cv, ty, ty === 'black' ? .3 : .45); }; b.onclick = () => pick(ty); }
}
function transition(c) {
  H('Transition'); const d = add('', 'trs'); transGrid(d, c.tr.type, v => { c.tr.type = S.lastTr = v; bus.done(); bus.act('showTr', c.id); }); d.style.marginBottom = '10px';
  slider('Length', .1, 3, () => c.tr.dur, v => { c.tr.dur = v; }, { step: .05, unit: 's', def: S.trd, max: 10 }); if (!M.prevOf(c)) add('This clip has nothing right before it, so it fades in from the background.', 'note');
  buttons([['Use on every cut', () => { for (const o of P.clips) if (o.type !== 'text' && o.type !== 'audio' && M.prevOf(o)) o.tr = { ...c.tr }; bus.done(); }], ['Remove', () => bus.act('delete')]]);
}

/* ---------- text ---------- */
export const PRESETS = [['Title', { size: 110, font: 'Figtree' }, { anim: 'pop' }], ['Meme', { size: 120, font: 'Anton', bold: false, caps: true, out: 14, sh: 0 }, {}], ['Esports', { size: 104, font: 'Russo One', bold: false, caps: true, color: '#7ce7ff', out: 8, outc: '#0a1a3a' }, { anim: 'up' }], ['Arcade', { size: 58, font: 'Press Start 2P', bold: false, color: '#ffe14d', out: 10 }, { anim: 'type' }], ['Comic', { size: 120, font: 'Bangers', bold: false, color: '#ffdf3d', out: 14 }, { anim: 'pop' }], ['Label', { size: 62, font: 'Figtree', box: 85, sh: 0 }, { anim: 'fade' }], ['Sci-fi', { size: 84, font: 'Orbitron', color: '#ff7ad9', caps: true }, { anim: 'fade' }], ['Handmade', { size: 104, font: 'Permanent Marker', bold: false }, { anim: 'up' }]];
function text(list) {
  const c = list[0], s = c.st, all = f => { for (const o of list) f(o); }, st = (k, v) => all(o => { o.st[k] = v; });
  if (list.length > 1) add(`Changes apply to all ${list.length} selected texts.`, 'note'); const t = add('<textarea id="txt" rows="3" aria-label="Text"></textarea>').firstChild; t.value = c.text; t.oninput = () => { c.text = t.value; bus.live(); }; t.onchange = () => bus.done();
  add('', '').style.height = '6px'; choice('Font', FONTS.map(f => [f[0], f[0] + ' · ' + f[1]]), () => s.font, v => { st('font', v); needFont(v, () => bus.live()); }); slider('Size', 12, 300, () => s.size, v => st('size', v), { max: 900 });
  chips([['bold', icon('b'), 'Bold'], ['italic', icon('i'), 'Italic'], ['caps', '<b>AA</b>', 'All capitals'], ['align', icon(s.align), 'Alignment']], null, v => { if (v === 'align') st('align', { left: 'center', center: 'right', right: 'left' }[s.align]); else st(v, !s[v]); bus.done(); }).querySelectorAll('button').forEach(b => { if (b.dataset.v !== 'align') b.setAttribute('aria-pressed', !!s[b.dataset.v]); });
  color('Color', () => s.color, v => st('color', v)); H('Animation'); choice('Style', [['none', 'None'], ['fade', 'Fade'], ['pop', 'Pop in'], ['up', 'Slide up'], ['type', 'Typewriter'], ['words', 'Highlight each word']], () => c.anim, v => { all(o => { o.anim = v; }); bus.act('replay', c.id); }); if (c.anim === 'words') color('Highlight', () => s.hi, v => st('hi', v));
  H('Outline and shadow'); slider('Outline', 0, 40, () => s.out, v => st('out', v), { def: 0 }); if (s.out) color('Outline color', () => s.outc, v => st('outc', v)); slider('Shadow', 0, 100, () => s.sh, v => st('sh', v), { def: 40 }); slider('Box behind', 0, 100, () => s.box, v => st('box', v), { def: 0 }); if (s.box) color('Box color', () => s.boxc, v => st('boxc', v));
  H('Position'); slider('Across', -50, 50, () => c.x * 100, v => all(o => { o.x = v / 100; }), { def: 0, stick: 0, show: v => Math.round(v), min: -100, max: 100 }); slider('Down', -50, 50, () => c.y * 100, v => all(o => { o.y = v / 100; }), { def: 0, stick: 0, show: v => Math.round(v), min: -100, max: 100 }); slider('Angle', -180, 180, () => c.rot, v => all(o => { o.rot = v; }), { unit: '°', def: 0, stick: 0 }); slider('Opacity', 0, 100, () => c.op, v => all(o => { o.op = v; }), { unit: '%', def: 100 }); slider('Line width', 20, 100, () => s.wide, v => st('wide', v), { unit: '%', def: 86 }); slider('Line spacing', 80, 200, () => s.gap, v => st('gap', v), { unit: '%', def: 120 });
  if (c.cap) buttons([['Same for all captions', () => { for (const o of P.clips) if (o.cap) { o.st = { ...s }; o.x = c.x; o.y = c.y; o.anim = c.anim; } bus.done(); bus.act('say', 'Every caption now looks the same'); }], ['Remove', () => bus.act('delete')]]);
}

/* ---------- the library ---------- */
export function library(files, missing = []) {
  const here = files.map(f => media.get(f.id)).filter(Boolean);
  const bin = $('bin'); bin.textContent = ''; const used = new Set(P.clips.map(c => c.media));
  for (const m of here) { const d = document.createElement('div'); d.className = 'it'; d.dataset.m = m.id; d.title = m.name + (m.note ? '\n' + m.note : ''); d.innerHTML = `<span class="pic">${m.kind === 'audio' ? icon('note') : ''}</span><span class="n">${esc(m.name)}</span>${m.kind !== 'image' ? `<span class="len" style="bottom:27px">${clock(m.dur)}</span>` : ''}<button data-add title="Add to the timeline" aria-label="Add ${esc(m.name)} to the timeline">${icon('plus')}</button>${used.has(m.id) ? '' : `<button class="rm" data-rm title="Remove from the library" aria-label="Remove ${esc(m.name)}">${icon('x')}</button>`}`; if (m.poster) { const c = document.createElement('canvas'); c.width = m.poster.width; c.height = m.poster.height; c.getContext('2d').drawImage(m.poster, 0, 0); d.firstChild.append(c); } bin.append(d); }
  for (const f of missing) { const d = document.createElement('div'); d.className = 'it miss'; d.innerHTML = `<span class="pic"></span><span class="n">${esc(f.name)}</span><button data-find title="Find this file">${icon('lib')}</button>`; bin.append(d); }
  $('libNote').textContent = missing.length ? 'Some files need to be picked again. Click one to find it.' : here.length ? 'Drag one to the timeline, or press + to add it to the end of the highlighted track.' : 'You can also drop files anywhere in the window. They stay on this computer.';
}
export function captions() {
  const box = $('caps'), list = P.clips.filter(c => c.cap).sort((a, b) => a.start - b.start); if (box.contains(document.activeElement) && box.children.length === list.length) { [...box.children].forEach((d, i) => { d.dataset.c = list[i].id; d.classList.toggle('on', S.sel.has(list[i].id)); d.firstChild.textContent = clock(list[i].start); }); return; }
  box.innerHTML = list.map(c => `<div class="cap${S.sel.has(c.id) ? ' on' : ''}" data-c="${c.id}"><button>${clock(c.start)}</button><input type="text" value="${esc(c.text.replace(/\n/g, ' '))}" aria-label="Caption at ${clock(c.start)}"></div>`).join('');
}
export function transitions() { transGrid($('trs'), null, v => bus.act('trans', v)); }
export function presets() { $('presets').innerHTML = PRESETS.map(([n, s], i) => `<button data-p="${i}" style="font-family:'${s.font}',sans-serif;${s.bold === false ? '' : 'font-weight:700;'}color:${s.color || '#fff'};${s.caps ? 'text-transform:uppercase;' : ''}${s.font === 'Press Start 2P' ? 'font-size:13px;' : ''}${s.out ? `text-shadow:-1.5px 0 ${s.outc || '#000'},1.5px 0 ${s.outc || '#000'},0 1.5px ${s.outc || '#000'},0 -1.5px ${s.outc || '#000'}` : ''}">${s.box ? '<span style="background:#000;padding:4px 9px;border-radius:5px">' + n + '</span>' : n}</button>`).join(''); }
