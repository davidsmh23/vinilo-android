/* JellyMusic — modo «Jellyfin directo» (versión de Google Play).
 * La app no usa ningún servidor propio: habla con el Jellyfin de cada usuario. Este módulo emula las rutas
 * /api/* que usa app.js (biblioteca, playlists, favoritos, letras…) llamando a la API de Jellyfin con la
 * sesión del usuario, y muestra la pantalla para conectarse (URL + usuario/contraseña o Quick Connect).
 * Se carga solo si window.RASPY_MODE === 'jellyfin' (lo pone mode.js en la APK de Play). */
'use strict';
window.JFB = (() => {
  const VER = '1.0';
  const K = 'raspy:jf';
  const load = () => { try { return JSON.parse(localStorage.getItem(K) || 'null'); } catch { return null; } };
  let S = load();   // { server, token, userId, userName, serverName }
  const devId = (() => { try { let d = localStorage.getItem('raspy:dev'); if (!d) { d = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()).replace(/-/g, ''); localStorage.setItem('raspy:dev', d); } return d; } catch { return 'raspy'; } })();
  const TICKS = 1e7;
  const authHeader = tok => `MediaBrowser Client="JellyMusic", Device="${navigator.userAgent.includes('Android') ? 'Android' : 'Web'}", DeviceId="${devId}", Version="${VER}"${tok ? `, Token="${tok}"` : ''}`;

  async function jf(path, { method = 'GET', params, body, server = S?.server, token = S?.token } = {}) {
    let url = server + path;
    if (params) url += (url.includes('?') ? '&' : '?') + new URLSearchParams(Object.entries(params).filter(([, v]) => v != null)).toString();
    let r;
    try {
      r = await fetch(url, { method, headers: { Authorization: authHeader(token), 'Content-Type': 'application/json' }, body: body !== undefined ? JSON.stringify(body) : undefined });
    } catch { throw new Error('No se puede conectar con el servidor'); }
    if (r.status === 401 && token) { logout(); throw new Error('La sesión ha caducado'); }
    if (!r.ok) throw new Error(`Jellyfin respondió ${r.status}`);
    const t = await r.text();
    return t ? JSON.parse(t) : null;
  }

  // ---------------------------------------------------------------- biblioteca (misma forma que el servidor de Vinilo)
  const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };
  const song = it => {
    const artists = it.Artists?.length ? it.Artists : (it.AlbumArtist ? [it.AlbumArtist] : []);
    const album = it.Album || '', albumArtist = it.AlbumArtist || artists[0] || '', ud = it.UserData || {}, tag = it.ImageTags?.Primary || it.AlbumPrimaryImageTag || '';
    return {
      id: it.Id, title: it.Name || '', artists, artist: artists.join(', '), album, albumId: album ? 'al' + hash((albumArtist + '\u0000' + album).toLowerCase()) : null,
      albumArtist, duration: Math.round((it.RunTimeTicks || 0) / TICKS * 100) / 100,
      img: !!tag, it: tag.slice(0, 10), imgItem: it.ImageTags?.Primary ? it.Id : (it.AlbumPrimaryImageTag ? it.AlbumId : null),
      year: it.ProductionYear, track: it.IndexNumber, disc: it.ParentIndexNumber, genres: it.Genres || [], added: it.DateCreated || '',
      fav: !!ud.IsFavorite, plays: ud.PlayCount || 0, lastPlayed: ud.LastPlayedDate || null, lyrics: !!it.HasLyrics,
    };
  };
  let LIB = null;
  async function library() {
    const songs = [];
    for (let start = 0; ; start += 2000) {   // por páginas: bibliotecas grandes sin una sola respuesta enorme
      const p = await jf('/Items', { params: { userId: S.userId, IncludeItemTypes: 'Audio', Recursive: true, Fields: 'DateCreated,Genres', EnableUserData: true, SortBy: 'SortName', StartIndex: start, Limit: 2000, EnableImageTypes: 'Primary', ImageTypeLimit: 1 } });
      songs.push(...(p.Items || []).map(song));
      if (start + 2000 >= (p.TotalRecordCount || 0)) break;
    }
    const byId = new Map(songs.map(s => [s.id, s])), albums = new Map(), artists = new Map(), genres = new Map();
    for (const s of songs) {
      if (s.albumId) {
        let a = albums.get(s.albumId);
        if (!a) albums.set(s.albumId, a = { id: s.albumId, name: s.album, artist: s.albumArtist, year: s.year, songs: [], cover: null, added: s.added });
        a.songs.push(s.id); if (!a.cover && s.img) a.cover = s.id; a.year = a.year || s.year; if (s.added > a.added) a.added = s.added;
      }
      for (const n of s.artists.length ? s.artists : ['Desconocido']) {
        const k = 'ar' + hash(n.toLowerCase()); let r = artists.get(k);
        if (!r) artists.set(k, r = { id: k, name: n, songs: [], cover: null });
        r.songs.push(s.id); if (!r.cover && s.img) r.cover = s.id;
      }
      for (const g of s.genres) {
        const k = 'ge' + hash(g.toLowerCase()); let x = genres.get(k);
        if (!x) genres.set(k, x = { id: k, name: g, songs: [], cover: null });
        x.songs.push(s.id); if (!x.cover && s.img) x.cover = s.id;
      }
    }
    const ord = ids => ids.sort((a, b) => ((byId.get(a).disc || 0) - (byId.get(b).disc || 0)) || ((byId.get(a).track || 0) - (byId.get(b).track || 0)) || byId.get(a).title.localeCompare(byId.get(b).title));
    for (const a of albums.values()) ord(a.songs);
    LIB = byId;
    const byName = (a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    return { songs, albums: [...albums.values()], artists: [...artists.values()].sort(byName), genres: [...genres.values()].sort(byName), t: Date.now() / 1000 };
  }

  // ---------------------------------------------------------------- letras: Jellyfin y, si no hay, LRCLIB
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
  async function lyrics(id) {
    if (lyrCache.has(id)) return lyrCache.get(id);
    const s = LIB?.get(id); let res = null;
    if (s?.lyrics) {
      try {
        const r = await jf(`/Audio/${id}/Lyrics`);
        const ls = r?.Lyrics || [];
        if (ls.length) res = { source: 'Jellyfin', synced: ls.some(l => l.Start != null), lines: ls.map(l => ({ t: l.Start != null ? l.Start / TICKS : null, text: l.Text || '' })) };
      } catch { /* sin letra en Jellyfin */ }
    }
    if (!res && s) {
      try {
        const q = new URLSearchParams({ track_name: s.title, artist_name: s.artists[0] || s.albumArtist, ...(s.album ? { album_name: s.album } : {}), ...(s.duration ? { duration: Math.round(s.duration) } : {}) });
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
      } catch { /* sin conexión con LRCLIB */ }
    }
    res = res || { lines: [], synced: false, source: null };
    lyrCache.set(id, res);
    return res;
  }

  // ---------------------------------------------------------------- playlists
  const PLAY_FIELDS = { Fields: 'DateCreated,Genres', EnableUserData: true };
  async function playlistEditable(pid) {
    try {
      const p = await jf(`/Playlists/${pid}`);
      const me = S.userId.replace(/-/g, '');
      return p.OpenAccess === true || (p.OwnerUserId || '').replace(/-/g, '') === me || (p.Shares || []).some(x => (x.UserId || '').replace(/-/g, '') === me && x.CanEdit);
    } catch { return true; }
  }
  async function reorder(pid, order) {   // con la sesión del usuario, Move funciona: un movimiento por cambio
    for (let guard = 0; guard < order.length; guard++) {
      const cur = (await jf(`/Playlists/${pid}/Items`, { params: { userId: S.userId } })).Items || [];
      const k = cur.findIndex((it, i) => it.Id !== order[i]);
      if (k < 0) return;
      const moving = cur.find((it, i) => i >= k && it.Id === order[k]);
      if (!moving) return;
      await jf(`/Playlists/${pid}/Items/${moving.PlaylistItemId}/Move/${k}`, { method: 'POST' });
    }
  }

  // ---------------------------------------------------------------- las rutas /api/* que usa app.js
  async function api(path, { method = 'GET', body } = {}) {
    if (S?.local) return window.LOCAL.api(path, { method, body }, true);   // sin servidor: todo lo responde el móvil
    if (S?.type === 'subsonic') return window.SUBB.api(S, path, { method, body });   // Navidrome / Subsonic
    if (!S) throw new Error('Conecta tu servidor Jellyfin');
    const [p, query = ''] = path.split('?'), q = new URLSearchParams(query), seg = p.split('/').filter(Boolean).slice(1);   // ['library'] …
    const [a, b, c] = seg;
    if (a === 'me' && !b) { const u = await jf('/Users/Me'); S.admin = !!u.Policy?.IsAdministrator; return { name: u.Name, username: u.Name, email: null, theme: null, jellyfin: true, admin: S.admin, avatar: !!u.PrimaryImageTag, server: S.serverName || S.server }; }
    if (a === 'prefs') return { ok: true };
    if (a === 'library' && b === 'sig') {
      const r = await jf('/Items', { params: { userId: S.userId, IncludeItemTypes: 'Audio', Recursive: true, SortBy: 'DateCreated', SortOrder: 'Descending', Limit: 1, EnableImages: false, EnableUserData: false } });
      return { sig: `${r.TotalRecordCount || 0}:${r.Items?.[0]?.Id || ''}`, busy: false };
    }
    if (a === 'library') return library();
    if (a === 'song') { const it = await jf(`/Items/${b}`, { params: { userId: S.userId, Fields: 'DateCreated,Genres' } }); return song(it); }
    if (a === 'fav') { await jf(`/UserFavoriteItems/${b}`, { method, params: { userId: S.userId } }); return { ok: true, fav: method === 'POST' }; }
    if (a === 'played') { await jf(`/UserPlayedItems/${b}`, { method: 'POST', params: { userId: S.userId } }); return { ok: true }; }
    if (a === 'lyrics') return lyrics(b);
    if (a === 'playlists') {
      if (!b && method === 'GET') {
        const r = await jf('/Items', { params: { userId: S.userId, IncludeItemTypes: 'Playlist', Recursive: true, Fields: 'ChildCount', SortBy: 'SortName' } });
        return (r.Items || []).filter(it => !it.MediaType || it.MediaType === 'Audio').map(it => ({ id: it.Id, name: it.Name || '', count: it.ChildCount || 0, img: !!it.ImageTags?.Primary }));
      }
      if (!b && method === 'POST') { const r = await jf('/Playlists', { method: 'POST', body: { Name: body.name, Ids: body.ids || [], UserId: S.userId, MediaType: 'Audio' } }); return { id: r.Id }; }
      if (b && !c && method === 'GET') {
        const [r, editable] = await Promise.all([jf(`/Playlists/${b}/Items`, { params: { userId: S.userId, ...PLAY_FIELDS } }), playlistEditable(b)]);
        return { items: (r.Items || []).filter(it => it.Type === 'Audio').map(it => Object.assign(song(it), { entryId: it.PlaylistItemId })), editable };
      }
      if (b && !c && method === 'PATCH') { await jf(`/Playlists/${b}`, { method: 'POST', body: { Name: body.name } }); return { ok: true }; }
      if (b && !c && method === 'DELETE') { await jf(`/Items/${b}`, { method: 'DELETE' }); return { ok: true }; }
      if (c === 'items' && method === 'POST') { await jf(`/Playlists/${b}/Items`, { method: 'POST', params: { ids: body.ids.join(','), userId: S.userId } }); return { ok: true }; }
      if (c === 'items' && method === 'DELETE') { await jf(`/Playlists/${b}/Items`, { method: 'DELETE', params: { entryIds: body.entryIds.join(',') } }); return { ok: true }; }
      if (c === 'order') { await reorder(b, body.ids); return { ok: true }; }
    }
    throw new Error('Función no disponible en JellyMusic');
  }

  // ---------------------------------------------------------------- URLs de audio e imágenes
  const stream = id => S.type === 'subsonic' ? window.SUBB.stream(S, id) : `${S.server}/Audio/${id}/stream?static=true&ApiKey=${encodeURIComponent(S.token)}`;
  const genCache = new Map();
  function generic(id, size) {   // portada genérica (vinilo sobre degradado), dibujada en el móvil
    const k = id + ':' + size; if (genCache.has(k)) return genCache.get(k);
    const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d');
    const hue = parseInt(hash(id), 16) % 360;
    const gr = x.createLinearGradient(0, 0, size, size);
    gr.addColorStop(0, `hsl(${hue} 72% 58%)`); gr.addColorStop(1, `hsl(${(hue + 32) % 360} 62% 32%)`);
    x.fillStyle = gr; x.fillRect(0, 0, size, size);
    const cx = size / 2, r = size * .34;
    x.shadowColor = 'rgba(0,0,0,.35)'; x.shadowBlur = size * .05; x.shadowOffsetY = size * .02;
    x.fillStyle = '#18161a'; x.beginPath(); x.arc(cx, cx, r, 0, 7); x.fill(); x.shadowColor = 'transparent';
    x.strokeStyle = '#343138'; x.lineWidth = Math.max(1, size * .004);
    for (const f of [.92, .82, .72, .62, .52]) { x.beginPath(); x.arc(cx, cx, r * f, 0, 7); x.stroke(); }
    x.fillStyle = `hsl(${hue} 72% 58%)`; x.beginPath(); x.arc(cx, cx, r * .32, 0, 7); x.fill();
    x.fillStyle = '#18161a'; x.beginPath(); x.arc(cx, cx, r * .045, 0, 7); x.fill();
    const url = c.toDataURL('image/png'); genCache.set(k, url); return url;
  }
  function img(id, size = 300) {
    if (S.type === 'subsonic') { const x = window.__libSong?.(id); return x && !x.art ? generic(id, Math.min(size, 400)) : window.SUBB.img(S, id, size); }
    const s = LIB?.get(id);
    if (s && !s.art) return generic(id, Math.min(size, 400));
    const item = s?.imgItem || id;
    return `${S.server}/Items/${item}/Images/Primary?fillHeight=${size}&fillWidth=${size}&quality=88${s?.it ? '&tag=' + s.it : ''}`;
  }
  const realImg = (id, size) => { const s = S.type === 'subsonic' ? window.__libSong?.(id) : LIB?.get(id); return s && !s.art ? '' : img(id, size); };   // para la APK (solo URLs)
  const avatar = () => `${S.server}/Users/${S.userId}/Images/Primary?height=120&quality=90`;

  // ---------------------------------------------------------------- conectar con Jellyfin
  function save(x) { S = x; try { if (x) localStorage.setItem(K, JSON.stringify(x)); else localStorage.removeItem(K); } catch { /* */ } }
  function tellNative() {
    try {
      if (S?.type === 'subsonic') window.ViniloNative?.setServer?.(S.server, 'subsonic:' + S.user, window.SUBB.nativeAuth(S));   // el servicio de audio marca como escuchada con scrobble
      else window.ViniloNative?.setServer?.(S && !S.local ? S.server : '', S?.userId || '', S?.token || '');
    } catch { /* */ }
  }
  function logout() {
    const s = S; save(null); tellNative(); try { window.ViniloNative?.stop?.(); } catch { /* */ }
    if (s?.token) fetch(s.server + '/Sessions/Logout', { method: 'POST', headers: { Authorization: authHeader(s.token) } }).catch(() => {});
    location.hash = ''; location.reload();
  }
  const normUrl = u => { u = u.trim().replace(/\/+$/, ''); if (!/^https?:\/\//i.test(u)) u = 'http://' + u; return u; };
  async function probe(u) {
    const tries = /^https?:\/\//i.test(u.trim()) ? [normUrl(u)] : ['https://' + u.trim().replace(/\/+$/, ''), 'http://' + u.trim().replace(/\/+$/, '')];
    for (const t of tries) {
      try {
        const r = await fetch(t + '/System/Info/Public', { headers: { Authorization: authHeader() } });
        if (r.ok) { const d = await r.json(); if (d.ProductName?.toLowerCase().includes('jellyfin') || d.Id) return { url: t, info: d }; }
      } catch { /* siguiente */ }
    }
    for (const t of tries) { try { return await window.SUBB.probe(t); } catch { /* siguiente */ } }   // Navidrome / Subsonic
    throw new Error('No hay un servidor Jellyfin ni Navidrome en esa dirección');
  }
  async function finish(server, info, auth) {
    save({ server, token: auth.AccessToken, userId: auth.User.Id, userName: auth.User.Name, serverName: info.ServerName || server });
    tellNative();
    location.hash = '#/home'; location.reload();
  }

  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function showConnect(msg) {
    document.body.classList.add('connecting');
    let el = document.getElementById('connect');
    if (!el) { el = document.createElement('section'); el.id = 'connect'; el.className = 'connect'; document.body.appendChild(el); }
    el.innerHTML = `<div class="cn-in">
      <img class="cn-logo" src="static/icons/icon.svg" alt="">
      <h1>JellyMusic</h1><p class="cn-sub">Tu música, con un reproductor bonito.<br>Conecta tu servidor Jellyfin o Navidrome, o usa la música de tu móvil.</p>
      <form id="cn-url" class="cn-card"><label class="ef"><span>Servidor</span><input name="u" placeholder="https://jellyfin.ejemplo.com" autocomplete="url" inputmode="url" value="${(S?.server || '').replace(/"/g, '')}" required></label>
        <button class="pill solid">Continuar</button></form>
      ${window.LOCAL?.supported ? '<div class="cn-or"><span>o</span></div><button class="pill" id="cn-local">Usar solo la música de este dispositivo</button>' : ''}
      <div id="cn-login" hidden></div>
      <p class="cn-msg" id="cn-msg">${msg || ''}</p>
      <p class="cn-foot">JellyMusic no está afiliada a Jellyfin ni a Navidrome. Tus datos van directamente de tu móvil a tu servidor.</p>
    </div>`;
    const m = t => { document.getElementById('cn-msg').textContent = t || ''; };
    const lb = el.querySelector('#cn-local');
    if (lb) lb.onclick = async () => {
      m('');
      const p = await window.LOCAL.requestPermission();
      if (p !== 'granted') return m('Sin permiso para leer la música del dispositivo. Actívalo en Ajustes → Apps → JellyMusic → Permisos.');
      save({ local: true, serverName: 'Este dispositivo' }); tellNative();
      location.hash = '#/home'; location.reload();
    };
    el.querySelector('#cn-url').addEventListener('submit', async e => {
      e.preventDefault(); m('Buscando el servidor…');
      let found; try { found = await probe(e.target.u.value); } catch (err) { return m(err.message); }
      m('');
      let qc = false; if (!found.subsonic) try { const r = await fetch(found.url + '/QuickConnect/Enabled'); qc = r.ok && (await r.json()) === true; } catch { /* */ }
      const box = document.getElementById('cn-login'); box.hidden = false;
      e.target.hidden = true;
      box.innerHTML = `<div class="cn-server">${esc(found.info.ServerName || found.url)}<small>${esc(found.url)} · ${found.subsonic ? esc(found.info.ProductName) : 'Jellyfin'} ${esc(found.info.Version || '')}</small></div>
        <form id="cn-pw" class="cn-card"><label class="ef"><span>Usuario</span><input name="u" autocomplete="username" autocapitalize="none" required></label>
          <label class="ef"><span>Contraseña</span><input name="p" type="password" autocomplete="current-password"></label>
          <button class="pill solid">Iniciar sesión</button></form>
        ${qc ? '<button class="pill" id="cn-qc">Usar Quick Connect</button><div id="cn-qcbox"></div>' : ''}
        <button class="cn-link" id="cn-back">Cambiar de servidor</button>`;
      box.querySelector('#cn-back').onclick = () => showConnect();
      box.querySelector('#cn-pw').addEventListener('submit', async ev => {
        ev.preventDefault(); m('Iniciando sesión…');
        try {
          if (found.subsonic) {
            save(await window.SUBB.login(found.url, ev.target.u.value, ev.target.p.value, found.info.ServerName)); tellNative();
            location.hash = '#/home'; location.reload(); return;
          }
          const auth = await jf('/Users/AuthenticateByName', { method: 'POST', server: found.url, token: null, body: { Username: ev.target.u.value, Pw: ev.target.p.value } });
          await finish(found.url, found.info, auth);
        } catch (err) { m(/401|403/.test(err.message) ? 'Usuario o contraseña incorrectos' : err.message); }
      });
      const qcb = box.querySelector('#cn-qc');
      if (qcb) qcb.onclick = async () => {
        let st; try { st = await jf('/QuickConnect/Initiate', { method: 'POST', server: found.url, token: null }); } catch (err) { return m(err.message); }
        qcb.hidden = true;
        box.querySelector('#cn-qcbox').innerHTML = `<div class="cn-code">${st.Code}</div><p class="cn-sub">Abre Jellyfin en otro dispositivo donde ya hayas entrado → tu perfil → <b>Quick Connect</b> y escribe este código.</p><div class="spinner"></div>`;
        const poll = async () => {
          if (!document.getElementById('cn-qcbox')) return;
          try {
            const s2 = await jf('/QuickConnect/Connect', { server: found.url, token: null, params: { secret: st.Secret } });
            if (s2.Authenticated) {
              const auth = await jf('/Users/AuthenticateWithQuickConnect', { method: 'POST', server: found.url, token: null, body: { Secret: st.Secret } });
              return finish(found.url, found.info, auth);
            }
          } catch (err) { return m(err.message); }
          setTimeout(poll, 4000);
        };
        setTimeout(poll, 4000);
      };
    });
  }

  if (S) tellNative();
  // ---------------------------------------------------------------- editar datos de una canción (como Tapedeck)
  // Coincidencias: Deezer, con el mismo filtrado por artista que Tapedeck (music-dw/app/jobs.py, find_suggestions).
  // Deezer no admite peticiones desde una web (CORS): las hace la parte nativa (ViniloNative.httpGet).
  const httpWait = new Map(); let httpSeq = 0;
  window.__http = (id, ok, data) => { const w = httpWait.get(id); httpWait.delete(id); w?.(ok ? { ok, data } : { ok, error: data }); };
  function nativeGet(url, binary = false) {
    const N = window.ViniloNative;
    if (!N?.httpGet) return Promise.reject(new Error('Solo disponible en la app'));
    return new Promise((res, rej) => {
      const id = ++httpSeq; httpWait.set(id, r => (r.ok ? res(r.data) : rej(new Error('Sin conexión con el buscador'))));
      N.httpGet(id, url, binary);
      setTimeout(() => { if (httpWait.has(id)) { httpWait.delete(id); rej(new Error('El buscador no responde')); } }, 20000);
    });
  }
  async function suggest({ title, artist, album }) {
    const artistC = (artist || '').replace(/\s+(?:feat\.?|ft\.?|featuring)\s.*$/i, '').trim() || artist || '';
    const q = [artistC, title].filter(Boolean).join(' ') || artistC || title;
    if (!q) return [];
    const d = JSON.parse(await nativeGet('https://api.deezer.com/search?' + new URLSearchParams({ q, limit: 20 })));
    const fold = x => x.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();   // «Rocío» = «Rocio» (Deezer quita tildes)
    const a = fold(artistC), out = [], seen = new Set();
    for (const r of d.data || []) {
      const ra = (r.artist?.name || '').trim(), rf = fold(ra);
      if (a && ra && !a.includes(rf) && !rf.includes(a)) continue;
      const alb = r.album || {}, key = `${r.title}|${ra}|${alb.title}`;
      if (seen.has(key)) continue; seen.add(key);
      out.push({ title: r.title || '', artist: ra, album: alb.title || '', cover: alb.cover_xl || alb.cover_big || alb.cover_medium || '' });
      if (out.length >= 6) break;
    }
    return out;
  }
  const canEdit = () => !!(S && !S.local && S.type !== 'subsonic' && S.admin);
  /** Guarda título/artista/álbum en Jellyfin y bloquea los datos (si no, el próximo escaneo los volvería a leer
   *  del archivo). Jellyfin toma los artistas de ArtistItems/AlbumArtists: hay que rellenarlos o los borra. */
  async function updateMeta(id, { title, artist, album }, cover) {
    const it = await jf(`/Items/${id}`, { params: { userId: S.userId } });
    const names = artist.split(/\s*,\s*/).filter(Boolean);
    const known = new Map((it.ArtistItems || []).map(x => [x.Name.toLowerCase(), x.Id]));
    it.Name = title; it.Album = album || null;
    it.Artists = names;
    it.ArtistItems = names.map(n => (known.get(n.toLowerCase()) ? { Name: n, Id: known.get(n.toLowerCase()) } : { Name: n }));
    if (!it.AlbumArtists?.length) { const aa = it.AlbumArtist || names[0]; it.AlbumArtists = aa ? [{ Name: aa }] : []; }
    it.LockData = true;
    await jf(`/Items/${id}`, { method: 'POST', body: it });
    if (cover) {
      const b64 = cover.data || await nativeGet(cover.url, true);
      const r = await fetch(`${S.server}/Items/${id}/Images/Primary`, { method: 'POST', headers: { Authorization: authHeader(S.token), 'Content-Type': 'image/jpeg' }, body: b64 });
      if (!r.ok) throw new Error(`No se pudo guardar la carátula (${r.status})`);
    }
    return true;
  }

  return { get session() { return S; }, api, img, realImg, stream, avatar, showConnect, logout, suggest, canEdit, updateMeta };
})();
