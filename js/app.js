import { Renderer } from './renderer.js';
import { PRESETS, buildLut, parseCube } from './luts.js';
import * as db from './store.js';

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const even = n => Math.max(2, Math.round(n / 2) * 2);

/* ---------- settings ---------- */
const DEFAULTS = {
  mode: 'photo', incursion: true,
  gap: 0.18, zoom: 1, horizon: 0.1, glow: 0.5, sym: 'mirror', axis: 'v',
  lut: 'Cinematic Teal & Orange', lutAmt: 0.7,
  exposure: 0, contrast: 1.05, sat: 1.05, temp: 0, tint: 0, vignette: 0.25, grain: 0.15,
  motion: 'collapse', duration: 4, delay: 0.5, curve: 'in', flash: 0.7, shake: 0.6,
  boom: true, mic: false, autostop: true, recRes: 1920,
  lens: 'environment', camRes: 1080, photoRes: 'max', timer: 0, grid: false
};
const KEY = 'incursion.settings.v1';
let S = { ...DEFAULTS };
try { Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { /* ignore */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* ignore */ } };

/* ---------- elements ---------- */
const canvas = $('#view');
const cam = $('#cam');
const stage = $('#stage');

let R;
try {
  R = new Renderer(canvas);
} catch (e) {
  $('#splashMsg').textContent = e.message;
  $('#btnStart').classList.add('hidden');
  throw e;
}

/* ---------- toast ---------- */
let toastT;
function toast(msg, ms = 2200) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('on'), ms);
}

/* ---------- LUTs ---------- */
const lutCache = new Map();
let customLuts = [];

function getLut(name) {
  if (lutCache.has(name)) return lutCache.get(name);
  let res = null;
  if (PRESETS[name]) res = { size: 32, data: buildLut(PRESETS[name], 32) };
  else {
    const c = customLuts.find(x => x.name === name);
    if (c) { try { res = parseCube(c.text); } catch { res = null; } }
  }
  if (res) lutCache.set(name, res);
  return res;
}
function applyLut() {
  const l = S.lut === 'None' ? null : getLut(S.lut);
  if (l) R.setLut(l.size, l.data); else R.clearLut();
}

/* ---------- motion / easing ---------- */
const EASE = {
  linear: u => u,
  in: u => Math.pow(u, 2.2),
  out: u => 1 - Math.pow(1 - u, 2.2),
  inout: u => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2),
  slam: u => Math.pow(u, 4.5)
};

let anim = null; // running gap animation (preview or recording)
let rec = null;  // recording session

function startAnim() {
  anim = {
    t0: performance.now(), gap: S.gap, motion: S.motion, dur: S.duration, delay: S.delay,
    curve: S.curve, flash: S.flash, shake: S.shake, hit: 0, endAt: 0, finished: false
  };
}

function motionState(now) {
  const out = { gap: S.gap, flash: 0, sx: 0, sy: 0 };
  if (!S.incursion || !anim) return out;
  const el_ = (now - anim.t0) / 1000 - anim.delay;
  const u = clamp(el_ / anim.dur, 0, 1);
  const e = (EASE[anim.curve] || EASE.linear)(u);

  if (anim.motion === 'collapse') {
    out.gap = anim.gap * (1 - e);
    if (u >= 1 && !anim.hit) {
      anim.hit = now; anim.endAt = now;
      if (anim.boom !== false && S.boom) { try { boom(!!rec); } catch { /* ignore */ } }
    }
  } else if (anim.motion === 'expand') {
    out.gap = anim.gap * e;
    if (u >= 1 && !anim.endAt) anim.endAt = now;
  }
  if (anim.hit) {
    const dt = now - anim.hit;
    out.flash = anim.flash * Math.exp(-dt / 220);
    const k = anim.shake * 0.025 * Math.exp(-dt / 320);
    out.sx = Math.sin(dt * 0.11) * k;
    out.sy = Math.cos(dt * 0.093) * k;
  }
  if (anim.endAt && now - anim.endAt > 1600) anim.finished = true;
  return out;
}

/* ---------- audio (impact boom + optional mic) ---------- */
let actx = null, adest = null;
function ensureAudio() {
  if (!actx) {
    actx = new (window.AudioContext || window.webkitAudioContext)();
    adest = actx.createMediaStreamDestination();
  }
  if (actx.state === 'suspended') actx.resume();
}
function boom(toRecording) {
  ensureAudio();
  const t = actx.currentTime;
  const g = actx.createGain();
  g.gain.setValueAtTime(0.9, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 1.6);
  const o = actx.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(110, t);
  o.frequency.exponentialRampToValueAtTime(28, t + 1.2);
  const len = Math.floor(actx.sampleRate * 0.6);
  const nb = actx.createBuffer(1, len, actx.sampleRate);
  const d = nb.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const n = actx.createBufferSource();
  n.buffer = nb;
  const lp = actx.createBiquadFilter();
  lp.type = 'lowpass'; lp.frequency.value = 900;
  const ng = actx.createGain(); ng.gain.value = 0.7;
  o.connect(g); n.connect(lp); lp.connect(ng); ng.connect(g);
  g.connect(actx.destination);
  if (toRecording && adest) g.connect(adest);
  o.start(t); o.stop(t + 1.7); n.start(t);
}

/* ---------- canvas sizing & render loop ---------- */
const PREVIEW_EDGE = 1440;
function fitCanvas() {
  if (rec) return;
  const vw = cam.videoWidth, vh = cam.videoHeight;
  if (!vw) return;
  const s = Math.min(1, PREVIEW_EDGE / Math.max(vw, vh));
  const w = even(vw * s), h = even(vh * s);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
}

function draw(now, st) {
  R.render(cam, {
    incursion: S.incursion, gap: st.gap, horiz: S.axis === 'h', zoom: S.zoom, offset: S.horizon,
    rot180: S.sym === 'rot', mirrorX: S.lens === 'user', glow: S.glow,
    exposure: S.exposure, contrast: S.contrast, sat: S.sat, temp: S.temp, tint: S.tint,
    vignette: S.vignette, grain: S.grain, lutAmt: S.lutAmt,
    time: (now % 1000) / 1000, flash: st.flash, shakeX: st.sx, shakeY: st.sy
  });
}

function frame(now) {
  requestAnimationFrame(frame);
  if (cam.readyState < 2 || !cam.videoWidth) return;
  fitCanvas();
  const st = motionState(now);
  draw(now, st);
  if (anim && anim.finished) {
    if (rec && S.autostop) stopRecord();
    else if (!rec) anim = null;
  }
}

/* ---------- camera ---------- */
let stream = null;
function stopCam() {
  if (stream) stream.getTracks().forEach(t => t.stop());
  stream = null;
}
async function startCam() {
  stopCam();
  const portrait = innerHeight > innerWidth;
  const [lo, hi] = S.camRes === 2160 ? [2160, 3840] : S.camRes === 720 ? [720, 1280] : [1080, 1920];
  const video = {
    facingMode: { ideal: S.lens },
    width: { ideal: portrait ? lo : hi },
    height: { ideal: portrait ? hi : lo },
    frameRate: { ideal: 30 }
  };
  stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
  cam.srcObject = stream;
  await cam.play().catch(() => {});
}

let wake = null;
async function keepAwake() {
  try { wake = await navigator.wakeLock?.request('screen'); } catch { /* ignore */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && stream) keepAwake(); });

/* ---------- photo ---------- */
function countdown(n) {
  return new Promise(res => {
    const c = $('#countdown');
    let i = n;
    c.textContent = i; c.classList.add('on');
    const iv = setInterval(() => {
      i--;
      if (i <= 0) { clearInterval(iv); c.classList.remove('on'); res(); }
      else c.textContent = i;
    }, 1000);
  });
}

let busy = false;
async function takePhoto() {
  if (busy || !cam.videoWidth) return;
  busy = true;
  try {
    if (S.timer > 0) await countdown(S.timer);
    const vw = cam.videoWidth, vh = cam.videoHeight;
    const edge = S.photoRes === 'max' ? 4096 : 1920;
    const s = Math.min(1, edge / Math.max(vw, vh));
    const pw = even(vw * s), ph = even(vh * s);
    const ow = canvas.width, oh = canvas.height;
    canvas.width = pw; canvas.height = ph;
    const now = performance.now();
    draw(now, motionState(now));
    const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.94));
    canvas.width = ow; canvas.height = oh;
    $('#flashFx').classList.remove('go'); void $('#flashFx').offsetWidth; $('#flashFx').classList.add('go');
    if (blob) {
      await db.addMedia({ type: 'photo', blob, mime: 'image/jpeg', created: Date.now() });
      updateThumb();
      toast('Photo saved to gallery');
    }
  } catch (e) {
    toast('Could not take photo');
    console.error(e);
  } finally { busy = false; }
}

/* ---------- video ---------- */
let micStream = null, recTick = null;

function pickMime() {
  const list = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4',
    'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'
  ];
  return list.find(m => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
}

async function startRecord() {
  if (rec || busy || !cam.videoWidth) return;
  if (!window.MediaRecorder) { toast('Video recording is not supported on this browser'); return; }
  busy = true;
  try {
    ensureAudio();
    const vw = cam.videoWidth, vh = cam.videoHeight;
    const s = Math.min(1, S.recRes / Math.max(vw, vh));
    canvas.width = even(vw * s); canvas.height = even(vh * s);

    if (S.timer > 0) await countdown(S.timer);

    const out = canvas.captureStream(30);
    const wantAudio = S.boom || S.mic;
    if (wantAudio) {
      if (S.mic) {
        micStream = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => null);
        if (micStream) actx.createMediaStreamSource(micStream).connect(adest);
        else toast('Mic not available');
      }
      adest.stream.getAudioTracks().forEach(t => out.addTrack(t));
    }

    const mime = pickMime();
    const recorder = new MediaRecorder(out, {
      ...(mime ? { mimeType: mime } : {}),
      videoBitsPerSecond: S.recRes > 1280 ? 10_000_000 : 6_000_000
    });
    const chunks = [];
    recorder.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    recorder.onstop = async () => {
      const type = (recorder.mimeType || mime || 'video/webm').split(';')[0];
      const blob = new Blob(chunks, { type });
      if (micStream) { micStream.getTracks().forEach(t => t.stop()); micStream = null; }
      clearInterval(recTick);
      rec = null; anim = null;
      document.body.classList.remove('rec');
      $('#recTimer').classList.add('hidden');
      if (blob.size) {
        await db.addMedia({ type: 'video', blob, mime: type, created: Date.now() });
        updateThumb();
        toast('Video saved to gallery');
      }
    };

    rec = { recorder, t0: performance.now() };
    recorder.start(250);
    if (S.incursion && S.motion !== 'static') startAnim();

    document.body.classList.add('rec');
    const rt = $('#recTimer');
    rt.classList.remove('hidden');
    recTick = setInterval(() => {
      const sec = Math.floor((performance.now() - rec.t0) / 1000);
      rt.querySelector('span').textContent = String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
    }, 250);
  } catch (e) {
    console.error(e);
    toast('Could not start recording');
    rec = null;
  } finally { busy = false; }
}

function stopRecord() {
  if (!rec) return;
  try { rec.recorder.state !== 'inactive' && rec.recorder.stop(); } catch { /* ignore */ }
}

/* ---------- gap by touch ---------- */
function displayRect() {
  const r = stage.getBoundingClientRect();
  const ca = canvas.width / canvas.height, ra = r.width / r.height;
  let w, h;
  if (ca > ra) { w = r.width; h = w / ca; } else { h = r.height; w = h * ca; }
  return { left: r.left + (r.width - w) / 2, top: r.top + (r.height - h) / 2, width: w, height: h };
}
let guideT;
function showGuide() {
  const g = $('#guide'), horiz = S.axis === 'h', r = displayRect();
  const [a, b] = g.querySelectorAll('i');
  const c = 0.5, half = S.gap / 2;
  if (horiz) {
    a.style.left = (r.left + (c - half) * r.width) + 'px';
    b.style.left = (r.left + (c + half) * r.width) + 'px';
    a.style.top = b.style.top = '';
  } else {
    a.style.top = (r.top + (c - half) * r.height) + 'px';
    b.style.top = (r.top + (c + half) * r.height) + 'px';
    a.style.left = b.style.left = '';
  }
  g.classList.toggle('v', horiz);
  g.classList.add('on');
  clearTimeout(guideT);
  guideT = setTimeout(() => g.classList.remove('on'), 900);
}
let dragging = false;
function gapFromPointer(e) {
  if (!S.incursion || anim) return;
  const r = displayRect();
  const p = S.axis === 'h' ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height;
  set('gap', Math.round(clamp(Math.abs(p - 0.5) * 2, 0, 0.9) * 200) / 200);
  showGuide();
}
stage.addEventListener('pointerdown', e => { dragging = true; stage.setPointerCapture(e.pointerId); gapFromPointer(e); });
stage.addEventListener('pointermove', e => { if (dragging) gapFromPointer(e); });
['pointerup', 'pointercancel'].forEach(t => stage.addEventListener(t, () => { dragging = false; }));

/* ---------- gallery ---------- */
let urls = [];
let current = null;
async function updateThumb() {
  try {
    const items = await db.listMedia();
    const t = $('#thumb');
    if (!items.length) { t.style.backgroundImage = ''; t.textContent = ''; return; }
    const it = items[0];
    if (it.type === 'photo') {
      const u = URL.createObjectURL(it.blob);
      t.style.backgroundImage = `url(${u})`; t.textContent = '';
    } else { t.style.backgroundImage = ''; t.textContent = '▶'; }
  } catch { /* ignore */ }
}
async function openGallery() {
  $('#gallery').classList.remove('hidden');
  const grid = $('#gGrid');
  grid.innerHTML = '';
  urls.forEach(u => URL.revokeObjectURL(u)); urls = [];
  const items = await db.listMedia();
  if (!items.length) { grid.append(el('p', 'empty', 'Nothing here yet.<br>Your photos and videos will show up here.')); return; }
  items.forEach(it => {
    const u = URL.createObjectURL(it.blob);
    urls.push(u);
    const c = el('button', 'cell');
    c.innerHTML = it.type === 'photo'
      ? `<img src="${u}" alt="">`
      : `<video src="${u}#t=0.1" preload="metadata" muted playsinline></video><span class="badge">▶</span>`;
    c.onclick = () => openViewer(it, u);
    grid.append(c);
  });
}
function extFor(it) { return it.type === 'photo' ? 'jpg' : (it.mime || '').includes('mp4') ? 'mp4' : 'webm'; }
function openViewer(it, u) {
  current = { it, u };
  const box = $('#vMedia');
  box.innerHTML = '';
  const speed = parseFloat($('#vSpeed').value);
  if (it.type === 'photo') {
    box.append(Object.assign(new Image(), { src: u }));
    $('#vSpeed').classList.add('hidden');
  } else {
    const v = el('video');
    v.src = u; v.controls = true; v.playsInline = true; v.loop = true;
    v.addEventListener('loadedmetadata', () => { v.playbackRate = speed; });
    box.append(v);
    v.play().catch(() => {});
    $('#vSpeed').classList.remove('hidden');
  }
  $('#viewer').classList.remove('hidden');
}
$('#vSpeed').addEventListener('change', () => {
  const v = $('#vMedia video');
  if (v) v.playbackRate = parseFloat($('#vSpeed').value);
});
$('#vClose').onclick = () => { $('#vMedia').innerHTML = ''; $('#viewer').classList.add('hidden'); };
$('#vDownload').onclick = () => {
  if (!current) return;
  const a = document.createElement('a');
  a.href = current.u; a.download = `incursion-${current.it.created}.${extFor(current.it)}`;
  document.body.append(a); a.click(); a.remove();
};
$('#vShare').onclick = async () => {
  if (!current) return;
  const f = new File([current.it.blob], `incursion-${current.it.created}.${extFor(current.it)}`, { type: current.it.mime });
  if (navigator.canShare && navigator.canShare({ files: [f] })) {
    try { await navigator.share({ files: [f], title: 'Incursion Cam' }); } catch { /* cancelled */ }
  } else toast('Sharing is not supported here. Use Save.');
};
$('#vDelete').onclick = async () => {
  if (!current || !confirm('Delete this item?')) return;
  await db.deleteMedia(current.it.id);
  $('#vClose').click();
  openGallery(); updateThumb();
};
$('#btnGallery').onclick = openGallery;
$('#gBack').onclick = () => $('#gallery').classList.add('hidden');

/* ---------- controls panel ---------- */
const syncers = {};
function set(key, val) { S[key] = val; syncers[key]?.(); onChange(key); }

function onChange(key) {
  save();
  switch (key) {
    case 'gap': $('#quickGap').value = S.gap; break;
    case 'lut': applyLut(); break;
    case 'lens': case 'camRes':
      if (rec) { toast('Stop recording first'); break; }
      startCam().catch(() => toast('Could not restart camera'));
      break;
    case 'grid': $('#grid').classList.toggle('on', S.grid); break;
    case 'incursion': updateIncursionUI(); break;
    case 'mode': updateModeUI(); break;
  }
}

function slider(key, label, min, max, step, fmt = v => v.toFixed(2), hint) {
  const row = el('div', 'row');
  const lab = el('label', '', `<span>${label}</span><output></output>`);
  const out = lab.querySelector('output');
  const inp = el('input'); inp.type = 'range'; inp.min = min; inp.max = max; inp.step = step;
  syncers[key] = () => { inp.value = S[key]; out.textContent = fmt(S[key]); };
  inp.addEventListener('input', () => { S[key] = parseFloat(inp.value); out.textContent = fmt(S[key]); onChange(key); });
  syncers[key]();
  row.append(lab, inp);
  if (hint) row.append(el('p', 'hint', hint));
  return row;
}
function seg(key, label, opts, hint) {
  const row = el('div', 'row');
  row.append(el('label', '', `<span>${label}</span>`));
  const box = el('div', 'seg');
  const btns = opts.map(([v, t]) => {
    const b = el('button', '', t);
    b.onclick = () => set(key, v);
    box.append(b);
    return [v, b];
  });
  syncers[key] = () => btns.forEach(([v, b]) => b.classList.toggle('on', String(v) === String(S[key])));
  syncers[key]();
  row.append(box);
  if (hint) row.append(el('p', 'hint', hint));
  return row;
}
function toggle(key, label, hint) {
  const row = el('div', 'row');
  const t = el('div', 'toggle', `<span>${label}</span>`);
  const b = el('button'); b.setAttribute('role', 'switch');
  syncers[key] = () => { b.classList.toggle('on', !!S[key]); b.setAttribute('aria-checked', !!S[key]); };
  b.onclick = () => set(key, !S[key]);
  syncers[key]();
  t.append(b); row.append(t);
  if (hint) row.append(el('p', 'hint', hint));
  return row;
}
function button(label, fn, cls = '') {
  const b = el('button', 'btn ' + cls, label);
  b.onclick = fn;
  return b;
}

const pct = v => Math.round(v * 100) + '%';
const sec = v => v.toFixed(1) + 's';
const sgn = v => (v > 0 ? '+' : '') + v.toFixed(2);

let lutBox;
function renderChips() {
  if (!lutBox) return;
  lutBox.innerHTML = '';
  const names = ['None', ...Object.keys(PRESETS)];
  const mk = (name, custom) => {
    const c = el('div', 'chip', `<span>${name}</span>`);
    c.classList.toggle('on', S.lut === name);
    c.onclick = () => { set('lut', name); renderChips(); };
    if (custom) {
      const x = el('span', 'x', '✕');
      x.onclick = async ev => {
        ev.stopPropagation();
        await db.deleteLut(name);
        customLuts = customLuts.filter(l => l.name !== name);
        lutCache.delete(name);
        if (S.lut === name) set('lut', 'None');
        renderChips();
      };
      c.append(x);
    }
    lutBox.append(c);
  };
  names.forEach(n => mk(n, false));
  customLuts.forEach(l => mk(l.name, true));
}

function buildPanels() {
  const tabs = $('#tabs'), panel = $('#panel');
  const pages = {};

  const inc = el('div');
  inc.append(
    slider('gap', 'Gap', 0, 0.9, 0.005, pct, 'Drag on the viewfinder to set the gap by touch.'),
    slider('zoom', 'Zoom', 1, 2.5, 0.01, v => v.toFixed(2) + '×'),
    slider('horizon', 'Horizon shift', 0, 0.4, 0.005, pct, 'Moves which part of the scene meets in the middle.'),
    slider('glow', 'Rift glow', 0, 1, 0.01, pct, 'Light that spills out of the gap.'),
    seg('sym', 'Symmetry', [['mirror', 'Mirror'], ['rot', 'Rotate 180°']]),
    seg('axis', 'Collision axis', [['v', 'Top ↔ Bottom'], ['h', 'Left ↔ Right']], 'Top and bottom follows how you hold the phone.')
  );
  pages.incursion = inc;

  const look = el('div');
  look.append(el('div', 'row', '<label><span>Look (LUT)</span></label>'));
  lutBox = el('div', 'chips');
  look.lastChild.append(lutBox);
  const imp = button('Import .cube LUT', () => $('#lutFile').click());
  look.append(imp,
    slider('lutAmt', 'LUT strength', 0, 1, 0.01, pct),
    el('div', 'sep'),
    slider('exposure', 'Exposure', -2, 2, 0.05, v => sgn(v) + ' EV'),
    slider('contrast', 'Contrast', 0.6, 1.6, 0.01),
    slider('sat', 'Saturation', 0, 2, 0.01),
    slider('temp', 'Temperature', -1, 1, 0.01, sgn),
    slider('tint', 'Tint', -1, 1, 0.01, sgn),
    slider('vignette', 'Vignette', 0, 1, 0.01, pct),
    slider('grain', 'Film grain', 0, 1, 0.01, pct)
  );
  pages.look = look;

  const vid = el('div');
  vid.append(
    seg('motion', 'Video motion', [['collapse', 'Collapse'], ['expand', 'Expand'], ['static', 'Static gap']],
      'Collapse starts from the Gap you set and closes it. Set a gap above 0 first.'),
    slider('duration', 'Duration', 0.5, 15, 0.1, sec),
    slider('delay', 'Start delay', 0, 3, 0.1, sec),
    seg('curve', 'Speed curve', [['linear', 'Linear'], ['in', 'Accelerate'], ['out', 'Decelerate'], ['inout', 'Ease'], ['slam', 'Slam']]),
    slider('flash', 'Impact flash', 0, 1, 0.01, pct),
    slider('shake', 'Impact shake', 0, 1, 0.01, pct),
    toggle('boom', 'Impact sound'),
    toggle('mic', 'Record microphone'),
    toggle('autostop', 'Stop shortly after the motion ends'),
    seg('recRes', 'Video size', [[1280, '720p'], [1920, '1080p']]),
    button('Preview motion', () => { if (!rec) { if (!S.incursion) set('incursion', true); startAnim(); } }, 'primary')
  );
  pages.video = vid;

  const camp = el('div');
  camp.append(
    seg('lens', 'Camera', [['environment', 'Back'], ['user', 'Front']]),
    seg('camRes', 'Camera quality', [[720, '720p'], [1080, '1080p'], [2160, '4K']], 'Higher quality can be slower on older phones.'),
    seg('photoRes', 'Photo size', [['max', 'Maximum'], ['1080', 'Up to 1080p']]),
    seg('timer', 'Timer', [[0, 'Off'], [3, '3 s'], [10, '10 s']]),
    toggle('grid', 'Grid lines')
  );
  const inst = button('Install app', async () => {
    if (!deferredInstall) return;
    deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall = null; inst.classList.add('hidden');
  }, 'primary');
  inst.classList.add('hidden');
  inst.id = 'btnInstall';
  camp.append(inst, button('Reset all settings', () => {
    if (confirm('Reset every setting to default?')) { localStorage.removeItem(KEY); location.reload(); }
  }));
  pages.camera = camp;

  const names = { incursion: 'Incursion', look: 'Look', video: 'Video', camera: 'Camera' };
  const show = id => {
    tabs.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.id === id));
    panel.innerHTML = '';
    panel.append(pages[id]);
    panel.scrollTop = 0;
  };
  Object.keys(names).forEach(id => {
    const b = el('button', '', names[id]);
    b.dataset.id = id;
    b.onclick = () => show(id);
    tabs.append(b);
  });
  show('incursion');
  renderChips();
}

/* ---------- UI state ---------- */
function updateIncursionUI() {
  $('#btnIncursion').classList.toggle('on', S.incursion);
  $('#quickRow').classList.toggle('dim', !S.incursion);
}
function updateModeUI() {
  document.body.dataset.mode = S.mode;
  document.querySelectorAll('#modeSeg button').forEach(b => b.classList.toggle('on', b.dataset.mode === S.mode));
}

$('#modeSeg').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b || rec) return;
  set('mode', b.dataset.mode);
});
$('#btnShutter').onclick = () => {
  if (S.mode === 'photo') takePhoto();
  else if (rec) stopRecord();
  else startRecord();
};
$('#btnIncursion').onclick = () => set('incursion', !S.incursion);
$('#quickGap').addEventListener('input', e => set('gap', parseFloat(e.target.value)));
$('#btnLens').onclick = () => set('lens', S.lens === 'user' ? 'environment' : 'user');
$('#btnSettings').onclick = () => $('#sheet').classList.toggle('open');
$('#btnCloseSheet').onclick = () => $('#sheet').classList.remove('open');

/* LUT import */
const lutFile = el('input'); lutFile.type = 'file'; lutFile.accept = '.cube'; lutFile.id = 'lutFile'; lutFile.className = 'hidden';
document.body.append(lutFile);
lutFile.addEventListener('change', async () => {
  const f = lutFile.files[0]; lutFile.value = '';
  if (!f) return;
  try {
    const text = await f.text();
    parseCube(text); // validate
    const name = f.name.replace(/\.cube$/i, '').slice(0, 28) || 'Custom LUT';
    await db.putLut({ name, text });
    customLuts = (await db.listLuts());
    lutCache.delete(name);
    set('lut', name);
    renderChips();
    toast(`LUT "${name}" added`);
  } catch (e) { toast(e.message || 'Could not read that LUT'); }
});

/* install */
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault(); deferredInstall = e;
  $('#btnInstall')?.classList.remove('hidden');
});

/* ---------- boot ---------- */
(async function init() {
  try { customLuts = await db.listLuts(); } catch { customLuts = []; }
  if (S.lut !== 'None' && !PRESETS[S.lut] && !customLuts.find(l => l.name === S.lut)) S.lut = 'None';
  buildPanels();
  $('#quickGap').value = S.gap;
  $('#grid').classList.toggle('on', S.grid);
  updateIncursionUI(); updateModeUI(); applyLut(); updateThumb();
  requestAnimationFrame(frame);

  const begin = async () => {
    try {
      await startCam();
      $('#splash').classList.add('hidden');
      keepAwake();
    } catch (e) {
      const m = e && e.name === 'NotAllowedError'
        ? 'Camera access was blocked. Allow the camera for this site in your browser settings, then try again.'
        : e && e.name === 'NotFoundError' ? 'No camera was found on this device.'
        : !window.isSecureContext ? 'The camera needs HTTPS. Open this app from a secure (https) link.'
        : 'Could not start the camera: ' + (e && e.message ? e.message : e);
      $('#splashMsg').textContent = m;
    }
  };
  $('#btnStart').onclick = begin;
  try {
    const p = await navigator.permissions?.query({ name: 'camera' });
    if (p && p.state === 'granted') begin();
  } catch { /* permissions API not available */ }
})();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
