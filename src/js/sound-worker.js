/* Runs beside the page, so sound keeps going however busy the picture is. One copy mixes what you hear, another measures sound shapes. */
import { MB, media, source, RATE } from './media.js';
import { setProject } from './model.js';
import { Mixer, plane } from './audio.js';

let hold = false, now = 0, upto = 0, wake = null; const jobs = [], opening = new Map();
const nap = ms => new Promise(r => setTimeout(r, ms));
async function openSound({ id, file, t0, dur }) {
  const input = new MB.Input({ formats: MB.ALL_FORMATS, source: source(file, 16) }), audio = [];
  for (const a of await input.getAudioTracks()) if (await a.canDecode()) audio.push({ track: a }); return { id, t0, dur, audio };
}
onmessage = async ({ data: d }) => {
  if (d.t === 'file') { if (!opening.has(d.id)) opening.set(d.id, openSound(d).then(m => media.set(d.id, m)).catch(e => console.warn('blip: sound', e))); }
  else if (d.t === 'hold') hold = d.on;
  else if (d.t === 'stop') { now = 0; wake?.(); }
  else if (d.t === 'more') { upto = Math.max(upto, d.upto); wake?.(); }
  else if (d.t === 'play') play(d);
  else if (d.t === 'shape') { jobs.push(d); if (jobs.length === 1) while (jobs.length) { await shape(jobs[0]).catch(e => console.warn('blip: sound shape', e)); jobs.shift(); } }
};
async function play({ token, p, from }) {
  now = token; upto = 1; wake?.(); await Promise.all(opening.values()); if (now !== token) return; setProject(p);
  const mix = new Mixer(from), B = 9600; let made = 0;
  while (now === token) {
    if (made / 48000 >= upto) { await new Promise(r => { wake = r; }); wake = null; continue; }
    const [l, r] = await mix.pull(B); if (now !== token) break; made += B; postMessage({ t: 'sound', token, l, r }, [l.buffer, r.buffer]);
  }
  mix.close();
}
async function shape(d) {
  const m = await openSound(d);
  for (let i = 0; i < m.audio.length; i++) {
    const p = new Float32Array(Math.ceil(d.dur * RATE) + 2); let from = 0, top = 0, sum = 0, cnt = 0, last = performance.now();
    const send = () => { postMessage({ t: 'shape', id: d.id, i, from, data: p.slice(from, top + 1), rms: Math.sqrt(sum / (cnt || 1)) }); from = top; };
    for await (const s of new MB.AudioSampleSink(m.audio[i].track).samples()) {
      const L = plane(s, 0), R = s.numberOfChannels > 1 ? plane(s, 1) : L, k = RATE / s.sampleRate, o = (s.timestamp - d.t0) * RATE; s.close();
      for (let j = 0; j < L.length; j += 2) { const x = Math.max(Math.abs(L[j]), Math.abs(R[j])), q = (o + j * k) | 0; if (q >= 0 && q < p.length) { if (x > p[q]) p[q] = x; if (q > top) top = q; } if (x > .003) { sum += x * x; cnt++; } }
      if (performance.now() - last > 500) { send(); last = performance.now(); } while (hold) await nap(300);
    }
    send();
  }
}
postMessage({ t: 'ready' });
