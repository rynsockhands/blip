/* Small shared pieces: what is selected, icons, messages. */
export const $ = id => document.getElementById(id);
export const S = { sel: new Set(), tr: null, gap: null, track: 'main', a: null, b: null, pps: 60, snap: true, ripple: true, pic: 5, trd: .6, lastTr: 'cross' };
/* done(): an edit is finished. live(): something is changing under the pointer. pick(): the selection changed. */
export const bus = { done() {}, live() {}, pick() {}, act() {} };
export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const clock = (t, f) => { t = Math.max(0, t); const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60, a = f ? (Math.floor(s * 100 + 1e-6) / 100).toFixed(2).padStart(5, '0') : String(Math.floor(s + 1e-6)).padStart(2, '0'); return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + a; };

const I = {
  undo: 'M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10h-3', redo: 'm16 5 4 4-4 4M20 9H10a5 5 0 0 0 0 10h3', play: 'M8 5.5v13l10.500-6.500z', pause: 'M8 6v12M16 6v12', start: 'M6 5v14M18 6 9.500 12l8.500 6z', stop: 'M18 5v14M6 6l8.500 6L6 18z', back: 'm14.500 6-6 6 6 6', fwd: 'm9.500 6 6 6-6 6',
  full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', cam: 'M4 8h3l2-3h6l2 3h3v11H4zM12 16.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7', vol: 'M4 10v4h3.500L12 18V6L7.500 10zM15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11', mute: 'M4 10v4h3.500L12 18V6L7.500 10zM16 9.500l5 5M21 9.500l-5 5', eye: 'M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6', noeye: 'M4 4l16 16M9.500 6A9 9 0 0 1 12 5.500c6 0 9.500 6.500 9.500 6.500a17 17 0 0 1-2.700 3.400M6 7.500A16 16 0 0 0 2.500 12S6 18.500 12 18.500a9 9 0 0 0 4-1',
  split: 'M12 3v18M8.500 7.500 4 12l4.500 4.500M15.500 7.500 20 12l-4.500 4.500', tl: 'M9 4v16M13 8h7v8h-7M5.500 9 3 12l2.500 3', tr: 'M15 4v16M11 8H4v8h7M18.500 9l2.500 3-2.500 3', join: 'M3 7h6v10H3zM15 7h6v10h-6zM9 12h6', del: 'M5 7h14M10 4h4M7 7l1 13h8l1-13M10.500 11v5M13.500 11v5', sep: 'M4 4h16v7H4zM5 17h2M9 15v4M13 14v6M17 16v2M20 17h.010', crop: 'M7 3v14h14M3 7h14v14', frame: 'M4 7V4h3M17 4h3v3M20 17v3h-3M7 20H4v-3M8.500 8h7v8h-7z', speed: 'M4.500 17a8.500 8.500 0 1 1 15 0M12 13l4-4.500M12 14.200a1.200 1.200 0 1 0 0-2.400 1.200 1.200 0 0 0 0 2.400', still: 'M4 5h16v14H4zM10 9v6M14 9v6', mark: 'M7 4H4v16h3M17 4h3v16h-3M9.500 12h5', plus: 'M12 5v14M5 12h14', x: 'M6 6l12 12M18 6 6 18', lib: 'M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z', set: 'M4 7h9M17 7h3M15 9.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5M4 17h3M11 17h9M9 19.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5', trans: 'M4 6v12l8-6zM20 6v12l-8-6z', turn: 'M19 12a7 7 0 1 1-2.200-5.100M17.500 3v4.500H13', fh: 'M12 4v16M9 7l-5 10h5zM15 7l5 10h-5z', fv: 'M4 12h16M7 9l10-5v5zM7 15l10 5v-5z', reset: 'M5 12a7 7 0 1 0 2.200-5.100M6.500 3v4.500H11', note: 'M9 18V6l10-2v12M9 18a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0M19 16a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0', text: 'M5 6V5h14v1M12 5v14M9 19h6', b: 'M7 5h6a3.500 3.500 0 0 1 0 7H7zM7 12h7a3.500 3.500 0 0 1 0 7H7z', i: 'M10 5h7M7 19h7M14 5l-4 14', left: 'M4 6h16M4 12h10M4 18h13', center: 'M4 6h16M7 12h10M5.500 18h13', right: 'M4 6h16M10 12h10M7 18h13',
};
export const icon = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${I[n]}"${n === 'play' ? ' fill="currentColor"' : ''}/></svg>`;

let tt = 0;
export function toast(msg, btn, fn) { const t = $('toast'); t.textContent = msg; if (btn) { const b = document.createElement('button'); b.textContent = btn; b.onclick = () => { t.hidden = true; fn(); }; t.append(' ', b); } t.hidden = false; clearTimeout(tt); tt = setTimeout(() => { t.hidden = true; }, btn ? 7000 : 4200); }
/* follow the pointer until it is let go; move is only called once it has really moved */
export function follow(e, move, up, slack = 3) {
  const x = e.clientX, y = e.clientY; let on = !slack; const mv = q => { if (q.pointerId !== e.pointerId) return; if (!on && Math.hypot(q.clientX - x, q.clientY - y) < slack) return; on = true; move(q); };
  const end = q => { if (q.pointerId !== e.pointerId) return; removeEventListener('pointermove', mv); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); up?.(q, on); }; addEventListener('pointermove', mv); addEventListener('pointerup', end); addEventListener('pointercancel', end);
}
export function fill(r) { const a = +r.min || 0, b = +r.max || 100, p = (r.value - a) / (b - a), o = a < 0 && b > 0 ? -a / (b - a) : -1; r.style.setProperty('--a', Math.min(p, o)); r.style.setProperty('--b', Math.max(p, o)); }
/* opens a menu next to a button or at a point */
export function openAt(p, x, y, above) { p.showPopover(); const r = p.getBoundingClientRect(); p.style.left = Math.max(8, Math.min(innerWidth - r.width - 8, x)) + 'px'; p.style.top = Math.max(8, above ? y - r.height : y + r.height > innerHeight - 8 ? Math.max(8, innerHeight - r.height - 8) : y) + 'px'; }
/* click a number to type it */
export function typeIn(out, val, set) {
  const n = $('numEd'), r = out.getBoundingClientRect(); n.value = val; n.hidden = false; n.style.cssText = `left:${Math.min(innerWidth - 84, r.right - 72)}px;top:${r.top - 5}px;width:76px`; n.focus(); n.select(); let ok = false;
  const go = save => { if (ok) return; ok = true; n.hidden = true; n.onblur = n.onkeydown = null; if (save && n.value !== '' && isFinite(+n.value)) set(+n.value); };
  n.onblur = () => go(true); n.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') go(true); if (e.key === 'Escape') go(false); };
}
