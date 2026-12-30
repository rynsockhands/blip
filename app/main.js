// blip desktop: a window around the editor that reads recordings straight from disk and can use the graphics card
const { app, BrowserWindow, dialog, ipcMain, Menu, protocol, session, net, shell, powerSaveBlocker } = require('electron');
const path = require('path'), fs = require('fs'), crypto = require('crypto'), { Readable } = require('stream'), { pathToFileURL } = require('url');

// ask for the fast graphics card, also on computers with two, and don't give up on it because of an old driver list
app.commandLine.appendSwitch('force_high_performance_gpu');
app.commandLine.appendSwitch('ignore-gpu-blocklist');

const TYPES = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.mkv': 'video/x-matroska', '.webm': 'video/webm', '.ts': 'video/mp2t', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.aac': 'audio/aac', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp', '.srt': 'text/plain', '.vtt': 'text/plain', '.blip': 'application/json', '.json': 'application/json' };
const FILTER = { mp4: 'MP4 video', webm: 'WebM video', mp3: 'MP3 sound', m4a: 'MP4 sound', png: 'PNG picture', json: 'blip project', blip: 'blip project' };
const HEX = /^#[0-9a-f]{6}$/i, BAR = 50, HOME = { owner: 'rynsockhands', repo: 'blip' };
let look = ['#e8e7ec', '#1f1d28', '#e8e7ec'], win = null, ready = false, closing = false, waiting = [], awake = null;
const media = new Map(), tokens = new Map(), out = new Map(), done = new Set(); // files the page may read, files being written, files it made

protocol.registerSchemesAsPrivileged([{ scheme: 'blip', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
app.setAppUserModelId('app.blip.desktop');
if (!app.requestSingleInstanceLock()) app.quit();

const typeOf = f => TYPES[path.extname(f).toLowerCase()];
/* lets the page read one file, through an address only this window knows */
async function lend(f) {
  if (typeof f !== 'string' || !path.isAbsolute(f) || !typeOf(f)) return null;
  try { const s = await fs.promises.stat(f); if (!s.isFile()) return null; let k = tokens.get(f); if (!k) { k = crypto.randomUUID(); tokens.set(f, k); media.set(k, f); } return { path: f, name: path.basename(f), size: s.size, lastModified: Math.round(s.mtimeMs), type: typeOf(f), url: 'blip://app/media/' + k }; } catch { return null; }
}
async function serve(k, q) {
  const f = media.get(k); if (!f) return new Response('', { status: 404 }); const size = (await fs.promises.stat(f)).size, m = /^bytes=(\d+)-(\d*)$/.exec(q.headers.get('range') || '');
  const a = m ? +m[1] : 0, b = m && m[2] ? Math.min(+m[2], size - 1) : size - 1; if (a > b) return new Response('', { status: 416 }); const head = { 'content-type': typeOf(f), 'content-length': String(b - a + 1), 'accept-ranges': 'bytes', ...(m ? { 'content-range': `bytes ${a}-${b}/${size}` } : {}) };
  /* small pieces in one go: that is quicker than setting up a stream */
  if (b - a < 24 * 2 ** 20) { const h = await fs.promises.open(f); try { const buf = Buffer.allocUnsafe(b - a + 1); let n = 0; while (n < buf.length) { const r = await h.read(buf, n, buf.length - n, a + n); if (!r.bytesRead) break; n += r.bytesRead; } return new Response(buf.subarray(0, n), { status: m ? 206 : 200, headers: head }); } finally { await h.close(); } }
  return new Response(Readable.toWeb(fs.createReadStream(f, { start: a, end: b, highWaterMark: 2 ** 20 })), { status: m ? 206 : 200, headers: head });
}

const filesIn = (argv, cwd) => argv.slice(1).filter(a => !a.startsWith('-')).map(a => path.resolve(cwd || process.cwd(), a)).filter(f => typeOf(f) && fs.existsSync(f));
async function openFiles(list) { if (!ready) { waiting.push(...list); return; } const l = (await Promise.all(list.map(lend))).filter(Boolean); if (l.length) win.webContents.send('open', l); }
app.on('second-instance', (_e, argv, cwd) => { if (!win) return; if (win.isMinimized()) win.restore(); win.focus(); openFiles(filesIn(argv, cwd)); });

const stateFile = () => path.join(app.getPath('userData'), 'window.json');
function create() {
  let st = {}; try { st = JSON.parse(fs.readFileSync(stateFile(), 'utf8')); } catch {}
  if (Array.isArray(st.look) && st.look.length === 3 && st.look.every(c => HEX.test(c))) look = st.look;
  win = new BrowserWindow({ width: st.width || 1600, height: st.height || 960, minWidth: 700, minHeight: 540, show: false, backgroundColor: look[2], titleBarStyle: 'hidden', titleBarOverlay: { color: look[2], symbolColor: look[1], height: BAR }, title: 'blip', icon: path.join(__dirname, 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' } });
  if (st.max !== false) win.maximize();
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); win.webContents.on('will-navigate', e => e.preventDefault());
  win.on('close', e => {
    const b = win.getNormalBounds(); try { fs.writeFileSync(stateFile(), JSON.stringify({ width: b.width, height: b.height, max: win.isMaximized(), look })); } catch {}
    if (closing || !ready) return; e.preventDefault();
    if (out.size && dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Keep exporting', 'Close anyway'], defaultId: 0, cancelId: 0, noLink: true, message: 'A video is still being exported.', detail: 'If you close blip now, that file won\u2019t be finished.' }) === 0) return;
    closing = true; win.webContents.send('flush'); setTimeout(() => win?.destroy(), 5000);
  });
  win.on('closed', () => { win = null; }); win.loadURL('blip://app/index.html');
}

const mine = e => win && e.sender === win.webContents;
ipcMain.on('ready', e => { if (!mine(e)) return; ready = true; const w = waiting; waiting = []; openFiles(w); });
ipcMain.on('flushed', e => { if (mine(e) && closing) win.destroy(); });
ipcMain.on('titlebar', (e, color, symbols, page) => { if (!mine(e) || ![color, symbols, page].every(c => typeof c === 'string' && HEX.test(c))) return; look = [color, symbols, page]; if (!win.isDestroyed()) { win.setTitleBarOverlay?.({ color, symbolColor: symbols, height: BAR }); win.setBackgroundColor(page); } });
ipcMain.handle('file', (e, f) => mine(e) ? lend(f) : null);
ipcMain.handle('gpu', async e => { if (!mine(e)) return null; let card = ''; try { const i = await app.getGPUInfo('complete'); card = i.auxAttributes?.glRenderer || ''; } catch {} return { status: app.getGPUFeatureStatus(), card, version: app.getVersion() }; });

/* saving: ask where first, write beside the target, and only swap the finished file in at the end */
ipcMain.handle('pick', async (e, name) => {
  if (!mine(e)) return null; const ext = path.extname(String(name)).slice(1).toLowerCase(); if (!FILTER[ext]) throw new Error('type');
  const dir = ext === 'png' ? 'pictures' : 'videos', r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath(dir), path.basename(String(name))), filters: [{ name: FILTER[ext], extensions: [ext] }] }); if (r.canceled || !r.filePath) return null;
  let f = r.filePath; if (path.extname(f).slice(1).toLowerCase() !== ext) { f += '.' + ext; if (fs.existsSync(f)) { const a = await dialog.showMessageBox(win, { type: 'question', buttons: ['Replace', 'Cancel'], defaultId: 0, cancelId: 1, noLink: true, message: 'Replace ' + path.basename(f) + '?' }); if (a.response) return null; } }
  if (media.size && [...media.values()].some(x => path.resolve(x).toLowerCase() === path.resolve(f).toLowerCase())) { await dialog.showMessageBox(win, { type: 'warning', message: 'That file is one of the clips in your project.', detail: 'Pick another name, so your original recording stays as it is.' }); return null; }
  return start(f);
});
async function start(f) { const id = crypto.randomUUID(), tmp = f + '.blip-tmp', h = await fs.promises.open(tmp, 'w'); out.set(id, { f, tmp, h }); awake ??= powerSaveBlocker.start('prevent-app-suspension'); return { id, path: f }; }
const rest = () => { if (!out.size && awake !== null) { powerSaveBlocker.stop(awake); awake = null; } };
ipcMain.handle('write', async (e, id, data, pos) => { const o = mine(e) && out.get(id); if (!o || !(pos >= 0)) throw new Error('closed'); const b = Buffer.from(data.buffer || data, data.byteOffset || 0, data.byteLength); let n = 0; while (n < b.length) n += (await o.h.write(b, n, b.length - n, pos + n)).bytesWritten; });
ipcMain.handle('restart', async (e, id) => { const o = mine(e) && out.get(id); if (o) await o.h.truncate(0); });
ipcMain.handle('finish', async (e, id) => { const o = mine(e) && out.get(id); if (!o) return null; await o.h.close(); out.delete(id); rest(); try { await fs.promises.rename(o.tmp, o.f); } catch (x) { await fs.promises.rm(o.tmp, { force: true }); throw x; } done.add(o.f); return o.f; });
ipcMain.handle('drop', async (e, id) => { const o = mine(e) && out.get(id); if (!o) return; out.delete(id); rest(); await o.h.close().catch(() => {}); await fs.promises.rm(o.tmp, { force: true }); });
ipcMain.on('reveal', (e, f) => { if (mine(e) && done.has(f)) shell.showItemInFolder(f); });

/* ---------- updates: looks at the latest release on GitHub, and only downloads or installs when asked ---------- */
const { NsisUpdater } = require('electron-updater');
const updater = new NsisUpdater({ provider: 'github', ...HOME }); updater.autoDownload = false; updater.autoInstallOnAppQuit = true; updater.logger = null;
let news = { state: 'idle' }; const tell = n => { news = n; if (win && !win.isDestroyed()) win.webContents.send('update', n); };
const plain = e => { const m = String(e?.message || e); return /ERR_INTERNET|ERR_NAME|ENOTFOUND|ERR_NETWORK|ETIMEDOUT|ERR_CONNECTION/i.test(m) ? 'blip couldn\u2019t reach GitHub. Check your internet connection and try again.' : /sha512|checksum/i.test(m) ? 'The download didn\u2019t match the file on GitHub, so it was thrown away. Try again.' : /404|No published versions|latest\.yml|Unable to find latest/i.test(m) ? 'No release with an update was found on GitHub yet.' : 'The update check didn\u2019t work. ' + m.split('\n')[0].slice(0, 160); };
const notes = i => Array.isArray(i.releaseNotes) ? i.releaseNotes.map(n => n.note || '').join('\n') : i.releaseNotes || '';
const about = i => ({ version: i.version, date: i.releaseDate || '', notes: notes(i), size: i.files?.[0]?.size || 0 });
updater.on('error', e => { if (news.state !== 'ready') tell({ state: 'error', message: plain(e) }); });
updater.on('download-progress', p => tell({ ...news, state: 'loading', done: p.percent, speed: p.bytesPerSecond }));
updater.on('update-downloaded', i => tell({ ...about(i), state: 'ready' }));
ipcMain.handle('update-check', async e => {
  if (!mine(e)) return null; if (['loading', 'ready'].includes(news.state)) return news; tell({ state: 'checking' });
  try { const r = await updater.checkForUpdates(); if (news.state === 'error') return news; tell(r?.isUpdateAvailable ? { ...about(r.updateInfo), state: 'available' } : { state: 'latest', version: app.getVersion() }); } catch (x) { tell({ state: 'error', message: plain(x) }); } return news;
});
ipcMain.handle('update-get', async e => { if (!mine(e) || news.state !== 'available') return news; tell({ ...news, state: 'loading', done: 0 }); updater.downloadUpdate().catch(x => tell({ state: 'error', message: plain(x) })); return news; });
/* the page saves first, then asks for this */
ipcMain.handle('update-install', e => { if (!mine(e) || news.state !== 'ready') return 'not ready'; if (out.size) return 'busy'; closing = true; setImmediate(() => updater.quitAndInstall(true, true)); return 'ok'; });
ipcMain.on('releases', e => { if (mine(e)) shell.openExternal(`https://github.com/${HOME.owner}/${HOME.repo}/releases`); });
module.exports = { updater };

app.whenReady().then(() => {
  Menu.setApplicationMenu(null); const root = path.join(__dirname, 'web'), JS = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.woff2': 'font/woff2', '.txt': 'text/plain' };
  protocol.handle('blip', async q => {
    const u = new URL(q.url), p = decodeURIComponent(u.pathname); if (u.host !== 'app') return new Response('', { status: 404 }); if (p.startsWith('/media/')) return serve(p.slice(7), q);
    const f = path.normalize(path.join(root, p)); if (!f.startsWith(root + path.sep) || !fs.existsSync(f)) return new Response('', { status: 404 }); return new Response(await fs.promises.readFile(f), { headers: { 'content-type': (JS[path.extname(f)] || 'application/octet-stream') + (/\.(js|css|html|txt)$/.test(f) ? ';charset=utf-8' : '') } });
  });
  const ok = p => p === 'clipboard-sanitized-write' || p === 'fullscreen';
  session.defaultSession.setPermissionRequestHandler((_w, p, cb) => cb(ok(p))); session.defaultSession.setPermissionCheckHandler((_w, p) => ok(p));
  waiting = filesIn(process.argv.slice(app.isPackaged ? 0 : 1)); create();
});
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => { for (const o of out.values()) try { fs.rmSync(o.tmp, { force: true }); } catch {} });
