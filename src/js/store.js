/* Keeps the open project, with its files, in this browser between visits. Everything still works if storage is off. */
const LIMIT = 1.5e9; let db;
const open = () => db ||= new Promise((ok, no) => { const r = indexedDB.open('blip', 1); r.onupgradeneeded = () => { r.result.createObjectStore('files'); r.result.createObjectStore('kv'); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const run = async (s, mode, f) => { const d = await open(); return new Promise((ok, no) => { const t = d.transaction(s, mode), q = f(t.objectStore(s)); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error); }); };
const wrap = async (p, or) => { try { return await p(); } catch (e) { console.warn('blip: storage', e); return or; } };
export const save = v => wrap(() => run('kv', 'readwrite', s => { s.delete('project'); return s.put(v, 'tabs'); }).then(() => true), false);
/* before there were tabs, one project was kept under its own name */
export const load = () => wrap(async () => { const t = await run('kv', 'readonly', s => s.get('tabs')); if (t) return t; const o = await run('kv', 'readonly', s => s.get('project')); return o?.p ? { on: 0, tabs: [{ id: 'first', name: o.p.name === 'My video' ? 'Video 1' : o.p.name, p: o.p, files: o.files, t: o.t, pps: o.pps }] } : null; }, null);
export const file = id => wrap(() => run('files', 'readonly', s => s.get(id)), null);
export const drop = id => wrap(() => run('files', 'readwrite', s => s.delete(id)));
export const ids = () => wrap(() => run('files', 'readonly', s => s.getAllKeys()), []);
export const keep = f => wrap(async () => { if (f.file.size > LIMIT) return false; const e = await navigator.storage?.estimate?.(); if (e && e.quota - e.usage < f.file.size * 1.2) return false; await run('files', 'readwrite', s => s.put(f.file, f.id)); return true; }, false);
export const pref = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem('blip.' + k)); localStorage.setItem('blip.' + k, JSON.stringify(v)); } catch { return null; } };
