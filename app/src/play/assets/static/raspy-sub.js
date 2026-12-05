/* JellyMusic — servidores Navidrome (y compatibles con la API de Subsonic/OpenSubsonic) para la versión de Play.
 * Misma forma de datos que el servidor de Vinilo/Jellyfin: raspy-jf.js le pasa las peticiones cuando la sesión es
 * de tipo «subsonic». Autenticación por token (md5(contraseña + sal)): la contraseña no se guarda.
 */
window.SUBB = (() => {
  const CLIENT = 'JellyMusic', API = '1.16.1';

  // ---------------------------------------------------------------- md5 (para el token de Subsonic)
  function md5(str) {
    const k = [], s = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
    for (let i = 0; i < 64; i++) k[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0;
    const bytes = new TextEncoder().encode(str), len = bytes.length;
    const n = (((len + 8) >> 6) + 1) * 16, w = new Array(n).fill(0);
    for (let i = 0; i < len; i++) w[i >> 2] |= bytes[i] << ((i % 4) * 8);
    w[len >> 2] |= 0x80 << ((len % 4) * 8);
    w[n - 2] = (len * 8) >>> 0; w[n - 1] = Math.floor(len / 0x20000000);
    let [a0, b0, c0, d0] = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
    for (let j = 0; j < n; j += 16) {
      let [a, b, c, d] = [a0, b0, c0, d0];
      for (let i = 0; i < 64; i++) {
        let f, g;
        if (i < 16) { f = (b & c) | (~b & d); g = i; } else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; }
        else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) % 16; } else { f = c ^ (b | ~d); g = (7 * i) % 16; }
        const tmp = d; d = c; c = b;
        const x = (a + f + k[i] + w[j + g]) | 0, r = s[(i >> 4) * 4 + (i % 4)];
        b = (b + ((x << r) | (x >>> (32 - r)))) | 0; a = tmp;
      }
      a0 = (a0 + a) | 0; b0 = (b0 + b) | 0; c0 = (c0 + c) | 0; d0 = (d0 + d) | 0;
    }
    return [a0, b0, c0, d0].map(v => [0, 8, 16, 24].map(sh => ((v >>> sh) & 255).toString(16).padStart(2, '0')).join('')).join('');
  }
  const salt = () => [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');

  // ---------------------------------------------------------------- peticiones
  const authQs = S => `u=${encodeURIComponent(S.user)}&t=${S.t}&s=${S.s}&v=${API}&c=${CLIENT}`;
  async function call(S, method, params = {}) {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v == null) continue;
      if (Array.isArray(v)) v.forEach(x => q.append(k, x)); else q.append(k, v);
    }
    let r;
    try { r = await fetch(`${S.server}/rest/${method}.view?${authQs(S)}&f=json&${q}`); } catch { throw new Error('No se puede conectar con el servidor'); }
    if (!r.ok) throw new Error(`El servidor respondió ${r.status}`);
    const d = (await r.json())['subsonic-response'] || {};
    if (d.status !== 'ok') {
      const e = new Error(d.error?.code === 40 || d.error?.code === 41 ? 'Usuario o contraseña incorrectos' : (d.error?.message || 'Error del servidor'));
      e.code = d.error?.code; throw e;
    }
    return d;
  }

  /** ¿Hay un servidor Subsonic (Navidrome…) en esa dirección? No hace falta usuario: responde con un error «falta u». */
  async function probe(url) {
    const r = await fetch(`${url}/rest/ping.view?f=json&v=${API}&c=${CLIENT}`);
    const d = (await r.json())['subsonic-response'];
    if (!d) throw new Error('no es Subsonic');
    const name = d.type ? d.type[0].toUpperCase() + d.type.slice(1) : 'Subsonic';
    return { url, info: { ServerName: name, Version: d.serverVersion || d.version, ProductName: name }, subsonic: true };
  }

  async function login(url, user, pass, serverName) {
    const s = salt(), S = { type: 'subsonic', server: url, user, s, t: md5(pass + s), serverName: serverName || 'Navidrome' };
    await call(S, 'ping');
    return S;
  }

  // ---------------------------------------------------------------- biblioteca (misma forma que el servidor de Vinilo)
  const COVER = new Map();   // id de canción -> id de carátula
  const song = x => {
    const artists = x.artists?.length ? x.artists.map(a => a.name) : (x.artist ? [x.artist] : []);
    if (x.coverArt) COVER.set(x.id, x.coverArt);
    return {
      id: x.id, title: x.title || '', artists, artist: x.displayArtist || artists.join(', '), album: x.album || '',
      albumArtist: x.displayAlbumArtist || x.albumArtists?.[0]?.name || artists[0] || '', duration: x.duration || 0,
      img: !!x.coverArt, art: !!x.coverArt, it: '', year: x.year || null, track: x.track || null, disc: x.discNumber || null,
      genres: x.genres?.length ? x.genres.map(g => g.name) : (x.genre ? [x.genre] : []), added: x.created || '',
      fav: !!x.starred, plays: x.playCount || 0, lastPlayed: x.played || null, lyrics: false,
    };
  };
  let LIB = new Map();
  async function library(S) {
    const songs = [];
    for (let off = 0; ; off += 500) {   // search3 con consulta vacía = todas las canciones (por páginas)
      const d = await call(S, 'search3', { query: '', songCount: 500, songOffset: off, artistCount: 0, albumCount: 0 });
      const page = d.searchResult3?.song || [];
      songs.push(...page.map(song));
      if (page.length < 500) break;
    }
    const g = window.LOCAL.group(songs);
    LIB = new Map(g.songs.map(s => [s.id, s]));
    return g;
  }

  // ---------------------------------------------------------------- letras: OpenSubsonic, Subsonic clásico y LRCLIB
  const lyrCache = new Map();
  async function lyrics(S, id) {
    if (lyrCache.has(id)) return lyrCache.get(id);
    let res = null;
    try {
      const d = await call(S, 'getLyricsBySongId', { id });
      const L = (d.lyricsList?.structuredLyrics || []).sort((a, b) => (b.synced ? 1 : 0) - (a.synced ? 1 : 0))[0];
      if (L?.line?.length) res = { source: 'Navidrome', synced: !!L.synced, lines: L.line.map(l => ({ t: L.synced && l.start != null ? l.start / 1000 : null, text: l.value || '' })) };
    } catch { /* servidor sin la extensión songLyrics */ }
    const s = LIB.get(id) || window.__libSong?.(id);
    if (!res && s) {
      try {
        const d = await call(S, 'getLyrics', { artist: s.artists[0] || s.artist, title: s.title });
        if (d.lyrics?.value) res = { source: 'Navidrome', synced: false, lines: d.lyrics.value.split(/\r?\n/).map(text => ({ t: null, text })) };
      } catch { /* */ }
    }
    if (!res && s && window.LOCAL) res = await window.LOCAL.api(`/api/lyrics/${id}`).catch(() => null);   // LRCLIB
    res = res || { lines: [], synced: false, source: null };
    lyrCache.set(id, res);
    return res;
  }

  // ---------------------------------------------------------------- API (misma forma que el servidor)
  async function api(S, path, { method = 'GET', body } = {}) {
    const [p] = path.split('?'), [a, b, c] = p.split('/').filter(Boolean).slice(1);
    if (a === 'me' && !b) return { name: S.user, username: S.user, avatar: false, server: S.serverName };
    if (a === 'prefs') return { ok: true };
    if (a === 'library' && b === 'sig') { const d = await call(S, 'getScanStatus'); return { sig: `${d.scanStatus?.count || 0}:${d.scanStatus?.lastScan || ''}`, busy: !!d.scanStatus?.scanning }; }
    if (a === 'library') return library(S);
    if (a === 'song') { const d = await call(S, 'getSong', { id: b }); return song(d.song); }
    if (a === 'fav') { await call(S, method === 'POST' ? 'star' : 'unstar', { id: b }); return { ok: true, fav: method === 'POST' }; }
    if (a === 'played') { await call(S, 'scrobble', { id: b, submission: true }); return { ok: true }; }
    if (a === 'lyrics') return lyrics(S, b);
    if (a === 'playlists') {
      if (!b && method === 'GET') {
        const d = await call(S, 'getPlaylists');
        return (d.playlists?.playlist || []).map(x => ({ id: x.id, name: x.name, count: x.songCount || 0, img: false }));
      }
      if (!b && method === 'POST') { const d = await call(S, 'createPlaylist', { name: body.name, songId: body.ids || [] }); return { id: d.playlist?.id }; }
      if (b && !c && method === 'GET') {
        const d = await call(S, 'getPlaylist', { id: b });
        const pl = d.playlist || {};
        return { items: (pl.entry || []).map((x, i) => Object.assign(song(x), { entryId: String(i) })), editable: !pl.owner || pl.owner === S.user };
      }
      if (b && !c && method === 'PATCH') { await call(S, 'updatePlaylist', { playlistId: b, name: body.name }); return { ok: true }; }
      if (b && !c && method === 'DELETE') { await call(S, 'deletePlaylist', { id: b }); return { ok: true }; }
      if (c === 'items' && method === 'POST') { await call(S, 'updatePlaylist', { playlistId: b, songIdToAdd: body.ids }); return { ok: true }; }
      if (c === 'items' && method === 'DELETE') { await call(S, 'updatePlaylist', { playlistId: b, songIndexToRemove: body.entryIds }); return { ok: true }; }
      if (c === 'order') { await call(S, 'createPlaylist', { playlistId: b, songId: body.ids }); return { ok: true }; }   // reescribe la lista en el orden nuevo
    }
    throw new Error('Función no disponible con este servidor');
  }

  const cover = (S, id, size) => `${S.server}/rest/getCoverArt.view?${authQs(S)}&id=${encodeURIComponent(COVER.get(id) || id)}&size=${size}`;
  return {
    md5, probe, login, api,
    img: (S, id, size = 300) => cover(S, id, size),
    stream: (S, id) => `${S.server}/rest/stream.view?${authQs(S)}&id=${encodeURIComponent(id)}`,
    nativeAuth: S => authQs(S),   // para el servicio de audio (marcar como escuchada)
  };
})();
