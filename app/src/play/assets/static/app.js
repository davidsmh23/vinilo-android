/* JellyMusic (antes Vinilo) — reproductor de música (Jellyfin). Diseño y gestos al estilo
 * de las apps de Apple. Sin dependencias ni compilación.
 * Motores de audio: web = <audio> + Media Session; APK = window.ViniloNative (Media3 en un servicio,
 * que avisa con window.__viniloState()). La APK también pasa los márgenes del sistema (--sat/--sab)
 * y ofrece vibración háptica (ViniloNative.haptic). */
'use strict';

/* ================================================================ utilidades */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fmtT = s => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
const fmtLong = s => { s = Math.round(s || 0); const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return h ? `${h} h ${m} min` : `${m} min`; };
const plural = (n, a, b) => `${n.toLocaleString('es')} ${n === 1 ? a : b}`;
const store = {
  get(k, d) { try { const v = localStorage.getItem('vinilo:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('vinilo:' + k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } },
};
const NATIVE = window.ViniloNative || null;
// Versión de Google Play: sin servidor propio, habla con el Jellyfin de cada usuario (raspy-jf.js)
const JFMODE = !!(window.RASPY_MODE === 'jellyfin' && window.JFB);
const APP = 'JellyMusic';
const LOCALONLY = !!(JFMODE && JFB.session?.local);   // versión de Play sin servidor: solo música del dispositivo
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const DESKTOP = () => innerWidth >= 960;

/* vibración háptica: la APK usa la del sistema; el navegador, vibrate() si existe */
function haptic(kind = 'tap') {
  try { if (NATIVE?.haptic) return NATIVE.haptic(kind); } catch { /* */ }
  try { navigator.vibrate?.(kind === 'long' ? 18 : 8); } catch { /* */ }
}

const I = (() => {   // iconos (trazo, 24×24), cercanos a SF Symbols
  const f = 'fill="currentColor" stroke="none"';
  const p = {
    home: '<path d="M3.5 10.6 12 3.8l8.5 6.8V19a1.4 1.4 0 0 1-1.4 1.4h-4.4v-6.1H9.3v6.1H4.9A1.4 1.4 0 0 1 3.5 19z"/>',
    library: '<rect x="4" y="4" width="3.2" height="16" rx="1"/><rect x="9.6" y="4" width="3.2" height="16" rx="1"/><path d="m15.2 5.2 3-.8 3.6 15.3-3 .8z"/>',
    download: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v8.2m0 0-3.4-3.4M12 15.7l3.4-3.4"/>',
    search: '<circle cx="10.8" cy="10.8" r="6.8"/><path d="m20.5 20.5-4.9-4.9"/>',
    play: `<path ${f} d="M7 4.9v14.2a1.1 1.1 0 0 0 1.7.95l11.2-7.1a1.1 1.1 0 0 0 0-1.9L8.7 3.95A1.1 1.1 0 0 0 7 4.9z"/>`,
    pause: `<rect ${f} x="5.5" y="4" width="4.6" height="16" rx="1.4"/><rect ${f} x="13.9" y="4" width="4.6" height="16" rx="1.4"/>`,
    next: `<path ${f} d="M2.5 6.6v10.8a.9.9 0 0 0 1.4.75l8.1-5.4a.9.9 0 0 0 0-1.5L3.9 5.85a.9.9 0 0 0-1.4.75z"/><path ${f} d="M12 6.6v10.8a.9.9 0 0 0 1.4.75l8.1-5.4a.9.9 0 0 0 0-1.5l-8.1-5.4A.9.9 0 0 0 12 6.6z"/>`,
    prev: `<path ${f} d="M21.5 6.6v10.8a.9.9 0 0 1-1.4.75L12 12.75a.9.9 0 0 1 0-1.5l8.1-5.4a.9.9 0 0 1 1.4.75z"/><path ${f} d="M12 6.6v10.8a.9.9 0 0 1-1.4.75l-8.1-5.4a.9.9 0 0 1 0-1.5l8.1-5.4A.9.9 0 0 1 12 6.6z"/>`,
    shuffle: '<path d="M3 7h3.4c1.6 0 3 .8 3.9 2.1l3.4 5.1c.9 1.3 2.3 2.1 3.9 2.1H21M3 17h3.4c1.2 0 2.3-.5 3.1-1.2M14.4 8.2c.8-.8 1.9-1.2 3.1-1.2H21"/><path d="m18 4 3 3-3 3M18 13.8l3 3-3 3"/>',
    repeat: '<path d="M4 11.5V10a3 3 0 0 1 3-3h13l-3-3M20 12.5V14a3 3 0 0 1-3 3H4l3 3"/>',
    heart: '<path d="M12 20s-8-4.6-8-10.4A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.6C20 15.4 12 20 12 20z"/>',
    heartF: `<path ${f} d="M12 20s-8-4.6-8-10.4A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.6C20 15.4 12 20 12 20z"/>`,
    more: `<circle ${f} cx="5.5" cy="12" r="1.8"/><circle ${f} cx="12" cy="12" r="1.8"/><circle ${f} cx="18.5" cy="12" r="1.8"/>`,
    chevL: '<path d="m14.5 5-7 7 7 7"/>',
    chevR: '<path d="m9.5 5 7 7-7 7"/>',
    chevD: '<path d="m5 9.5 7 7 7-7"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    trash: '<path d="M4.5 7h15M9.5 7V4.8h5V7M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5"/>',
    edit: '<path d="M4 20h4.2L19.4 8.8a2 2 0 0 0 0-2.8l-1.4-1.4a2 2 0 0 0-2.8 0L4 15.8z"/>',
    drag: '<path d="M4 8h16M4 12h16M4 16h16"/>',
    album: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.4"/>',
    artist: '<circle cx="12" cy="8.5" r="4"/><path d="M4 20.2c.9-4 4.1-6.1 8-6.1s7.1 2.1 8 6.1"/>',
    genre: '<path d="M9 18.5V5.5l11-2v13"/><circle cx="6.5" cy="18.5" r="2.5"/><circle cx="17.5" cy="16.5" r="2.5"/>',
    music: '<path d="M9 18.5V5.5l11-2v13"/><circle cx="6.5" cy="18.5" r="2.5"/><circle cx="17.5" cy="16.5" r="2.5"/>',
    playlist: '<path d="M3.5 6h12M3.5 11h12M3.5 16h7"/><circle cx="17" cy="17.2" r="2.6"/><path d="M19.6 17.2V7.5l2-.6"/>',
    playNext: `<path d="M4 6h10M4 11h10M4 16h6"/><path ${f} d="M15 13v7.2a.6.6 0 0 0 .9.5l5.6-3.6a.6.6 0 0 0 0-1L15.9 12.5a.6.6 0 0 0-.9.5z"/>`,
    playLast: '<path d="M4 6h16M4 11h16M4 16h9"/><path d="M18 14.5v6m-3-3h6"/>',
    quote: '<path d="M4 5.5h16v10.5H9.5L5 19.8V16H4z"/><path d="M8.5 9.5h7M8.5 12.5h4.5"/>',
    list: `<path d="M8.5 6.5H20M8.5 12H20M8.5 17.5H20"/><circle ${f} cx="4.5" cy="6.5" r="1.3"/><circle ${f} cx="4.5" cy="12" r="1.3"/><circle ${f} cx="4.5" cy="17.5" r="1.3"/>`,
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    refresh: '<path d="M20 12a8 8 0 1 1-2.4-5.7M20 4v4.5h-4.5"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/>',
    moon: '<path d="M20 14.6A8.2 8.2 0 0 1 9.4 4a8.2 8.2 0 1 0 10.6 10.6z"/>',
    timer: '<path d="M18.5 14.8A7.2 7.2 0 0 1 9.2 5.5a7.2 7.2 0 1 0 9.3 9.3z"/><path d="M15.5 3.5h3l-3 3.5h3"/>',
    auto: `<circle cx="12" cy="12" r="9"/><path ${f} d="M12 3a9 9 0 0 1 0 18z"/>`,
    logout: '<path d="M14.5 4H6.5a1.5 1.5 0 0 0-1.5 1.5v13A1.5 1.5 0 0 0 6.5 20h8M10.5 12H21m0 0-3.5-3.5M21 12l-3.5 3.5"/>',
    x: '<path d="m6 6 12 12M18 6 6 18"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 2"/>',
    alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.3v.2"/>',
    sort: '<path d="M7 4.5v15m0 0-3-3m3 3 3-3M17 19.5v-15m0 0-3 3m3-3 3 3"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.8v.2"/>',
  };
  return (n, cls = '') => `<svg viewBox="0 0 24 24" class="${cls}" aria-hidden="true">${p[n] || p.music}</svg>`;
})();

function toast(msg, icon = 'check', ms = 2200) {
  const t = $('#toast'); t.innerHTML = (icon ? I(icon) : '') + `<span>${esc(msg)}</span>`; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

async function api(path, { method = 'GET', body } = {}) {
  if (/^\/api\/(fav|played|song|lyrics)\/loc/.test(path)) return LOCAL.api(path, { method, body });   // canciones del dispositivo
  if (JFMODE) return JFB.api(path, { method, body });
  let r;
  try {
    r = await fetch(path, { method, credentials: 'same-origin', headers: body !== undefined ? { 'Content-Type': 'application/json' } : {}, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch { throw new Error('Sin conexión con el servidor'); }
  if (r.status === 401) { signIn(); throw new Error('La sesión ha caducado'); }
  let data = null;
  try { data = await r.json(); } catch { /* sin cuerpo */ }
  if (!r.ok) throw new Error(data?.error || `Error ${r.status}`);
  return data;
}
function signIn() {
  if (JFMODE) return JFB.showConnect('La sesión ha caducado. Vuelve a entrar.');
  if (NATIVE?.sessionExpired) { NATIVE.sessionExpired(); return; }
  location.href = '/oauth2/sign_in?rd=' + encodeURIComponent('/' + location.hash);
}

// La URL lleva la huella de la carátula en Jellyfin (it): si cambia la portada, cambia la URL y nunca se ve la
// vieja de la caché. IMGV: portada recién elegida al editar, mientras Jellyfin relee el archivo.
const IMGV = {};
const img = (id, s = 300) => { if (!id) return ''; if (IMGV[id]) return IMGV[id]; if (id.startsWith('loc')) return LOCAL.img(id, s); if (JFMODE) return JFB.img(id, s); const it = L.byId.get(id)?.it; return `/api/img/${id}?s=${s}${it ? '&t=' + it : ''}`; };
const thumb = (s, cls = 'thumb') => s && s.img ? `<img class="${cls}" src="${img(s.id, 120)}" alt="" loading="lazy" decoding="async">` : `<span class="${cls} ph">${I('music')}</span>`;

/* ================================================================ gestos */
// El eje se decide tras 8 px; si no es el que interesa, el dedo queda libre para el scroll nativo.
let _suppress = 0;
function suppressClick() { _suppress = Date.now(); }
window.addEventListener('click', e => { if (Date.now() - _suppress < 350) { e.stopPropagation(); e.preventDefault(); } }, true);

function gesture(el, o) {
  el.addEventListener('pointerdown', e => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const t = o.target ? o.target(e) : el; if (!t) return;
    const x0 = e.clientX, y0 = e.clientY, id = e.pointerId;
    let axis = null; const pts = [[x0, y0, e.timeStamp]];
    const mv = ev => {
      if (ev.pointerId !== id) return;
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      if (!axis) {
        if (Math.hypot(dx, dy) < 8) return;
        axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
        if (!o.axes.includes(axis) || (o.accept && !o.accept(axis, dx, dy, t))) { done(); axis = null; return; }
        try { t.setPointerCapture(id); } catch { /* */ }
        o.start?.(t, axis);
      }
      pts.push([ev.clientX, ev.clientY, ev.timeStamp]); if (pts.length > 5) pts.shift();
      o.move?.(t, dx, dy, axis);
    };
    const up = ev => {
      if (ev.pointerId !== id) return; done();
      if (!axis) return;
      suppressClick();
      const a = pts[0], b = pts[pts.length - 1], dt = Math.max(1, b[2] - a[2]);
      o.end?.(t, ev.clientX - x0, ev.clientY - y0, (b[0] - a[0]) / dt, (b[1] - a[1]) / dt, axis);
    };
    const cancel = ev => { if (ev.pointerId !== id) return; done(); if (axis) o.cancel?.(t); };
    function done() { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', cancel); }
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', cancel);
  });
}

/* ================================================================ datos */
const L = { songs: [], byId: new Map(), albums: [], albumById: new Map(), artists: [], artistById: new Map(), artistByName: new Map(), genres: [], genreById: new Map(), loaded: false };
let PLAYLISTS = null;
let ME = null;

async function loadLibrary(fresh = false) {
  let d = await api('/api/library' + (fresh ? '?fresh=1' : ''));
  if (!LOCALONLY && LOCAL.enabled()) d = LOCAL.merge(d);   // música del dispositivo junto a la de Jellyfin
  L.songs = d.songs; L.byId = new Map(d.songs.map(s => [s.id, s]));
  for (const s of L.songs) { s._q = norm(`${s.title} ${s.artist} ${s.album}`); s.art = s.img; s.img = true; }
  L.albums = d.albums; L.albumById = new Map(d.albums.map(a => [a.id, a]));
  for (const a of L.albums) a._q = norm(`${a.name} ${a.artist}`);
  L.artists = d.artists; L.artistById = new Map(d.artists.map(a => [a.id, a])); L.artistByName = new Map(d.artists.map(a => [a.name.toLowerCase(), a]));
  for (const a of L.artists) a._q = norm(a.name);
  L.genres = d.genres; L.genreById = new Map(d.genres.map(g => [g.id, g]));
  for (const x of [...L.albums, ...L.artists, ...L.genres]) x.cover = x.cover || x.songs[0];   // sin carátula: la genérica
  L.loaded = true;
}
async function loadPlaylists() { PLAYLISTS = await api('/api/playlists'); return PLAYLISTS; }
const songsOf = ids => ids.map(i => L.byId.get(i)).filter(Boolean);
window.__libSong = id => L.byId.get(id) || null;
const durOf = list => list.reduce((t, s) => t + (s.duration || 0), 0);

/* ================================================================ tema */
const mq = matchMedia('(prefers-color-scheme: dark)');
const isDark = () => { const m = document.documentElement.dataset.theme; return m === 'dark' || (m !== 'light' && mq.matches); };
const syncBars = () => { try { NATIVE?.setDarkTheme?.(isDark() || document.body.classList.contains('player-open')); } catch { /* */ } };
function applyTheme(mode, save = true) {
  document.documentElement.dataset.theme = mode;
  try { localStorage.setItem('vinilo:theme', mode); } catch { /* */ }
  if (save) api('/api/prefs', { method: 'POST', body: { theme: mode } }).catch(() => {});
  syncBars();
}
mq.addEventListener?.('change', syncBars);

/* ================================================================ motores de audio */
const audio = $('#audio');
const WebEngine = {
  _loaded: null,
  setQueue(q, idx, pos, play, keep) {
    const s = q[idx]; if (!s) { audio.removeAttribute('src'); audio.load(); this._loaded = null; return; }
    if (keep && this._loaded === s.id) { if (play) audio.play().catch(() => {}); return; }
    this._load(s, pos, play);
  },
  _load(s, pos, play) {
    this._loaded = s.id;
    audio.src = JFMODE ? JFB.stream(s.id) : `/api/stream/${s.id}`;
    if (pos > 0) audio.addEventListener('loadedmetadata', () => { audio.currentTime = pos; }, { once: true });
    if (play) audio.play().catch(() => {}); else audio.load();
  },
  play() { if (!audio.src && P.cur()) this._load(P.cur(), P.pos, true); else audio.play().catch(() => {}); },
  pause() { audio.pause(); },
  seek(t) { audio.currentTime = t; },
  skipTo(i) { this._load(P.queue[i], 0, true); },
  add() {}, move() {}, remove() {}, setRepeat() {},
};
const toNative = s => s.local
  ? { id: s.id, title: s.title, artist: s.artist, album: s.album, duration: s.duration, url: s.uri, art: LOCAL.nativeArt(s.id) }
  : JFMODE
  ? { id: s.id, title: s.title, artist: s.artist, album: s.album, duration: s.duration, url: JFB.stream(s.id), art: JFB.realImg(s.id, 600) }
  : { id: s.id, title: s.title, artist: s.artist, album: s.album, duration: s.duration, url: `${location.origin}/api/stream/${s.id}`, art: `${location.origin}/api/img/${s.id}?s=600${s.it ? '&t=' + s.it : ''}` };   // sin la vista previa local: la APK solo acepta URLs del servidor
const NativeEngine = {
  setQueue(q, idx, pos, play, keep) { NATIVE.setQueue(JSON.stringify(q.map(toNative)), idx, Math.round((pos || 0) * 1000), !!play, !!keep); },
  play() { NATIVE.play(); }, pause() { NATIVE.pause(); },
  seek(t) { NATIVE.seek(Math.round(t * 1000)); },
  skipTo(i) { NATIVE.skipTo(i); },
  add(items, at) { NATIVE.add(JSON.stringify(items.map(toNative)), at); },
  move(f, t) { NATIVE.move(f, t); },
  remove(i) { NATIVE.remove(i); },
  setRepeat(m) { NATIVE.setRepeat(m); },
};
const E = NATIVE ? NativeEngine : WebEngine;

/* ================================================================ reproductor: estado y acciones */
const P = { buffering: false, queue: [], idx: -1, playing: false, pos: 0, dur: 0, shuffle: false, repeat: 'off', orig: null, reported: '', cur() { return this.queue[this.idx] || null; } };

function playList(list, i = 0, { shuffle = false, open = false } = {}) {
  list = list.filter(Boolean); if (!list.length) return;
  P.orig = null; P.shuffle = false;
  P.queue = list.slice(); P.idx = clamp(i, 0, list.length - 1);
  if (shuffle) { P.idx = Math.floor(Math.random() * list.length); shuffleOn(); }
  P.pos = 0; E.setQueue(P.queue, P.idx, 0, true, false);
  P.playing = true; trackChanged(); saveState();
  if (open) openPlayer();
}
function shuffleArr(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function shuffleOn() {
  P.orig = P.queue.slice();
  const cur = P.queue[P.idx], rest = P.queue.filter((_, k) => k !== P.idx);
  P.queue = [cur, ...shuffleArr(rest)]; P.idx = 0; P.shuffle = true;
}
function toggleShuffle() {
  if (!P.cur()) return; haptic();
  if (P.shuffle) {
    const cur = P.cur(); P.queue = P.orig && P.orig.length ? P.orig.filter(s => P.queue.includes(s)).concat(P.queue.filter(s => !P.orig.includes(s))) : P.queue;
    P.idx = Math.max(0, P.queue.indexOf(cur)); P.orig = null; P.shuffle = false;
  } else shuffleOn();
  E.setQueue(P.queue, P.idx, P.pos, P.playing, true);
  renderPlayerState(); renderSlides(); renderQueue(); saveState();
}
function cycleRepeat() {
  haptic();
  P.repeat = { off: 'all', all: 'one', one: 'off' }[P.repeat];
  E.setRepeat(P.repeat); renderPlayerState(); renderSlides(); saveState();
}
function togglePlay() {
  if (!P.cur()) return; haptic();
  if (P.playing) { E.pause(); P.playing = false; }
  else if (NATIVE && nativeCount === 0) { E.setQueue(P.queue, P.idx, P.pos, true, false); P.playing = true; setBuffering(true); }   // cola perdida: se reenvía y suena
  else { E.play(); P.playing = true; }
  renderPlayerState();
}
function next(auto = false) {
  if (!P.queue.length) return;
  if (auto && P.repeat === 'one') { E.seek(0); E.play(); return; }
  let i = P.idx + 1;
  if (i >= P.queue.length) { if (P.repeat === 'all' || !auto) i = 0; else { P.playing = false; E.pause(); E.seek(0); renderPlayerState(); return; } }
  skipTo(i);
}
function prev() {
  if (!P.queue.length) return;
  if (P.pos > 3) { E.seek(0); P.pos = 0; renderProgress(); return; }
  skipTo(P.idx > 0 ? P.idx - 1 : (P.repeat === 'all' ? P.queue.length - 1 : 0));
}
function skipTo(i) {
  if (!P.queue[i]) return;
  setBuffering(true);
  P.idx = i; P.pos = 0; P.playing = true; E.skipTo(i); trackChanged(); saveState();
}
function seek(t) { P.pos = clamp(t, 0, P.dur || P.cur()?.duration || 0); E.seek(P.pos); renderProgress(); }
function playNext(songs) {
  songs = songs.filter(Boolean); if (!songs.length) return;
  if (!P.cur()) return playList(songs, 0);
  const at = P.idx + 1; P.queue.splice(at, 0, ...songs); if (P.orig) P.orig.push(...songs);
  E.add(songs, at); renderQueue(); renderSlides(); saveState();
  toast(songs.length === 1 ? 'A continuación' : `${songs.length} canciones a continuación`, 'playNext');
}
/* ---------------------------------------------------------------- selección múltiple de canciones
   «Seleccionar varias» (menú de una canción) convierte esa lista en seleccionable: tocar marca/desmarca y abajo
   aparece una barra con las acciones. También la usa «Añadir canciones» de una playlist (modo pick). */
let SEL = null;   // { list, opts, pick?, extra? }
const SELBAR = document.createElement('div');
SELBAR.className = 'selbar'; SELBAR.id = 'selbar'; SELBAR.hidden = true;
document.body.appendChild(SELBAR);
function selSongs() {
  if (!SEL) return [];
  const set = SEL.opts._sel, seen = new Set();
  return (SEL.list._songs || []).filter(s => set.has(s.id) && !seen.has(s.id) && seen.add(s.id));
}
function paintSel() {
  if (!SEL) return;
  const set = SEL.opts._sel;
  $$('.row', SEL.list).forEach(r => r.classList.toggle('sel', set.has(r.dataset.id)));
  const n = set.size, all = (SEL.list._songs || []).length;
  const allOn = n && n >= new Set((SEL.list._songs || []).map(s => s.id)).size;
  SELBAR.innerHTML = `<div class="sb-top"><button data-s="cancel">${SEL.pick ? 'Volver' : 'Cancelar'}</button><b>${n ? plural(n, 'seleccionada', 'seleccionadas') : 'Toca para elegir'}</b>${all ? `<button data-s="all">${allOn ? 'Ninguna' : 'Todas'}</button>` : '<span></span>'}</div>` +
    (SEL.pick
      ? `<div class="sb-acts one"><button class="solid" data-s="pick"${n ? '' : ' disabled'}>${I('plus')}<span>${n ? `Añadir ${plural(n, 'canción', 'canciones')}` : 'Añadir'}</span></button></div>`
      : `<div class="sb-acts"><button data-s="pl"${n ? '' : ' disabled'}>${I('playlist')}<span>Playlist</span></button><button data-s="next"${n ? '' : ' disabled'}>${I('playNext')}<span>A continuación</span></button><button data-s="queue"${n ? '' : ' disabled'}>${I('playLast')}<span>A la cola</span></button>${SEL.remove ? `<button data-s="rm"${n ? '' : ' disabled'}>${I('trash')}<span>Quitar</span></button>` : ''}</div>`);
}
function startSelect(list, firstId, { pick = null, remove = null } = {}) {
  if (!list) return;
  if (SEL) endSelect(true);
  const opts = list._opts || (list._opts = {});
  opts._sel = opts._sel || new Set();
  if (firstId) opts._sel.add(firstId);
  SEL = { list, opts, pick, remove: remove || opts.onRemoveMany || null };
  list.classList.add('selecting'); document.body.classList.add('selecting');
  SELBAR.hidden = false; paintSel(); haptic();
  if (!pick) pushOverlay('select', () => endSelect(true));   // «atrás» sale de la selección
}
function endSelect(fromPop = false) {
  if (!SEL) return;
  const { list, opts, pick } = SEL; SEL = null;
  if (!pick) delete opts._sel;
  list.classList.remove('selecting'); document.body.classList.remove('selecting');
  $$('.row.sel', list).forEach(r => r.classList.remove('sel'));
  SELBAR.hidden = true;
  if (!pick) {   // su entrada de «atrás»: se retira (si la cerró el propio «atrás», ya no está)
    if (!fromPop && overlays[overlays.length - 1]?.name === 'select') popOverlay('select');
    else { const k = overlays.findIndex(o => o.name === 'select'); if (k >= 0) overlays.splice(k, 1); }
  }
}
function toggleSel(id) {
  const set = SEL.opts._sel;
  if (set.has(id)) set.delete(id); else set.add(id);
  haptic(); paintSel();
}
SELBAR.addEventListener('click', async e => {
  const b = e.target.closest('[data-s]'); if (!b || !SEL || b.disabled) return;
  const a = b.dataset.s, songs = selSongs();
  haptic();
  if (a === 'cancel') return SEL.pick ? history.back() : endSelect();
  if (a === 'all') {
    const ids = (SEL.list._songs || []).map(s => s.id), set = SEL.opts._sel;
    if (set.size >= new Set(ids).size) set.clear(); else ids.forEach(id => set.add(id));
    return paintSel();
  }
  if (a === 'pick') return SEL.pick(songs);
  if (a === 'pl') { addToPlaylistSheet(songs); return; }
  if (a === 'next') { playNext(songs); endSelect(); return; }
  if (a === 'queue') { addToQueue(songs); endSelect(); return; }
  if (a === 'rm' && SEL.remove) { const fn = SEL.remove, ids = new Set(songs.map(s => s.id)); endSelect(); fn(ids); }
});

function addToQueue(songs) {
  songs = songs.filter(Boolean); if (!songs.length) return;
  if (!P.cur()) return playList(songs, 0);
  const at = P.queue.length; P.queue.push(...songs); if (P.orig) P.orig.push(...songs);
  E.add(songs, at); renderQueue(); renderSlides(); saveState();
  toast(songs.length === 1 ? 'Al final de la cola' : `${songs.length} canciones a la cola`, 'playLast');
}
function removeFromQueue(i) {
  if (i === P.idx && P.queue.length === 1) return;
  const [s] = P.queue.splice(i, 1); if (P.orig) P.orig = P.orig.filter(x => x !== s);
  const wasCur = i === P.idx;
  if (i < P.idx) P.idx--;
  else if (wasCur) P.idx = Math.min(P.idx, P.queue.length - 1);
  E.remove(i);
  if (wasCur && !NATIVE) WebEngine._load(P.cur(), 0, P.playing);
  if (wasCur) trackChanged(); else { renderQueue(); renderSlides(); }
  saveState();
}
function moveInQueue(from, to) {
  if (from === to) return;
  const [s] = P.queue.splice(from, 1); P.queue.splice(to, 0, s);
  if (P.idx === from) P.idx = to; else if (from < P.idx && to >= P.idx) P.idx--; else if (from > P.idx && to <= P.idx) P.idx++;
  E.move(from, to); renderQueue(); renderSlides(); saveState();
}

let _saveT = 0;
function saveState(now = true) {
  const t = Date.now(); if (!now && t - _saveT < 5000) return; _saveT = t;
  store.set('state', { ids: P.queue.map(s => s.id), idx: P.idx, pos: P.pos, shuffle: P.shuffle, repeat: P.repeat, orig: P.orig ? P.orig.map(s => s.id) : null });
}
async function restoreState() {
  if (NATIVE) {   // manda el servicio nativo: puede llevar horas sonando con la app cerrada
    // se espera (sin bloquear) al primer aviso del servicio en vez de preguntarle de forma síncrona
    let st = await Promise.race([nativeFirst, sleep(2500).then(() => null)]);
    if (!st) { try { st = JSON.parse(NATIVE.getState() || 'null'); } catch { /* */ } }
    if (st && st.ids && st.ids.length) {
      const saved = store.get('state', {});
      P.queue = songsOf(st.ids); P.idx = clamp(st.idx, 0, P.queue.length - 1);
      P.repeat = st.repeat || 'off'; P.shuffle = !!saved.shuffle && st.ids.join() === (saved.ids || []).join();
      P.orig = P.shuffle && saved.orig ? songsOf(saved.orig) : null;
      onNativeState(st); trackChanged(); return;
    }
  }
  const st = store.get('state', null); if (!st || !st.ids?.length) return;
  P.queue = songsOf(st.ids); if (!P.queue.length) return;
  P.idx = clamp(st.idx, 0, P.queue.length - 1); P.pos = st.pos || 0; P.shuffle = !!st.shuffle; P.repeat = st.repeat || 'off';
  P.orig = st.orig ? songsOf(st.orig) : null; P.playing = false;
  E.setRepeat(P.repeat); E.setQueue(P.queue, P.idx, P.pos, false, false);
  trackChanged();
}

['waiting', 'loadstart', 'stalled'].forEach(ev => audio.addEventListener(ev, () => { if (!audio.paused || ev === 'loadstart') setBuffering(true); }));
['playing', 'canplaythrough', 'pause', 'error', 'emptied'].forEach(ev => audio.addEventListener(ev, () => setBuffering(false)));
audio.addEventListener('timeupdate', () => { P.pos = audio.currentTime; P.dur = audio.duration || P.cur()?.duration || 0; onProgress(); });
audio.addEventListener('play', () => { P.playing = true; renderPlayerState(); });
audio.addEventListener('pause', () => { P.playing = false; renderPlayerState(); saveState(); });
audio.addEventListener('ended', () => next(true));
audio.addEventListener('error', () => { if (audio.src && P.cur()) { toast('No se pudo reproducir «' + P.cur().title + '»', 'alert'); setTimeout(() => P.playing && next(true), 1200); } });

let _nativeFirstResolve; const nativeFirst = new Promise(r => { _nativeFirstResolve = r; });
let nativeCount = -1, _resync = 0;
function onNativeState(st) {
  if (!st) return;
  if (_nativeFirstResolve) { const r = _nativeFirstResolve; _nativeFirstResolve = null; r(st); }
  if (Array.isArray(st.ids)) nativeCount = st.ids.length;
  // Android paró el servicio (app en segundo plano sin música) y perdió la cola: se la volvemos a dar
  if (nativeCount === 0 && P.queue.length && L.loaded && Date.now() - _resync > 3000) {
    _resync = Date.now();
    E.setRepeat(P.repeat); E.setQueue(P.queue, P.idx, P.pos, false, false);
    P.playing = false; setBuffering(false); renderPlayerState(); return;
  }
  SLEEP.at = st.sleepAt || 0; SLEEP.eot = !!st.sleepEot; renderSleep();
  setBuffering(!!st.buffering && !!st.playing);
  if (typeof st.idx === 'number' && st.idx !== P.idx && P.queue[st.idx]) { P.idx = st.idx; P.pos = (st.pos || 0) / 1000; trackChanged(); }
  P.playing = !!st.playing; P.pos = (st.pos || 0) / 1000; P.dur = (st.dur || 0) / 1000 || P.cur()?.duration || 0;
  if (st.repeat && st.repeat !== P.repeat) { P.repeat = st.repeat; renderSlides(); }
  renderPlayerState(); onProgress(true);
}
window.__openPlayer = instant => { if (P.cur()) openPlayer(null, !!instant); };
window.__viniloState = json => { try { onNativeState(typeof json === 'string' ? JSON.parse(json) : json); } catch { /* */ } };

function onProgress(fromNative) {
  renderProgress(); syncLyrics();
  const s = P.cur();
  if ((!NATIVE || s?.local) && s && P.dur > 30 && P.pos >= Math.min(P.dur * .5, 240)) {
    const key = P.idx + ':' + s.id;
    if (P.reported !== key) { P.reported = key; api(`/api/played/${s.id}`, { method: 'POST' }).then(() => { s.plays = (s.plays || 0) + 1; }).catch(() => {}); }
  }
  if (!fromNative) saveState(false);
}

/* ================================================================ UI del reproductor */
const PL = $('#player'), STAGE = $('#pl-stage'), CAR = $('#carousel');
function trackChanged() {
  const s = P.cur();
  document.body.classList.toggle('has-mini', !!s);
  $('#dock').classList.toggle('has-mini', !!s);
  $('#mini').hidden = !s;
  if (!s) return;
  $('#mini-title').textContent = s.title; $('#mini-artist').textContent = s.artist;
  $('#mini-art').src = s.img ? img(s.id, 120) : '';
  $('#pl-title').textContent = s.title; $('#pl-artist').textContent = s.artist;
  $('#pc-title').textContent = s.title; $('#pc-artist').textContent = s.artist;
  $('#pc-art').src = s.img ? img(s.id, 160) : '';
  renderFav(); renderSlides(); setBackdrop(s);
  P.dur = s.duration; renderProgress(); renderPlayerState(); renderQueue();
  markNowPlaying();
  if (LY.id !== s.id) loadLyrics();
  if (!NATIVE && 'mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: s.title, artist: s.artist, album: s.album, artwork: s.img ? [{ src: img(s.id, 512), sizes: '512x512', type: 'image/jpeg' }] : [] });
  }
  if (P.playing) document.title = `${s.title} · ${s.artist}`;
}
function renderFav() { const s = P.cur(); if (!s) return; const b = $('#pl-fav'); b.innerHTML = I(s.fav ? 'heartF' : 'heart'); b.classList.toggle('on', !!s.fav); }
function slideSong(k) {
  const n = P.queue.length; if (!n) return null;
  let i = P.idx + k;
  if (i < 0 || i >= n) { if (P.repeat !== 'all' || n < 2) return null; i = (i + n) % n; }
  return P.queue[i];
}
function renderSlides() {
  $$('.slide', CAR).forEach(sl => {
    const s = slideSong(+sl.dataset.k), im = sl.querySelector('img'), src = s && s.img ? img(s.id, 800) : '';
    if (im.getAttribute('src') !== src) im.setAttribute('src', src);
    sl.style.visibility = s ? '' : 'hidden';
  });
}
let _bgFlip = false;
function setBackdrop(s) {   // carátula a 12×12 px ampliada a toda la pantalla: parece desenfocada y no cuesta nada pintarla
  const a = $('#pl-bg-a'), b = $('#pl-bg-b'), on = _bgFlip ? a : b, off = _bgFlip ? b : a;
  if (!s.img) { a.classList.remove('on'); b.classList.remove('on'); return; }
  // se identifica por la imagen (no por la canción): si editas la portada, el fondo cambia con ella
  const src = img(s.id, 64);
  if (on.dataset.src === src && on.classList.contains('on')) return;
  const im = new Image(); im.decoding = 'async';
  im.onload = () => {
    if (P.cur()?.id !== s.id || img(s.id, 64) !== src) return;
    const x = off.getContext('2d'); x.filter = 'saturate(1.6) brightness(.85)'; x.drawImage(im, 0, 0, off.width, off.height);
    off.dataset.src = src; _bgFlip = !_bgFlip; off.classList.add('on'); on.classList.remove('on');
  };
  im.src = src;
}
/* temporizador de apagado: en la APK lo lleva el servicio nativo (sigue con la pantalla apagada);
   en el navegador, un temporizador de la página. Al llegar, el volumen baja poco a poco y se pausa. */
const SLEEP = { at: 0, eot: false, t: 0 };
const NATIVE_SLEEP = !!(NATIVE && NATIVE.setSleepTimer);
function setSleep(min, eot = false) {
  haptic();
  if (NATIVE_SLEEP) { NATIVE.setSleepTimer(Math.round(min * 60000), eot); SLEEP.at = min ? Date.now() + min * 60000 : 0; SLEEP.eot = eot; renderSleep(); }
  else {
    clearTimeout(SLEEP.t); SLEEP.at = min ? Date.now() + min * 60000 : 0; SLEEP.eot = eot;
    if (min) SLEEP.t = setTimeout(fadeOutPause, min * 60000);
    renderSleep();
  }
  toast(eot ? 'Se parará al acabar la canción' : min ? `Se parará en ${fmtMin(min)}` : 'Temporizador desactivado', 'moon');
}
function fadeOutPause() {   // solo navegador: 8 s de fundido y pausa
  let k = 16; const v0 = audio.volume;
  const step = () => { k--; audio.volume = v0 * k / 16; if (k > 0) setTimeout(step, 500); else { if (P.playing) togglePlay(); audio.volume = v0; SLEEP.at = 0; renderSleep(); } };
  step();
}
function renderSleep() {
  const b = $('#pl-sleep'); if (!b) return;
  const on = SLEEP.eot || SLEEP.at > Date.now();
  b.classList.toggle('on', on);
  const m = on && !SLEEP.eot ? Math.max(1, Math.ceil((SLEEP.at - Date.now()) / 60000)) : 0;
  b.querySelector('i').textContent = SLEEP.eot ? '♪' : !on ? '' : m >= 100 ? Math.round(m / 60) + 'h' : m;
}
setInterval(() => { if (SLEEP.at) renderSleep(); }, 15000);
const fmtMin = m => m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`;
SLEEP.last = +(localStorage.getItem('sleepLast') || 30);
function sleepSheet() {
  const left = SLEEP.at > Date.now() ? Math.ceil((SLEEP.at - Date.now()) / 60000) : 0;
  const start = left || SLEEP.last || 30;
  openSheet(`<div class="sgroup"><div class="s-title">Temporizador de apagado${SLEEP.eot ? ' · al acabar la canción' : left ? ` · quedan ${fmtMin(left)}` : ''}</div>` +
    `<div class="wheels" aria-label="Duración"><div class="wheel-band"></div>` +
    `<div class="wheel" data-w="h" data-n="24" aria-label="Horas"></div><b class="wheel-sep">:</b>` +
    `<div class="wheel" data-w="m" data-n="60" aria-label="Minutos"></div></div>` +
    item('go', 'moon', 'Iniciar', '<span class="meta" id="sl-sum"></span>') +
    item('eot', 'music', 'Al acabar la canción') +
    (SLEEP.eot || left ? item('off', 'x', 'Desactivar') : '') + '</div>' + cancelGroup,
  a => {
    if (a === 'go') { const m = sleepPicked(); if (!m) return toast('Elige al menos 1 minuto', 'moon'); closeSheet(); SLEEP.last = m; localStorage.setItem('sleepLast', m); setSleep(m); }
    else if (a === 'eot') { closeSheet(); setSleep(0, true); }
    else if (a === 'off') { closeSheet(); setSleep(0); }
  });
  const sum = () => { const m = sleepPicked(); $('#sl-sum').textContent = m ? fmtMin(m) : ''; };
  SH.querySelectorAll('.wheel').forEach(w => wheelInit(w, w.dataset.w === 'h' ? Math.floor(start / 60) % 24 : start % 60, sum));
  sum();
}
const wheelVal = w => { const n = +w.dataset.n, k = Math.round(w.scrollTop / WH); return ((k % n) + n) % n; };   // de la posición real, no del último pintado
const sleepPicked = () => { const v = id => { const w = SH.querySelector(`.wheel[data-w="${id}"]`); return w ? wheelVal(w) : 0; }; return v('h') * 60 + v('m'); };
/* rueda tipo iOS: scroll nativo con imán (inercia del sistema) + cilindro 3D pintado en cada frame.
   Los valores se repiten REP veces para que gire sin fin; al pararse se recoloca en la copia central. */
const WH = 36, REP = 9, STEP = 20, RAD = WH / (2 * Math.sin(STEP * Math.PI / 360));   // fila, copias, grados por fila, radio
function wheelInit(w, val, onChange) {
  const n = +w.dataset.n, pad = '<div class="w-pad"></div>'.repeat(2);
  let cells = '';
  for (let r = 0; r < REP; r++) for (let i = 0; i < n; i++) cells += `<div class="w-it"><span>${String(i).padStart(2, '0')}</span></div>`;
  w.innerHTML = pad + cells + pad;
  const its = [...w.querySelectorAll('.w-it')], faces = its.map(it => it.firstChild);   // se gira el span: la celda sin transformar mantiene exacto el imán
  const mid = Math.floor(REP / 2) * n;
  w.scrollTop = (mid + val) * WH; w._val = val;
  let raf = 0, idle = 0;
  const paint = () => {
    raf = 0;
    const c = w.scrollTop / WH, k = Math.round(c);
    for (let j = Math.max(0, k - 4); j <= Math.min(its.length - 1, k + 4); j++) {
      const d = j - c, ang = Math.max(-88, Math.min(88, d * STEP));   // grados sobre el cilindro
      const f = faces[j];
      f.style.transform = `perspective(600px) translateY(${(RAD * Math.sin(ang * Math.PI / 180) - d * WH).toFixed(1)}px) rotateX(${-ang}deg)`;
      f.style.opacity = Math.max(0, Math.cos(ang * Math.PI / 180)) ** 1.3;
      its[j].classList.toggle('sel', Math.abs(d) < .5);
    }
    const v = wheelVal(w);
    if (v !== w._val) { w._val = v; haptic('tick'); onChange?.(); }
  };
  const recentre = () => {   // sin animación: misma cifra en la copia central
    const k = Math.round(w.scrollTop / WH), want = mid + (((k % n) + n) % n);
    if (k !== want) { w.scrollTop = want * WH; }
    paint();
  };
  w.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(paint); clearTimeout(idle); idle = setTimeout(recentre, 160); }, { passive: true });
  w.addEventListener('click', e => {   // tocar una cifra la lleva al centro
    const it = e.target.closest('.w-it'); if (!it) return;
    w.scrollTo({ top: its.indexOf(it) * WH, behavior: 'smooth' });
  });
  w.addEventListener('wheel', e => {   // ratón: un paso por muesca
    e.preventDefault();
    w.scrollTo({ top: (Math.round(w.scrollTop / WH) + Math.sign(e.deltaY)) * WH, behavior: 'smooth' });
  }, { passive: false });
  w.tabIndex = 0;
  w.addEventListener('keydown', e => {
    const s = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0; if (!s) return;
    e.preventDefault(); w.scrollTo({ top: (Math.round(w.scrollTop / WH) + s) * WH, behavior: 'smooth' });
  });
  paint();
}
function setBuffering(on) {
  if (P.buffering === on) return; P.buffering = on;
  $('#pl-play').classList.toggle('loading', on); $('#mini-play').classList.toggle('loading', on);
  PL.classList.toggle('buffering', on);
}
function renderPlayerState() {
  const pp = I(P.playing ? 'pause' : 'play');
  $('#mini-play').innerHTML = pp; $('#pl-play').innerHTML = pp;
  $('#mini-play').setAttribute('aria-label', P.playing ? 'Pausar' : 'Reproducir'); $('#pl-play').setAttribute('aria-label', P.playing ? 'Pausar' : 'Reproducir');
  PL.classList.toggle('paused', !P.playing);
  $('#pl-shuffle').classList.toggle('on', P.shuffle);
  const rp = $('#pl-repeat'); rp.classList.toggle('on', P.repeat !== 'off'); rp.classList.toggle('one', P.repeat === 'one');
  $$('.eq').forEach(e => e.classList.toggle('paused', !P.playing));
  if (!NATIVE && 'mediaSession' in navigator) navigator.mediaSession.playbackState = P.cur() ? (P.playing ? 'playing' : 'paused') : 'none';
}
let scrubbing = false;
function renderProgress() {
  const dur = P.dur || P.cur()?.duration || 0, pct = dur ? clamp(P.pos / dur, 0, 1) : 0;
  $('#mini-bar').style.transform = `scaleX(${pct.toFixed(4)})`;
  if (scrubbing) return;
  $('#scrub-fill').style.transform = `scaleX(${pct.toFixed(4)})`;
  $('#t-cur').textContent = fmtT(P.pos); $('#t-rem').textContent = '-' + fmtT(Math.max(0, dur - P.pos));
}
function markNowPlaying(root = STACK_EL) {
  const id = P.cur()?.id;
  $$('.row.now', root).forEach(r => { if (r.dataset.id === id) return; r.classList.remove('now'); r.querySelector('.eq')?.remove(); });
  if (!id) return;
  $$(`.row[data-id="${id}"]:not(.now)`, root).forEach(r => { r.classList.add('now'); r.querySelector('.r-title')?.insertAdjacentHTML('afterbegin', `<span class="eq${P.playing ? '' : ' paused'}"><i></i><i></i><i></i></span>`); });
}

/* capas superpuestas (reproductor, hojas) con «atrás» del sistema */
const overlays = [];
let afterPop = null;
let skipPop = 0;   // «atrás» que ya hemos atendido nosotros (cerrar una capa al momento)
// si hay un «atrás» nuestro aún en camino, la entrada nueva se añade cuando llegue (si no, se la comería)
let pendingPush = 0;
function pushOverlay(name, close) { overlays.push({ name, close }); if (skipPop) pendingPush++; else history.pushState({ overlay: name }, ''); }
window.addEventListener('popstate', () => {
  if (skipPop) { if (!--skipPop) for (; pendingPush; pendingPush--) history.pushState({ overlay: 'x' }, ''); return; }
  if (afterPop) {   // cerrar varias capas de golpe y navegar después
    const fn = afterPop; afterPop = null;
    while (overlays.length) overlays.pop().close(true);
    fn(); return;
  }
  const o = overlays.pop(); if (o) o.close(true);
});
// cierra la capa YA (sin esperar a que el WebView procese el «atrás», que en Android tarda) y luego retira su entrada del historial
function popOverlay(name) {
  if (!overlays.length || overlays[overlays.length - 1].name !== name) return;
  overlays.pop().close(true);
  skipPop++; history.back();
}
function closeOverlaysThen(fn) {
  if (!overlays.length) return fn();
  afterPop = fn; history.go(-overlays.length);
}

function openPlayer(mode, instant = false) {
  if (!P.cur()) return;
  if (PL.classList.contains('open')) { if (mode) setMode(mode); return; }
  if (instant) {   // desde un widget: ya abierto, sin animación
    document.body.classList.add('instant');
    requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove('instant')));
    syncBars();
  } else haptic();
  clearTimeout(openPlayer._t); openPlayer._t = setTimeout(syncBars, 640);   // iconos del sistema al terminar la animación
  NATIVE?.setAdsVisible?.(false);   // nunca hay anuncio en la pantalla de reproducción
  PL.inert = false; PL.classList.add('open'); document.body.classList.add('player-open');
  pushOverlay('player', closePlayerNow);
  STAGE.dataset.mode = ''; setMode(mode || 'now');
}
function closePlayerNow() {
  PL.classList.remove('open', 'dragging'); PL.style.transform = '';
  clearTimeout(openPlayer._t); openPlayer._t = setTimeout(syncBars, 640);
  NATIVE?.setAdsVisible?.(true);
  document.body.classList.remove('player-open'); $('#app').style.cssText = ''; $('.app-dim').style.cssText = '';
  PL.inert = true;
}
function closePlayer() { popOverlay('player'); }
function setMode(m) {
  if (STAGE.dataset.mode === m && m !== 'now') m = 'now';
  // la carátula grande se encoge y viaja hasta la pequeña de la cabecera (solo transform: va en la GPU)
  // se mide al salir de «Ahora» (carátula en reposo): centro y tamaño REALES en pantalla (la carátula está
  // centrada con translate(-50%,-50%) y en pausa se ve al 80 %), para que aterrice justo sobre la miniatura
  const im = CAR.querySelector('.slide[data-k="0"] img'), pc = $('#pc-art');
  if (STAGE.dataset.mode === 'now' && m !== 'now' && im && pc && im.offsetWidth) {
    const st = STAGE.getBoundingClientRect(), r = im.getBoundingClientRect(), pr = pc.getBoundingClientRect();
    const cx = r.left + r.width / 2 - st.left, cy = r.top + r.height / 2 - st.top, k = pr.width / r.width;
    CAR.style.transformOrigin = `${cx}px ${cy}px`;
    CAR.style.setProperty('--fly', `translate3d(${pr.left + pr.width / 2 - st.left - cx}px, ${pr.top + pr.height / 2 - st.top - cy}px, 0) scale(${k})`);
    // las esquinas también: al encogerse, el redondeo de 12 px se quedaría en ~2 px; se ajusta para aterrizar con
    // el mismo que la miniatura (8 px) y que el relevo entre las dos no se note
    const pk = parseFloat(getComputedStyle(pc).borderRadius) || 8, ik = r.width / im.offsetWidth;   // ik: 0,8 en pausa
    CAR.style.setProperty('--flyr', `${pk / k / ik}px`);
  }
  STAGE.dataset.mode = m;
  $('#pl-lyrics').classList.toggle('on', m === 'lyrics');
  $('#pl-queue').classList.toggle('on', m === 'queue');
  if (m === 'queue') { renderQueue(); requestAnimationFrame(() => { const n = $('#queue .row.now'); if (n) $('#queue').scrollTop = n.parentElement.offsetTop - 50; }); }
  if (m === 'lyrics') { renderLyrics(); syncLyrics(true); }
}

/* gesto: deslizar hacia abajo cierra el reproductor (la app de detrás vuelve a su sitio) */
gesture(PL, {
  axes: ['y'],
  target: e => (e.target.closest('.scrub, .pl-panel') || !PL.classList.contains('open') || DESKTOP()) ? null : PL,
  accept: (axis, dx, dy) => dy > 0,
  start: () => { PL.classList.add('dragging'); $('#app').style.transition = 'none'; $('.app-dim').style.transition = 'none'; },
  move: (t, dx, dy) => {
    const y = Math.max(0, dy), p = clamp(y / innerHeight, 0, 1);
    PL.style.transform = `translate3d(0,${y}px,0)`;
    const a = $('#app').style;
    a.transform = `translate3d(0,calc((var(--sat) + 10px) * ${1 - p}),0) scale(${.92 + .08 * p})`;
    a.borderRadius = `${14 * (1 - p)}px`;
    $('.app-dim').style.opacity = (.35 * (1 - p)).toFixed(3);
  },
  end: (t, dx, dy, vx, vy) => {
    PL.classList.remove('dragging'); $('#app').style.transition = ''; $('.app-dim').style.transition = '';
    if (dy > innerHeight * .2 || vy > .5) { $('#app').style.transform = ''; $('#app').style.borderRadius = ''; $('.app-dim').style.opacity = ''; haptic(); closePlayer(); }
    else { PL.style.transform = ''; $('#app').style.cssText = ''; $('.app-dim').style.cssText = ''; }
  },
  cancel: () => { PL.classList.remove('dragging'); PL.style.transform = ''; $('#app').style.cssText = ''; $('.app-dim').style.cssText = ''; },
});

/* gesto: la carátula a izquierda/derecha cambia de canción con un deslizamiento suave */
gesture(CAR, {
  axes: ['x'],
  target: () => STAGE.dataset.mode === 'now' ? CAR : null,
  start: () => CAR.classList.remove('anim'),
  move: (t, dx) => {
    const blocked = (dx < 0 && !slideSong(1)) || (dx > 0 && !slideSong(-1));
    CAR.style.setProperty('--dx', (blocked ? dx * .25 : dx) + 'px');
  },
  end: (t, dx, dy, vx) => {
    const w = CAR.querySelector('.slide[data-k="0"]').offsetWidth + 32;
    const dir = (dx < -w * .22 || vx < -.45) ? 1 : (dx > w * .22 || vx > .45) ? -1 : 0;
    CAR.classList.add('anim');
    if (!dir || !slideSong(dir)) { CAR.style.setProperty('--dx', '0px'); return; }
    haptic();
    CAR.style.setProperty('--dx', (-dir * w) + 'px');
    setTimeout(() => {
      CAR.classList.remove('anim');
      skipTo(dir === 1 ? (P.idx + 1) % P.queue.length : (P.idx > 0 ? P.idx - 1 : P.queue.length - 1));
      CAR.style.setProperty('--dx', '0px');
    }, 380);
  },
  cancel: () => { CAR.classList.add('anim'); CAR.style.setProperty('--dx', '0px'); },
});
CAR.addEventListener('click', togglePlay);   // tocar la carátula pausa/reanuda

/* barra de progreso: se ensancha al arrastrar (como en iOS) */
(function scrubber() {
  const el = $('#scrub'), tr = el.querySelector('.scrub-track');
  const at = x => { const r = tr.getBoundingClientRect(); return clamp((x - r.left) / r.width, 0, 1); };
  const show = p => { const dur = P.dur || P.cur()?.duration || 0; $('#scrub-fill').style.transform = `scaleX(${p})`; $('#t-cur').textContent = fmtT(p * dur); $('#t-rem').textContent = '-' + fmtT((1 - p) * dur); };
  let id = null, start = 0, p0 = 0;
  el.addEventListener('pointerdown', e => {
    id = e.pointerId; el.setPointerCapture(id); scrubbing = true; el.classList.add('active');
    const dur = P.dur || P.cur()?.duration || 1; start = e.clientX; p0 = clamp(P.pos / dur, 0, 1);
  });
  el.addEventListener('pointermove', e => { if (e.pointerId !== id) return; const w = tr.getBoundingClientRect().width; show(clamp(p0 + (e.clientX - start) / w, 0, 1)); });
  const end = e => {
    if (e.pointerId !== id) return; id = null; el.classList.remove('active');
    const w = tr.getBoundingClientRect().width, moved = Math.abs(e.clientX - start) > 4;
    const p = moved ? clamp(p0 + (e.clientX - start) / w, 0, 1) : at(e.clientX);
    scrubbing = false; seek(p * (P.dur || P.cur()?.duration || 0));
  };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  el.addEventListener('keydown', e => { if (e.key === 'ArrowRight') seek(P.pos + 5); if (e.key === 'ArrowLeft') seek(P.pos - 5); });
})();

/* minirreproductor: tocar o deslizar hacia arriba abre; a los lados cambia de canción */
const MINI = $('#mini');
gesture(MINI, {
  axes: ['x', 'y'],
  target: e => e.target.closest('.mini-btn') ? null : MINI,
  move: (t, dx, dy, axis) => {
    const txt = $('.mini-text .mt-in', MINI);
    if (axis === 'x') { txt.style.transition = 'none'; txt.style.transform = `translateX(${dx}px)`; txt.style.opacity = 1 - Math.min(Math.abs(dx) / 160, .7); }
    else MINI.style.transform = `translateY(${Math.min(0, dy) * .4}px)`;
  },
  end: (t, dx, dy, vx, vy, axis) => {
    const txt = $('.mini-text .mt-in', MINI); txt.style.transition = ''; txt.style.transform = ''; txt.style.opacity = ''; MINI.style.transform = '';
    if (axis === 'y' && (dy < -30 || vy < -.35)) return openPlayer();
    if (axis === 'x' && Math.abs(dx) > 60) { haptic(); if (dx < 0) next(); else prev(); }
  },
  cancel: () => { const txt = $('.mini-text .mt-in', MINI); txt.style.transform = ''; txt.style.opacity = ''; MINI.style.transform = ''; },
});
MINI.addEventListener('click', e => { if (!e.target.closest('.mini-btn')) openPlayer(); });

/* ================================================================ letras */
const LY = { id: null, data: null, active: -1, userScroll: 0, cache: new Map() };
async function loadLyrics() {
  const s = P.cur(); if (!s) return;
  LY.id = s.id; LY.data = null; LY.active = -1; renderLyrics();
  try {
    const d = LY.cache.get(s.id) || await api(`/api/lyrics/${s.id}`);
    LY.cache.set(s.id, d);
    if (LY.id !== s.id) return;
    LY.data = d; renderLyrics(); syncLyrics(true);
  } catch { if (LY.id === s.id) { LY.data = { lines: [], error: true }; renderLyrics(); } }
}
function renderLyrics() {
  const box = $('#lyrics'), d = LY.data;
  box.classList.remove('plain');
  if (!d) { box.innerHTML = '<div class="spinner"></div>'; return; }
  if (!d.lines.length) { box.innerHTML = `<div class="empty">${I('quote')}<b>${d.instrumental ? 'Instrumental' : 'Sin letra'}</b>${d.error ? 'No se pudo cargar la letra' : d.instrumental ? '' : 'No hay letra para esta canción'}</div>`; return; }
  box.classList.toggle('plain', !d.synced);
  box.innerHTML = d.lines.map((l, i) => `<p data-i="${i}">${l.text ? esc(l.text) : '♪'}</p>`).join('') + (d.source ? `<div class="src">Letra: ${esc(d.source)}</div>` : '');
  LY.active = -1;
}
function syncLyrics(force) {
  const d = LY.data; if (!d || !d.synced || !d.lines.length || STAGE.dataset.mode !== 'lyrics') return;
  const t = P.pos + .3; let lo = 0, hi = d.lines.length - 1, a = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (d.lines[m].t <= t) { a = m; lo = m + 1; } else hi = m - 1; }
  if (a === LY.active && !force) return;
  LY.active = a;
  const ps = $$('#lyrics p');
  ps.forEach((p, i) => { p.classList.toggle('on', i === a); p.classList.toggle('past', i < a); });
  if (a >= 0 && Date.now() - LY.userScroll > 3000) {
    const box = $('#lyrics'), p = ps[a];
    box.scrollTo({ top: p.offsetTop - box.clientHeight * .3, behavior: force || REDUCED ? 'auto' : 'smooth' });
  }
}
['wheel', 'touchmove'].forEach(ev => $('#lyrics').addEventListener(ev, () => { LY.userScroll = Date.now(); }, { passive: true }));
$('#lyrics').addEventListener('click', e => {
  const p = e.target.closest('p[data-i]'), d = LY.data;
  if (!p || !d?.synced) return;
  const l = d.lines[+p.dataset.i]; if (l?.t != null) { haptic(); LY.userScroll = 0; seek(l.t); if (!P.playing) togglePlay(); }
});

/* ================================================================ cola */
let qStart = 0;   // la cola se pinta desde un poco antes de la canción actual, y el resto según se desplaza
const queueRow = (s, i) => `
    <div class="row-wrap" data-i="${i}"><div class="row-act r">${I('trash')}Quitar</div>
    <div class="row${i === P.idx ? ' now' : ''}${i < P.idx ? ' past' : ''}" data-i="${i}" data-id="${s.id}">
      ${thumb(s)}
      <div class="r-text"><div class="r-title">${i === P.idx ? `<span class="eq${P.playing ? '' : ' paused'}"><i></i><i></i><i></i></span>` : ''}${esc(s.title)}</div><div class="r-sub">${esc(s.artist)}</div></div>
      <span class="handle" aria-label="Arrastrar para mover">${I('drag')}</span>
    </div></div>`;
function renderQueue() {
  const box = $('#queue'); if (STAGE.dataset.mode !== 'queue') return;
  box.querySelector('.sentinel')?.remove();
  if (!P.queue.length) { box.innerHTML = `<div class="empty">${I('list')}<b>Cola vacía</b></div>`; return; }
  const rest = P.queue.length - P.idx - 1; qStart = Math.max(0, P.idx - 3);
  box.innerHTML = `<h4>A continuación <small>${rest ? plural(rest, 'canción', 'canciones') : 'Última canción'}</small></h4><div class="list">` +
    P.queue.slice(qStart, qStart + 40).map((s, k) => queueRow(s, qStart + k)).join('') + '</div>';
  const list = box.querySelector('.list');
  lazyFill(list, P.queue.length, qStart + 40, (i, n) => P.queue.slice(i, n).map((s, k) => queueRow(s, i + k)).join(''), box);
}
$('#queue').addEventListener('click', e => {
  const row = e.target.closest('.row'); if (!row || e.target.closest('.handle')) return;
  const i = +row.dataset.i; if (i !== P.idx) { haptic(); skipTo(i); }
});
/* deslizar una canción de la cola hacia la izquierda la quita */
gesture($('#queue'), {
  axes: ['x'],
  target: e => { const r = e.target.closest('.row'); return r && !e.target.closest('.handle') && +r.dataset.i !== P.idx ? r : null; },
  accept: (axis, dx) => dx < 0,
  move: (row, dx) => swipeMove(row, Math.min(0, dx)),
  end: (row, dx, dy, vx) => {
    const go = dx < -row.offsetWidth * .35 || vx < -.8;
    if (go) { haptic(); row.classList.add('snap'); row.style.transform = 'translateX(-110%)'; setTimeout(() => removeFromQueue(+row.dataset.i), 260); }
    else swipeReset(row);
  },
  cancel: row => swipeReset(row),
});
sortable($('#queue'), $('#queue'), (f, t) => moveInQueue(f + qStart, t + qStart));

/* arrastrar para reordenar (cola y playlists): por el asa ≡ */
// Reordenar una lista arrastrando. Con el asa ≡ empieza al momento; con { hold: true }, también manteniendo
// pulsada la fila (~0,35 s sin mover el dedo). Mientras se arrastra no hay scroll (touchmove cancelado).
function sortable(container, scroller, onDrop, { hold = false } = {}) {
  let dragging = false;
  container.addEventListener('touchmove', e => { if (dragging) e.preventDefault(); }, { passive: false });
  const start = (wrap, pointerId, y0, cap) => {
    const rows = $$('.row-wrap', container); const from = rows.indexOf(wrap); if (from < 0) return;
    dragging = true; haptic('long');
    const H = wrap.getBoundingClientRect().height, sc = () => scroller === window ? scrollY : scroller.scrollTop, s0 = sc();
    let to = from, lastY = y0, raf = 0;
    wrap.classList.add('dragging'); try { cap.setPointerCapture(pointerId); } catch { /* */ }
    rows.forEach(r => { r.style.contentVisibility = 'visible'; if (r !== wrap) r.style.transition = 'transform .25s var(--spring)'; });
    const layout = () => {
      const dy = lastY - y0 + (sc() - s0);
      wrap.style.transform = `translateY(${dy}px) scale(1.02)`;
      const nt = clamp(from + Math.round(dy / H), 0, rows.length - 1);
      if (nt !== to) { to = nt; haptic(); }
      rows.forEach((r, k) => { if (r === wrap) return; const sh = from < to && k > from && k <= to ? -H : from > to && k < from && k >= to ? H : 0; r.style.transform = sh ? `translateY(${sh}px)` : ''; });
    };
    const auto = () => {
      const vb = scroller === window ? { top: 0, bottom: innerHeight } : scroller.getBoundingClientRect();
      const v = lastY < vb.top + 90 ? -9 : lastY > vb.bottom - 160 ? 9 : 0;
      if (v) { scroller.scrollBy(0, v); layout(); }
      raf = requestAnimationFrame(auto);
    };
    raf = requestAnimationFrame(auto);
    layout();
    const move = ev => { lastY = ev.clientY; layout(); };
    const up = () => {
      cancelAnimationFrame(raf); cap.removeEventListener('pointermove', move);
      rows.forEach(r => { r.style.transform = ''; r.style.transition = ''; r.style.contentVisibility = ''; });
      wrap.classList.remove('dragging');
      setTimeout(() => { dragging = false; }, 0);
      if (to !== from) onDrop(from, to);
    };
    cap.addEventListener('pointermove', move);
    cap.addEventListener('pointerup', up, { once: true }); cap.addEventListener('pointercancel', up, { once: true });
  };
  container.addEventListener('pointerdown', e => {
    const h = e.target.closest('.handle');
    if (h && container.contains(h)) { e.preventDefault(); return start(h.closest('.row-wrap'), e.pointerId, e.clientY, h); }
    if (!hold || e.target.closest('.more, button')) return;
    const wrap = e.target.closest('.row-wrap'); if (!wrap || !container.contains(wrap)) return;
    const x0 = e.clientX, y0 = e.clientY, row = wrap.querySelector('.row');
    let timer = 0;
    const cancel = () => { clearTimeout(timer); row?.removeEventListener('pointermove', mv); row?.removeEventListener('pointerup', cancel); row?.removeEventListener('pointercancel', cancel); };
    const mv = ev => { if (Math.abs(ev.clientX - x0) > 8 || Math.abs(ev.clientY - y0) > 8) cancel(); };
    row.addEventListener('pointermove', mv); row.addEventListener('pointerup', cancel); row.addEventListener('pointercancel', cancel);
    timer = setTimeout(() => { cancel(); container._held = Date.now(); start(wrap, e.pointerId, y0, row); }, 350);
  });
}

/* ================================================================ hojas de acciones y alertas */
const SW = $('#sheet-wrap'), SH = $('#sheet');
function openSheet(html, onClick, { alert = false } = {}) {
  SW.classList.remove('closing'); SW.classList.toggle('alert', alert);
  SH.innerHTML = html; SW.hidden = false; SH.style.transform = '';
  SH._onClick = onClick;
  if (!overlays.some(o => o.name === 'sheet')) pushOverlay('sheet', closeSheetNow);
  setTimeout(() => SH.querySelector('input')?.focus(), 80);
}
function closeSheetNow() {
  SW.classList.add('closing');
  const cb = SH._closed; SH._closed = null;
  setTimeout(() => { if (SW.classList.contains('closing')) { SW.hidden = true; SH.innerHTML = ''; SW.classList.remove('closing'); } }, 300);
  cb?.();
}
function closeSheet() { popOverlay('sheet'); }
$('#scrim').addEventListener('click', closeSheet);
SH.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (!b) return; haptic(); if (b.dataset.a === 'cancel') return closeSheet(); SH._onClick?.(b.dataset.a, b, e); });
SH.addEventListener('submit', e => { e.preventDefault(); SH._onClick?.('submit', e.target, e); });
gesture(SH, {   // deslizar la hoja hacia abajo la cierra
  axes: ['y'],
  target: e => SW.classList.contains('alert') || SH.scrollTop > 0 || e.target.closest?.('.wheels') ? null : SH,   // la rueda gira, no cierra
  accept: (a, dx, dy) => dy > 0,
  start: () => SH.classList.add('dragging'),
  move: (t, dx, dy) => { SH.style.transform = `translateY(${Math.max(0, dy)}px)`; },
  end: (t, dx, dy, vx, vy) => { SH.classList.remove('dragging'); if (dy > 90 || vy > .5) { closeSheet(); } else { SH.style.transition = 'transform .35s var(--spring)'; SH.style.transform = ''; setTimeout(() => { SH.style.transition = ''; }, 360); } },
  cancel: () => { SH.classList.remove('dragging'); SH.style.transform = ''; },
});
const item = (a, icon, label, extra = '') => `<button class="item${a.startsWith('del') ? ' danger' : ''}" data-a="${a}">${I(icon)}<span class="grow">${label}</span>${extra}</button>`;
const cancelGroup = '<div class="sgroup"><button class="item cancel" data-a="cancel">Cancelar</button></div>';

function promptDialog(title, msg, value = '', okText = 'Guardar') {
  return new Promise(res => {
    openSheet(`<form class="sgroup"><div class="alert-box"><h3>${esc(title)}</h3>${msg ? `<p>${esc(msg)}</p>` : ''}<input name="v" value="${esc(value)}" maxlength="120" autocomplete="off" enterkeyhint="done"></div>
      <div class="alert-btns"><button type="button" data-a="cancel">Cancelar</button><button>${esc(okText)}</button></div></form>`,
    (a, el) => {
      if (a !== 'submit') return;
      const v = el.querySelector('input').value.trim(); if (!v) return;
      SH._closed = null; closeSheet(); res(v);
    }, { alert: true });
    SH._closed = () => res(null);
  });
}
function confirmDialog(title, text, okText = 'Eliminar') {
  return new Promise(res => {
    openSheet(`<div class="sgroup"><div class="alert-box"><h3>${esc(title)}</h3><p>${esc(text)}</p></div>
      <div class="alert-btns"><button data-a="cancel">Cancelar</button><button class="danger" data-a="ok">${esc(okText)}</button></div></div>`,
    a => { if (a === 'ok') { SH._closed = null; closeSheet(); res(true); } }, { alert: true });
    SH._closed = () => res(false);
  });
}

/* menú de una canción (⋯ o mantener pulsado) */
function songMenu(s, ctx = {}) {
  haptic('long');
  const head = `<div class="s-head">${s.img ? `<img src="${img(s.id, 120)}" alt="">` : ''}<div class="r-text"><div class="r-title">${esc(s.title)}</div><div class="r-sub">${esc(s.artist)}${s.album ? ' · ' + esc(s.album) : ''}</div></div></div>`;
  const al = s.albumId && L.albumById.get(s.albumId);
  const artists = (s.artists || []).map(n => L.artistByName.get(n.toLowerCase())).filter(Boolean);
  openSheet('<div class="sgroup">' + head +
    (ctx.queueIndex == null ? item('play', 'play', 'Reproducir') : '') +
    item('next', 'playNext', 'Reproducir a continuación') +
    item('queue', 'playLast', 'Reproducir al final') +
    item('pl', 'playlist', 'Añadir a una playlist…') +
    item('fav', s.fav ? 'heartF' : 'heart', s.fav ? 'Quitar de Favoritos' : 'Añadir a Favoritos') +
    item('edit', 'edit', 'Editar información') +
    (al ? item('album', 'album', 'Ir al álbum', `<span class="meta">${esc(al.name)}</span>`) : '') +
    artists.map((a, k) => item('artist:' + k, 'artist', 'Ir al artista', `<span class="meta">${esc(a.name)}</span>`)).join('') +
    (ctx.queueIndex != null && ctx.queueIndex !== P.idx ? item('delq', 'x', 'Quitar de la cola') : '') +
    (ctx.playlist && ctx.editable ? item('delpl', 'trash', 'Quitar de esta playlist') : '') +
    (ctx.list ? item('sel', 'check', 'Seleccionar varias') : '') +
    '</div>' + cancelGroup,
  async a => {
    if (a === 'play') { closeSheet(); (ctx.play || (() => playList([s], 0)))(); }
    else if (a === 'next') { closeSheet(); playNext([s]); }
    else if (a === 'queue') { closeSheet(); addToQueue([s]); }
    else if (a === 'pl') addToPlaylistSheet([s]);
    else if (a === 'fav') { closeSheet(); toggleFav(s); }
    else if (a === 'edit') { const why = editBlocked(s); if (why) infoDialog(why.t, why.m); else editSong(s); }
    else if (a === 'album') closeOverlaysThen(() => go(`#/album/${al.id}`));
    else if (a.startsWith('artist:')) { const ar = artists[+a.split(':')[1]]; closeOverlaysThen(() => go(`#/artist/${ar.id}`)); }
    else if (a === 'delq') { closeSheet(); removeFromQueue(ctx.queueIndex); }
    else if (a === 'delpl') { closeSheet(); ctx.onRemove?.(); }
    else if (a === 'sel') { closeSheet(); startSelect(ctx.list, s.id); }
  });
}

/* repinta una canción editada en todas partes: páginas abiertas, reproductor, cola y (APK) notificación/widgets */
function refreshSongEverywhere(s) {
  if (P.cur()?.id === s.id) trackChanged(); else { renderQueue(); renderSlides(); }
  Object.values(STACKS).flat().forEach(p => rerender(p.body));
  if (NATIVE?.updateItem) P.queue.forEach((q, i) => { if (q.id === s.id) NATIVE.updateItem(JSON.stringify(toNative(q)), i); });
}
/* Jellyfin relee el archivo en unos segundos: se espera a que lo confirme y entonces se usan sus datos */
async function confirmJellyfin(s, body, coverChanged, oldIt) {
  for (let k = 0; k < 20; k++) {
    await sleep(k < 5 ? 1500 : 3000);
    let f; try { f = await api(`/api/song/${s.id}`); } catch { continue; }
    const same = f.title === body.title && (f.album || '') === body.album && norm(f.artist) === norm(body.artist);
    if (!same || (coverChanged && (!f.it || f.it === oldIt))) continue;
    Object.assign(s, { title: f.title, artist: f.artist, artists: f.artists, album: f.album, albumId: f.albumId, albumArtist: f.albumArtist, it: f.it, art: f.img, img: true, _q: norm(`${f.title} ${f.artist} ${f.album}`) });
    try { await loadLibrary(true); } catch { /* sigue con lo que hay */ }   // álbumes y artistas reagrupados
    const fresh = L.byId.get(s.id); if (fresh && fresh !== s) Object.assign(fresh, { it: f.it });
    delete IMGV[s.id];
    refreshSongEverywhere(s);
    return;
  }
}
/* ¿Se puede editar esta canción? null = sí; si no, el porqué (se explica en un aviso al tocar «Editar información») */
function editBlocked(s) {
  if (s.local) return LOCAL.canEdit() ? null : { t: 'Solo desde la app', m: 'Las canciones guardadas en el móvil solo se pueden editar desde la app de Android: ahí se reescriben las etiquetas del propio archivo.' };
  if (!JFMODE) return s.tdId ? null : { t: 'No se puede editar esta canción', m: 'Desde aquí solo se reescriben los archivos que gestiona Tapedeck, y esta canción no está en su carpeta. Puedes cambiar sus datos desde el panel de Jellyfin.' };
  const S = JFB.session || {};
  if (S.type === 'subsonic') return { t: 'Navidrome no permite editar', m: 'Navidrome no deja cambiar los datos de las canciones desde las apps: los lee de las etiquetas de cada archivo. Edítalas en el servidor (por ejemplo con MusicBrainz Picard) y aparecerán tras el siguiente escaneo.' };
  if (!S.admin) return { t: 'Hace falta ser administrador', m: 'Jellyfin solo deja editar los datos de las canciones a las cuentas de administrador, y la tuya no lo es. Pide a quien administra el servidor que haga el cambio o que te dé permisos.' };
  return null;
}
function infoDialog(title, text) {
  openSheet(`<div class="sgroup"><div class="alert-box"><h3>${esc(title)}</h3><p>${esc(text)}</p></div>
    <div class="alert-btns" style="grid-template-columns:1fr"><button class="strong" data-a="cancel">Entendido</button></div></div>`, () => {}, { alert: true });
}
const artUrlFor = s => u => s.tdId ? tdArt(u) : u;   // Tapedeck sirve sus carátulas; las de Deezer se ven directamente
function editSong(s) {
  let coverData = null, coverUrl = null;
  const artUrl = artUrlFor(s);
  const cur = img(s.id, 400);
  openSheet(`<form class="sgroup edit" autocomplete="off">
    <div class="edit-bar"><button type="button" data-a="cancel">Cancelar</button><b>Editar canción</b><button class="strong">Guardar</button></div>
    <div class="edit-cover"><div class="ec-img">${cur ? `<img id="ed-img" src="${cur}" alt="">` : `<span class="ph" id="ed-img">${I('music')}</span>`}</div>
      <label class="btn">${I('edit')}Cambiar carátula<input type="file" accept="image/*" id="ed-file" hidden></label></div>
    <div class="edit-fields">
      <label class="ef"><span>Título</span><input name="title" value="${esc(s.title)}" required></label>
      <label class="ef"><span>Artista</span><input name="artist" value="${esc(s.artist)}" required></label>
      <label class="ef"><span>Álbum</span><input name="album" value="${esc(s.album)}" placeholder="Opcional"></label>
    </div>
    <button type="button" class="item" data-a="suggest">${I('search')}<span class="grow">Buscar coincidencias</span></button>
    <div id="ed-sugg"></div>
  </form>`, async (a, el) => {
    const f = SH.querySelector('form');
    if (a === 'suggest') {
      const box = $('#ed-sugg'); box.innerHTML = '<div class="spinner" style="margin:18px auto"></div>';
      try {
        const q = { title: f.title.value, artist: f.artist.value, album: f.album.value };
        const res = s.tdId ? await api('/api/tapedeck/library/suggest', { method: 'POST', body: q }) : await LOCAL.suggest(q);
        box.innerHTML = res.length ? res.map((r, i) => `<button type="button" class="item sugg" data-a="pick:${i}">${r.cover ? `<img src="${artUrl(r.cover)}" alt="">` : `<span class="ph">${I('music')}</span>`}<span class="grow"><b>${esc(r.title)}</b><small>${esc(r.artist)}${r.album ? ' · ' + esc(r.album) : ''}</small></span></button>`).join('')
          : '<div class="footnote" style="text-align:center">Sin coincidencias</div>';
        box._res = res;
      } catch (e) { box.innerHTML = `<div class="footnote">${esc(e.message)}</div>`; }
      return;
    }
    if (a.startsWith('pick:')) {
      const r = $('#ed-sugg')._res[+a.slice(5)];
      f.title.value = r.title; f.artist.value = r.artist; f.album.value = r.album;
      if (r.cover) { coverUrl = r.cover; coverData = null; setCover(artUrl(r.cover)); }
      toast('Datos aplicados: pulsa Guardar', 'check'); return;
    }
    if (a !== 'submit') return;
    const body = { title: f.title.value.trim(), artist: f.artist.value.trim(), album: f.album.value.trim() };
    if (!body.title || !body.artist) return toast('Título y artista son obligatorios', 'alert');
    if (coverData) body.cover_data = coverData; else if (coverUrl) body.cover_url = coverUrl;
    const btn = f.querySelector('.strong'); btn.disabled = true; btn.textContent = 'Guardando…';
    try {
      const cov = coverData ? { data: coverData } : coverUrl ? { url: coverUrl } : null;
      const r = s.tdId ? await api(`/api/tapedeck/library/${s.tdId}/update`, { method: 'POST', body })
        : s.local ? (await LOCAL.edit(s, body, cov), {})
        : (await JFB.updateMeta(s.id, body, cov), {});
      const oldIt = s.it, coverChanged = !!(coverData || coverUrl);
      Object.assign(s, body, { artists: body.artist.split(/\s*,\s*/), _q: norm(`${body.title} ${body.artist} ${body.album}`) });
      if (coverData) IMGV[s.id] = 'data:image/jpeg;base64,' + coverData;
      else if (coverUrl) IMGV[s.id] = artUrl(coverUrl);
      closeSheet();
      toast(r.warning ? 'Guardada (Jellyfin la actualizará en un momento)' : 'Canción actualizada', 'check', 2800);
      refreshSongEverywhere(s);
      if (!s.local) confirmJellyfin(s, body, coverChanged, oldIt);
    } catch (e) { btn.disabled = false; btn.textContent = 'Guardar'; infoDialog('No se pudo guardar', e.message); }
  });
  const setCover = src => { const x = $('#ed-img'); if (x.tagName === 'IMG') x.src = src; else x.outerHTML = `<img id="ed-img" src="${src}" alt="">`; };
  $('#ed-file').addEventListener('change', e => {
    const file = e.target.files[0]; if (!file) return;
    const im = new Image();
    im.onload = () => {   // se reduce en el móvil antes de subirla (máx. 1000 px, JPEG)
      const k = Math.min(1, 1000 / Math.max(im.width, im.height)), c = document.createElement('canvas');
      c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      const url = c.toDataURL('image/jpeg', .9); coverData = url.split(',')[1]; coverUrl = null; setCover(url);
      URL.revokeObjectURL(im.src);
    };
    im.src = URL.createObjectURL(file);
  });
}

async function toggleFav(s) {
  const on = !s.fav; haptic();
  try {
    await api(`/api/fav/${s.id}`, { method: on ? 'POST' : 'DELETE' });
    s.fav = on; if (P.cur()?.id === s.id) { renderFav(); if (on) { const b = $('#pl-fav'); b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); } }
    $$(`.row[data-id="${s.id}"] .fav-dot`).forEach(e => { e.hidden = !on; if (on && !e.firstChild) e.innerHTML = I('heartF'); });
    toast(on ? 'Añadida a Favoritos' : 'Quitada de Favoritos', on ? 'heartF' : 'heart');
  } catch (e) { toast(e.message, 'alert'); }
}

async function addToPlaylistSheet(songs) {
  if (!LOCALONLY && songs.some(s => s.local)) {
    songs = songs.filter(s => !s.local);
    toast('Las canciones del dispositivo no se pueden añadir a playlists de Jellyfin', 'alert', 3500);
    if (!songs.length) return;
  }
  openSheet('<div class="sgroup"><div class="s-title">Añadir a una playlist</div><div class="spinner"></div></div>' + cancelGroup, () => {});
  let pls; try { pls = await loadPlaylists(); } catch (e) { closeSheet(); return toast(e.message, 'alert'); }
  if (SW.hidden) return;
  SH.innerHTML = `<div class="sgroup"><div class="s-title">Añadir ${songs.length === 1 ? '«' + esc(songs[0].title) + '»' : plural(songs.length, 'canción', 'canciones')} a…</div>` +
    item('new', 'plus', 'Nueva playlist…') + pls.map(p => item('p:' + p.id, 'playlist', esc(p.name), `<span class="meta">${p.count}</span>`)).join('') + '</div>' + cancelGroup;
  SH._onClick = async a => {
    if (a === 'new') {
      const name = await promptDialog('Nueva playlist', 'Ponle un nombre', '', 'Crear'); if (!name) return;
      try { await api('/api/playlists', { method: 'POST', body: { name, ids: songs.map(s => s.id) } }); toast(`Creada «${name}»`, 'playlist'); if (SEL && !SEL.pick) endSelect(); PLAYLISTS = null; plVersion++; } catch (e) { toast(e.message, 'alert'); }
      return;
    }
    if (a.startsWith('p:')) {
      const p = pls.find(x => x.id === a.slice(2)); closeSheet();
      try { await api(`/api/playlists/${p.id}/items`, { method: 'POST', body: { ids: songs.map(s => s.id) } }); toast(songs.length === 1 ? `Añadida a «${p.name}»` : `${plural(songs.length, 'canción añadida', 'canciones añadidas')} a «${p.name}»`, 'playlist'); if (SEL && !SEL.pick) endSelect(); p.count += songs.length; } catch (e) { toast(e.message, 'alert'); }
    }
  };
}

/* ================================================================ navegación: pila de páginas por pestaña (como iOS)
 * Cada pantalla es una página real con su propio scroll que se queda en memoria: volver atrás es
 * instantáneo y conserva la posición. Las transiciones solo animan transform/opacity con la Web
 * Animations API (van en el compositor): nada de capturas de página ni de filtros. */
const TABS_ALL = [
  { id: 'home', label: 'Inicio', icon: 'home', root: '#/home' },
  { id: 'library', label: 'Biblioteca', icon: 'library', root: '#/library' },
  { id: 'downloads', label: 'Descargas', icon: 'download', root: '#/downloads' },
];
const TABS = JFMODE ? TABS_ALL.filter(t => t.id !== 'downloads') : TABS_ALL;
const TAB_ORDER = ['home', 'library', 'downloads', 'search'];
const ROOTS = { home: '#/home', library: '#/library', downloads: '#/downloads', search: '#/search' };
const STACKS = { home: [], library: [], downloads: [], search: [] };
const STACK_EL = $('#stack'), SHADE = $('#shade');
const EASE = 'cubic-bezier(.32,.72,0,1)';
let curTab = 'home', pendingTab = null, busy = Promise.resolve();
const topPage = (t = curTab) => STACKS[t][STACKS[t].length - 1];
const frame = () => new Promise(r => requestAnimationFrame(() => r()));
const settle = (p, ms) => Promise.race([p, sleep(ms)]);
const queueNav = fn => (busy = busy.then(fn).catch(e => console.error(e)));

function renderNav() {
  const html = TABS.map(t => `<a class="tab" href="${t.root}" data-tab="${t.id}">${I(t.icon)}<span>${t.label}</span></a>`).join('');
  $('#tabs').innerHTML = `<i class="gx" aria-hidden="true"></i><i class="gc" aria-hidden="true" data-expand></i><div class="tabs-in" id="tabs-in"><span class="tab-ind" id="tab-ind"></span>${html}</div>`;
  $('#rail-nav').innerHTML = html + `<a class="tab" href="#/search" data-tab="search">${I('search')}<span>Buscar</span></a>`;
  $('#search-orb').innerHTML = I('search');
  // con el dock recogido, tocar la pestaña (el círculo) lo despliega en vez de navegar
  $('#tabs .gc').addEventListener('click', () => { haptic(); dockMin(false); const pg = topPage(); if (pg) pg.lastY = pg.el.scrollTop; });   // círculo recogido: despliega
  $$('.tab, #search-orb').forEach(a => a.addEventListener('click', e => {
    e.preventDefault();
    const d = $('#dock');
    if (a.classList.contains('tab') && d.classList.contains('min')) { haptic(); dockMin(false); const pg = topPage(); if (pg) pg.lastY = pg.el.scrollTop; return; }
    switchTab(a.dataset.tab || 'search');
  }));
}
function setTab(id) {
  $$('.tab').forEach(t => t.classList.toggle('on', t.dataset.tab === id));
  $('#search-orb').classList.toggle('on', id === 'search');
  const on = $(`#tabs .tab[data-tab="${id}"]`), ind = $('#tab-ind');
  if (on) { ind.style.width = on.offsetWidth + 'px'; ind.style.transform = `translateX(${on.offsetLeft}px)`; ind.style.opacity = ''; $('#tabs-in').style.setProperty('--act-c', (on.offsetLeft + on.offsetWidth / 2) + 'px'); }
  else ind.style.opacity = '0';
}
function go(h) { if (location.hash === h) queueNav(onHash); else location.hash = h; }
window.addEventListener('hashchange', () => { if (!afterPop) queueNav(onHash); });

function makePage(hash, tab) {
  const el = document.createElement('section');
  el.className = 'page off';
  el.innerHTML = '<header class="pnav"><div class="nav-left"></div><div class="nav-title"></div><div class="nav-right"></div></header><div class="pbody"></div>';
  const pg = { hash, tab, el, nav: el.firstElementChild, body: el.lastElementChild, title: '', scroll: 0, lastY: 0, _actions: {} };
  el._pg = pg; pg.body._page = pg;
  el.addEventListener('scroll', () => { if (!pg.tick) { pg.tick = true; requestAnimationFrame(() => { pg.tick = false; onPageScroll(pg); }); } }, { passive: true });
  STACK_EL.appendChild(el);
  return pg;
}
const VIEWS = () => ({ mix: vMix, pick: vPick, home: vHome, library: vLibrary, album: vAlbum, artist: vArtist, genre: vGenre, playlist: vPlaylist, search: vSearch, downloads: vDownloads });
async function renderPage(pg) {
  const [, sec = 'home', a, b] = pg.hash.split('/');
  pg._actions = {};
  if (!L.loaded && sec !== 'downloads') { pg.body.innerHTML = '<div class="spinner" style="margin-top:30vh"></div>'; await libReady; }
  try { await (VIEWS()[sec] || vHome)(a, b, pg.body); } catch (e) { pg.body.innerHTML = `<div class="empty">${I('alert')}<b>Algo ha fallado</b>${esc(e.message)}</div>`; }
  markNowPlaying(pg.el); onPageScroll(pg, pg === topPage());
}
function rerender(view) { const pg = view._page; const y = pg.el.scrollTop; renderPage(pg).then(() => { pg.el.scrollTop = y; }); }

function anim(el, kf, o = {}) { return el.animate(kf, Object.assign({ duration: 460, easing: EASE, fill: 'both' }, o)); }
async function transition(from, to, kind, dir = 1) {
  to.el.classList.remove('off');
  if (to.scroll) to.el.scrollTop = to.scroll;
  if (!from || from === to) return;
  if (REDUCED) { hidePage(from); return; }
  await frame();   // un fotograma para que la página nueva ya esté maquetada: la animación arranca limpia
  from.el.classList.add('moving'); to.el.classList.add('moving');
  const runs = [];
  if (kind === 'push' || kind === 'pop') {
    const top = kind === 'push' ? to : from, under = kind === 'push' ? from : to;
    top.el.style.zIndex = 3; SHADE.style.zIndex = 2; under.el.style.zIndex = 1;
    const k = kind === 'push' ? 1 : -1;
    runs.push(anim(top.el, [{ transform: `translate3d(${k > 0 ? 100 : 0}%,0,0)` }, { transform: `translate3d(${k > 0 ? 0 : 100}%,0,0)` }]));
    runs.push(anim(under.el, [{ transform: `translate3d(${k > 0 ? 0 : -30}%,0,0)` }, { transform: `translate3d(${k > 0 ? -30 : 0}%,0,0)` }]));
    runs.push(anim(SHADE, [{ opacity: k > 0 ? 0 : .14 }, { opacity: k > 0 ? .14 : 0 }]));
  } else {   // cambio de pestaña: la nueva entra por un lado mientras la anterior sale por el otro
    to.el.style.zIndex = 3; from.el.style.zIndex = 2;
    runs.push(anim(to.el, [{ transform: `translate3d(${dir * 24}%,0,0)`, opacity: 0 }, { transform: 'translate3d(0,0,0)', opacity: 1 }], { duration: 400 }));
    runs.push(anim(from.el, [{ transform: 'translate3d(0,0,0)', opacity: 1 }, { transform: `translate3d(${-dir * 24}%,0,0)`, opacity: 0 }], { duration: 400 }));
  }
  await Promise.all(runs.map(r => r.finished.catch(() => {})));
  from.el.classList.remove('moving'); to.el.classList.remove('moving');
  hidePage(from);
  runs.forEach(r => r.cancel());
  to.el.style.zIndex = ''; SHADE.style.zIndex = '';
}
function hidePage(pg) { if (!pg.el.isConnected) return; pg.scroll = pg.el.scrollTop; pg.el.classList.add('off'); pg.el.style.zIndex = ''; pg.onHide?.(); }
function destroyPage(pg) { pg.onHide?.(); pg.el.remove(); }

async function onHash() {
  const h = location.hash || '#/home';
  if (SEL) endSelect(true);
  if (pendingTab) { const t = pendingTab; pendingTab = null; return showTab(t, h); }
  const st = STACKS[curTab];
  if (st.length > 1 && st[st.length - 2].hash === h) return popTo(st.length - 2);
  if (st.length && st[st.length - 1].hash === h) return;
  const other = TAB_ORDER.find(t => t !== curTab && STACKS[t].length && topPage(t).hash === h);
  if (other) return showTab(other, h);
  const rootTab = TAB_ORDER.find(t => ROOTS[t] === h);
  if (rootTab && rootTab !== curTab) return showTab(rootTab, h);
  const i = st.findIndex(p => p.hash === h);
  if (i >= 0) return popTo(i);
  return pushPage(h);
}
async function pushPage(h) {
  const from = topPage(), pg = makePage(h, curTab);
  STACKS[curTab].push(pg);
  await settle(renderPage(pg), 240);
  await transition(from, pg, 'push');
  onPageScroll(pg, true);
}
async function popTo(i) {
  const st = STACKS[curTab]; if (i < 0 || i >= st.length - 1) return;
  const from = st[st.length - 1], to = st[i];
  st.splice(i + 1).forEach(p => { if (p !== from) destroyPage(p); });
  to.onShow?.();
  await transition(from, to, 'pop');
  (window.requestIdleCallback || setTimeout)(() => destroyPage(from), { timeout: 1000 });   // fuera de la animación
  onPageScroll(to, true);
}
async function showTab(tab, h) {
  const from = topPage(), dir = TAB_ORDER.indexOf(tab) >= TAB_ORDER.indexOf(curTab) ? 1 : -1;
  curTab = tab; setTab(tab);
  const st = STACKS[tab];
  let to = st.find(p => p.hash === h);
  if (to) st.splice(st.indexOf(to) + 1).forEach(destroyPage);
  else { to = makePage(h, tab); st.push(to); await settle(renderPage(to), 220); }
  to.onShow?.();
  await transition(from, to, 'tab', dir);
  onPageScroll(to, true);
}
function switchTab(tab) {
  haptic();
  if (tab === curTab) {   // tocar la pestaña activa: vuelve a su raíz, o sube arriba del todo
    if (STACKS[tab].length > 1) return go(ROOTS[tab]);
    return topPage()?.el.scrollTo({ top: 0, behavior: 'smooth' });
  }
  const target = topPage(tab)?.hash || ROOTS[tab];
  if (location.hash === target) return queueNav(() => showTab(tab, target));
  pendingTab = tab; location.hash = target;
}

const avatarInner = () => ME?.avatar ? `<img src="${JFMODE ? JFB.avatar() : '/api/me/avatar'}" alt="">` : esc((ME?.name || '·')[0].toUpperCase());
const avatarBtn = () => `<button class="avatar" data-account aria-label="Cuenta y ajustes">${avatarInner()}</button>`;
function setHeader(view, title, { right = '' } = {}) {
  const pg = view._page; pg.title = title;
  const st = STACKS[pg.tab], i = st.indexOf(pg), prev = i > 0 ? st[i - 1] : null;
  pg.nav.querySelector('.nav-title').textContent = title;
  pg.nav.querySelector('.nav-left').innerHTML = prev ? `<button class="nav-back" data-back>${I('chevL')}<span>${esc(prev.title || 'Atrás')}</span></button>` : '';
  pg.nav.querySelector('.nav-right').innerHTML = right || avatarBtn();
  if (!P.playing && pg === topPage()) document.title = title === 'Inicio' ? APP : `${title} · ${APP}`;
}

/* título grande → barra compacta, y dock que se recoge al bajar (con medidas ya calculadas: sin forzar maquetación) */
// recoger/desplegar el dock (ver «dock» en style.css)
function dockMin(on) {
  const d = $('#dock');
  if (d.classList.contains('min') === on) return;
  d.classList.toggle('min', on);
}
function onPageScroll(pg, reset) {
  const el = pg.el, y = el.scrollTop;
  if (pg._tTop == null || reset) { const t = pg.body.querySelector('.lt h1, .hero h2'); pg._tTop = t ? t.offsetTop + t.offsetHeight - pg.nav.offsetHeight : 4; }
  const solid = y > pg._tTop;
  if (solid !== pg._solid) { pg._solid = solid; pg.nav.classList.toggle('solid', solid); }
  if (pg !== topPage()) return;
  const d = $('#dock');
  if (reset === true) { dockMin(false); pg.lastY = y; return; }
  if (y > 160 && y > pg.lastY + 6) dockMin(true);
  else if (y < pg.lastY - 6 || y < 60) dockMin(false);
  pg.lastY = y;
}

/* ---------------------------------------------------------------- piezas de interfaz */
// Listas largas: se pintan las primeras filas y el resto a medida que haces scroll (un sensor a 1.200 px del
// final). Así ninguna página tiene miles de nodos: abrirla, cerrarla y desplazarse cuesta lo mismo con 50 o con 2.000.
function lazyFill(el, total, from, renderRange, root = el.closest('.page')) {
  if (from >= total) return;
  const sent = document.createElement('div'), idle = window.requestIdleCallback || (f => setTimeout(f, 30));
  sent.className = 'sentinel'; el.after(sent);
  let i = from, busy = false;
  const io = new IntersectionObserver(es => {
    if (!es[0].isIntersecting || busy || !el.isConnected) return;
    busy = true;
    let left = 60;
    const step = () => {   // 15 filas por hueco libre del hilo principal
      if (!el.isConnected) return;
      const n = Math.min(i + 15, total);
      el.insertAdjacentHTML('beforeend', renderRange(i, n)); i = n; left -= 15;
      if (i >= total) { markNowPlaying(el); sent.remove(); io.disconnect(); return; }
      if (left > 0) return idle(step, { timeout: 300 });
      markNowPlaying(el); busy = false; io.unobserve(sent); io.observe(sent);   // volver a mirar si hace falta más
    };
    idle(step, { timeout: 300 });
  }, { root, rootMargin: '0px 0px 2400px 0px' });
  io.observe(sent);
}
function songList(songs, opts = {}) {
  const id = 'l' + Math.random().toString(36).slice(2, 8), FIRST = 40;
  const html = `<div class="list" id="${id}">${songs.slice(0, FIRST).map((s, i) => songRow(s, i, opts)).join('')}</div>`;
  requestAnimationFrame(() => {
    const el = document.getElementById(id); if (!el) return;
    el._songs = songs; el._opts = opts;
    if (opts.sortable || opts.holdSort) sortable(el, el.closest('.page'), opts.onMove, { hold: !!opts.holdSort });
    lazyFill(el, songs.length, FIRST, (i, n) => songs.slice(i, n).map((s, k) => songRow(s, i + k, opts)).join(''));
  });
  return html;
}
function songRow(s, i, o = {}) {
  const sub = o.sub ? o.sub(s) : `${s.artist}${s.album && !o.noAlbum ? ' · ' + s.album : ''}`;
  return `<div class="row-wrap"><div class="row${o.num ? ' numbered' : ''}${o._sel?.has(s.id) ? ' sel' : ''}" data-i="${i}" data-id="${s.id}">
    ${o.num ? `<span class="num">${s.track || i + 1}</span>` : thumb(s)}
    <div class="r-text"><div class="r-title">${esc(s.title)}</div><div class="r-sub">${esc(sub)}</div></div>
    ${s.fav ? `<span class="fav-dot">${I('heartF')}</span>` : '<span class="fav-dot" hidden></span>'}<span class="selck">${I('check')}</span>
    ${o.handle ? `<span class="handle" aria-label="Arrastrar para mover">${I('drag')}</span>` : `<button class="more" data-act="more" aria-label="Más opciones">${I('more')}</button>`}
  </div></div>`;
}
/* toques dentro de las páginas: atrás, cuenta, botones de la vista, filas de canción */
const rowCtx = row => { const list = row.closest('.list'); return list && list._songs ? { list, i: +row.dataset.i, s: list._songs[+row.dataset.i], o: list._opts || {} } : null; };
STACK_EL.addEventListener('click', e => {
  if (e.target.closest('[data-back]')) { haptic(); return history.back(); }
  if (e.target.closest('[data-account]')) { haptic(); return accountSheet(); }
  const b = e.target.closest('[data-a]');
  if (b) { const fn = b.closest('.page')?._pg?._actions?.[b.dataset.a]; if (fn) { haptic(); fn(b); } return; }
  const row = e.target.closest('.row'); if (!row || e.target.closest('.handle')) return;
  const c = rowCtx(row); if (!c) return;
  if (c.list._held && Date.now() - c.list._held < 1500 && !e.target.closest('[data-act="more"]')) { c.list._held = 0; return; }
  if (SEL && c.list === SEL.list) { toggleSel(c.s.id); return; }   // modo selección: tocar marca/desmarca
  if (e.target.closest('[data-act="more"]')) return songMenu(c.s, Object.assign({ list: c.list }, c.o.menuCtx ? c.o.menuCtx(c.i) : {}));
  haptic();
  if (c.o.onPlay) c.o.onPlay(c.i); else playList(c.list._songs, c.i);
});
STACK_EL.addEventListener('contextmenu', e => {
  const card = e.target.closest('.card[data-sid]');
  if (card) { e.preventDefault(); const s = L.byId.get(card.dataset.sid); if (s) songMenu(s); return; }
  const row = e.target.closest('.row'); const c = row && rowCtx(row); if (!c) return;
  if (c.o.holdSort) { e.preventDefault(); return; }   // en playlists propias, mantener pulsado = reordenar (el menú, en «⋯»)
  e.preventDefault(); row.classList.add('held'); setTimeout(() => row.classList.remove('held'), 400);
  if (SEL && c.list === SEL.list) { toggleSel(c.s.id); return; }
  songMenu(c.s, Object.assign({ list: c.list, play: () => (c.o.onPlay ? c.o.onPlay(c.i) : playList(c.list._songs, c.i)) }, c.o.menuCtx ? c.o.menuCtx(c.i) : {}));
});
function swipeActs(row) {
  const wrap = row.parentElement;
  if (!wrap.querySelector('.row-act') && !row.closest('#queue'))
    wrap.insertAdjacentHTML('afterbegin', `<div class="row-act l">${I('playNext')}A continuación</div><div class="row-act r">Al final${I('playLast')}</div>`);
}
function swipeMove(row, dx) {
  swipeActs(row);
  const w = row.offsetWidth, lim = w * .5, x = Math.abs(dx) > lim ? Math.sign(dx) * (lim + (Math.abs(dx) - lim) * .3) : dx;
  row.classList.remove('snap'); row.style.transform = `translate3d(${x}px,0,0)`;
  const wrap = row.parentElement, l = wrap.querySelector('.row-act.l'), r = wrap.querySelector('.row-act.r');
  if (l) l.style.opacity = dx > 0 ? 1 : 0;
  if (r) r.style.opacity = dx < 0 ? 1 : 0;
  const armed = Math.abs(dx) > Math.min(110, w * .3), act = dx > 0 ? l : r;
  if (act && armed !== act.classList.contains('armed')) { act.classList.toggle('armed', armed); if (armed) haptic(); }
}
function swipeReset(row) {
  row.classList.add('snap'); row.style.transform = '';
  setTimeout(() => { row.classList.remove('snap'); row.parentElement?.querySelectorAll('.row-act').forEach(a => { a.style.opacity = 0; a.classList.remove('armed'); }); }, 400);
}
gesture(STACK_EL, {
  axes: ['x'],
  target: e => { const r = e.target.closest('.row'); const c = r && rowCtx(r); return c && !SEL && !c.o.handle && !e.target.closest('.handle') ? r : null; },
  move: (row, dx) => swipeMove(row, dx),
  end: (row, dx) => {
    const c = rowCtx(row), armed = Math.abs(dx) > Math.min(110, row.offsetWidth * .3);
    swipeReset(row);
    if (armed && c) { if (dx > 0) playNext([c.s]); else addToQueue([c.s]); }
  },
  cancel: row => swipeReset(row),
});

const cardArt = (id, icon) => id ? `<img class="art" src="${img(id)}" alt="" loading="lazy" decoding="async">` : `<span class="art ph">${I(icon)}</span>`;
function cards(items, kind) {
  return items.map(x => {
    if (kind === 'album') return `<a class="card" href="#/album/${x.id}">${cardArt(x.cover, 'album')}<div class="c-title">${esc(x.name)}</div><div class="c-sub">${esc(x.artist)}</div></a>`;
    if (kind === 'artist') return `<a class="card round" href="#/artist/${x.id}">${cardArt(x.cover, 'artist')}<div class="c-title">${esc(x.name)}</div></a>`;
    if (kind === 'playlist') return `<a class="card" href="#/playlist/${x.id}">${x.img ? `<img class="art" src="${img(x.id)}" alt="" loading="lazy" decoding="async">` : `<span class="art ph">${I('playlist')}</span>`}<div class="c-title">${esc(x.name)}</div><div class="c-sub">${plural(x.count, 'canción', 'canciones')}</div></a>`;
    return '';
  }).join('');
}
// rejillas largas (álbumes, artistas): también a medida que haces scroll
function cardGrid(items, kind, first = 30) {
  const id = 'g' + Math.random().toString(36).slice(2, 8);
  requestAnimationFrame(() => { const el = document.getElementById(id); if (el) lazyFill(el, items.length, first, (i, n) => cards(items.slice(i, n), kind)); });
  return `<div class="grid" id="${id}">${cards(items.slice(0, first), kind)}</div>`;
}
const songCards = list => list.map((s, i) => `<button class="card" data-a="recent" data-i="${i}" data-sid="${s.id}" style="text-align:left">${cardArt(s.img ? s.id : null, 'music')}<div class="c-title">${esc(s.title)}</div><div class="c-sub">${esc(s.artist)}</div></button>`).join('');
const lt = (title, sub = '') => `<div class="lt"><h1>${esc(title)}</h1></div>${sub ? `<div class="lt-sub">${sub}</div>` : ''}`;
const pills = () => `<div class="pills"><button class="pill" data-a="play">${I('play')}Reproducir</button><button class="pill" data-a="shuffle">${I('shuffle')}Aleatorio</button></div>`;
function wireActions(view, h) { view._page._actions = h; }
let plVersion = 0;   // cambia al crear/borrar/renombrar playlists: las páginas que las listan se refrescan al volver

/* ---------------------------------------------------------------- Inicio
 * Cada sección enseña unas pocas canciones, pero al tocar una suena con la cola completa de esa
 * sección (p. ej. «Lo más escuchado»: las 6 de arriba y después el resto por número de escuchas).
 * Las secciones dinámicas (mezclas, redescubre, joyas, artista y década) se sortean una vez cada vez
 * que se abre la app (o al actualizar la biblioteca) y se mantienen mientras navegas. */
const Q_MAX = 300;   // canciones como mucho en la cola de una sección
let HOME = null;     // sorteo de esta sesión
const daysAgo = iso => iso ? (Date.now() - Date.parse(iso)) / 864e5 : Infinity;
const pick = a => a[Math.floor(Math.random() * a.length)];
// muestra aleatoria ponderada (sin repetir): las que pesan más salen antes, pero no siempre
function weighted(list, w, n = Q_MAX) {
  return list.map(s => ({ s, k: Math.pow(Math.random(), 1 / Math.max(w(s), 1e-3)) })).sort((a, b) => b.k - a.k).slice(0, n).map(x => x.s);
}
// sin dos canciones seguidas del mismo artista (si se puede)
function spread(list) {
  const out = [], rest = list.slice();
  while (rest.length) {
    const last = out[out.length - 1]?.artist;
    let j = rest.findIndex(s => s.artist !== last); if (j < 0) j = 0;
    out.push(rest.splice(j, 1)[0]);
  }
  return out;
}
function buildHome() {
  const S = L.songs, played = S.filter(s => s.plays), maxP = Math.max(1, ...played.map(s => s.plays));
  // artistas y géneros que más escuchas (por reproducciones)
  const score = new Map(), gscore = new Map();
  for (const s of S) {
    const w = s.plays + (s.fav ? 3 : 0);
    if (!w) continue;
    for (const a of (s.artists?.length ? s.artists : [s.artist])) score.set(a, (score.get(a) || 0) + w);
    for (const g of s.genres || []) gscore.set(g, (gscore.get(g) || 0) + w);
  }
  const junk = /^(various|varios|va|unknown|desconocido|remix|remixes|nightcore|\W*)$/i;
  const topArtists = [...score].sort((a, b) => b[1] - a[1]).map(x => x[0]).filter(a => a && a.length > 1 && !junk.test(a.trim()));
  const topGenres = [...gscore].sort((a, b) => b[1] - a[1]).map(x => x[0]);
  const byArtist = a => S.filter(s => s.artists?.includes(a) || s.artist === a);
  const mixes = [];
  const add = (title, sub, songs, hue) => { if (songs.length >= 8) mixes.push({ title, sub, songs: spread(songs).slice(0, Q_MAX), hue }); };
  // 1) Mix diario: lo que te gusta + algo nuevo
  add('Tu mix diario', 'Lo que te gusta y algo nuevo', weighted(S, s => 1 + (s.plays / maxP) * 6 + (s.fav ? 4 : 0), 80), 330);
  // 2) Mezclas por género (sin mezclas «de artista»: con pocas canciones de ese artista acababan siendo de
  //    cualquier cosa). Una del género que más escuchas y dos más sorteadas entre los géneros con canciones
  //    suficientes, para cambiar de aires (p. ej. «Mix Clásica»).
  const byGenre = new Map();
  for (const s of S) for (const g of s.genres || []) { const k = g.trim(); if (k) (byGenre.get(k) || byGenre.set(k, []).get(k)).push(s); }
  const big = [...byGenre].filter(([g, l]) => l.length >= 12 && !/desconocid|unknown|^other$|^otros?$/i.test(g)).map(([g]) => g);
  const fav = topGenres.filter(g => big.includes(g)).slice(0, 4);
  const chosen = [];
  if (fav.length) chosen.push(pick(fav));
  for (const g of weighted(big.filter(g => !chosen.includes(g)), g => Math.sqrt(byGenre.get(g).length), 2)) chosen.push(g);
  const HUES = [150, 30, 200];
  chosen.forEach((g, i) => add(`Mix ${g}`, i === 0 && fav.includes(g) ? 'Del género que más pones' : 'Para cambiar de aires',
    weighted(byGenre.get(g), s => 1 + s.plays + (s.fav ? 3 : 0), 60), HUES[i % HUES.length]));
  // 4) Descubrimiento: lo que nunca has escuchado
  add('Descubrimiento', 'Canciones que aún no has puesto', shuffleArr(S.filter(s => !s.plays)).slice(0, 60), 265);
  // 5) Favoritos al azar
  add('Favoritos mezclados', 'Tus favoritas, en otro orden', shuffleArr(S.filter(s => s.fav)), 0);
  for (const m of mixes) m.cover = m.songs.find(s => s.img) || m.songs[0];

  // Redescubre: escuchadas hace más de 2 meses (o favoritas olvidadas)
  const rediscover = weighted(S.filter(s => (s.plays || s.fav) && daysAgo(s.lastPlayed) > 60), s => 1 + s.plays + (s.fav ? 4 : 0));
  // Joyas por descubrir: nunca escuchadas, de álbumes de artistas que te gustan primero
  const liked = new Set(topArtists.slice(0, 25));
  const gems = weighted(S.filter(s => !s.plays), s => (liked.has(s.artist) || s.artists?.some(a => liked.has(a)) ? 5 : 1));
  // Artista destacado (con al menos 5 canciones)
  const cand = L.artists.filter(a => a.songs.length >= 5 && a.name.length > 1 && !junk.test(a.name.trim()));
  const artist = cand.length ? weighted(cand, a => 1 + Math.sqrt(score.get(a.name) || 0), 1)[0] : null;
  // Una década sorteada (con suficientes canciones)
  const dec = new Map();
  for (const s of S) if (s.year > 1900) { const d = Math.floor(s.year / 10) * 10; dec.set(d, (dec.get(d) || 0) + 1); }
  const decades = [...dec].filter(x => x[1] >= 12).map(x => x[0]);
  const decade = decades.length ? pick(decades) : null;
  const decadeSongs = decade ? weighted(S.filter(s => Math.floor(s.year / 10) * 10 === decade), s => 1 + s.plays) : [];
  // Álbumes para hoy
  const albums = shuffleArr(L.albums.filter(a => a.songs.length >= 3)).slice(0, 12);
  return { n: S.length, mixes, rediscover, gems, artist, decade, decadeSongs, albums };
}
const decName = d => d >= 2000 ? `los ${d}` : `los ${String(d).slice(2)}`;
function mixCards(mixes) {
  return mixes.map((m, i) => `<button class="card mix" data-a="mix" data-i="${i}" style="--h:${m.hue}">
    <span class="mix-art">${m.cover?.img ? `<img src="${img(m.cover.id)}" alt="" loading="lazy" decoding="async">` : ''}<span class="mix-name">${esc(m.title)}</span></span>
    <div class="c-sub">${esc(m.sub)}</div></button>`).join('');
}
// sección de canciones: muestra `n`, pero toca una y suena toda la cola (`queue` empieza por las que se ven)
function songSection(key, title, queue, { n = 6, sub, note } = {}) {
  if (!queue.length) return '';
  return `<div class="section-h"><h2>${esc(title)}</h2><button data-a="playsec" data-k="${key}" aria-label="Reproducir todo">${I('play')}</button></div>` +
    (note ? `<div class="section-note">${note}</div>` : '') + songList(queue.slice(0, n), { sub, onPlay: i => playList(queue, i) });
}
async function vHome(_a, _b, view) {
  setHeader(view, 'Inicio');
  if (!HOME || HOME.n !== L.songs.length) HOME = buildHome();
  const H = HOME;
  const recent = L.songs.slice().sort((a, b) => b.added.localeCompare(a.added)).slice(0, Q_MAX);
  const top = L.songs.filter(s => s.plays).sort((a, b) => b.plays - a.plays || (b.lastPlayed || '').localeCompare(a.lastPlayed || '')).slice(0, Q_MAX);
  const lastPlayed = L.songs.filter(s => s.lastPlayed).sort((a, b) => b.lastPlayed.localeCompare(a.lastPlayed)).slice(0, Q_MAX);
  const favs = L.songs.filter(s => s.fav);
  const artistSongs = H.artist ? weighted(songsOf(H.artist.songs), s => 1 + s.plays * 2 + (s.fav ? 3 : 0)) : [];
  const Q = { last: lastPlayed, top, red: H.rediscover, gems: H.gems, dec: H.decadeSongs, art: artistSongs };
  const h = new Date().getHours(), hi = h < 7 ? 'Buenas noches' : h < 14 ? 'Buenos días' : h < 21 ? 'Buenas tardes' : 'Buenas noches';
  view.innerHTML = lt('Inicio', `${hi}${ME?.name ? ', ' + esc(ME.name.split(' ')[0]) : ''}`) + `
    <div class="pills"><button class="pill solid" data-a="mixall">${I('shuffle')}Mezclar todo</button><button class="pill" data-a="favs">${I('heartF')}Favoritos</button></div>
    ${H.mixes.length ? `<div class="section-h"><h2>Hecho para ti</h2></div><div class="hscroll">${mixCards(H.mixes)}</div>` : ''}
    ${songSection('last', 'Escuchado hace poco', lastPlayed)}
    <div class="section-h"><h2>Añadido recientemente</h2><a href="#/library/songs" data-a="recentAll">Ver todo</a></div><div class="hscroll">${songCards(recent.slice(0, 20))}</div>
    ${songSection('top', 'Lo más escuchado', top, { sub: s => `${s.artist} · ${plural(s.plays, 'reproducción', 'reproducciones')}` })}
    ${H.artist ? `<div class="section-h"><h2>Artista destacado</h2><a href="#/artist/${H.artist.id}">Ver</a></div>
      <button class="feature" data-a="playsec" data-k="art"><img src="${img(H.artist.cover)}" alt="" loading="lazy"><span class="f-text"><span class="f-name">${esc(H.artist.name)}</span><span class="f-sub">${plural(H.artist.songs.length, 'canción', 'canciones')} · Toca para escuchar</span></span><span class="f-play">${I('play')}</span></button>` : ''}
    ${songSection('red', 'Redescubre', H.rediscover, { sub: s => `${s.artist} · hace ${Math.round(daysAgo(s.lastPlayed) / 30) || 2} meses`, note: 'Hace tiempo que no las pones' })}
    <div class="section-h"><h2>Tus playlists</h2><a href="#/library/playlists">Ver todo</a></div><div class="hscroll" id="home-pl"><div class="spinner"></div></div>
    ${songSection('gems', 'Joyas por descubrir', H.gems, { note: 'De tu biblioteca, aún sin escuchar' })}
    ${H.albums.length ? `<div class="section-h"><h2>Álbumes para hoy</h2></div><div class="hscroll">${cards(H.albums, 'album')}</div>` : ''}
    ${H.decade ? songSection('dec', `Viaje a ${decName(H.decade)}`, H.decadeSongs, { sub: s => `${s.artist} · ${s.year}` }) : ''}
    <div class="footnote">${plural(L.songs.length, 'canción', 'canciones')} · ${plural(L.albums.length, 'álbum', 'álbumes')} · ${favs.length} en Favoritos</div>`;
  wireActions(view, {
    mixall: () => playList(L.songs, 0, { shuffle: true }), favs: () => go('#/library/favs'),
    mix: b => go(`#/mix/${b.dataset.i}`),
    playsec: b => playList(Q[b.dataset.k] || [], 0),
    recent: b => playList(recent, +b.dataset.i),   // tocar una: suena y siguen las demás recientes
    recentAll: () => { store.set('sort:songs', 'added'); },
  });
  try { const pls = PLAYLISTS || await loadPlaylists(); const el = $('#home-pl'); if (el) el.innerHTML = cards(pls, 'playlist') || '<div class="footnote">Aún no tienes playlists</div>'; } catch { /* */ }
}

/* ---------------------------------------------------------------- Biblioteca */
const SORTS = {
  songs: { title: ['Título', (a, b) => a.title.localeCompare(b.title, 'es')], artist: ['Artista', (a, b) => a.artist.localeCompare(b.artist, 'es') || a.title.localeCompare(b.title, 'es')], added: ['Recientes', (a, b) => b.added.localeCompare(a.added)], plays: ['Más escuchadas', (a, b) => b.plays - a.plays] },
  albums: { added: ['Recientes', (a, b) => b.added.localeCompare(a.added)], name: ['Título', (a, b) => a.name.localeCompare(b.name, 'es')], artist: ['Artista', (a, b) => a.artist.localeCompare(b.artist, 'es')], year: ['Año', (a, b) => (b.year || 0) - (a.year || 0)] },
  artists: { name: ['Nombre', (a, b) => a.name.localeCompare(b.name, 'es')], count: ['Más canciones', (a, b) => b.songs.length - a.songs.length] },
  genres: { count: ['Más canciones', (a, b) => b.songs.length - a.songs.length], name: ['Nombre', (a, b) => a.name.localeCompare(b.name, 'es')] },
  favs: { added: ['Recientes', (a, b) => b.added.localeCompare(a.added)], title: ['Título', (a, b) => a.title.localeCompare(b.title, 'es')], artist: ['Artista', (a, b) => a.artist.localeCompare(b.artist, 'es')] },
};
const LIB = { playlists: ['Playlists', 'playlist'], artists: ['Artistas', 'artist'], albums: ['Álbumes', 'album'], songs: ['Canciones', 'music'], genres: ['Géneros', 'genre'], favs: ['Favoritos', 'heart'] };
const NOUN = { songs: ['canción', 'canciones'], favs: ['canción', 'canciones'], albums: ['álbum', 'álbumes'], artists: ['artista', 'artistas'], genres: ['género', 'géneros'] };
async function vLibrary(sub, _b, view) {
  if (sub === 'playlists') return vPlaylists(view);
  if (SORTS[sub]) return vLibList(sub, view);
  setHeader(view, 'Biblioteca');
  const counts = { artists: L.artists.length, albums: L.albums.length, songs: L.songs.length, genres: L.genres.length, favs: L.songs.filter(s => s.fav).length };
  const rows = Object.entries(LIB).filter(([k]) => k !== 'playlists');
  view.innerHTML = lt('Biblioteca') + `<div class="group">${rows.map(([k, [n, ic]]) => `<a class="nav-row" href="#/library/${k}"><span class="ic">${I(ic)}</span><span class="grow">${n}</span><span class="meta">${counts[k].toLocaleString('es')}</span><span class="chev">${I('chevR')}</span></a>`).join('')}</div>
    <div class="section-h"><h2>Playlists</h2></div><div class="grid" data-pls>${PLAYLISTS ? plCards(PLAYLISTS) : '<div class="spinner"></div>'}</div>`;
  wireActions(view, { newpl: newPlaylist });
  const pls = await loadPlaylists().catch(() => PLAYLISTS || []);
  const g = view.querySelector('[data-pls]'); if (g) g.innerHTML = plCards(pls);
  const ver = plVersion; view._page.onShow = () => { if (plVersion !== ver) rerender(view); };
}
// tarjeta «Nueva playlist» + las playlists
const plCards = pls => `<button class="card" data-a="newpl" style="text-align:left"><span class="art ph" style="color:var(--tint)">${I('plus')}</span><div class="c-title" style="color:var(--tint)">Nueva playlist</div><div class="c-sub">&nbsp;</div></button>` + cards(pls, 'playlist');
async function newPlaylist() {
  const name = await promptDialog('Nueva playlist', 'Ponle un nombre', '', 'Crear'); if (!name) return;
  try { const r = await api('/api/playlists', { method: 'POST', body: { name, ids: [] } }); PLAYLISTS = null; plVersion++; toast(`Creada «${name}»`, 'playlist'); go(`#/playlist/${r.id}`); } catch (e) { toast(e.message, 'alert'); }
}
async function vLibList(tab, view) {
  const [title] = LIB[tab];
  setHeader(view, title);
  const sortKey = store.get('sort:' + tab, Object.keys(SORTS[tab])[0]);
  const [, cmp] = SORTS[tab][sortKey] || Object.values(SORTS[tab])[0];
  const chips = `<div class="chip-row">${Object.entries(SORTS[tab]).map(([k, [n]]) => `<button class="chip${k === sortKey ? ' on' : ''}" data-a="sort" data-k="${k}">${n}</button>`).join('')}</div>`;
  let body, items;
  if (tab === 'songs' || tab === 'favs') {
    items = (tab === 'favs' ? L.songs.filter(s => s.fav) : L.songs).slice().sort(cmp);
    body = !items.length ? `<div class="empty">${I('heart')}<b>Sin canciones</b>Mantén pulsada una canción y elige «Añadir a Favoritos»</div>` : pills() + songList(items);
  } else {
    items = (tab === 'albums' ? L.albums : tab === 'artists' ? L.artists : L.genres).slice().sort(cmp);
    body = tab === 'genres'
      ? `<div class="group">${items.map(g => `<a class="nav-row" href="#/genre/${g.id}"><span class="grow">${esc(g.name)}</span><span class="meta">${g.songs.length}</span><span class="chev">${I('chevR')}</span></a>`).join('')}</div>`
      : cardGrid(items, tab.slice(0, -1));
  }
  view.innerHTML = lt(title, plural(items.length, ...NOUN[tab])) + chips + body;
  wireActions(view, {
    sort: b => { store.set('sort:' + tab, b.dataset.k); rerender(view); },
    play: () => playList(items, 0), shuffle: () => playList(items, 0, { shuffle: true }),
  });
}

/* ---------------------------------------------------------------- Álbum / artista / género */
const moreBtn = '<button class="avatar" style="background:var(--fill);color:var(--tint)" data-a="more" aria-label="Más opciones">' + I('more') + '</button>';
async function vAlbum(id, _b, view) {
  const a = L.albumById.get(id); if (!a) throw new Error('Álbum no encontrado');
  const songs = songsOf(a.songs), ar = L.artistByName.get(a.artist.toLowerCase());
  setHeader(view, a.name, { right: moreBtn });
  const genre = songs.find(s => s.genres?.length)?.genres[0];
  view.innerHTML = `<div class="hero"><div class="h-art">${a.cover ? `<img src="${img(a.cover, 600)}" alt="">` : `<div class="ph" style="width:100%;height:100%">${I('album')}</div>`}</div>
    <div><h2>${esc(a.name)}</h2>${ar ? `<a class="h-link" href="#/artist/${ar.id}">${esc(a.artist)}</a>` : `<div class="h-link">${esc(a.artist)}</div>`}
    <div class="h-sub">${[genre, a.year].filter(Boolean).map(esc).join(' · ')}</div></div></div>
    ${pills()}${songList(songs, { num: songs.some(s => s.track), noAlbum: true, sub: s => s.artist })}
    <div class="footnote">${plural(songs.length, 'canción', 'canciones')}, ${fmtLong(durOf(songs))}</div>`;
  wireActions(view, { play: () => playList(songs, 0), shuffle: () => playList(songs, 0, { shuffle: true }), more: () => groupMenu(a.name, songs) });
}
async function vArtist(id, _b, view) {
  const ar = L.artistById.get(id); if (!ar) throw new Error('Artista no encontrado');
  const songs = songsOf(ar.songs);
  const albums = L.albums.filter(a => a.artist.toLowerCase() === ar.name.toLowerCase() || a.songs.some(i => ar.songs.includes(i))).sort((x, y) => (y.year || 0) - (x.year || 0));
  const top = songs.slice().sort((a, b) => b.plays - a.plays || a.title.localeCompare(b.title, 'es'));
  setHeader(view, ar.name, { right: moreBtn });
  view.innerHTML = `<div class="hero round"><div class="h-art">${ar.cover ? `<img src="${img(ar.cover, 500)}" alt="">` : `<div class="ph" style="width:100%;height:100%">${I('artist')}</div>`}</div>
    <div><h2>${esc(ar.name)}</h2><div class="h-sub">${plural(songs.length, 'canción', 'canciones')} · ${plural(albums.length, 'álbum', 'álbumes')}</div></div></div>
    ${pills()}<div class="section-h"><h2>Canciones</h2></div>${songList(top.slice(0, 50))}
    ${albums.length ? `<div class="section-h"><h2>Álbumes</h2></div><div class="hscroll">${cards(albums, 'album')}</div>` : ''}`;
  wireActions(view, { play: () => playList(top, 0), shuffle: () => playList(songs, 0, { shuffle: true }), more: () => groupMenu(ar.name, songs) });
}
async function vGenre(id, _b, view) {
  const g = L.genreById.get(id); if (!g) throw new Error('Género no encontrado');
  const songs = songsOf(g.songs).sort((a, b) => a.artist.localeCompare(b.artist, 'es'));
  setHeader(view, g.name, { right: moreBtn });
  view.innerHTML = lt(g.name, `${plural(songs.length, 'canción', 'canciones')} · ${fmtLong(durOf(songs))}`) + pills() + songList(songs);
  wireActions(view, { play: () => playList(songs, 0), shuffle: () => playList(songs, 0, { shuffle: true }), more: () => groupMenu(g.name, songs) });
}
function groupMenu(name, songs) {
  openSheet(`<div class="sgroup"><div class="s-title">${esc(name)}</div>` + item('next', 'playNext', 'Reproducir a continuación') + item('queue', 'playLast', 'Reproducir al final') + item('pl', 'playlist', 'Añadir todo a una playlist…') + '</div>' + cancelGroup,
    a => { if (a === 'next') { closeSheet(); playNext(songs); } if (a === 'queue') { closeSheet(); addToQueue(songs); } if (a === 'pl') addToPlaylistSheet(songs); });
}

/* ---------------------------------------------------------------- Playlists */
/* ---------------------------------------------------------------- una mezcla de «Hecho para ti», como una playlist */
async function vMix(i, _b, view) {
  if (!HOME || HOME.n !== L.songs.length) HOME = buildHome();
  const m = HOME.mixes[+i];
  if (!m) { setHeader(view, 'Mezcla'); view.innerHTML = `<div class="empty" style="margin-top:20vh">${I('playlist')}<b>Esta mezcla ya no existe</b>Las mezclas cambian cada vez que abres la app</div>`; return; }
  setHeader(view, m.title, { right: moreBtn });
  const songs = m.songs;
  view.innerHTML = `<div class="hero"><div class="h-art"><span class="mix-art big" style="--h:${m.hue}">${m.cover?.img ? `<img src="${img(m.cover.id, 600)}" alt="">` : ''}<span class="mix-name">${esc(m.title)}</span></span></div>
    <div><h2>${esc(m.title)}</h2><div class="h-sub">${esc(m.sub)} · ${plural(songs.length, 'canción', 'canciones')} · ${fmtLong(durOf(songs))}</div></div></div>
    ${pills()}${songList(songs, { onPlay: k => playList(songs, k) })}`;
  markNowPlaying();
  wireActions(view, {
    play: () => playList(songs, 0), shuffle: () => playList(songs, 0, { shuffle: true }),
    more: () => openSheet(`<div class="sgroup"><div class="s-title">${esc(m.title)}</div>` + item('queue', 'playLast', 'Reproducir al final') +
      (LOCALONLY || !songs.some(s => s.local) ? item('save', 'playlist', 'Guardar como playlist') : '') + '</div>' + cancelGroup, async a => {
      if (a === 'queue') { closeSheet(); addToQueue(songs); }
      if (a === 'save') {
        closeSheet();
        const name = await promptDialog('Guardar como playlist', '', `${m.title} · ${new Date().toLocaleDateString('es', { day: 'numeric', month: 'short' })}`, 'Guardar'); if (!name) return;
        try { await api('/api/playlists', { method: 'POST', body: { name, ids: songs.map(s => s.id) } }); PLAYLISTS = null; plVersion++; toast(`Guardada «${name}»`, 'playlist'); } catch (e) { toast(e.message, 'alert'); }
      }
    }),
  });
}

/* ---------------------------------------------------------------- añadir varias canciones a una playlist */
async function vPick(pid, _b, view) {
  const pls = PLAYLISTS || await loadPlaylists();
  const meta = pls.find(p => p.id === pid) || { id: pid, name: 'Playlist' };
  setHeader(view, 'Añadir canciones');
  view.innerHTML = '<div class="spinner" style="margin-top:20vh"></div>';
  let have = new Set();
  try { have = new Set((await api(`/api/playlists/${pid}`)).items.map(x => x.id)); } catch { /* sin la lista actual: se ofrecen todas */ }
  const pool = L.songs.filter(s => !have.has(s.id) && (LOCALONLY || !s.local)).sort((a, b) => a.title.localeCompare(b.title, 'es'));
  const opts = { _sel: new Set() };
  view.innerHTML = lt('Añadir canciones', `a «${esc(meta.name)}»${have.size ? ' · las que ya están no aparecen' : ''}`) +
    `<label class="searchfield">${I('search')}<input id="pk-q" type="search" placeholder="Buscar en tu biblioteca" autocomplete="off" enterkeyhint="search"></label><div id="pk-list"></div>`;
  const add = async songs => {
    if (!songs.length) return;
    const b = SELBAR.querySelector('[data-s="pick"]'); if (b) { b.disabled = true; b.querySelector('span').textContent = 'Añadiendo…'; }
    try {
      await api(`/api/playlists/${pid}/items`, { method: 'POST', body: { ids: songs.map(s => s.id) } });
      PLAYLISTS = null; plVersion++;
      toast(`${plural(songs.length, 'canción añadida', 'canciones añadidas')} a «${meta.name}»`, 'playlist', 2600);
      history.back();
    } catch (e) { toast(e.message, 'alert'); paintSel(); }
  };
  const draw = q => {
    const nq = norm(q || ''), list = nq ? pool.filter(s => s._q.includes(nq)) : pool;
    $('#pk-list', view).innerHTML = list.length ? songList(list, Object.assign(opts, { onPlay: () => {} })) : `<div class="empty">${I('search')}<b>Sin resultados</b></div>`;
    requestAnimationFrame(() => { const el = $('#pk-list .list', view); if (el) startSelect(el, null, { pick: add }); });
  };
  draw('');
  let t = 0;
  $('#pk-q', view).addEventListener('input', e => { clearTimeout(t); t = setTimeout(() => draw(e.target.value), 180); });
}

async function vPlaylists(view) {
  setHeader(view, 'Playlists');
  view.innerHTML = lt('Playlists') + '<div class="spinner"></div>';
  const pls = await loadPlaylists();
  const ver = plVersion; view._page.onShow = () => { if (plVersion !== ver) rerender(view); };
  view.innerHTML = lt('Playlists', plural(pls.length, 'playlist', 'playlists')) +
    `<div><div class="row-wrap"><button class="row" data-a="new" style="width:100%;text-align:left"><span class="thumb ph" style="color:var(--tint)">${I('plus')}</span><div class="r-text"><div class="r-title" style="color:var(--tint)">Nueva playlist…</div></div></button></div>` +
    pls.map(p => `<div class="row-wrap"><a class="row" href="#/playlist/${p.id}">${p.img ? `<img class="thumb" src="${img(p.id, 120)}" alt="" loading="lazy">` : `<span class="thumb ph">${I('playlist')}</span>`}<div class="r-text"><div class="r-title">${esc(p.name)}</div><div class="r-sub">${plural(p.count, 'canción', 'canciones')}</div></div><span class="more" style="color:var(--label3)">${I('chevR')}</span></a></div>`).join('') + '</div>';
  wireActions(view, {
    new: async () => {
      const name = await promptDialog('Nueva playlist', 'Ponle un nombre', '', 'Crear'); if (!name) return;
      try { const r = await api('/api/playlists', { method: 'POST', body: { name, ids: [] } }); PLAYLISTS = null; plVersion++; toast(`Creada «${name}»`, 'playlist'); go(`#/playlist/${r.id}`); } catch (e) { toast(e.message, 'alert'); }
    },
  });
}
async function vPlaylist(id, _b, view) {
  const pls = PLAYLISTS || await loadPlaylists();
  const meta = pls.find(p => p.id === id) || { id, name: 'Playlist', img: false };
  setHeader(view, meta.name, { right: moreBtn });
  view.innerHTML = '<div class="spinner" style="margin-top:20vh"></div>';
  const d = await api(`/api/playlists/${id}`);
  let items = d.items.map(it => { const s = L.byId.get(it.id); return s ? Object.assign(Object.create(s), { entryId: it.entryId }) : it; });
  let editing = false;
  const ver = plVersion; view._page.onShow = () => { if (plVersion !== ver) rerender(view); };   // al volver de «Añadir canciones»
  const removeMany = async ids => {   // «Quitar» desde la selección múltiple
    const gone = items.filter(s => ids.has(s.id));
    items = items.filter(s => !ids.has(s.id)); render();
    try { await api(`/api/playlists/${id}/items`, { method: 'DELETE', body: { entryIds: gone.map(s => s.entryId) } }); meta.count = items.length; plVersion++; toast(gone.length === 1 ? 'Quitada de la playlist' : `${plural(gone.length, 'canción quitada', 'canciones quitadas')}`, 'trash'); }
    catch (e) { toast(e.message, 'alert'); rerender(view); }
  };
  const render = () => {
    const mos = items.filter(s => s.img).slice(0, 4);
    const art = meta.img ? `<img src="${img(id, 600)}" alt="">` : mos.length >= 4 ? `<div class="mosaic">${mos.map(s => `<img src="${img(s.id, 300)}" alt="">`).join('')}</div>` : mos.length ? `<img src="${img(mos[0].id, 600)}" alt="">` : `<div class="ph" style="width:100%;height:100%">${I('playlist')}</div>`;
    view.innerHTML = `<div class="hero"><div class="h-art">${art}</div><div><h2>${esc(meta.name)}</h2><div class="h-sub">${plural(items.length, 'canción', 'canciones')}${items.length ? ' · ' + fmtLong(durOf(items)) : ''}</div></div></div>
      ${editing ? `<div class="pills" style="grid-template-columns:1fr"><button class="pill solid" data-a="edit">${I('check')}Hecho</button></div><div class="footnote" style="padding-top:0">Arrastra ≡ para cambiar el orden</div>`
        : items.length ? pills() + (d.editable ? `<button class="addsongs" data-a="addsongs">${I('plus')}Añadir canciones</button>` : '') + (d.editable && items.length > 1 ? '<div class="footnote" style="padding-top:0">Mantén pulsada una canción para moverla</div>' : '')
        : `<div class="empty">${I('playlist')}<b>Playlist vacía</b>${d.editable ? `<br><button class="btn solid" data-a="addsongs">${I('plus')}Añadir canciones</button>` : ''}</div>`}
      ${songList(items, {
        handle: editing, sortable: editing, holdSort: d.editable && !editing && items.length > 1,
        onMove: async (f, t) => {
          const [s] = items.splice(f, 1); items.splice(t, 0, s); render();
          try {
            await api(`/api/playlists/${id}/order`, { method: 'PUT', body: { ids: items.map(x => x.id) } });
            // Jellyfin vuelve a crear las entradas al reordenar: se refrescan sus ids (para «Quitar de esta playlist»)
            const fresh = await api(`/api/playlists/${id}`);
            if (fresh.items.length === items.length) fresh.items.forEach((it, k) => { if (items[k].id === it.id) items[k].entryId = it.entryId; });
            toast(LOCALONLY ? 'Orden guardado' : 'Orden guardado en el servidor', 'check', 1800);
          } catch (e) { toast(e.message, 'alert'); rerender(view); }
        },
        onPlay: i => playList(items, i),
        menuCtx: i => ({ playlist: id, editable: d.editable, onRemove: () => removeAt(i) }),
        onRemoveMany: d.editable ? removeMany : null,
      })}`;
    markNowPlaying();
  };
  const removeAt = async i => {
    const s = items[i]; items.splice(i, 1); render();
    try { await api(`/api/playlists/${id}/items`, { method: 'DELETE', body: { entryIds: [s.entryId] } }); meta.count = items.length; toast('Quitada de la playlist', 'trash'); }
    catch (e) { toast(e.message, 'alert'); rerender(view); }
  };
  render();
  wireActions(view, {
    play: () => playList(items, 0), shuffle: () => playList(items, 0, { shuffle: true }),
    addsongs: () => go(`#/pick/${id}`),
    edit: () => { editing = !editing; render(); },
    more: () => openSheet(`<div class="sgroup"><div class="s-title">${esc(meta.name)}</div>` + (items.length ? item('queue', 'playLast', 'Reproducir al final') : '') +
      (d.editable ? item('addsongs', 'plus', 'Añadir canciones') + (items.length ? item('select', 'check', 'Seleccionar canciones') : '') + (items.length > 1 ? item('order', 'sort', 'Ordenar canciones') : '') + item('rename', 'edit', 'Cambiar nombre') + item('del', 'trash', 'Eliminar playlist') : '') + '</div>' + cancelGroup, async a => {
      if (a === 'queue') { closeSheet(); addToQueue(items); }
      if (a === 'order') { closeSheet(); editing = true; render(); }
      if (a === 'addsongs') closeOverlaysThen(() => go(`#/pick/${id}`));
      if (a === 'select') { closeSheet(); startSelect($('.list', view)); }
      if (a === 'rename') {
        const name = await promptDialog('Cambiar nombre', '', meta.name); if (!name || name === meta.name) return;
        try { await api(`/api/playlists/${id}`, { method: 'PATCH', body: { name } }); meta.name = name; setHeader(view, name, { right: moreBtn }); render(); toast('Nombre cambiado'); } catch (e) { toast(e.message, 'alert'); }
      }
      if (a === 'del') {
        if (!await confirmDialog('¿Eliminar la playlist?', `«${meta.name}» se borrará de Jellyfin. Las canciones no se tocan.`)) return;
        try { await api(`/api/playlists/${id}`, { method: 'DELETE' }); PLAYLISTS = null; plVersion++; toast('Playlist eliminada', 'trash'); history.back(); } catch (e) { toast(e.message, 'alert'); }
      }
    }),
  });
}

/* ---------------------------------------------------------------- Búsqueda */
const TILE = ['#ff375f', '#ff9f0a', '#30b0c7', '#5e5ce6', '#34c759', '#bf5af2', '#ff453a', '#0a84ff', '#a2845e', '#64d2ff'];
async function vSearch(_a, _b, view) {
  setHeader(view, 'Buscar');
  const q0 = store.get('lastq', '');
  view.innerHTML = lt('Buscar') + `<label class="searchfield">${I('search')}<input id="q" type="search" placeholder="Artistas, canciones, álbumes…" value="${esc(q0)}" autocomplete="off" enterkeyhint="search"><button class="clear" id="q-x" aria-label="Borrar" ${q0 ? '' : 'hidden'}>${I('x')}</button></label><div id="results"></div>`;
  const q = $('#q'); let t = 0;
  const run = () => {
    const v = q.value.trim(); store.set('lastq', v); $('#q-x').hidden = !v;
    const out = $('#results'); if (!out) return;
    if (!v) {   // explorar por géneros (fichas de color, como en Apple Music)
      const gs = L.genres.slice().sort((a, b) => b.songs.length - a.songs.length).slice(0, 12);
      out.innerHTML = `<div class="section-h"><h2>Explorar géneros</h2></div><div class="grid">${gs.map((g, i) => `<a class="card" href="#/genre/${g.id}"><div class="art" style="aspect-ratio:16/10;display:flex;align-items:flex-end;padding:10px 12px;font-weight:700;font-size:16px;color:#fff;box-shadow:none;background:linear-gradient(140deg, ${TILE[i % TILE.length]}, color-mix(in srgb, ${TILE[i % TILE.length]} 60%, #000))">${esc(g.name)}</div></a>`).join('')}</div>`;
      return;
    }
    const toks = norm(v).split(/\s+/).filter(Boolean), match = x => toks.every(k => x._q.includes(k));
    const songs = L.songs.filter(match).slice(0, 60), albums = L.albums.filter(match).slice(0, 16), artists = L.artists.filter(match).slice(0, 16);
    const pls = (PLAYLISTS || []).filter(p => toks.every(k => norm(p.name).includes(k)));
    out.innerHTML = (!songs.length && !albums.length && !artists.length && !pls.length) ? `<div class="empty">${I('search')}<b>Sin resultados</b>No hay nada para «${esc(v)}» en tu biblioteca.${JFMODE ? '' : `<br><br><a class="btn solid" href="#/downloads" data-dl>${I('download')}Buscar en Tapedeck</a>`}</div>` :
      (artists.length ? `<div class="section-h"><h2>Artistas</h2></div><div class="hscroll">${cards(artists, 'artist')}</div>` : '') +
      (songs.length ? `<div class="section-h"><h2>Canciones</h2></div>${songList(songs)}` : '') +
      (albums.length ? `<div class="section-h"><h2>Álbumes</h2></div><div class="hscroll">${cards(albums, 'album')}</div>` : '') +
      (pls.length ? `<div class="section-h"><h2>Playlists</h2></div><div class="hscroll">${cards(pls, 'playlist')}</div>` : '');
    out.querySelector('[data-dl]')?.addEventListener('click', e => { e.preventDefault(); store.set('tdq', v); switchTab('downloads'); });
    markNowPlaying();
  };
  q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(run, 120); });
  q.addEventListener('keydown', e => { if (e.key === 'Enter') q.blur(); });
  $('#q-x').addEventListener('click', e => { e.preventDefault(); q.value = ''; run(); q.focus(); });
  run(); if (!PLAYLISTS) loadPlaylists().catch(() => {});
}

/* ---------------------------------------------------------------- Descargas (Tapedeck) */
const TD_STATE = { queued: 'En cola', downloading: 'Descargando', converting: 'Convirtiendo…', tagging: 'Etiquetando…', done: 'Descargada', error: 'Error' };
const isUrl = s => /^https?:\/\//i.test(s.trim());
const tdArt = u => u ? `/api/tapedeck/art?u=${encodeURIComponent(u)}` : '';
async function vDownloads(_a, _b, view) {
  setHeader(view, 'Descargas');
  const fmt = store.get('fmt', 'm4a');
  view.innerHTML = lt('Descargas') + `
    <div class="td-card">
      <form class="td-form" id="td-form"><input id="td-q" type="search" placeholder="Enlace o «artista canción»" autocomplete="off" enterkeyhint="search" value="${esc(store.get('tdq', ''))}"><button aria-label="Buscar">${I('search')}</button></form>
      <div class="seg" id="td-fmt">${['m4a', 'mp3', 'flac'].map(f => `<button type="button" data-f="${f}" class="${f === fmt ? 'on' : ''}">${f.toUpperCase()}</button>`).join('')}</div>
    </div>
    <div id="td-preview"></div><div id="td-results"></div>
    <div id="td-queue-wrap" hidden><div class="section-h"><h2>En curso</h2></div><div class="group" id="td-queue"></div></div>
    <div class="section-h"><h2>Historial</h2></div>
    <div class="group" id="td-history"><div class="spinner"></div></div>`;
  store.set('tdq', '');
  $('#td-fmt').addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (!b) return; haptic(); store.set('fmt', b.dataset.f); $$('#td-fmt button').forEach(x => x.classList.toggle('on', x === b)); });
  $('#td-form').addEventListener('submit', async e => {
    e.preventDefault(); const v = $('#td-q').value.trim(); if (!v) return; $('#td-q').blur();
    $('#td-preview').innerHTML = ''; $('#td-results').innerHTML = '<div class="spinner"></div>';
    try {
      if (isUrl(v)) { $('#td-results').innerHTML = ''; await tdPreview(v); }
      else {
        const res = await api('/api/tapedeck/search', { method: 'POST', body: { query: v } });
        $('#td-results').innerHTML = res.length ? `<div class="section-h"><h2>Resultados</h2></div><div>${res.map((r, i) => `
          <div class="row-wrap"><button class="row" data-r="${i}" style="width:100%;text-align:left">${r.thumbnail ? `<img class="thumb" src="${tdArt(r.thumbnail)}" alt="" loading="lazy">` : `<span class="thumb ph">${I('music')}</span>`}
          <div class="r-text"><div class="r-title">${esc(r.title)}</div><div class="r-sub">${esc(r.channel)}${r.duration ? ' · ' + fmtT(r.duration) : ''}</div></div>
          <span class="more" style="color:var(--tint)">${I('download')}</span></button></div>`).join('')}</div>` : `<div class="empty">${I('search')}<b>Sin resultados</b></div>`;
        $$('#td-results [data-r]').forEach(row => row.addEventListener('click', () => { haptic(); tdPreview(res[+row.dataset.r].url); }));
      }
    } catch (err) { $('#td-results').innerHTML = `<div class="empty">${I('alert')}<b>No se pudo buscar</b>${esc(err.message)}</div>`; }
  });
  if ($('#td-q').value) $('#td-form').requestSubmit();
  tdHistory();
  const known = new Map(); let timer = 0, alive = true;
  const poll = async () => {
    if (!alive) return;
    let jobs = [];
    try { jobs = await api('/api/tapedeck/queue'); } catch { /* reintento */ }
    if (!alive) return;
    const active = jobs.filter(j => !['done', 'error'].includes(j.status));
    for (const j of jobs) { const was = known.get(j.id); if (was && was !== j.status && j.status === 'done') { haptic(); toast(`«${j.title}» descargada`, 'download', 3500); tdHistory(); scheduleLibraryRefresh(); } known.set(j.id, j.status); }
    const shown = jobs.slice(0, 10);
    $('#td-queue-wrap').hidden = !shown.length;
    $('#td-queue').innerHTML = shown.map(j => {
      const indet = ['converting', 'tagging', 'queued'].includes(j.status), pct = j.status === 'done' ? 100 : j.progress || 0;
      return `<div class="job ${j.status}"><span class="j-ico">${I(j.status === 'done' ? 'check' : j.status === 'error' ? 'alert' : j.status === 'queued' ? 'clock' : 'download')}</span>
        <div class="r-text"><div class="r-title">${esc(j.title || 'Sin título')}<span class="badge">${esc((j.format || '').toUpperCase())}</span></div>
        <div class="r-sub">${esc(j.artist || '')}${j.artist ? ' · ' : ''}${j.status === 'downloading' ? `${pct.toFixed(0)} %` : TD_STATE[j.status] || j.status}${j.lyrics ? ' · letra ' + esc(j.lyrics) : ''}</div>
        ${['done', 'error'].includes(j.status) ? '' : `<div class="bar${indet ? ' indet' : ''}"><i style="width:${pct}%"></i></div>`}
        ${j.status === 'error' && j.error ? `<div class="err">${esc(j.error)}</div>` : ''}</div>
        ${j.status === 'error' ? `<button class="icon-btn" data-retry="${esc(j.id)}" aria-label="Reintentar">${I('refresh')}</button>` : ''}</div>`;
    }).join('');
    timer = setTimeout(poll, active.length ? 1500 : 8000);
  };
  $('#td-queue').addEventListener('click', async e => {
    const b = e.target.closest('[data-retry]'); if (!b) return; haptic();
    try { await api(`/api/tapedeck/queue/${b.dataset.retry}/retry`, { method: 'POST' }); toast('Reintentando…', 'refresh'); clearTimeout(timer); poll(); } catch (err) { toast(err.message, 'alert'); }
  });
  tdPollNow = () => { clearTimeout(timer); poll(); };
  poll();
  // la cola se consulta solo mientras la pestaña está a la vista
  view._page.onHide = () => { alive = false; clearTimeout(timer); };
  view._page.onShow = () => { if (!alive) { alive = true; poll(); tdHistory(); } };
}
let tdPollNow = () => {};
async function tdPreview(url) {
  const box = $('#td-preview'); box.innerHTML = '<div class="spinner"></div>';
  let p;
  try { p = await api('/api/tapedeck/preview', { method: 'POST', body: { url } }); }
  catch (e) { box.innerHTML = `<div class="empty">${I('alert')}<b>No se pudo leer el enlace</b>${esc(e.message)}</div>`; return; }
  box.innerHTML = `<form class="preview" id="td-pv">${p.thumbnail ? `<img src="${tdArt(p.thumbnail)}" alt="">` : `<span class="ph">${I('music')}</span>`}
    <div><label class="field"><span>Título</span><input name="title" value="${esc(p.title)}" required></label>
    <label class="field"><span>Artista</span><input name="artist" value="${esc(p.artist)}" required></label>
    <label class="field"><span>Álbum</span><input name="album" value="${esc(p.album)}" placeholder="Opcional"></label></div>
    <div class="p-actions"><button type="button" class="btn" data-x>Cancelar</button><button class="btn solid">${I('download')}Descargar ${esc(store.get('fmt', 'm4a').toUpperCase())}</button></div></form>`;
  box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  $('#td-pv [data-x]').addEventListener('click', () => { box.innerHTML = ''; });
  $('#td-pv').addEventListener('submit', async e => {
    e.preventDefault(); const f = new FormData(e.target); haptic();
    try {
      await api('/api/tapedeck/download', { method: 'POST', body: { url: p.webpage_url || url, title: f.get('title'), artist: f.get('artist'), album: f.get('album'), format: store.get('fmt', 'm4a'), thumbnail: p.thumbnail } });
      box.innerHTML = ''; $('#td-results').innerHTML = ''; $('#td-q').value = ''; toast('Descarga en cola', 'download'); tdPollNow();
    } catch (err) { toast(err.message, 'alert'); }
  });
}
async function tdHistory() {
  const box = $('#td-history'); if (!box) return;
  try {
    const rows = await api('/api/tapedeck/history?limit=60&mine=1');
    if (!$('#td-history')) return;
    box.innerHTML = rows.length ? rows.map(h => {
      const inLib = h.status === 'done' && L.songs.find(s => norm(s.title) === norm(h.title) && norm(s.artist).includes(norm((h.artist || '').split(',')[0])));
      return `<div class="job ${h.status}" ${inLib ? `data-play="${inLib.id}" style="cursor:pointer"` : ''}><span class="j-ico">${I(h.status === 'done' ? (inLib ? 'play' : 'check') : 'alert')}</span>
        <div class="r-text"><div class="r-title">${esc(h.title || 'Sin título')}<span class="badge">${esc((h.fmt || '').toUpperCase())}</span></div>
        <div class="r-sub">${esc(h.artist || '')} · ${new Date(h.created * 1000).toLocaleDateString('es', { day: 'numeric', month: 'short' })}${h.status === 'done' && !inLib ? ' · pendiente en la biblioteca' : ''}</div>
        ${h.status === 'error' && h.error ? `<div class="err">${esc(h.error)}</div>` : ''}</div></div>`;
    }).join('') : `<div class="empty">${I('download')}<b>Sin descargas</b></div>`;
    box.onclick = e => { const r = e.target.closest('[data-play]'); if (r) { haptic(); playList([L.byId.get(r.dataset.play)], 0); } };
  } catch (e) { box.innerHTML = `<div class="footnote">${esc(e.message)}</div>`; }
}
let refreshT = 0;
// volver a la app tras un buen rato (la APK no recarga la web): nuevo sorteo de las secciones de Inicio
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (hiddenAt && Date.now() - hiddenAt > 20 * 60e3 && HOME) {
    HOME = null;
    for (const pg of Object.values(STACKS).flat()) if (pg.hash === '#/home' || pg.hash === '#/') renderPage(pg);
  }
});
// Biblioteca en vivo: cada pocos segundos (con la app a la vista) se compara una firma barata del servidor
// (n.º de canciones + la última añadida); si cambia, se recarga la biblioteca y se repintan las páginas.
let libSig = null, sigT = 0;
async function checkLibrary() {
  clearTimeout(sigT);
  if (document.hidden) return;
  let next = JFMODE ? 30000 : 12000;
  try {
    const r = await api('/api/library/sig');
    const sig = r.sig + (!LOCALONLY && LOCAL.enabled() ? '|' + LOCAL.sig() : '');
    if (libSig && sig !== libSig) await liveReload();
    libSig = sig;
    if (r.busy) next = 3000;   // una descarga recién importada: mirar a menudo hasta que Jellyfin la tenga
  } catch { next = 30000; }
  sigT = setTimeout(checkLibrary, next);
}
async function liveReload() {
  const before = new Set(L.songs.map(s => s.id));
  await loadLibrary(true);
  const added = L.songs.filter(s => !before.has(s.id));
  for (const pg of Object.values(STACKS).flat()) renderPage(pg);
  if (added.length === 1) toast(`«${added[0].title}» ya está en tu biblioteca`, 'music', 3500);
  else if (added.length > 1) toast(`${added.length} canciones nuevas en tu biblioteca`, 'music', 3500);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkLibrary(); });
// tras una descarga, mirar enseguida (y luego el servidor marca «busy» mientras beets/Jellyfin la procesan)
function scheduleLibraryRefresh() { clearTimeout(refreshT); refreshT = setTimeout(checkLibrary, 4000); }

/* ================================================================ cuenta y ajustes */
/* ---------------------------------------------------------------- novedades tras actualizar
   Al abrir la app tras subir de versión media o mayor (1.15 → 1.16, 1.x → 2.0) sale un cartel con lo nuevo, sin
   tecnicismos. Las notas de cada versión van en WHATS_NEW (clave «mayor.media»); las versiones pequeñas no avisan.
   Solo en las APK (la versión la da la app nativa); la primera instalación no muestra nada. */
const WN_ART = {
  widget: `<svg viewBox="0 0 220 150" aria-hidden="true"><defs><linearGradient id="wn-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff8db4"/><stop offset="1" stop-color="#8f2a63"/></linearGradient></defs>
    <rect x="34" y="6" width="152" height="138" rx="22" style="fill:var(--wn-card2)"/>
    <rect x="46" y="18" width="128" height="76" rx="12" fill="url(#wn-g)"/><circle cx="110" cy="56" r="22" fill="#1b171d" opacity=".9"/><circle cx="110" cy="56" r="7" fill="#ffd0dc"/>
    <rect x="46" y="104" width="30" height="28" rx="9" style="fill:var(--wn-soft)"/><path d="M57 111v14M67 111l-8 7 8 7z" style="fill:var(--wn-ink);stroke:var(--wn-ink)" stroke-width="2" stroke-linejoin="round"/>
    <rect x="92" y="102" width="36" height="32" rx="10" style="fill:var(--tint)"/><path d="M106 111v14l11-7z" fill="#fff"/>
    <rect x="144" y="104" width="30" height="28" rx="9" style="fill:var(--wn-soft)"/><path d="M163 111v14M153 111l8 7-8 7z" style="fill:var(--wn-ink);stroke:var(--wn-ink)" stroke-width="2" stroke-linejoin="round"/></svg>`,
};
const WHATS_NEW = {
  '1.16': {
    art: 'widget',
    items: [
      ['music', 'Un widget nuevo', 'La portada en grande y los botones para cambiar de canción. Hazlo del tamaño que quieras.'],
      ['check', 'Elige varias a la vez', 'Marca varias canciones y llévalas de golpe a una playlist o a la cola.'],
      ['plus', 'Llena tus playlists en un momento', 'Desde la propia playlist, busca y añade todas las canciones que quieras.'],
      ['sort', 'Ordena sin complicaciones', 'Mantén pulsada una canción de tu playlist y muévela a su sitio.'],
      ['edit', 'Arregla tus canciones', 'Busca el título correcto y la portada, también en la música guardada en tu móvil.'],
    ],
  },
};
const verKey = v => { const m = /^(\d+)\.(\d+)/.exec(v || ''); return m ? [+m[1], +m[2]] : null; };
function whatsNew() {
  if (!NATIVE?.version) return;
  const cur = verKey(NATIVE.version()); if (!cur) return;
  let seen = null; try { seen = localStorage.getItem('jm:seenVer'); } catch { /* */ }
  const mark = () => { try { localStorage.setItem('jm:seenVer', `${cur[0]}.${cur[1]}`); } catch { /* */ } };
  // primera vez con esta función: si la app ya se usaba (hay estado guardado), es una actualización
  let used = false; try { used = !!(localStorage.getItem('vinilo:state') || localStorage.getItem('vinilo:theme') || localStorage.getItem('raspy:jf')); } catch { /* */ }
  const old = verKey(seen) || (used ? [cur[0], cur[1] - 1] : null);
  if (!old) return mark();   // instalación nueva: nada que contar
  if (cur[0] < old[0] || (cur[0] === old[0] && cur[1] <= old[1])) return mark();
  const notes = WHATS_NEW[`${cur[0]}.${cur[1]}`];
  mark();
  if (!notes) return;
  const box = document.createElement('div');
  box.className = 'wn-wrap';
  box.innerHTML = `<div class="wn-card" role="dialog" aria-label="Novedades">
    <div class="wn-hero">${notes.art ? WN_ART[notes.art] || '' : ''}</div>
    <div class="wn-head"><span class="wn-chip">Versión ${cur[0]}.${cur[1]}</span><h2>Novedades</h2></div>
    <div class="wn-list">${notes.items.map(([ic, t, d]) => `<div class="wn-item"><span class="wn-ic">${I(ic)}</span><div><b>${esc(t)}</b><p>${esc(d)}</p></div></div>`).join('')}</div>
    <button class="wn-ok">¡A escuchar!</button></div>`;
  document.body.appendChild(box);
  requestAnimationFrame(() => box.classList.add('in'));
  let closed = false;
  const close = () => { if (closed) return; closed = true; box.classList.remove('in'); box.classList.add('out'); setTimeout(() => box.remove(), 320); };
  pushOverlay('whatsnew', close);
  box.addEventListener('click', e => { if (e.target === box || e.target.closest('.wn-ok')) { haptic(); popOverlay('whatsnew'); } });
}

/* tienda (solo APK de Play): quitar anuncios (pago único) y propinas, con la facturación de Google Play */
const STORE = { ready: false, adsRemoved: false, products: [], privacy: false };
function readStore() { try { Object.assign(STORE, JSON.parse(NATIVE?.storeState?.() || '{}')); } catch { /* */ } }
window.__raspyStore = st => {
  const before = STORE.adsRemoved;
  try { Object.assign(STORE, typeof st === 'string' ? JSON.parse(st) : st); } catch { /* */ }
  if (!before && STORE.adsRemoved) toast('¡Gracias! Anuncios quitados para siempre', 'heartF', 3200);
  if (STORE.thanks) { toast('¡Muchas gracias por tu apoyo!', 'heartF', 3200); STORE.thanks = false; }
};
const price = id => STORE.products.find(p => p.id === id)?.price || '';
// Google Play solo cobra productos de precio fijo: «Otra cantidad» ofrece una escalera de importes
const TIPS = [['tip_small', 'Un café', '1,99 €'], ['tip_medium', 'Un desayuno', '4,99 €'], ['tip_large', 'Una comida', '9,99 €']];
const TIPS_MORE = [['tip_099', '0,99 €'], ['tip_299', '2,99 €'], ['tip_1999', '19,99 €'], ['tip_4999', '49,99 €']];
function supportSheet() {
  openSheet(`<div class="sgroup"><div class="s-title">Apoyar ${APP}<br><span style="font-weight:400">La app es gratis y hecha por una persona. Si te gusta, puedes invitarme a algo.</span></div>` +
    TIPS.map(([id, n, def]) => item('tip:' + id, 'heartF', n, `<span class="meta">${esc(price(id) || def)}</span>`)).join('') +
    item('more', 'plus', 'Otra cantidad') + '</div>' + cancelGroup,
  a => {
    if (a === 'more') return openSheet(`<div class="sgroup"><div class="s-title">Elige cuánto quieres aportar</div>` +
      TIPS_MORE.map(([id, def]) => item('tip:' + id, 'heartF', esc(price(id) || def))).join('') + '</div>' + cancelGroup,
    b => { closeSheet(); if (b.startsWith('tip:')) NATIVE?.buy?.(b.slice(4)); });
    closeSheet(); if (a.startsWith('tip:')) NATIVE?.buy?.(a.slice(4));
  });
}
/* música del dispositivo: interruptor y carpetas (Perfil) */
const sw = on => `<span class="switch${on ? ' on' : ''}" aria-hidden="true"><i></i></span>`;
async function reloadEverything(msg) {
  try { await loadLibrary(true); } catch (e) { return toast(e.message, 'alert'); }
  HOME = null; libSig = null;
  for (const pg of Object.values(STACKS).flat()) renderPage(pg);
  if (msg) toast(msg, 'music', 3000);
}
async function toggleLocal() {
  const on = !LOCAL.settings().on;
  if (on) {
    const p = await LOCAL.requestPermission();
    if (p !== 'granted') return toast('Sin permiso para leer la música. Actívalo en Ajustes → Apps → JellyMusic → Permisos.', 'alert', 4500);
  }
  LOCAL.setSettings({ on });
  await reloadEverything(on ? `${plural(LOCAL.songs().length, 'canción', 'canciones')} del dispositivo añadidas` : 'Música del dispositivo quitada');
}
function foldersSheet() {
  const all = LOCAL.folders(), sel = new Set(LOCAL.settings().folders || []);
  const render = () => {
    const none = !sel.size;
    const ck = on => on ? `<span style="margin-left:auto;color:var(--tint);display:flex">${I('check')}</span>` : '';
    return `<div class="sgroup"><div class="s-title">Carpetas con música<br><span style="font-weight:400">Elige de dónde leer las canciones</span></div>` +
      item('all', 'music', 'Todas las carpetas', ck(none)) +
      all.map((f, i) => item('f:' + i, 'list', esc(f.path.replace(/\/$/, '') || 'Almacenamiento'), `<span class="meta">${f.count}</span>${ck(sel.has(f.path))}`)).join('') +
      (all.length ? '' : '<div class="footnote">No se ha encontrado música en el dispositivo</div>') +
      '</div><div class="sgroup"><button class="item cancel" data-a="done">Listo</button></div>';
  };
  openSheet(render(), async a => {
    if (a === 'all') sel.clear();
    else if (a.startsWith('f:')) { const p = all[+a.slice(2)].path; sel.has(p) ? sel.delete(p) : sel.add(p); }
    if (a === 'done') { closeSheet(); LOCAL.setSettings({ folders: [...sel] }); return reloadEverything(`${plural(LOCAL.songs().length, 'canción', 'canciones')} del dispositivo`); }
    SH.innerHTML = render();
  });
}
function accountSheet() {
  const mode = document.documentElement.dataset.theme || 'system';
  const ck = m => m === mode ? `<span style="margin-left:auto;color:var(--tint);display:flex">${I('check')}</span>` : '';
  if (JFMODE) readStore();
  const who = LOCALONLY ? 'Música de este dispositivo' : JFMODE ? `${esc(JFB.session?.userName || JFB.session?.user || '')} · ${esc(JFB.session?.serverName || 'Jellyfin')}` : `${esc(ME?.email || ME?.username || '')} · Pocket ID`;
  const lset = LOCAL.settings(), lon = lset.on && LOCAL.permission() === 'granted';
  const localGroup = LOCAL.supported ? '<div class="sgroup">' +
    (LOCALONLY ? '' : item('local', 'music', 'Música del dispositivo', sw(lon))) +
    (lon || LOCALONLY ? item('folders', 'list', 'Carpetas', `<span class="meta">${lset.folders?.length ? plural(lset.folders.length, 'carpeta', 'carpetas') : 'Todas'}</span>`) : '') + '</div>' : '';
  const shop = JFMODE && NATIVE?.buy ? '<div class="sgroup">' +
    (STORE.adsRemoved ? item('noop', 'check', 'Sin anuncios', '<span class="meta">Comprado</span>') : item('noads', 'x', 'Quitar anuncios', `<span class="meta">${esc(price('remove_ads') || '0,99 €')}</span>`)) +
    item('support', 'heartF', `Apoyar ${APP}`) +
    (STORE.privacy ? item('privacy', 'info', 'Privacidad de los anuncios') : '') + '</div>' : '';
  openSheet(`<div class="sgroup"><div class="s-head"><span class="avatar" style="width:48px;height:48px;font-size:20px">${avatarInner()}</span><div class="r-text"><div class="r-title">${esc(ME?.name || '')}</div><div class="r-sub">${who}</div></div></div>
    ${item('t:system', 'auto', 'Apariencia automática', ck('system'))}${item('t:light', 'sun', 'Claro', ck('light'))}${item('t:dark', 'moon', 'Oscuro', ck('dark'))}</div>${localGroup}${shop}
    <div class="sgroup">${item('refresh', 'refresh', 'Actualizar biblioteca', `<span class="meta">${plural(L.songs.length, 'canción', 'canciones')}</span>`)}
    ${NATIVE?.checkUpdate && (!NATIVE.canUpdate || NATIVE.canUpdate()) ? item('ver', 'info', 'Buscar actualizaciones', `<span class="meta">v${esc(NATIVE.version())}</span>`) : NATIVE?.version ? item('noop', 'info', 'Versión', `<span class="meta">v${esc(NATIVE.version())}</span>`) : ''}
    ${LOCALONLY ? item('logout', 'logout', 'Conectar un servidor Jellyfin') : JFMODE ? item('logout', 'logout', 'Desconectar del servidor') : item('logout', 'logout', 'Cerrar sesión')}</div>` + cancelGroup,
  async a => {
    if (a.startsWith('t:')) { applyTheme(a.slice(2)); closeSheet(); }
    if (a === 'refresh') { closeSheet(); toast('Actualizando biblioteca…', 'refresh'); try { await loadLibrary(true); HOME = null; toast(plural(L.songs.length, 'canción', 'canciones'), 'check'); Object.values(STACKS).flat().forEach(p => renderPage(p)); } catch (e) { toast(e.message, 'alert'); } }
    if (a === 'ver') { closeSheet(); NATIVE?.checkUpdate?.(); }
    if (a === 'noads') { closeSheet(); NATIVE?.buy?.('remove_ads'); }
    if (a === 'support') supportSheet();
    if (a === 'local') { closeSheet(); toggleLocal(); }
    if (a === 'folders') foldersSheet();
    if (a === 'privacy') { closeSheet(); NATIVE?.privacyOptions?.(); }
    if (a === 'logout') {
      if (LOCALONLY) { JFB.logout(); return; }
      if (JFMODE) { if (await confirmDialog('¿Desconectar?', 'Tendrás que volver a conectar tu servidor.', 'Desconectar')) JFB.logout(); return; }
      if (NATIVE?.logout) NATIVE.logout(); else location.href = '/oauth2/sign_out?rd=' + encodeURIComponent('/');
    }
  });
}

/* ================================================================ arranque */
function nudge(sel, d) { const b = $(sel); b.classList.remove('nudge-l', 'nudge-r'); void b.offsetWidth; b.classList.add('nudge-' + d); }
function wire() {
  $('#mini-next').innerHTML = I('next');
  $('#pl-prev').innerHTML = I('prev'); $('#pl-next').innerHTML = I('next');
  $('#pl-more').innerHTML = I('more');
  $('#pl-lyrics').innerHTML = I('quote'); $('#pl-queue').innerHTML = I('list');
  $('#pl-shuffle').innerHTML = I('shuffle'); $('#pl-repeat').innerHTML = I('repeat');
  renderNav(); renderPlayerState();

  $('#mini-play').addEventListener('click', e => { e.stopPropagation(); togglePlay(); });
  $('#mini-next').addEventListener('click', e => { e.stopPropagation(); haptic(); next(); });
  $('#pl-play').addEventListener('click', togglePlay);
  $('#pl-next').addEventListener('click', () => { haptic(); nudge('#pl-next', 'r'); next(); });
  $('#pl-prev').addEventListener('click', () => { haptic(); nudge('#pl-prev', 'l'); prev(); });
  $('#pl-shuffle').addEventListener('click', toggleShuffle);
  $('#pl-repeat').addEventListener('click', cycleRepeat);
  $('#pl-lyrics').addEventListener('click', () => { haptic(); setMode('lyrics'); });
  $('#pl-queue').addEventListener('click', () => { haptic(); setMode('queue'); });
  $('#pl-sleep').innerHTML = I('timer') + '<i></i>';
  $('#pl-sleep').addEventListener('click', sleepSheet);
  $('#pl-compact').addEventListener('click', () => setMode('now'));
  $('#pl-fav').addEventListener('click', () => P.cur() && toggleFav(P.cur()));
  $('#pl-more').addEventListener('click', () => P.cur() && songMenu(P.cur(), { queueIndex: P.idx }));
  $('#pl-artist').addEventListener('click', () => { const s = P.cur(); const ar = s && L.artistByName.get((s.artists[0] || '').toLowerCase()); if (ar) closeOverlaysThen(() => go(`#/artist/${ar.id}`)); });
  $('.grabber').addEventListener('click', closePlayer);
  // el botón de minimizar solo en la web con ratón (en el móvil se baja deslizando o con el asa)
  if (!NATIVE && matchMedia('(hover: hover) and (pointer: fine)').matches) document.documentElement.classList.add('has-min');
  $('#pl-min').innerHTML = I('chevD');
  $('#pl-min').addEventListener('click', () => { haptic(); closePlayer(); });

  if (!NATIVE && 'mediaSession' in navigator) {
    const ms = navigator.mediaSession;
    ms.setActionHandler('play', () => { if (!P.playing) togglePlay(); });
    ms.setActionHandler('pause', () => { if (P.playing) togglePlay(); });
    ms.setActionHandler('nexttrack', () => next());
    ms.setActionHandler('previoustrack', prev);
    try { ms.setActionHandler('seekto', d => seek(d.seekTime)); } catch { /* */ }
  }
  document.addEventListener('keydown', e => {
    if (e.target.closest('input, textarea, select') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
    else if (e.key === 'ArrowRight') seek(P.pos + 5);
    else if (e.key === 'ArrowLeft') seek(P.pos - 5);
    else if (e.key === 'Escape' && overlays.length) history.back();
    else if (e.key === '/') { e.preventDefault(); switchTab('search'); }
  });
  // con el teclado abierto, el dock estorba: se oculta
  window.visualViewport?.addEventListener('resize', () => { $('#dock').style.display = visualViewport.height < innerHeight * .75 ? 'none' : ''; });
  addEventListener('resize', () => setTab(curTab));
  // si la foto de Pocket ID no carga, la inicial
  document.addEventListener('error', e => { if (e.target.matches?.('.avatar img')) { if (ME) ME.avatar = false; e.target.replaceWith(document.createTextNode((ME?.name || '·')[0].toUpperCase())); } }, true);
  addEventListener('pagehide', () => saveState());
  document.addEventListener('touchstart', () => {}, { passive: true });   // activa :active en móviles
  document.addEventListener('dragstart', e => e.preventDefault());   // el arrastre nativo de imágenes cancelaría los gestos
  if ('serviceWorker' in navigator && !NATIVE && !JFMODE) navigator.serviceWorker.register('/sw.js').catch(() => {});
}

let libReady;
const START_PLAYER = new URLSearchParams(location.search).has('player');
if (START_PLAYER) history.replaceState(null, '', location.pathname + location.hash);
(async function boot() {
  wire();
  syncBars();
  if (JFMODE && !JFB.session) { JFB.showConnect(); NATIVE?.reveal?.(); return; }
  setTimeout(checkLibrary, 8000);
  libReady = loadLibrary().catch(e => { const view = topPage()?.body || document.body; view.innerHTML = `<div class="empty" style="margin-top:20vh">${I('alert')}<b>No se pudo cargar la biblioteca</b>${esc(e.message)}<br><br><button class="btn solid" id="retry-lib">Reintentar</button></div>`; $('#retry-lib')?.addEventListener('click', () => location.reload()); throw e; });
  api('/api/me').then(me => {
    ME = me; window.__me = me; $$('[data-account]').forEach(b => { b.innerHTML = avatarInner(); });
    let local = null; try { local = localStorage.getItem('vinilo:theme'); } catch { /* */ }
    if (me.theme && !local && me.theme !== document.documentElement.dataset.theme) applyTheme(me.theme, false);
  }).catch(() => {});
  const h = location.hash || '#/home';
  curTab = { library: 'library', downloads: 'downloads', search: 'search' }[h.split('/')[1]] || 'home';
  setTab(curTab);
  queueNav(async () => { const pg = makePage(h, curTab); STACKS[curTab].push(pg); pg.el.classList.remove('off'); await renderPage(pg); });
  try { await libReady; } catch { NATIVE?.reveal?.(); return; }
  await restoreState();
  if (!START_PLAYER) setTimeout(whatsNew, 700);   // novedades tras actualizar (si se abrió desde el widget, la próxima vez)
  if (START_PLAYER) {   // abierta desde un widget: el reproductor ya está arriba cuando se ve la app
    if (P.cur()) openPlayer(null, true);
    requestAnimationFrame(() => requestAnimationFrame(() => NATIVE?.reveal?.()));
  }
})();
