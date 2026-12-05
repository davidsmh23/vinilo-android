/* JellyMusic — música del dispositivo (solo en las APK, a través de window.ViniloNative).
 *
 * - Con Jellyfin: si el usuario lo activa (Perfil → «Música del dispositivo»), las canciones locales se
 *   mezclan con las del servidor como si fueran una sola biblioteca (mismos artistas, álbumes y géneros).
 *   Si una canción está en los dos sitios, se queda la de Jellyfin (tiene reproducciones y favoritos).
 * - Sin Jellyfin (versión de Play, «Usar solo la música de este dispositivo»): LOCAL.api() hace de servidor
 *   completo, con favoritos, reproducciones y playlists guardados en el móvil.
 * Ajustes: localStorage «jm:local» = { on, folders: [] } (lista vacía = todas las carpetas).
 */
window.LOCAL = (() => {
  const N = window.ViniloNative || null;
  const supported = !!(N && N.localSongs);
  const HOST = 'https://jm.local';
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* */ } };
  const settings = () => Object.assign({ on: false, folders: [] }, read('jm:local', {}));
  const setSettings = s => write('jm:local', Object.assign(settings(), s));
  const stats = read('jm:lstats', {});        // id -> { f: favorito, p: reproducciones, l: última vez (ISO) }
  const saveStats = () => write('jm:lstats', stats);
  const st = id => (stats[id] = stats[id] || {});
  const isLocal = id => typeof id === 'string' && id.startsWith('loc');
  const mid = id => id.slice(3);

  // ---------------------------------------------------------------- permisos (Android pide READ_MEDIA_AUDIO)
  let permWait = null;
  window.__localPerm = state => { const w = permWait; permWait = null; w?.(state); };
  function permission() { try { return N.localPermission(); } catch { return 'denied'; } }
  function requestPermission() {
    if (permission() === 'granted') return Promise.resolve('granted');
    return new Promise(res => { permWait = res; N.requestLocalPermission(); });
  }

  // ---------------------------------------------------------------- canciones del dispositivo
  const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };
  const splitArtists = a => (a || '').split(/\s*(?:;|\/|,| feat\.? | ft\.? )\s*/i).map(x => x.trim()).filter(Boolean);
  function songs() {
    if (!supported || permission() !== 'granted') return [];
    let raw = [];
    try { raw = JSON.parse(N.localSongs(JSON.stringify(settings().folders || [])) || '[]'); } catch { return []; }
    return raw.map(r => {
      const id = 'loc' + r.id, x = stats[id] || {};
      const unknown = !r.artist || r.artist === '<unknown>';
      const artists = unknown ? [] : splitArtists(r.artist);
      const albumArtist = (r.albumArtist && r.albumArtist !== '<unknown>') ? r.albumArtist : (artists[0] || '');
      const album = r.album || '';
      return {
        id, local: true, uri: r.uri, title: r.title || 'Sin título', artists, artist: artists.join(', ') || 'Artista desconocido', album, albumId: null, albumArtist,
        duration: (r.duration || 0) / 1000, img: true, art: true, it: '', year: r.year || null, track: r.track ? r.track % 1000 : null,
        disc: r.track > 1000 ? Math.floor(r.track / 1000) : null, genres: r.genre ? [r.genre] : [],
        added: r.added ? new Date(r.added * 1000).toISOString() : '', fav: !!x.f, plays: x.p || 0, lastPlayed: x.l || null, lyrics: false,
      };
    });
  }
  function sig() { try { return N.localSig(JSON.stringify(settings().folders || [])); } catch { return ''; } }
  function folders() { try { return JSON.parse(N.localFolders() || '[]'); } catch { return []; } }

  // ---------------------------------------------------------------- agrupar (artistas, álbumes, géneros) como el servidor
  function group(songs) {
    const byId = new Map(songs.map(s => [s.id, s])), albums = new Map(), artists = new Map(), genres = new Map();
    for (const s of songs) {
      if (s.album) {
        const k = 'al' + hash((s.albumArtist + '\u0000' + s.album).toLowerCase()); s.albumId = k;
        let a = albums.get(k);
        if (!a) albums.set(k, a = { id: k, name: s.album, artist: s.albumArtist, year: s.year, songs: [], cover: null, added: s.added });
        a.songs.push(s.id); if (!a.cover && s.art !== false) a.cover = s.id; a.year = a.year || s.year; if (s.added > a.added) a.added = s.added;
      } else s.albumId = null;
      for (const n of s.artists?.length ? s.artists : ['Desconocido']) {
        const k = 'ar' + hash(n.toLowerCase()); let r = artists.get(k);
        if (!r) artists.set(k, r = { id: k, name: n, songs: [], cover: null });
        r.songs.push(s.id); if (!r.cover && s.art !== false) r.cover = s.id;
      }
      for (const g of s.genres || []) {
        const k = 'ge' + hash(g.toLowerCase()); let x = genres.get(k);
        if (!x) genres.set(k, x = { id: k, name: g, songs: [], cover: null });
        x.songs.push(s.id); if (!x.cover && s.art !== false) x.cover = s.id;
      }
    }
    const ord = ids => ids.sort((a, b) => ((byId.get(a).disc || 0) - (byId.get(b).disc || 0)) || ((byId.get(a).track || 0) - (byId.get(b).track || 0)) || byId.get(a).title.localeCompare(byId.get(b).title));
    for (const a of albums.values()) ord(a.songs);
    const byName = (a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    return { songs, albums: [...albums.values()], artists: [...artists.values()].sort(byName), genres: [...genres.values()].sort(byName), t: Date.now() / 1000 };
  }

  // Mezcla la biblioteca del servidor con la local. Las del servidor llevan s.art = tiene carátula (ver loadLibrary).
  const key = s => `${(s.title || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')}|${(s.artists?.[0] || s.artist || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')}`;
  function merge(server) {
    const local = songs(); if (!local.length) return server;
    const seen = new Set(server.songs.map(key));
    const extra = local.filter(s => !seen.has(key(s)));
    for (const s of server.songs) if (s.art === undefined) s.art = s.img;
    return group([...server.songs, ...extra]);
  }

  // ---------------------------------------------------------------- letras (LRCLIB)
  const parseLrc = txt => {
    const out = [];
    for (const raw of txt.split(/\r?\n/)) {
      let line = raw.trim(); const ts = []; let m;
      while ((m = /^\[(\d+):(\d+(?:\.\d+)?)\](.*)$/.exec(line))) { ts.push(+m[1] * 60 + +m[2]); line = m[3]; }
      for (const t of ts) out.push({ t, text: line.trim() });
    }
    return out.sort((a, b) => a.t - b.t);
  };
  const lyrCache = new Map();
  async function lyrics(s) {
    if (lyrCache.has(s.id)) return lyrCache.get(s.id);
    let res = null;
    try {
      const q = new URLSearchParams({ track_name: s.title, artist_name: s.artists[0] || s.albumArtist || '', ...(s.album ? { album_name: s.album } : {}), ...(s.duration ? { duration: Math.round(s.duration) } : {}) });
      let d = null;
      const r = await fetch('https://lrclib.net/api/get?' + q);
      if (r.ok) d = await r.json();
      else {
        const r2 = await fetch('https://lrclib.net/api/search?' + new URLSearchParams({ track_name: s.title, artist_name: s.artists[0] || '' }));
        const arr = r2.ok ? await r2.json() : [];
        d = arr.find(x => !s.duration || Math.abs((x.duration || 0) - s.duration) < 6) || null;
      }
      if (d?.syncedLyrics) { const lines = parseLrc(d.syncedLyrics); if (lines.length) res = { source: 'LRCLIB', synced: true, lines }; }
      if (!res && d?.plainLyrics) res = { source: 'LRCLIB', synced: false, lines: d.plainLyrics.split(/\r?\n/).map(text => ({ t: null, text })) };
      if (!res && d?.instrumental) res = { source: 'LRCLIB', synced: false, instrumental: true, lines: [] };
    } catch { /* sin conexión */ }
    res = res || { lines: [], synced: false, source: null };
    lyrCache.set(s.id, res);
    return res;
  }

  // ---------------------------------------------------------------- peticiones nativas (Deezer no admite CORS)
  const httpWait = new Map(); let httpSeq = 0;
  window.__http = (id, ok, data) => { const w = httpWait.get(id); httpWait.delete(id); w?.(ok, data); };
  function nativeGet(url, binary = false) {
    if (!N?.httpGet) return Promise.reject(new Error('Solo disponible en la app'));
    return new Promise((res, rej) => {
      const id = ++httpSeq; httpWait.set(id, (ok, data) => (ok ? res(data) : rej(new Error('Sin conexión con el buscador'))));
      N.httpGet(id, url, binary);
      setTimeout(() => { if (httpWait.has(id)) { httpWait.delete(id); rej(new Error('El buscador no responde')); } }, 20000);
    });
  }
  // Coincidencias: Deezer, con el mismo filtrado por artista que Tapedeck (music-dw/app/jobs.py, find_suggestions)
  async function suggest({ title, artist }) {
    const artistC = (artist || '').replace(/\s+(?:feat\.?|ft\.?|featuring)\s.*$/i, '').trim() || artist || '';
    const q = [artistC, title].filter(Boolean).join(' ') || artistC || title;
    if (!q) return [];
    const d = JSON.parse(await nativeGet('https://api.deezer.com/search?' + new URLSearchParams({ q, limit: 20 })));
    const fold = x => x.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();   // «Rocío» = «Rocio» (Deezer quita tildes)
    const a = fold(artistC), out = [], seen = new Set();
    for (const r of d.data || []) {
      const ra = (r.artist?.name || '').trim(), rf = fold(ra);
      if (a && ra && !a.includes(rf) && !rf.includes(a)) continue;
      const alb = r.album || {}, k = `${r.title}|${ra}|${alb.title}`;
      if (seen.has(k)) continue; seen.add(k);
      out.push({ title: r.title || '', artist: ra, album: alb.title || '', cover: alb.cover_xl || alb.cover_big || alb.cover_medium || '' });
      if (out.length >= 6) break;
    }
    return out;
  }

  // ---------------------------------------------------------------- editar una canción del dispositivo (etiquetas del archivo)
  const editWait = new Map(); let editSeq = 0;
  window.__localEdit = (id, ok, err) => { const w = editWait.get(id); editWait.delete(id); w?.(ok, err); };
  async function edit(s, { title, artist, album }, cover) {
    if (!N?.editLocal) throw new Error('Solo se puede editar desde la app');
    const b64 = cover ? (cover.data || await nativeGet(cover.url, true)) : '';
    return new Promise((res, rej) => {
      const id = ++editSeq; editWait.set(id, (ok, err) => (ok ? res(true) : rej(new Error(err || 'No se pudo modificar el archivo'))));
      N.editLocal(id, mid(s.id), JSON.stringify({ title, artist, album, cover: b64 }));   // Android pide permiso para ese archivo
    });
  }

  // ---------------------------------------------------------------- playlists del dispositivo (solo en «solo local»)
  const pls = () => read('jm:lpl', []);   // [{ id, name, ids: [] }]
  const savePls = v => write('jm:lpl', v);

  // ---------------------------------------------------------------- API (misma forma que el servidor)
  let LIBRARY = null;
  async function api(path, { method = 'GET', body } = {}, onlyLocal = false) {
    const [p] = path.split('?'), [a, b, c] = p.split('/').filter(Boolean).slice(1);
    const song = id => LIBRARY?.byId?.get(id) || null;
    if (a === 'me') return { name: 'Tú', username: 'local', avatar: false, local: true };
    if (a === 'prefs') return { ok: true };
    if (a === 'library' && b === 'sig') return { sig: sig(), busy: false };
    if (a === 'library') { const g = group(songs()); LIBRARY = { byId: new Map(g.songs.map(s => [s.id, s])) }; return g; }
    if (a === 'fav') { st(b).f = method === 'POST'; saveStats(); return { ok: true, fav: method === 'POST' }; }
    if (a === 'played') { const x = st(b); x.p = (x.p || 0) + 1; x.l = new Date().toISOString(); saveStats(); return { ok: true }; }
    if (a === 'song') { const s = window.__libSong?.(b); if (!s) throw new Error('Canción no encontrada'); return { ...s, it: '' }; }
    if (a === 'lyrics') { const s = window.__libSong?.(b); return s ? lyrics(s) : { lines: [], synced: false }; }
    if (a === 'playlists' && onlyLocal) {
      const list = pls();
      if (!b && method === 'GET') return list.map(x => ({ id: x.id, name: x.name, count: x.ids.length, img: false }));
      if (!b && method === 'POST') { const x = { id: 'lp' + Date.now().toString(36), name: body.name, ids: body.ids || [] }; list.push(x); savePls(list); return { id: x.id }; }
      const x = list.find(y => y.id === b); if (!x) throw new Error('Playlist no encontrada');
      if (!c && method === 'GET') return { items: x.ids.map((id, i) => window.__libSong?.(id) && { ...window.__libSong(id), entryId: id + '@' + i }).filter(Boolean), editable: true };
      if (!c && method === 'PATCH') { x.name = body.name; savePls(list); return { ok: true }; }
      if (!c && method === 'DELETE') { savePls(list.filter(y => y !== x)); return { ok: true }; }
      if (c === 'items' && method === 'POST') { x.ids.push(...body.ids); savePls(list); return { ok: true }; }
      if (c === 'items' && method === 'DELETE') { const drop = new Set(body.entryIds.map(e => +e.split('@')[1])); x.ids = x.ids.filter((_, i) => !drop.has(i)); savePls(list); return { ok: true }; }
      if (c === 'order') { x.ids = body.ids; savePls(list); return { ok: true }; }
    }
    throw new Error('Función no disponible con la música del dispositivo');
  }

  return {
    supported, settings, setSettings, permission, requestPermission, songs, folders, group, merge, api, isLocal, sig,
    nativeGet, suggest, edit, canEdit: () => !!N?.editLocal,
    enabled: () => supported && settings().on && permission() === 'granted',
    img: (id, size = 300) => `${HOST}/art/${mid(id)}?s=${size}`,
    nativeArt: id => `content://media/external/audio/media/${mid(id)}/albumart`,
  };
})();
