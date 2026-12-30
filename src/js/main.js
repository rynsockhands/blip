/* Puts the parts together: files, tools, the preview you can drag on, shortcuts, saving and the export window. */
import * as M from './model.js';
import { P, get, end, total, on, frame, clamp } from './model.js';
import { media, open, onMedia, blobOf, KINDS, MB } from './media.js';
import { player, warm, attach, draw, refresh, seek, play, pause, stop, toggle, changed, volume, dropReaders } from './player.js';
import { fitBox, layout, needFont, FONTS } from './render.js';
import * as T from './timeline.js';
import * as Pn from './panels.js';
import * as X from './export.js';
import * as DB from './store.js';
import { VERSION } from './version.js';
import { $, S, bus, icon, toast, clock, follow, fill, openAt } from './ui.js';

const desk = window.blipDesktop || null; let files = [], missing = [], tabs = [], ti = -1, crop = null, ready = false;
const lib = () => Pn.library(files, missing);

/* ---------- after every change ---------- */
bus.box = (c, m, g) => fitBox(c, m, P.W, P.H, g);
bus.live = snd => { if (!snd || player.playing) changed(); T.render(); overlay(); };
bus.done = () => { M.commit(); for (const id of [...S.sel]) if (!get(id)) S.sel.delete(id); if (S.tr && !get(S.tr)?.tr) S.tr = null; changed(); T.render(); Pn.update(); chrome(); overlay(); later(); };
bus.pick = () => { T.render(); Pn.render(); Pn.captions(); chrome(); overlay(); if (S.sel.size && innerWidth <= 1020 && innerWidth > 640 && !crop) $('side').classList.add('open'); };
bus.act = (a, v) => ACT[a]?.(v);
const jump = ok => { if (!ok) return; if (crop) endCrop(false); for (const id of [...S.sel]) if (!get(id)) S.sel.delete(id); S.gap = null; if (S.tr && !get(S.tr)?.tr) S.tr = null; size(); changed(); T.render(); Pn.update(); lib(); chrome(); overlay(); later(); };

const picked = () => [...S.sel].map(get).filter(Boolean);
const under = (kinds = ['video', 'image']) => { const t = player.t; for (const tr of P.tracks) { const c = on(tr.id).find(c => kinds.includes(c.type) && t >= c.start - 1e-4 && t < end(c)); if (c && !tr.hide) return c; } return null; };
/* the clip a tool works on: the one that is selected, or else the one under the marker */
const aim = kinds => picked().find(c => kinds.includes(c.type)) || under(kinds);
const say = m => toast(m);

/* ---------- editing tools ---------- */
const ACT = {
  say, goto: t => seek(t), replay: id => { const c = get(id); if (c) { stop(); seek(c.start).then?.(play); } }, showTr: id => { const s = M.transitionSpan(get(id)); if (s) { stop(); seek(Math.max(0, s.from - .3)); play(); setTimeout(pause, (s.to - s.from + .8) * 1000); } },
  split() { const ids = picked().filter(c => c.start < player.t && end(c) > player.t).map(c => c.id), r = M.split(player.t, ids); if (!r.length) return say('Move the marker inside a clip to split it'); S.sel = new Set([(r.find(c => c.track === 'main') || r[0]).id]); bus.done(); },
  trimL() { side1('l'); }, trimR() { side1('r'); },
  join() { let ids = [...S.sel]; if (ids.length < 2) { const c = picked()[0] || under(['video', 'image', 'audio']); if (!c) return say('Select the clips to join'); const row = on(c.track), i = row.indexOf(c), fits = (a, b) => a && b && a.media === b.media && Math.abs(a.in + a.dur * a.speed - b.in) < .02 && Math.abs(end(a) - b.start) < .02, o = fits(row[i - 1], c) ? row[i - 1] : row[i + 1] || row[i - 1]; if (!o) return say('There is no other clip on this track to join'); ids = [c.id, o.id]; } const r = M.join(ids); if (!r.joined && !r.moved) return say('These clips already play back to back'); bus.done(); say(r.joined ? 'Joined into one clip' : 'Moved together, so they play back to back'); },
  delete() {
    if (S.tr) { const c = get(S.tr); if (c) c.tr = null; S.tr = null; return bus.done(); } if (S.gap) { const g = S.gap; S.gap = null; M.close(g.a, g.b, g.t === 'main' && S.ripple ? null : g.t); return bus.done(); }
    if (S.sel.size) { M.remove([...S.sel], S.ripple); S.sel.clear(); return bus.done(); }
    if (S.a !== null && S.b !== null) return ACT.range('del'); say('Select a clip first');
  },
  range(g) { const { a, b } = S; S.a = S.b = null; if (g === 'del') { M.removeRange(a, b); player.t = a; bus.done(); toast(`Cut out ${(b - a).toFixed(1)} seconds`, 'Undo', undo); } else if (g === 'keep') { M.keepRange(a, b); player.t = 0; bus.done(); T.fit(); } else T.render(); chrome(); },
  mark() { if (S.a !== null && S.b !== null) { S.a = S.b = null; return T.render(), chrome(); } const n = total(); if (!n) return; const w = Math.max(.5, ($('tlv').clientWidth - 200) / S.pps * .25); S.a = Math.min(player.t, Math.max(0, n - .5)); S.b = Math.min(n, S.a + w); T.render(); chrome(); toast('Drag the red edges around the part you want to cut out'); },
  separate() { const c = aim(['video']); if (!c) return say('Select a video clip first'); if (c.at < 0) return say('This clip\u2019s sound is already separate'); const m = media.get(c.media); if (!m?.audio.length) return say('This clip has no sound'); const r = M.separate(c, m.audio.length); bus.done(); say(r.length > 1 ? `This recording has ${r.length} sound tracks. Each now has its own row` : 'The sound now has its own row'); },
  crop() { crop ? endCrop(true) : startCrop(); },
  speed() { const c = aim(['video', 'audio', 'image']); if (!c) return say('Select a clip first'); S.sel = new Set([c.id]); S.tr = S.gap = null; Pn.setTab('speed'); bus.pick(); $('side').classList.add('open'); },
  still() { const c = aim(['video']); if (!c) return say('Put the marker on a video clip'); const f = M.still(c, clamp(player.t, c.start, end(c) - 1 / P.fps)); S.sel = new Set([f.id]); player.t = f.start; Pn.setTab('speed'); bus.done(); },
  trans(type) { const list = P.clips.filter(c => M.kindOf(c) === 'video'); if (!list.length) return say('Add a clip first'); let c = picked().find(o => M.kindOf(o) === 'video' && M.prevOf(o)); if (!c) { const cuts = list.filter(M.prevOf); c = (cuts.length ? cuts : list).reduce((a, b) => Math.abs(a.start - player.t) <= Math.abs(b.start - player.t) ? a : b); } c.tr = { type, dur: c.tr?.dur || S.trd }; S.lastTr = type; S.sel.clear(); S.gap = null; S.tr = c.id; bus.done(); T.reveal(c.start); ACT.showTr(c.id); },
  copy() { const l = picked(); if (l.length) { clip = structuredClone(l); say(l.length > 1 ? l.length + ' clips copied' : 'Copied'); } },
  cut() { const l = picked(); if (l.length) { clip = structuredClone(l); ACT.delete(); } },
  paste() { if (clip.length) drop(clip, player.t); }, dup() { const l = picked(); if (l.length) drop(l, Math.max(...l.map(end))); },
  look() { const c = picked().find(c => c.c); if (c) { style = structuredClone({ c: c.c, look: c.look, la: c.la }); say('Colors copied. Select other clips and paste them'); } }, plook() { for (const c of picked()) if (c.c && style) Object.assign(c, structuredClone(style)); bus.done(); },
  mute() { const l = picked().filter(M.hasSound); if (!l.length) return; const v = !l[0].mute; for (const c of l) c.mute = v; bus.done(); }, all() { S.sel = new Set(P.clips.map(c => c.id)); S.tr = S.gap = null; bus.pick(); },
  menu([x, y]) { const c = picked()[0], v = picked().some(c => c.type === 'video'); menu([['Split at the marker', 'split', 'S'], ['Duplicate', 'dup', 'Ctrl+D'], ['Copy', 'copy', 'Ctrl+C'], ['Paste at the marker', 'paste', 'Ctrl+V', !clip.length], 0, ...(v ? [['Separate audio', 'separate', ''], ['Crop', 'crop', 'C'], ['Still frame here', 'still', '']] : []), ...(picked().some(M.hasSound) ? [[c.mute ? 'Unmute' : 'Mute', 'mute', 'M']] : []), ...(c?.c ? [['Copy colors', 'look', ''], ['Paste colors', 'plook', '', !style]] : []), 0, ['Delete', 'delete', 'Del']], x, y); },
};
/* ---------- tracks ---------- */
function newTrack(kind) { const t = M.newTrack(kind); S.track = t.id; bus.done(); T.headOf(t.id)?.scrollIntoView({ block: 'nearest' }); say(`${T.title(t)} added. Drag clips onto it, or press + in the library`); }
$('tAddV').onclick = () => newTrack('video'); $('tAddA').onclick = () => newTrack('audio');
ACT.track = ([id, x, y]) => {
  const t = M.track(id), k = t.kind, list = [['Rename', () => renameTrack(id)]]; if (k !== 'text') list.push([`Add ${k === 'video' ? 'a video' : 'an audio'} track`, () => newTrack(k)], ['Select its clips', () => { S.sel = new Set(on(id).map(c => c.id)); S.tr = S.gap = null; bus.pick(); }, '', !on(id).length]);
  list.push(0, [k === 'video' ? 'Move up (in front)' : 'Move up', () => { M.shift(id, -1); bus.done(); }, '', M.beside(id, -1) < 0], [k === 'video' ? 'Move down (behind)' : 'Move down', () => { M.shift(id, 1); bus.done(); }, '', M.beside(id, 1) < 0]);
  if (id !== 'main') list.push(0, ['Delete track', () => { const n = on(id).length, w = T.title(t); M.dropTrack(id); if (S.track === id) S.track = 'main'; bus.done(); if (n) toast(`${w} and its ${n} clip${n > 1 ? 's' : ''} deleted.`, 'Undo', undo); }]); menu(list, x, y);
};
function renameTrack(id) { const h = T.headOf(id), b = h.querySelector('[data-tn]'), q = document.createElement('input'); q.type = 'text'; q.maxLength = 30; q.value = T.title(M.track(id)); q.setAttribute('aria-label', 'Track name'); b.hidden = true; h.prepend(q); q.focus(); q.select(); let done = false; const end = ok => { if (done) return; done = true; const v = q.value.trim(), t = M.track(id); q.remove(); b.hidden = false; if (ok && t && v !== T.title(t)) { if (v) t.name = v; else delete t.name; bus.done(); } }; q.onblur = () => end(true); q.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') end(true); if (e.key === 'Escape') end(false); }; }

let clip = [], style = null;
function menu(list, x, y) { const m = $('mCtx'); m.textContent = ''; for (const o of list) { if (!o) { m.append(document.createElement('hr')); continue; } const b = document.createElement('button'); b.innerHTML = `${o[0]}<kbd>${o[2] || ''}</kbd>`; b.disabled = !!o[3]; b.onclick = () => { m.hidePopover(); typeof o[1] === 'string' ? ACT[o[1]]() : o[1](); }; m.append(b); } openAt(m, x, y); }
/* trims away everything before or after the marker */
function side1(s) {
  const t = player.t, l = (picked().length ? picked() : on(M.track(S.track) ? S.track : 'main')).filter(c => c.start < t - 1e-4 && end(c) > t + 1e-4); if (!l.length) return say('Move the marker inside a clip to trim it');
  for (const c of l) { const md = media.get(c.media)?.dur ?? Infinity; if (s === 'l') { const r = M.trimStart(c, t, md, S.ripple); if (r.gap) { M.shut(...r.gap); player.t = r.gap[1]; } } else M.trimEnd(c, t, md, S.ripple); } bus.done(); T.reveal();
}
function drop(list, t) {
  for (const c of list) if (c.media && !files.some(f => f.id === c.media)) { const f = tabs.flatMap(x => x.files).find(f => f.id === c.media); if (f) { files.push(f); if (!media.has(f.id)) missing.push(f); lib(); } }
  const t0 = Math.min(...list.map(c => c.start)), made = list.map(c => Object.assign(structuredClone(c), { id: M.uid(), start: t + c.start - t0, tr: c.tr && null })), dur = Math.max(...made.map(end)) - t, onMain = made.filter(c => c.track === 'main');
  if (onMain.length) { const h = on('main').find(c => c.start < t - 1e-4 && end(c) > t + 1e-4); if (h) M.cut(h, t); if (!onMain.every(c => M.free('main', c.start, c.dur))) M.push(t, dur, S.ripple ? null : 'main'); }
  for (const c of made) { if (!M.track(c.track) || !M.free(c.track, c.start, c.dur)) c.track = M.roomOn(M.kindOf(c), c.start, c.dur).id; P.clips.push(c); } S.sel = new Set(made.map(c => c.id)); S.tr = S.gap = null; bus.done();
}
const undo = () => jump(M.undo()), redo = () => jump(M.redo());

/* ---------- files ---------- */
const meta = (id, f) => ({ id, name: f.name, size: f.size, type: f.type, ...(f.path || desk?.pathOf(f) ? { path: f.path || desk.pathOf(f) } : {}) }), text = async f => (await blobOf(f)).text();
async function addFiles(list, at) {
  list = [...list]; const subs = list.filter(f => /\.(srt|vtt)$/i.test(f.name)), proj = list.find(f => /\.(blip|json)$/i.test(f.name)); if (proj) return openProject(proj); for (const f of subs) srt(await text(f));
  const got = []; for (const f of list.filter(f => !subs.includes(f))) {
    const twin = [...media.values()].find(m => m.file.name === f.name && m.size === f.size && m.file.lastModified === f.lastModified);
    if (twin) { if (!files.some(x => x.id === twin.id)) files.push(meta(twin.id, f)); got.push(twin); continue; }
    const old = missing.find(m => m.name === f.name && m.size === f.size), id = old?.id || M.uid(); toast('Opening ' + f.name + '…');
    try { const home = tabs[ti], m = await open(f, id); if (home !== tabs[ti]) { home.files.push(meta(id, f)); keepFile(m); continue; } if (old) { missing = missing.filter(x => x !== old); Object.assign(old, meta(id, f)); } else { files.push(meta(id, f)); got.push(m); } if (m.note) toast(f.name + ': ' + m.note + ' Only its sound was added.'); else $('toast').hidden = true; keepFile(m); } catch (e) { console.warn(e); toast(`Couldn\u2019t open ${f.name}. ${e.message || ''}`); }
  }
  lib(); if (!got.length) { if (list.length) { dropReaders(); jump(true); } return; }
  const empty = !P.clips.length; if (empty) firstShape(got.find(m => m.kind === 'video') || got.find(m => m.kind === 'image'));
  if (empty || at) { let pos = at?.start; for (const m of got) { const c = put(m, at && { ...at, start: pos }); if (at) { pos = end(c); if (m.kind !== kindAt(at.track)) at = undefined; } } S.sel = new Set(); bus.done(); if (empty) { player.t = 0; T.fit(); refresh(); } } else say(got.length > 1 ? got.length + ' files added to the library. Drag them to the timeline or press +' : 'Added to the library. Drag it to the timeline or press +'); later();
}
const kindAt = t => t === 'new' ? null : M.track(t)?.kind;
let kept = new Set(), full = false; async function keepFile(m) { if (kept.has(m.id)) return; warm(); if (m.file.url || desk?.pathOf(m.file)) return later(); /* the Windows app remembers where the file is */
  /* copying a big recording is heavy work for the disk, so it waits for a quiet moment */
  do await new Promise(r => setTimeout(r, m.size > 5e7 ? 4000 : 0)); while (player.playing); if (kept.has(m.id) || !media.has(m.id)) return; if (await DB.keep(m)) kept.add(m.id); else full = true; later(); }
function firstShape(m) { if (!m) return; const r = m.w / m.h, a = M.ASPECTS.find(([k]) => { const [x, y] = k.split(':'); return Math.abs(x / y / r - 1) < .03; }); if (a) shape(a[0]); else { const k = 1080 / Math.min(m.w, m.h); P.W = Math.round(m.w * k / 2) * 2; P.H = Math.round(m.h * k / 2) * 2; } if (m.fps) P.fps = near(m.fps); size(); }
const near = f => [24, 25, 30, 50, 60].reduce((x, y) => Math.abs(y - f) < Math.abs(x - f) ? y : x);
/* puts a file on the timeline; without a place, pictures go at the end and music starts at the marker */
function put(m, at) {
  if (m.fps && near(m.fps) > P.fps) P.fps = near(m.fps);
  const type = m.kind, c = M.make(type, { media: m.id, name: m.name, dur: type === 'image' ? S.pic : Math.max(1 / P.fps, Math.floor(m.dur * P.fps + .01) / P.fps) }); if (type === 'video' && !m.audio.length) c.at = -1;
  if (!at) { const a = M.track(S.track); if (a && a.kind === (type === 'audio' ? 'audio' : 'video') && (type !== 'audio' || a.keep)) { c.track = a.id; c.start = Math.max(0, ...on(a.id).map(end)); } else if (type === 'audio') { c.start = on('main').length && player.t < total() - .1 ? player.t : 0; c.track = M.roomOn('audio', c.start, c.dur).id; } else { c.track = 'main'; c.start = Math.max(0, ...on('main').map(end)); } P.clips.push(c); return c; }
  c.start = at.start; c.track = at.track === 'new' ? M.addTrack(type === 'audio' ? 'audio' : 'video').id : at.track; P.clips.push(c); if (!M.free(c.track, c.start, c.dur, [c.id])) { const h = on(c.track).find(o => o !== c && o.start < c.start - 1e-4 && end(o) > c.start + 1e-4); if (h) c.start = c.start - h.start < h.dur / 2 ? h.start : end(h); const nx = on(c.track).filter(o => o !== c && o.start >= c.start - 1e-4)[0]; if (nx && nx.start < end(c)) M.push(c.start, end(c) - nx.start, c.track === 'main' && S.ripple ? null : c.track, [c.id]); } return c;
}
$('bin').addEventListener('click', e => { const it = e.target.closest('.it'); if (!it) return; if (it.classList.contains('miss')) return $('file').click(); const m = media.get(it.dataset.m); if (e.target.closest('[data-add]')) { const c = put(m); S.sel = new Set([c.id]); S.tr = S.gap = null; bus.done(); T.reveal(c.start); lib(); } if (e.target.closest('[data-rm]')) { files = files.filter(f => f.id !== m.id); lib(); tidyFiles(); later(); } });
$('bin').addEventListener('pointerdown', e => {
  const it = e.target.closest('.it[data-m]'); if (!it || e.button || e.target.closest('button')) return; const m = media.get(it.dataset.m); let g, at = null;
  follow(e, q => { if (!g) { g = document.createElement('div'); g.className = 'ghost'; const c = it.querySelector('canvas'); if (c) { const k = document.createElement('canvas'); k.width = c.width; k.height = c.height; k.getContext('2d').drawImage(c, 0, 0); g.append(k); } document.body.append(g); } g.style.left = q.clientX + 'px'; g.style.top = q.clientY + 'px'; at = T.over(q.clientX, q.clientY, m.kind === 'audio' ? 'audio' : 'video', m.kind === 'image' ? S.pic : m.dur); }, () => { g?.remove(); T.leave(); if (at) { const c = put(m, at); S.sel = new Set([c.id]); S.tr = S.gap = null; bus.done(); lib(); } }, 5);
});
let deep = 0; const isFiles = e => e.dataTransfer?.types.includes('Files');
addEventListener('dragenter', e => { if (isFiles(e)) { deep++; $('drop').hidden = false; } }); addEventListener('dragleave', e => { if (isFiles(e) && --deep <= 0) { deep = 0; $('drop').hidden = true; } }); addEventListener('dragover', e => { if (isFiles(e)) e.preventDefault(); });
addEventListener('drop', e => { if (!isFiles(e)) return; e.preventDefault(); deep = 0; $('drop').hidden = true; addFiles(e.dataTransfer.files); });
$('file').accept = KINDS; $('file').onchange = e => { const l = [...e.target.files]; e.target.value = ''; addFiles(l); }; $('bAdd').onclick = $('bAdd2').onclick = () => $('file').click(); onMedia(m => { if (m.poster && !m.shown) { m.shown = true; lib(); } });

/* ---------- text and captions ---------- */
function addText(p) { const [, s, o] = Pn.PRESETS[p], c = M.make('text', { start: player.t, dur: 3, ...o }); Object.assign(c.st, s); c.track = M.roomOn('text', c.start, c.dur).id; P.clips.push(c); S.sel = new Set([c.id]); S.tr = S.gap = null; needFont(c.st.font, () => bus.live()); bus.done(); $('txt')?.select(); if (c.anim !== 'none') { player.t = Math.min(end(c), c.start + .4); T.marker(); refresh(); } }
function caption(start, dur, t) { const like = P.clips.find(c => c.cap), c = M.make('text', { start, dur, text: t, cap: true, y: .36, name: 'Caption' }); Object.assign(c.st, like ? like.st : { size: 58, box: 70, sh: 0 }); if (like) Object.assign(c, { x: like.x, y: like.y, anim: like.anim }); c.track = (P.tracks.find(k => k.kind === 'text' && on(k.id).some(o => o.cap) && M.free(k.id, start, dur)) || M.roomOn('text', start, dur)).id; P.clips.push(c); return c; }
$('presets').onclick = e => { const b = e.target.closest('button'); if (b) addText(+b.dataset.p); };
$('cAdd').onclick = () => { const nx = P.clips.filter(c => c.cap && c.start > player.t + .01).sort((a, b) => a.start - b.start)[0], c = caption(player.t, Math.max(.4, Math.min(2.5, nx ? nx.start - player.t : 9)), 'New caption'); S.sel = new Set([c.id]); S.tr = S.gap = null; bus.done(); const i = $('caps').querySelector(`[data-c="${c.id}"] input`); i?.focus(); i?.select(); };
$('cSrt').onclick = () => $('srtf').click(); $('srtf').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (f) srt(await f.text()); };
function srt(t) { const s = x => { const p = x.trim().replace(',', '.').split(':').map(Number); return p.reduce((a, b) => a * 60 + b, 0); }; let n = 0; for (const b of t.replace(/\r/g, '').split(/\n\s*\n/)) { const m = b.match(/([\d:.,]+)\s*-->\s*([\d:.,]+)[^\n]*\n([\s\S]+)/); if (!m) continue; const a = s(m[1]), z = s(m[2]); if (!(z > a)) continue; caption(a, z - a, m[3].replace(/<[^>]+>|\{[^}]+\}/g, '').trim()); n++; } if (n) bus.done(); say(n ? n + ' captions added' : 'No captions were found in that file'); }
$('cPaste').onclick = () => { $('pasteT').value = ''; $('dPaste').showModal(); }; $('pasteNo').onclick = () => $('dPaste').close();
$('pasteGo').onclick = () => { let t = player.t, n = 0; for (const l of $('pasteT').value.split('\n').map(l => l.trim()).filter(Boolean)) { const d = frame(clamp(l.length / 15, 1.2, 6)); caption(t, d, l); t += d; n++; } $('dPaste').close(); if (n) bus.done(); };
$('caps').addEventListener('click', e => { const c = get(e.target.closest('.cap')?.dataset.c); if (!c) return; S.sel = new Set([c.id]); S.tr = S.gap = null; if (player.t < c.start || player.t >= end(c)) seek(c.start); T.render(); T.reveal(c.start); Pn.render(); chrome(); overlay(); for (const d of $('caps').children) d.classList.toggle('on', d.dataset.c === c.id); });
$('caps').addEventListener('input', e => { const c = get(e.target.closest('.cap').dataset.c); if (c) { c.text = e.target.value; bus.live(); } }); $('caps').addEventListener('change', () => bus.done());

/* ---------- the preview ---------- */
const cv = $('cv'), ov = $('ov');
function size() { const r = $('view').getBoundingClientRect(), m = document.fullscreenElement ? 0 : 14, k = Math.min((r.width - m * 2) / P.W, (r.height - m * 2) / P.H); if (!(k > 0)) return; const w = Math.round(P.W * k), h = Math.round(P.H * k), d = Math.min(2, devicePixelRatio || 1), q = Math.min(1, w * d / P.W, player.soft ? (player.playing ? 540 : 1080) * player.scale / Math.min(P.W, P.H) : 1); $('frame').style.cssText = `width:${w}px;height:${h}px`; const W = Math.round(P.W * q), H = Math.round(P.H * q); if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; } draw(); overlay(); }
new ResizeObserver(() => size()).observe($('view')); document.addEventListener('fullscreenchange', size);
const k = () => $('frame').clientWidth / P.W;
const boxOf = c => { if (c.type === 'text') { const L = layout(null, c, P.W, P.H), s = c.st.align; return { cx: L.cx, cy: L.cy, w: L.w + L.pad * 2, h: L.h + L.pad * .5, a: c.rot * Math.PI / 180 }; } const m = media.get(c.media); if (!m) return null; const g = c.end ? M.view(c, (x => x * x * (3 - 2 * x))(clamp((player.t - c.start) / c.dur, 0, 1))) : c; return fitBox(c, m, P.W, P.H, g); };
function overlay() {
  ov.textContent = ''; if (crop) return cropView(); if (player.playing) return; const c = picked().length === 1 ? picked()[0] : null; if (!c || c.type === 'audio' || player.t < c.start - 1e-4 || player.t > end(c) + 1e-4) return; const b = boxOf(c); if (!b) return; const s = k(), d = document.createElement('div'); d.className = 'bx';
  d.style.cssText = `left:${(b.cx - b.w / 2) * s}px;top:${(b.cy - b.h / 2) * s}px;width:${b.w * s}px;height:${b.h * s}px;transform:rotate(${b.a}rad)`; for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const i = document.createElement('i'); i.style.left = x * 100 + '%'; i.style.top = y * 100 + '%'; i.dataset.k = 's'; d.append(i); } if (c.type === 'text' || c.track !== 'main') { const i = document.createElement('i'); i.className = 'rt'; i.dataset.k = 'r'; i.title = 'Turn'; d.append(i); } ov.append(d);
}
const inside = (b, x, y) => { const c = Math.cos(-b.a), s = Math.sin(-b.a), dx = x - b.cx, dy = y - b.cy; return Math.abs(dx * c - dy * s) < b.w / 2 && Math.abs(dx * s + dy * c) < b.h / 2; };
$('view').addEventListener('pointerdown', e => {
  if (e.button || !P.clips.length || e.target.closest('#empty')) return; if (crop) return cropDown(e); const r = $('frame').getBoundingClientRect(), s = k(), px = (e.clientX - r.left) / s, py = (e.clientY - r.top) / s, kind = e.target.dataset.k; let c = kind ? picked()[0] : null;
  if (!c) { const t = player.t; for (const tr of P.tracks) { if (tr.kind === 'audio' || tr.hide) continue; const o = on(tr.id).find(o => t >= o.start - 1e-4 && t < end(o) + 1e-4), b = o && boxOf(o); if (b && inside(b, px, py)) { c = o; break; } } const cur = picked()[0]; if (cur && picked().length === 1 && cur.type !== 'audio' && t >= cur.start && t <= end(cur)) { const b = boxOf(cur); if (b && inside(b, px, py)) c = cur; } }
  if (!c) { if (S.sel.size) { S.sel.clear(); bus.pick(); } return; } if (!S.sel.has(c.id) || S.sel.size > 1) { if (player.playing) { pause(); } S.sel = new Set([c.id]); S.tr = S.gap = null; bus.pick(); }
  const id = c.id, b = boxOf(c), g0 = c.end && player.t > c.start + c.dur / 2 ? 'end' : 'self', o0 = structuredClone(g0 === 'end' ? c.end : c), r0 = c.rot, st0 = c.st?.size, d0 = Math.hypot(px - b.cx, py - b.cy) || 1, a0 = Math.atan2(py - b.cy, px - b.cx);
  follow(e, q => {
    const c = get(id), o = g0 === 'end' ? c.end : c, x = (q.clientX - r.left) / s, y = (q.clientY - r.top) / s; let gx = false, gy = false;
    if (kind === 's') { const f = Math.hypot(x - b.cx, y - b.cy) / d0; if (c.st) c.st.size = clamp(Math.round(st0 * f), 8, 900); else { let z = o0.z * f; if (Math.abs(z - 100) < 2.5) z = 100; o.z = clamp(Math.round(z * 10) / 10, 5, 1000); } }
    else if (kind === 'r') { let a = r0 + (Math.atan2(y - b.cy, x - b.cx) - a0) * 180 / Math.PI; a = ((a + 180) % 360 + 360) % 360 - 180; const n = Math.round(a / 45) * 45; c.rot = Math.abs(a - n) < 4 ? n : Math.round(a); }
    else { let nx = o0.x + (x - px) / P.W, ny = o0.y + (y - py) / P.H; const w = b.w / P.W / 2, h = b.h / P.H / 2, st = 8 / s; if (S.snap && !q.altKey) { for (const v of [0, .5 - w, w - .5]) if (Math.abs(nx - v) * P.W < st) { nx = v; gx = !v; break; } for (const v of [0, .5 - h, h - .5]) if (Math.abs(ny - v) * P.H < st) { ny = v; gy = !v; break; } } o.x = nx; o.y = ny; }
    if (c.c) Pn.keepIn(c); refresh(); overlay(); for (const [on, css] of [[gx, 'left:50%;top:0;bottom:0;width:1px'], [gy, 'top:50%;left:0;right:0;height:1px']]) if (on) { const l = document.createElement('div'); l.className = 'ln'; l.style.cssText = css; ov.append(l); } Pn.sync();
  }, (q, moved) => { if (moved) bus.done(); }, 4);
});
$('view').addEventListener('dblclick', e => { if (picked()[0]?.type === 'text') { $('side').classList.add('open'); $('txt')?.focus(); $('txt')?.select(); } });
$('view').addEventListener('wheel', e => { const c = picked()[0]; if (!c?.c || crop || !(e.ctrlKey || e.metaKey)) return; e.preventDefault(); c.z = clamp(Math.round(c.z * Math.exp(-e.deltaY * .001)), 5, 1000); Pn.keepIn(c); bus.live(); Pn.sync(); clearTimeout(wz); wz = setTimeout(bus.done, 300); }, { passive: false }); let wz = 0;

/* ---------- cropping ---------- */
const RATIOS = [['', 'Free'], ['16:9', '16:9'], ['9:16', '9:16'], ['1:1', '1:1'], ['4:5', '4:5'], ['4:3', '4:3'], ['21:9', '21:9']];
function startCrop() { const c = aim(['video', 'image']); if (!c || !media.get(c.media)) return say('Select a video or picture first'); if (player.t < c.start || player.t >= end(c)) { player.t = c.start; T.marker(); } pause(); S.sel = new Set([c.id]); S.tr = S.gap = null; crop = { id: c.id, r: { ...(c.crop || { x: 0, y: 0, w: 1, h: 1 }) }, a: '' }; player.crop = c; bus.pick(); cropBar(); refresh(); overlay(); }
function endCrop(ok) { const c = get(crop.id), r = crop.r; crop = null; player.crop = null; $('cropBar').hidden = true; if (ok && c) { c.crop = r.w > .998 && r.h > .998 ? null : r; bus.done(); } else { refresh(); overlay(); } chrome(); size(); }
function cropBar() { const b = $('cropBar'); b.hidden = false; b.innerHTML = RATIOS.map(r => `<button data-v="${r[0]}" aria-pressed="${crop.a === r[0]}">${r[1]}</button>`).join('') + '<button data-x="reset">Reset</button><button data-x="no">Cancel</button><button class="pri" data-x="ok">Apply crop</button>'; b.onclick = e => { const t = e.target.closest('button'); if (!t) return; const x = t.dataset.x; if (x === 'ok') return endCrop(true); if (x === 'no') return endCrop(false); if (x === 'reset') { crop.a = ''; crop.r = { x: 0, y: 0, w: 1, h: 1 }; } else { crop.a = t.dataset.v; if (crop.a) { const f = ratio(), o = crop.r, cx = o.x + o.w / 2, cy = o.y + o.h / 2; let w = 1, h = w / f; if (h > 1) { h = 1; w = f; } crop.r = { w, h, x: clamp(cx - w / 2, 0, 1 - w), y: clamp(cy - h / 2, 0, 1 - h) }; } } cropBar(); overlay(); }; chrome(); size(); }
/* the chosen shape, measured in parts of the picture instead of pixels */
const ratio = () => { const [x, y] = crop.a.split(':'), m = media.get(get(crop.id).media); return x / y / (m.w / m.h); };
const cropBox = () => { const c = get(crop.id), m = media.get(c.media), b = fitBox({ rot: 0, fit: 'fit', crop: null }, m, P.W, P.H, { x: 0, y: 0, z: 100 }), s = k(); return { x: (b.cx - b.w / 2) * s, y: (b.cy - b.h / 2) * s, w: b.w * s, h: b.h * s }; };
function cropView() { const b = cropBox(), r = crop.r, d = document.createElement('div'); d.className = 'cr'; d.style.cssText = `left:${b.x + r.x * b.w}px;top:${b.y + r.y * b.h}px;width:${r.w * b.w}px;height:${r.h * b.h}px`; for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1], ...(crop.a ? [] : [[.5, 0], [.5, 1], [0, .5], [1, .5]])]) { const i = document.createElement('i'); i.dataset.x = x; i.dataset.y = y; i.style.cssText = `left:${x * 100}%;top:${y * 100}%;cursor:${x === .5 ? 'ns' : y === .5 ? 'ew' : x === y ? 'nwse' : 'nesw'}-resize`; d.append(i); } ov.append(d); }
function cropDown(e) {
  const b = cropBox(), o = { ...crop.r }, h = e.target.dataset, z = h.x !== undefined; if (!z && !e.target.closest('.cr')) return; e.preventDefault();
  follow(e, q => { const dx = (q.clientX - e.clientX) / b.w, dy = (q.clientY - e.clientY) / b.h, r = crop.r; if (!z) { r.x = clamp(o.x + dx, 0, 1 - o.w); r.y = clamp(o.y + dy, 0, 1 - o.h); } else { let x0 = o.x, y0 = o.y, x1 = o.x + o.w, y1 = o.y + o.h; const m = .04; if (h.x === '0') x0 = clamp(x0 + dx, 0, x1 - m); if (h.x === '1') x1 = clamp(x1 + dx, x0 + m, 1); if (h.y === '0') y0 = clamp(y0 + dy, 0, y1 - m); if (h.y === '1') y1 = clamp(y1 + dy, y0 + m, 1); if (crop.a) { const f = ratio(); let w = x1 - x0, H = w / f; const room = h.y === '0' ? y1 : 1 - y0; if (H > room) { H = room; w = H * f; } if (h.x === '0') x0 = x1 - w; else x1 = x0 + w; if (h.y === '0') y0 = y1 - H; else y1 = y0 + H; } Object.assign(r, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }); } overlay(); }, null, 0);
}

/* ---------- shape of the video ---------- */
function shape(a) { const [x, y] = a.split(':').map(Number); if (x >= y) { P.H = 1080; P.W = Math.round(1080 * x / y / 2) * 2; } else { P.W = 1080; P.H = Math.round(1080 * y / x / 2) * 2; } }
const isShape = a => { const [x, y] = a.split(':'); return Math.abs(P.W / P.H / (x / y) - 1) < .01; };
const pic = a => { const [x, y] = a.split(':').map(Number), s = 24 / Math.max(x, y); return `<svg viewBox="0 0 34 26"><rect x="${17 - x * s / 2}" y="${13 - y * s / 2}" width="${x * s}" height="${y * s}" rx="2.500"/></svg>`; };
function shapes() { $('shapes').innerHTML = M.ASPECTS.map(([a, n]) => `<button data-a="${a}" aria-pressed="${isShape(a)}">${pic(a)}${a}</button>`).join('') + `<button data-a="own" title="Same shape as your first clip">${pic('16:10')}Original</button>`; const f = new Set(P.clips.filter(c => c.c && c.track === 'main').map(c => c.fit)); for (const b of $('fills').children) b.setAttribute('aria-pressed', f.size === 1 && f.has(b.dataset.f)); $('bgc').value = P.bg; $('fpsS').value = P.fps; }
$('shapes').onclick = e => { const a = e.target.closest('button')?.dataset.a; if (!a) return; if (a === 'own') { const c = on('main')[0], m = c && media.get(c.media); if (!m) return; const f = P.fps; firstShape(m); P.fps = f; } else shape(a); for (const c of P.clips) if (c.c && !isFinite(c.x)) c.x = 0; for (const c of P.clips) if (c.c) Pn.keepIn(c); size(); bus.done(); shapes(); };
$('fills').onclick = e => { const f = e.target.closest('button')?.dataset.f; if (!f) return; for (const c of P.clips) if (c.c && c.track === 'main') { c.fit = f; Pn.keepIn(c); } bus.done(); shapes(); };
$('bgc').oninput = e => { P.bg = e.target.value; refresh(); }; $('bgc').onchange = () => bus.done(); $('fpsS').onchange = e => { P.fps = +e.target.value; bus.done(); };
$('mFrame').addEventListener('beforetoggle', e => { if (e.newState === 'open') shapes(); }); const popAt = (m, b, above) => $(m).addEventListener('toggle', e => { if (e.newState !== 'open') return; const r = $(b).getBoundingClientRect(), p = $(m).getBoundingClientRect(); $(m).style.left = Math.max(8, Math.min(innerWidth - p.width - 8, m === 'mFrame' && innerWidth > 1020 ? r.left - p.width : r.left)) + 'px'; $(m).style.top = Math.max(8, above ? r.top - p.height - 6 : r.bottom + 6) + 'px'; }); popAt('mFrame', 'bShape', 1); popAt('mMain', 'bMenu'); popAt('mVol', 'pMute', 1);

/* ---------- buttons ---------- */
const TOOLS = [['split', 'Split', 'split', 'Cut in two at the marker (S)'], ['trimL', 'Trim start', 'tl', 'Remove everything before the marker (Q)'], ['trimR', 'Trim end', 'tr', 'Remove everything after the marker (W)'], ['join', 'Join', 'join', 'Put clips back to back, or undo a split (J)'], ['delete', 'Delete', 'del', 'Delete what is selected (Delete)'], ['mark', 'Section', 'mark', 'Mark a part to cut out of every track (I and O)'], 0, ['separate', 'Separate audio', 'sep', 'Give the sound its own row (A)'], ['crop', 'Crop', 'crop', 'Cut off the edges of the picture (C)'], ['reframe', 'Reframe', 'frame', 'Change the shape of the video (R)'], ['speed', 'Speed', 'speed', 'Slow motion or fast forward'], ['still', 'Still frame', 'still', 'Hold the frame at the marker']];
ACT.reframe = () => { shapes(); $('mFrame').showPopover(); };
$('tools').innerHTML = TOOLS.map(t => t ? `<button class="lab" data-a="${t[0]}" title="${t[3]}">${icon(t[2])}${t[1]}</button>` : '<i></i>').join(''); $('tools').onclick = e => { const a = e.target.closest('button')?.dataset.a; if (a) ACT[a](); };
for (const [id, i] of [['bUndo', 'undo'], ['bRedo', 'redo'], ['pStart', 'start'], ['pBack', 'back'], ['pPlay', 'play'], ['pFwd', 'fwd'], ['pEnd', 'stop'], ['pMute', 'vol'], ['pSnap', 'cam'], ['pFull', 'full'], ['oLib', 'lib'], ['oSide', 'set']]) $(id).innerHTML = icon(i);
$('bUndo').onclick = undo; $('bRedo').onclick = redo; $('pPlay').onclick = toggle; $('pStart').onclick = () => { seek(0); T.reveal(0); }; $('pEnd').onclick = () => { seek(total()); T.reveal(); }; const step = n => { pause(); seek(player.t + n); T.reveal(); }; $('pBack').onclick = () => step(-1 / P.fps); $('pFwd').onclick = () => step(1 / P.fps);
$('volR').oninput = e => { volume(e.target.value / 100); fill(e.target); $('pMute').innerHTML = icon(+e.target.value ? 'vol' : 'mute'); DB.pref('vol', +e.target.value); };
$('pFull').onclick = () => document.fullscreenElement ? document.exitFullscreen() : $('stage').requestFullscreen?.().catch(() => say('Full screen isn\u2019t available here'));
$('pSnap').onclick = async () => { if (!P.clips.length) return; pause(); await refresh(); const b = await new Promise(r => cv.toBlob(r, 'image/png')); save(b, `${name()} ${clock(player.t, true).replace(/:/g, '.')}.png`); };
$('oLib').onclick = () => { $('lib').classList.toggle('open'); $('side').classList.remove('open'); }; $('oSide').onclick = () => { $('side').classList.toggle('open'); $('lib').classList.remove('open'); }; $('stage').addEventListener('pointerdown', e => { if (e.target.closest('#view')) $('lib').classList.remove('open'); });
$('tSnap').onchange = e => { S.snap = e.target.checked; DB.pref('snap', S.snap); }; $('tGap').onchange = e => { S.ripple = e.target.checked; DB.pref('ripple', S.ripple); };
const libTab = n => { const l = [...$('libTabs').children]; l.forEach((b, i) => { const on = b.dataset.l === n; b.setAttribute('aria-selected', on); if (on) $('libTabs').style.setProperty('--i', i); }); for (const p of document.querySelectorAll('[data-lp]')) p.hidden = p.dataset.lp !== n; if (n === 'trans' && !$('trs').children.length) Pn.transitions(); }; $('libTabs').onclick = e => { const b = e.target.closest('button'); if (b) libTab(b.dataset.l); };
$('trAll').onclick = () => { let n = 0; for (const c of P.clips) if (M.kindOf(c) === 'video' && M.prevOf(c)) { c.tr = { type: S.lastTr, dur: c.tr?.dur || S.trd }; n++; } if (n) bus.done(); say(n ? `Added to ${n} cut${n > 1 ? 's' : ''}` : 'There are no cuts yet. Split a clip or add another one'); };
function chrome() {
  const has = P.clips.length > 0, sel = picked(); $('bUndo').disabled = !M.canUndo(); $('bRedo').disabled = !M.canRedo(); $('bExport').disabled = !has; $('empty').hidden = has; for (const b of $('tools').children) if (b.dataset.a) b.disabled = !has; $('tools').querySelector('[data-a=delete]').disabled = !(sel.length || S.tr || S.gap || (S.a !== null && S.b !== null)); $('tools').querySelector('[data-a=crop]').setAttribute('aria-pressed', !!crop); $('tools').querySelector('[data-a=mark]').setAttribute('aria-pressed', S.a !== null && S.b !== null);
  const a = M.ASPECTS.find(a => isShape(a[0])); $('bShape').innerHTML = pic(a ? a[0] : `${P.W}:${P.H}`) + `<span>${a ? a[0] : 'Original'}</span>`; times();
}
const times = (t = player.t) => { const [b, , i] = $('time').childNodes; b.textContent = clock(t, true); i.textContent = clock(total(), true); };
player.hooks.tick = t => { T.marker(t); times(t); if (!player.playing) overlay(); }; player.hooks.resize = () => size(); player.hooks.state = on => { size(); $('pPlay').innerHTML = icon(on ? 'pause' : 'play'); $('pPlay').setAttribute('aria-label', on ? 'Pause' : 'Play'); overlay(); };
{ const s = $('split'), set = h => { h = clamp(h, 170, innerHeight - 300); document.documentElement.style.setProperty('--tl', h + 'px'); DB.pref('tl', h); }; s.onpointerdown = e => { e.preventDefault(); const h = $('tl').offsetHeight, y = e.clientY; follow(e, q => set(h + y - q.clientY), null, 0); }; s.onkeydown = e => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); set($('tl').offsetHeight + (e.key === 'ArrowUp' ? 20 : -20)); } }; }

/* ---------- shortcuts ---------- */
const KEYS = [['Space', 'Play or pause'], ['S', 'Split at the marker'], ['Q / W', 'Trim before / after the marker'], ['Delete', 'Delete what is selected'], ['I / O', 'Mark the start / end of a section'], ['J', 'Join clips'], ['A', 'Separate audio'], ['C', 'Crop'], ['R', 'Reframe'], ['T', 'Add text'], ['M', 'Mute the clip'], ['N', 'Snapping on or off'], ['Left / Right', 'Back / forward one frame'], ['Shift+Left / Right', 'Back / forward one second'], ['Up / Down', 'Previous / next cut'], ['Home / End', 'Start / end'], ['+ / −', 'Zoom the timeline'], ['Shift+Z', 'Fit the timeline'], ['Ctrl+Z / Ctrl+Y', 'Undo / redo'], ['Ctrl+C / X / V', 'Copy, cut, paste'], ['Ctrl+D', 'Duplicate'], ['Ctrl+E', 'Export'], ['Alt while dragging', 'No snapping'], ['F', 'Full screen']];
$('keys').innerHTML = KEYS.map(k => `<dt>${k[0]}</dt><dd>${k[1]}</dd>`).join('');
addEventListener('keydown', e => {
  if (document.querySelector('dialog[open]')) return; const t = e.target, typing = t.matches('textarea,select,input:not([type=range],[type=checkbox])'), c = e.ctrlKey || e.metaKey, key = e.key.length === 1 ? e.key.toLowerCase() : e.key; if (typing && !(c && key === 'e')) { if (key === 'Escape') t.blur(); return; } if (t.matches('[type=range]') && key.startsWith('Arrow')) return;
  const cuts = () => [...new Set(P.clips.flatMap(c => [c.start, end(c)]).concat(0).map(t => +t.toFixed(4)))].sort((a, b) => a - b);
  const go = c ? { z: e.shiftKey ? redo : undo, y: redo, c: ACT.copy, x: ACT.cut, v: ACT.paste, d: ACT.dup, a: ACT.all, e: exportOpen, i: () => $('file').click(), s: saveProject, b: ACT.split }[key] : { ' ': toggle, s: ACT.split, q: ACT.trimL, w: ACT.trimR, Delete: ACT.delete, Backspace: ACT.delete, j: ACT.join, a: ACT.separate, c: ACT.crop, r: ACT.reframe, t: () => addText(0), m: ACT.mute, n: () => $('tSnap').click(), f: () => $('pFull').click(), '?': () => $('dKeys').showModal(), '+': () => T.zoom(S.pps * 1.4), '=': () => T.zoom(S.pps * 1.4), '-': () => T.zoom(S.pps / 1.4),
    i: () => { S.a = player.t; if (S.b !== null && S.b <= S.a) S.b = null; if (S.b === null) S.b = null; T.render(); chrome(); if (S.b === null) say('Start marked. Move on and press O to mark the end'); }, o: () => { $('toast').hidden = true; S.b = player.t; if (S.a === null || S.a >= S.b) S.a = 0; T.render(); chrome(); }, z: () => e.shiftKey && T.fit(), ArrowLeft: () => step(e.shiftKey ? -1 : -1 / P.fps), ArrowRight: () => step(e.shiftKey ? 1 : 1 / P.fps), Home: () => $('pStart').click(), End: () => $('pEnd').click(),
    ArrowUp: () => { pause(); const l = cuts().filter(x => x < player.t - .001); seek(l.pop() ?? 0); T.reveal(); }, ArrowDown: () => { pause(); seek(cuts().find(x => x > player.t + .001) ?? total()); T.reveal(); }, Escape: () => { if (crop) return endCrop(false); if (S.a !== null || S.b !== null) S.a = S.b = null; else { S.sel.clear(); S.tr = S.gap = null; } bus.pick(); }, Enter: () => crop && endCrop(true) }[key];
  if (!go || (key === 'Enter' && !crop) || (t.matches('button,output') && (key === ' ' || key === 'Enter'))) return; e.preventDefault(); go();
});
document.addEventListener('click', e => { const b = e.target.closest('button'); if (b && !b.closest('dialog,[popover],#side')) b.blur(); });

/* ---------- saving ---------- */
const name = () => tabs[ti].name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Video'; let dl; const downloads = () => dl ||= window.claude?.use ? claude.use('downloads') : Promise.resolve(null);
async function pour(blob, id) { const z = 16 * 2 ** 20; for (let i = 0; i < blob.size; i += z) await desk.write(id, new Uint8Array(await blob.slice(i, i + z).arrayBuffer()), i); }
async function save(blob, file) {
  if (desk) { const to = await desk.pick(file); if (!to) return false; try { await pour(blob, to.id); await desk.finish(to.id); say('Saved'); return true; } catch (e) { desk.drop(to.id); toast('The file couldn\u2019t be saved. ' + (e.message || '')); return false; } } const d = await downloads(); if (d) { try { await d.save({ filename: file, data: blob }); return true; } catch (e) { if (e.code !== 'declined') toast('The file couldn\u2019t be saved here. ' + (e.message || '')); return false; } }
  if (window.claude?.use) { toast('Saving files isn\u2019t available in this view'); return false; } const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return true;
}
let lt = 0; function later() { if (!ready) return; clearTimeout(lt); lt = setTimeout(saveNow, 500); }
async function saveNow() { stash(); const ok = await DB.save({ on: ti, tabs: tabs.map(t => ({ id: t.id, name: t.name, p: t.p, files: t.files, t: t.t, pps: t.pps, sl: t.sl })) }); $('saved').textContent = ok ? full ? 'Edits saved' : 'Saved' : ''; $('saved').title = ok && full ? 'Some files are too big to keep here. You\u2019ll be asked to pick them again next time.' : 'Kept on this computer'; }
function saveProject() { save(new Blob([JSON.stringify({ blip: 1, name: tabs[ti].name, p: P, files })], { type: 'application/json' }), name() + (desk ? '.blip' : '.blip.json')); }
async function openProject(f) { try { const d = JSON.parse(await text(f)); if (!d.blip || !Array.isArray(d.p?.clips)) throw 0; const n = String(d.name || f.name.replace(/(\.blip)?\.(json|blip)$/i, '')).slice(0, 60); await addTab({ name: n, p: { ...M.fresh(), ...d.p }, files: d.files || [] }); say(missing.length ? 'Opened. Now add the clips it uses' : 'Opened'); } catch { say('That isn\u2019t a blip project file'); } }

/* ---------- tabs: each one is a video with its own timeline, library and undo steps ---------- */
const stash = () => { const t = tabs[ti]; if (t && !t.cold) Object.assign(t, { p: P, files, missing, t: player.t, pps: S.pps, sl: $('tlv').scrollLeft, hist: M.history(), track: S.track }); };
const blank = t => t && !t.cold && !(t === tabs[ti] ? P.clips.length || files.length : t.p.clips.length || t.files.length);
const newName = () => { const u = new Set(tabs.map(t => t.name)); let n = 1; while (u.has('Video ' + n)) n++; return 'Video ' + n; };
let going = 0;
/* opens the files a tab needs: ones already open, ones kept in this browser, or ones to ask for */
async function wake(t) {
  t.missing = []; const have = f => [...media.values()].find(m => m.file.name === f.name && m.size === f.size), swap = {};
  for (const f of t.files) { if (media.has(f.id)) continue; const o = have(f); if (o) { swap[f.id] = o.id; f.id = o.id; continue; } const d = f.path && desk ? await desk.file(f.path) : null; if (d && d.size === f.size) { try { await open(d, f.id); continue; } catch (e) { console.warn(e); } } const b = await DB.file(f.id); if (b) { try { await open(b instanceof File ? b : new File([b], f.name, { type: f.type }), f.id); kept.add(f.id); continue; } catch (e) { console.warn(e); } } t.missing.push(f); }
  for (const c of t.p.clips) if (swap[c.media]) c.media = swap[c.media]; t.cold = false;
}
async function show(i) {
  const t = tabs[i], me = ++going; if (!t || (i === ti && !t.cold)) return; stop(); if (crop) endCrop(false); stash();
  if (t.cold) { if (t.files.length) toast(`Opening ${t.name}…`); await wake(t); $('toast').hidden = true; if (me !== going || !tabs.includes(t)) return; stash(); }
  ti = tabs.indexOf(t); dropReaders(); M.setProject(t.p); if (t.hist) M.setHistory(t.hist); else M.mark(); files = t.files; missing = t.missing || []; S.sel.clear(); S.tr = S.gap = S.a = S.b = null; S.track = t.track && M.track(t.track) ? t.track : 'main'; player.view = null; player.t = Math.min(t.t || 0, total());
  for (const x of new Set(P.clips.filter(c => c.st).map(c => c.st.font))) needFont(x, refresh); size(); lib(); chrome(); Pn.update(); if (t.pps) { S.pps = t.pps; T.zoom(t.pps); $('tlv').scrollLeft = t.sl || 0; } else T.fit(); refresh(); tabsUI(); later();
  warm(); if (missing.length) toast('Some clips need to be picked again. See the library on the left');
}
async function addTab(d) { const t = { id: M.uid(), name: newName(), p: M.fresh(), files: [], missing: [], cold: true, ...d }; stash(); if (d && blank(tabs[ti])) { const old = tabs[ti]; tabs[ti] = t; if (old.name === t.name) t.name = old.name; ti = -1; return show(tabs.indexOf(t)); } tabs.splice(d ? ti + 1 : tabs.length, 0, t); return show(tabs.indexOf(t)); }
async function closeTab(i) {
  const t = tabs[i]; if (!t) return; if (i === ti) { stop(); if (crop) endCrop(false); stash(); } const empty = blank(t); tabs.splice(i, 1); if (!empty) shut.add(t);
  if (i === ti) { ti = -1; if (!tabs.length) tabs.push({ id: M.uid(), name: 'Video 1', p: M.fresh(), files: [], missing: [], cold: true }); await show(Math.min(i, tabs.length - 1)); } else if (i < ti) ti--; tabsUI(); later(); if (empty) return;
  /* the files of a closed tab stay a little while, for Undo */
  const off = setTimeout(() => { shut.delete(t); tidyFiles(); }, 12000); toast(`Closed ${t.name}.`, 'Undo', async () => { clearTimeout(off); shut.delete(t); if (tabs.length === 1 && blank(tabs[0])) { tabs = [t]; ti = -1; return show(0); } i = Math.min(i, tabs.length); tabs.splice(i, 0, t); if (i <= ti) ti++; await show(i); });
}
const shut = new Set(), undoable = id => [...tabs, ...shut].some(t => t.hist && [...t.hist.past, ...t.hist.future].some(s => s.includes(id)));
/* forgets files that no tab uses any more */
function tidyFiles() { stash(); const used = new Set([...tabs, ...shut].flatMap(t => [...t.files.map(f => f.id), ...t.p.clips.map(c => c.media)])); for (const id of [...media.keys()]) if (!used.has(id) && !undoable(id)) { media.delete(id); kept.delete(id); DB.drop(id); } }
function tabsUI() {
  const L = $('docs'); if (L.querySelector('input')) return; L.textContent = ''; tabs.forEach((t, i) => { const d = document.createElement('div'); d.className = 'd'; d.role = 'tab'; d.tabIndex = 0; d.dataset.i = i; d.setAttribute('aria-selected', i === ti); d.title = t.name + ' (double-click to rename)'; const n = document.createElement('span'); n.className = 'n'; n.textContent = t.name; const b = document.createElement('button'); b.innerHTML = icon('x'); b.title = 'Close tab'; b.setAttribute('aria-label', 'Close ' + t.name); d.append(n, b); L.append(d); });
  const p = document.createElement('button'); p.id = 'dNew'; p.title = 'Start a new video in its own tab'; p.innerHTML = icon('plus') + 'New tab'; p.onclick = () => addTab(); L.append(p); L.children[ti]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
{ const L = $('docs'); let lt = [0, -1], dg = null; L.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); }); L.addEventListener('auxclick', e => { const d = e.target.closest('.d'); if (d && e.button === 1) closeTab(+d.dataset.i); });
  const rename = i => { const n = L.children[i]?.querySelector('.n'); if (!n) return; const q = document.createElement('input'); q.type = 'text'; q.value = tabs[i].name; q.maxLength = 60; q.setAttribute('aria-label', 'Video name'); n.replaceWith(q); q.focus(); q.select(); let done = false; const fin = ok => { if (done) return; done = true; const v = q.value.trim(); q.remove(); if (ok && v) tabs[i].name = v; tabsUI(); later(); }; q.onblur = () => fin(true); q.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') fin(true); if (e.key === 'Escape') fin(false); }; };
  L.addEventListener('click', e => { const d = e.target.closest('.d'); if (!d || e.target.tagName === 'INPUT') return; const i = +d.dataset.i; if (e.target.closest('button')) return closeTab(i); if (dg?.go) return; const n = Date.now(); if (lt[1] === i && n - lt[0] < 450 && i === ti) return rename(i); lt = [n, i]; show(i); });
  L.addEventListener('keydown', e => { const d = e.target; if (!d.matches('.d')) return; const i = +d.dataset.i, go = { Enter: () => show(i), ' ': () => show(i), F2: () => rename(i), Delete: () => closeTab(i), ArrowRight: () => L.children[i + 1]?.focus(), ArrowLeft: () => L.children[i - 1]?.focus() }[e.key]; if (go) { e.preventDefault(); e.stopPropagation(); go(); } });
  L.addEventListener('pointerdown', e => { const d = e.target.closest('.d'); dg = d && !e.button && !e.target.closest('button,input') ? { t: tabs[+d.dataset.i], x: e.clientX } : null; });
  addEventListener('pointermove', e => { if (!dg || !e.buttons || (!dg.go && Math.abs(e.clientX - dg.x) < 8)) return; dg.go = true; const i = tabs.indexOf(dg.t), h = [...L.querySelectorAll('.d')].find(q => { const b = q.getBoundingClientRect(); return e.clientX >= b.left && e.clientX <= b.right; }); if (!h || i < 0) return; const j = +h.dataset.i; if (i === j) return; const a = tabs[ti]; tabs.splice(i, 1); tabs.splice(j, 0, dg.t); ti = tabs.indexOf(a); tabsUI(); later(); });
}
const MENU = { new: () => addTab(), open: () => $('projf').click(), save: saveProject, add: () => $('file').click(), export: () => exportOpen(), set: () => settings(), info: () => info(), update: () => updates(), keys: () => $('dKeys').showModal() };
$('mMain').onclick = e => { const m = e.target.closest('button')?.dataset.m; if (m) { $('mMain').hidePopover(); MENU[m](); } }; $('projf').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) openProject(f); };

/* ---------- settings ---------- */
const ACC = [['blue', '#2f86ff'], ['green', '#2fbf5b'], ['teal', '#14a89c'], ['orange', '#f2742c'], ['pink', '#ee4d8b']], root = document.documentElement;
function look() { const t = DB.pref('theme') || 'auto', a = DB.pref('acc') || 'blue'; if (t === 'auto') delete root.dataset.look; else root.dataset.look = t; if (a === 'blue') delete root.dataset.acc; else root.dataset.acc = a; $('sTheme').value = t; $('acc').innerHTML = ACC.map(x => `<button style="background:${x[1]}" data-v="${x[0]}" aria-label="${x[0]}" aria-pressed="${a === x[0]}"></button>`).join(''); T.theme(); if (desk?.titlebar) { const g = getComputedStyle(document.body), h = c => '#' + (c.match(/\d+/g) || [0, 0, 0]).slice(0, 3).map(n => (+n).toString(16).padStart(2, '0')).join(''); desk.titlebar(h(g.backgroundColor), h(g.color), h(g.backgroundColor)); } }
async function settings() { $('sPic').value = S.pic; $('sTr').value = S.trd; $('sDisc').value = S.disc; const e = await navigator.storage?.estimate?.().catch(() => null); $('sStore').textContent = (desk ? 'Your projects are kept on this computer. Recordings stay where they are and are never copied or changed.' : 'Your project and its clips are kept in this browser on this computer.') + (e?.usage ? ` They use ${X.pretty(e.usage)}.` : '') + (player.soft ? ' This window is drawing without your graphics card, so the preview plays at a lower resolution. Exports are not affected.' : ''); $('dSet').showModal(); }
$('sTheme').onchange = e => { DB.pref('theme', e.target.value); look(); }; $('acc').onclick = e => { const v = e.target.dataset.v; if (v) { DB.pref('acc', v); look(); } }; $('sPic').onchange = e => { S.pic = clamp(+e.target.value || 5, .5, 60); DB.pref('pic', S.pic); }; $('sTr').onchange = e => { S.trd = clamp(+e.target.value || .6, .1, 5); DB.pref('trd', S.trd); }; $('sDisc').onchange = e => { S.disc = +e.target.value; DB.pref('disc', S.disc); }; matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => T.theme()); new MutationObserver(() => T.theme()).observe(root, { attributeFilter: ['data-theme'] });

/* ---------- updates, in the Windows app ---------- */
let news = { state: 'idle' }; const size_ = n => n ? ` (${X.pretty(n)})` : '';
/* release notes arrive as a web page; only their words are used */
const words = h => { const d = new DOMParser().parseFromString(h, 'text/html'); for (const l of d.querySelectorAll('li')) l.prepend('\u2022 '); for (const e of d.querySelectorAll('li,p,h1,h2,h3,h4,br')) e.append('\n'); return d.body.textContent.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(); };
function onNews(n) {
  news = n; const s = n.state, v = n.version, b = $('bUpd'), go = $('uGo'); b.hidden = !['available', 'loading', 'ready'].includes(s); b.textContent = s === 'ready' ? 'Restart to update' : s === 'loading' ? `Downloading ${Math.round(n.done)}%` : `Update to ${v}`;
  $('uT').textContent = { available: `blip ${v} is available`, loading: `Downloading blip ${v}`, ready: `blip ${v} is ready`, latest: 'You have the latest version', error: 'Couldn\u2019t check for updates' }[s] || 'Checking for updates…';
  $('uP').textContent = { available: `You have ${VERSION}. The download${size_(n.size)} runs in the background while you work.`, loading: `${Math.round(n.done || 0)}%${n.speed ? ', ' + X.pretty(n.speed) + ' a second' : ''}. You can close this and keep editing.`, ready: 'Restart to finish. Your tabs are saved and open again afterwards. If you\u2019d rather wait, it installs when you close blip.', latest: `blip ${VERSION} is the newest release.`, error: n.message }[s] || '';
  const t = n.notes ? words(n.notes) : ''; $('uN').hidden = !t || !['available', 'loading', 'ready'].includes(s); $('uN').textContent = t; $('uB').hidden = s !== 'loading'; $('uB').firstChild.style.width = (n.done || 0) + '%';
  go.hidden = !['available', 'ready', 'error'].includes(s); go.textContent = s === 'ready' ? 'Restart and update' : s === 'error' ? 'Try again' : 'Download'; $('uNo').textContent = s === 'available' || s === 'ready' ? 'Later' : 'Close';
}
async function updates() { if (!$('dUpd').open) $('dUpd').showModal(); if (!['available', 'loading', 'ready'].includes(news.state)) onNews(await desk.check()); }
$('bUpd').onclick = updates; $('uNo').onclick = () => $('dUpd').close(); $('uAll').onclick = () => desk?.releases();
$('uGo').onclick = async () => { if (news.state === 'available') return desk.get(); if (news.state === 'error') return onNews(await desk.check()); clearTimeout(lt); await saveNow(); if (await desk.install() === 'busy') { $('dUpd').close(); say('An export is still running. Update when it\u2019s finished'); } };
$('ver').textContent = `blip ${VERSION}${desk ? '' : ' in Claude'}`;
function startUpdates() { document.querySelector('[data-m=update]').hidden = $('sUpdL').hidden = false; desk.onUpdate(onNews); const on = DB.pref('updates') ?? true; $('sUpd').checked = on; $('sUpd').onchange = e => DB.pref('updates', e.target.checked); const look = () => { if ((DB.pref('updates') ?? true) && !['available', 'loading', 'ready'].includes(news.state)) desk.check(); }; setTimeout(look, 4000); setInterval(look, 6 * 3600e3); }

/* ---------- playback info: what the preview is up against, in words that can be copied ---------- */
async function info() {
  const l = [], g = desk ? await desk.gpu().catch(() => null) : null, s = player.stats, c = under(['video']) || P.clips.find(c => c.type === 'video'), m = c && media.get(c.media);
  l.push(`blip ${VERSION}, ${desk ? 'Windows app' : 'inside Claude'}`, `Drawing with: ${player.R?.card || 'unknown'}${player.soft ? ' (no graphics card)' : ''}`); if (g) l.push(`Graphics: page ${g.status.gpu_compositing}, video decoding ${g.status.video_decode}, encoding ${g.status.video_encode}`);
  if (m) { let key = ''; try { const k = new MB.EncodedPacketSink(m.video), a = await k.getKeyPacket(m.t0 + m.dur / 2, { metadataOnly: true }), b = a && await k.getNextKeyPacket(a, { metadataOnly: true }); if (b) key = `, a full picture every ${(b.timestamp - a.timestamp).toFixed(1)}s`; } catch { /* left out */ } const hw = async h => { try { return (await VideoDecoder.isConfigSupported({ ...(await m.video.getDecoderConfig()), hardwareAcceleration: h })).supported; } catch { return false; } };
    l.push(`Recording: ${m.w} × ${m.h}, ${m.fps.toFixed(0)} fps, ${m.codec}, ${Math.round(m.size * 8 / m.dur / 1e6)} Mbps, ${X.pretty(m.size)}${key}`, `The graphics card can decode it: ${await hw('prefer-hardware') ? 'yes' : 'no'}`, `Sound tracks: ${m.audio.length}`); }
  l.push(s ? `Last playback: ${(s.drawn / Math.max(.1, s.secs)).toFixed(0)} pictures a second for ${s.secs.toFixed(1)}s (wanted ${Math.round(s.wanted / Math.max(.1, s.secs))}), longest wait ${Math.round(s.worst)} ms, ${(s.busy / Math.max(1, s.drawn)).toFixed(1)} ms each, size ${Math.round(s.scale * 100)}%, frames ${s.format || 'on the card'}, sound ${s.live ? 'on' : 'off'}` : 'Last playback: play your video for a few seconds, then open this again.');
  $('infoT').value = l.join('\n'); $('dInfo').showModal();
}
$('infoC').onclick = async () => { try { await navigator.clipboard.writeText($('infoT').value); $('infoC').textContent = 'Copied'; } catch { $('infoT').select(); $('infoC').textContent = 'Press Ctrl+C'; } setTimeout(() => { $('infoC').textContent = 'Copy'; }, 2000); };

/* ---------- the export window ---------- */
const O_ = DB.pref('export'); if (O_?.format === 'audio') O_.format = 'm4a';
const O = { format: 'mp4', limit: 0, own: 10, quality: 'normal', fps: 0, h: 1080, lim: '', ...(O_ || {}) }; let ctl = null, made = null;
function exportOpen() {
  if (!P.clips.length) return say('Add a clip first'); pause(); if (crop) endCrop(true); $('xSet').hidden = false; $('xRun').hidden = true; $('xName').value = name(); $('xFmt').value = O.format; $('xLim').value = O.lim; $('xOwn').value = O.own; O.fps = 0; $('xFps').innerHTML = `<option value="0">${P.fps} (same as the video)</option>` + [60, 50, 30, 25, 24].filter(f => f < P.fps).map(f => `<option value="${f}">${f}</option>`).join('');
  const best = Math.max(...P.clips.map(c => { const m = media.get(c.media); return m && c.type !== 'audio' ? Math.min(m.w, m.h) : 0; }), 0); O.src = best || 1080; if (!X.HEIGHTS.includes(O.h)) O.h = 1080; if (O.h > O.src) O.h = X.HEIGHTS.filter(h => h <= O.src).pop() || 360; cards(); $('dExp').showModal(); $('xGo').focus();
}
/* only said when it matters: the file is over the limit picked in Settings */
const tooBig = b => S.disc && b > S.disc * 1e6 ? 'Too big for Discord' : '', sound = () => X.SOUND_ONLY.includes(O.format);
async function cards() {
  O.limit = O.lim === 'own' ? O.own : +O.lim || 0; const audio = sound(); $('xOwnL').hidden = O.lim !== 'own' || audio; $('xLimL').hidden = $('xFpsL').hidden = audio; const q = [...$('xQ').children]; q.forEach((b, i) => { const on = b.dataset.q === O.quality; b.setAttribute('aria-selected', on); if (on) $('xQ').style.setProperty('--i', i); });
  const box = $('xCards'); if (audio) { const r = X.soundRate(O), b = r * total() / 8; box.innerHTML = `<div class="xc"><b>${O.format === 'mp3' ? 'MP3' : 'MP4 audio'}</b><span class="mb">${X.pretty(b)}</span><small>${clock(total())} long, ${r / 1000} kbps</small>${tooBig(b) ? `<span class="dc">${tooBig(b)}</span>` : ''}</div>`; $('xNote').textContent = P.clips.some(M.hasSound) ? 'Everything you hear in the preview, without the picture.' : 'There is no sound in this video.'; $('xGo').disabled = !P.clips.some(M.hasSound); return; }
  const list = X.HEIGHTS.map(h => X.plan(h, O)), good = O.limit ? [...list].reverse().find(p => p.q >= .42 && p.h <= O.src) || list.find(p => p.q >= .2) || list[0] : null;
  box.innerHTML = list.map(p => { const d = [good && p.h === good.h && 'Best pick for this limit', tooBig(p.bytes)].filter(Boolean); return `<button class="xc" role="radio" data-h="${p.h}" aria-checked="${p.h === O.h}"><b>${X.NAMES[p.h]}</b><span class="mb">${X.pretty(p.bytes)}</span><small>${p.w} × ${p.H}${p.h > O.src * 1.05 ? ', larger than your clips' : ''}</small><small class="q">${p.look}</small>${d.map(x => `<span class="dc${x[0] === 'B' ? ' ok' : ''}">${x}</span>`).join('')}</button>`; }).join('');
  const now = list.find(p => p.h === O.h), n = O.limit ? now.bytes / 1e6 > O.limit ? 'This video is too long to fit that limit. Shorten it or raise the limit.' : now.look === 'Blocky' ? `At this size the picture will look blocky. ${good.h !== O.h ? X.NAMES[good.h] + ' will look better.' : 'A shorter video will look better.'}` : `Kept under ${O.limit >= 1000 ? O.limit / 1000 + ' GB' : O.limit + ' MB'}.` : 'Sizes are close estimates. Calm scenes often come out smaller.'; $('xNote').textContent = `${clock(now.dur)} long at ${now.fps} frames a second. ${n}`; $('xGo').disabled = !desk && now.bytes > 1.9e9; if (!desk && now.bytes > 1.9e9) $('xNote').textContent += ' Files over 1.9 GB can\u2019t be made here yet.';
  for (const p of list) X.able(p, O.format).then(ok => { const b = box.querySelector(`[data-h="${p.h}"]`); if (!ok && b) { b.disabled = true; for (const x of b.querySelectorAll('.dc')) x.remove(); b.insertAdjacentHTML('beforeend', '<span class="dc">This computer can\u2019t make this size</span>'); if (O.h === p.h && p.h > 360) { O.h = X.HEIGHTS[X.HEIGHTS.indexOf(p.h) - 1]; cards(); } } });
}
const opt = () => { DB.pref('export', { format: O.format, lim: O.lim, own: O.own, quality: O.quality, h: O.h }); cards(); };
$('xCards').onclick = e => { const b = e.target.closest('[data-h]'); if (b) { O.h = +b.dataset.h; opt(); $('xCards').querySelector(`[data-h="${O.h}"]`)?.focus(); } }; $('xCards').onkeydown = e => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (d) { e.preventDefault(); const h = X.HEIGHTS[X.HEIGHTS.indexOf(O.h) + d]; if (h) { O.h = h; opt(); $('xCards').querySelector(`[data-h="${h}"]`)?.focus(); } } };
const autoPick = () => { if (!O.limit) return; const l = X.HEIGHTS.map(h => X.plan(h, O)), g = [...l].reverse().find(p => p.q >= .42 && p.h <= O.src) || l.find(p => p.q >= .2) || l[0]; O.h = g.h; };
$('xFmt').onchange = e => { O.format = e.target.value; opt(); }; $('xLim').onchange = e => { O.lim = e.target.value; O.limit = O.lim === 'own' ? O.own : +O.lim || 0; autoPick(); opt(); }; $('xOwn').oninput = e => { O.own = clamp(+e.target.value || 1, 1, 20000); O.limit = O.own; autoPick(); opt(); }; $('xFps').onchange = e => { O.fps = +e.target.value; cards(); }; $('xQ').onclick = e => { const q = e.target.dataset.q; if (q) { O.quality = q; opt(); } }; $('xNo').onclick = () => $('dExp').close();
$('dExp').addEventListener('cancel', e => { if (ctl) e.preventDefault(); }); const bar = v => { $('xBar').firstChild.style.width = v * 100 + '%'; };
$('xGo').onclick = async () => {
  const audio = sound(), p = audio ? { ...X.plan(360, { ...O, limit: 0 }), ab: X.soundRate(O) } : X.plan(O.h, O), file = ($('xName').value.replace(/[\\/:*?"<>|]+/g, ' ').trim() || name()) + (audio ? '.' + O.format : O.format === 'webm' ? '.webm' : '.mp4'); let to = null; if (desk) { to = await desk.pick(file).catch(() => null); if (!to) return; } ctl = { stop: false }; made = null; $('xSet').hidden = true; $('xRun').hidden = false; $('xSave').hidden = $('xDone').hidden = $('xBack').hidden = true; $('xStop').hidden = false; bar(0); $('xT').textContent = audio ? 'Making your sound file' : `Making your ${X.NAMES[p.h]} video`; $('xP').textContent = 'Starting…'; stop(); dropReaders();
  try {
    let b, q = p; for (let i = 0; ; i++) { b = await X.make(q, O, (k, left) => { bar(k); $('xP').textContent = `${Math.round(k * 100)}% done${left > 2 ? ', about ' + (left > 90 ? Math.round(left / 60) + ' minutes' : Math.round(left) + ' seconds') + ' left' : ''}`; }, ctl, to && ((d, at) => desk.write(to.id, d, at))); if (!O.limit || audio || b.written || b.size <= O.limit * 1e6 || i > 1) break; const f = O.limit * 1e6 / b.size * .93; q = { ...q, vb: q.vb * f }; $('xP').textContent = 'A little over the limit. Trying again, slightly smaller…'; }
    if (to) { $('xP').textContent = 'Saving…'; if (!b.written) await pour(b, to.id); await desk.finish(to.id); }
    made = { b, file, path: to?.path }; bar(1); $('xT').textContent = 'Your video is ready'; if (audio) $('xT').textContent = 'Your sound file is ready'; $('xP').textContent = `${file}\n${X.pretty(b.size)}${tooBig(b.size) ? '. ' + tooBig(b.size) : ''}`; ctl = null; $('xStop').hidden = true; $('xSave').hidden = $('xDone').hidden = $('xBack').hidden = false; $('xSave').textContent = to ? 'Show in folder' : await save(b, file) ? 'Save again' : 'Save file';
  } catch (e) { ctl = null; if (to) desk.drop(to.id); if (e instanceof X.Stopped) { $('xSet').hidden = false; $('xRun').hidden = true; } else { console.error(e); $('xT').textContent = 'The export stopped'; $('xP').textContent = 'Something went wrong while making the file. Try a smaller size or the other format.\n' + (e.message || e); $('xStop').hidden = true; $('xBack').hidden = false; $('xDone').hidden = false; } } finally { refresh(); }
};
$('xStop').onclick = () => { if (ctl) { ctl.stop = true; $('xP').textContent = 'Stopping…'; } }; $('xSave').onclick = () => made && (made.path ? desk.reveal(made.path) : save(made.b, made.file)); $('xDone').onclick = () => { made = null; $('dExp').close(); }; $('xBack').onclick = () => { $('xSet').hidden = false; $('xRun').hidden = true; cards(); }; $('bExport').onclick = exportOpen;

/* ---------- start ---------- */
if (desk) root.dataset.app = '';
(async () => {
  for (const [k, id, s] of [['snap', 'tSnap', 'snap'], ['ripple', 'tGap', 'ripple']]) { const v = DB.pref(k); if (v !== null) { S[s] = v; $(id).checked = v; } } S.pic = DB.pref('pic') || 5; S.trd = DB.pref('trd') || .6; S.disc = DB.pref('disc') ?? 1000; const h = DB.pref('tl'); if (h) root.style.setProperty('--tl', Math.min(h, innerHeight - 300) + 'px'); const vv = DB.pref('vol'); if (vv !== null) $('volR').value = vv; volume($('volR').value / 100); fill($('volR'));
  cv.addEventListener('webglcontextlost', e => e.preventDefault()); cv.addEventListener('webglcontextrestored', () => { attach(cv); refresh(); });
  try { attach(cv); } catch (e) { $('empty').hidden = false; $('empty').querySelector('b').textContent = 'blip can\u2019t start here'; $('empty').querySelector('span').textContent = e.message; return; }
  libTab('media'); Pn.presets(); look(); M.mark(); size(); chrome(); Pn.update(); lib(); T.render(); T.fit(); Promise.all(FONTS.map(f => document.fonts.load(`700 20px "${f[0]}"`))).catch(() => {});
  const d = await DB.load(); tabs = (d?.tabs || []).filter(t => Array.isArray(t.p?.clips)).map(t => ({ ...t, files: t.files || [], p: { ...M.fresh(), ...t.p }, cold: true })); if (!tabs.length) tabs = [{ id: M.uid(), name: 'Video 1', p: M.fresh(), files: [], cold: true }];
  tabsUI(); await show(clamp(d?.on || 0, 0, tabs.length - 1)); ready = true; { const used = new Set(tabs.flatMap(t => t.files.map(f => f.id))); for (const id of await DB.ids() || []) if (!used.has(id) && !media.has(id)) DB.drop(id); }
  if (desk) { desk.onOpen(async l => { const v = l.filter(f => !/\.(blip|json)$/i.test(f.name)); if (v.length) { if (!blank(tabs[ti])) await addTab(); await addFiles(v); } for (const f of l) if (!v.includes(f)) await openProject(f); }); desk.onFlush(async () => { clearTimeout(lt); await saveNow(); desk.flushed(); }); desk.ready(); startUpdates(); } if (P.clips.length) later();
  try { const ins = (await window.claude?.use?.('desktop'))?.install, b = $('bInst'); if (ins && await ins.state() === 'available') { b.hidden = false; b.onclick = async () => { try { await ins.request(); b.hidden = true; } catch { /* they said no */ } }; } } catch { /* not in the desktop app */ }
})();
