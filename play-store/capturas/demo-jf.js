/* Biblioteca de ejemplo para las capturas de la ficha de Google Play (no se usa en la app).
 * Solo títulos de canciones y discos (datos), con las portadas genéricas de la app: nada de carátulas
 * ni letras con derechos de autor en la ficha. */
(() => {
  const P = new URLSearchParams(location.search);
  document.documentElement.style.setProperty('--sat', '34px');
  document.documentElement.style.setProperty('--sab', '18px');
  if (P.get('theme')) { try { localStorage.setItem('vinilo:theme', P.get('theme')); } catch { /* */ } document.documentElement.dataset.theme = P.get('theme'); }
  // Extremoduro es el protagonista (más discos y más escuchado), con otros grupos alrededor
  const DISCS = [
    ['Extremoduro', 'Agila', 1996, 'Rock', ['So payaso', 'Buscando una luna', 'Pepe Botika', 'Ama, ama, ama y ensancha el alma', 'Prometeo']],
    ['Extremoduro', 'Yo, minoría absoluta', 2002, 'Rock', ['Standby', 'A fuego', 'Golfa', 'Ya me han informado']],
    ['Extremoduro', 'Canciones prohibidas', 1998, 'Rock', ['Salir', 'Tu corazón', 'Golondrina']],
    ['Extremoduro', 'La ley innata', 2008, 'Rock', ['Dulce introducción al caos', 'Primer movimiento: el sueño']],
    ['Extremoduro', 'Material defectuoso', 2011, 'Rock', ['Si te vas', 'Desarraigo']],
    ['Extremoduro', 'Rock transgresivo', 1989, 'Rock', ['Jesucristo García', 'Extremaydura']],
    ['Héroes del Silencio', 'Senderos de traición', 1990, 'Rock', ['Entre dos tierras', 'Maldito duende', 'Despertar']],
    ['Fito & Fitipaldis', 'Antes de que cuente diez', 2009, 'Pop rock', ['Antes de que cuente diez', 'Me equivocaría otra vez']],
    ['Fito & Fitipaldis', 'Lo más lejos a tu lado', 2003, 'Pop rock', ['Soldadito marinero']],
    ['Platero y Tú', 'Hay poco rock & roll', 1994, 'Rock', ['Hay poco rock & roll']],
    ['Leño', '¡Corre, corre!', 1982, 'Rock', ['Maneras de vivir']],
    ['Los Suaves', 'Ese día piensa en mí', 1993, 'Rock', ['Dolores se llamaba Lola']],
    ['Robe', 'Destrozares, canciones para el final de los tiempos', 2016, 'Rock', ['Nana cruel']],
  ];
  const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };
  const songs = [];
  for (const [artist, album, year, genre, titles] of DISCS) titles.forEach((title, i) => songs.push({
    id: hash(artist + album + title).padStart(8, '0').repeat(4), title, artists: [artist], artist, album, albumArtist: artist,
    duration: 170 + (title.length * 23) % 170, img: false, it: '', year, track: i + 1, disc: 1,
    genres: artist === 'Extremoduro' ? ['Rock', 'Rock urbano', 'Rock en español'] : [genre, 'Rock en español'],
    fav: false, plays: 0, lastPlayed: null, added: '', lyrics: false }));
  // orden «vivido»: Extremoduro dos de cada tres, los demás intercalados
  const ext = songs.filter(s => s.artist === 'Extremoduro'), rest = songs.filter(s => s.artist !== 'Extremoduro');
  const mixed = []; for (let i = 0, j = 0; i < ext.length || j < rest.length;) { if (i < ext.length) mixed.push(ext[i++]); if (j < rest.length) mixed.push(rest[j++]); if (i < ext.length && mixed.length % 3 === 2) mixed.push(ext[i++]); }
  mixed.forEach((s, k) => {
    s.lastPlayed = k < 18 ? new Date(Date.now() - k * 7e5).toISOString() : null;
    s.plays = k >= 18 ? 0 : s.artist === 'Extremoduro' ? 60 - k : Math.max(1, 24 - k);   // las últimas, sin escuchar (Descubrimiento)
    s.fav = k % 3 === 0;
  });
  // añadidas: los discos más recientes primero, alternando grupos
  [...rest.slice().reverse(), ...ext].sort((x, y) => (x.title.length % 5) - (y.title.length % 5)).forEach((s, k) => { s.added = new Date(Date.now() - k * 36e5 * 7).toISOString(); });
  const covers = new Map();
  function cover(id, size) {   // portada genérica, el tono según el álbum (como en la app)
    const s = songs.find(x => x.id === id), k = (s ? s.album : id) + size;
    if (covers.has(k)) return covers.get(k);
    const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d');
    const hue = parseInt(hash(s ? s.album : id), 16) % 360;
    const g = x.createLinearGradient(0, 0, size, size); g.addColorStop(0, `hsl(${hue} 70% 62%)`); g.addColorStop(1, `hsl(${hue + 40} 65% 34%)`);
    x.fillStyle = g; x.fillRect(0, 0, size, size);
    const cx = size / 2, r = size * .34;
    x.fillStyle = '#16141a'; x.beginPath(); x.arc(cx, cx, r, 0, 7); x.fill();
    x.strokeStyle = 'rgba(255,255,255,.12)'; x.lineWidth = Math.max(1, size / 220);
    for (let k = .55; k < 1; k += .12) { x.beginPath(); x.arc(cx, cx, r * k, 0, 7); x.stroke(); }
    x.fillStyle = `hsl(${hue} 70% 62%)`; x.beginPath(); x.arc(cx, cx, r * .32, 0, 7); x.fill();
    x.fillStyle = '#16141a'; x.beginPath(); x.arc(cx, cx, r * .06, 0, 7); x.fill();
    const u = c.toDataURL('image/jpeg', .9); covers.set(k, u); return u;
  }
  const PL = [{ id: 'pl1', name: 'Carretera', count: 12, img: false }, { id: 'pl2', name: 'Rock del bueno', count: 24, img: false }, { id: 'pl3', name: 'Para correr', count: 18, img: false }];
  const play = mixed;   // la cola: empieza por Extremoduro y sigue con el resto
  if (P.has('player')) try {
    localStorage.setItem('vinilo:state', JSON.stringify({ ids: play.map(s => s.id), idx: 0, pos: 74, shuffle: false, repeat: 'off', orig: null }));
  } catch { /* */ }
  window.JFB = {
    session: P.has('connect') ? null : { server: 'https://musica.ejemplo.com', token: 'x', userId: 'u', userName: 'Alex', serverName: 'Casa' },
    async api(path) {
      if (path.startsWith('/api/me')) return { name: 'Alex', avatar: false, admin: true };
      if (path.startsWith('/api/library/sig')) return { sig: 'demo', busy: false };
      if (path.startsWith('/api/library')) return window.LOCAL.group(songs.map(s => ({ ...s, art: true })));
      if (path === '/api/playlists') return PL;
      if (path.startsWith('/api/playlists/')) return { items: play.slice(0, 12), editable: true };
      return { ok: true };
    },
    img: (id, size) => cover(id, size), realImg: (id, size) => cover(id, size), stream: () => '', avatar: () => '',
    showConnect() { window.__realConnect?.(); }, logout() {},
    canEdit: () => true,
    async suggest() {   // coincidencias de ejemplo (en la app vienen de Deezer)
      return [['Entre dos tierras', 'Senderos de traición'], ['Entre dos tierras', 'Rarezas'], ['Entre dos tierras (En directo)', 'Tour 2007'], ['Entre dos tierras', 'Grandes éxitos']]
        .map(([title, album]) => ({ title, artist: 'Héroes del Silencio', album, cover: cover(hash(album), 200) }));
    },
  };
  // en el navegador no suena nada: para la captura, el reproductor se muestra «sonando»
  if (P.has('player')) setTimeout(() => { document.querySelector('.player')?.classList.remove('paused'); const b = document.getElementById('pl-play'); if (b && typeof I === 'function') b.innerHTML = I('pause'); }, 2600);
  // escenas para las capturas
  const scene = P.get('scene');
  if (scene === 'account') {
    try { localStorage.setItem('jm:local', JSON.stringify({ on: true, folders: ['Music/'] })); } catch { /* */ }
    setTimeout(() => document.querySelector('.page:not(.off) [data-account]')?.click(), 2600);
  }
  if (scene === 'reorder') setTimeout(() => {
    const rows = [...document.querySelectorAll('.page:not(.off) .list .row-wrap')];
    const w = rows[2]; if (!w) return;
    // la canción «levantada» a medio arrastrar (sin transiciones: la captura no espera a las animaciones)
    w.classList.add('dragging'); w.style.transition = 'none'; w.style.transform = 'translateY(-30px) scale(1.03)'; w.style.position = 'relative'; w.style.zIndex = 5;
    const tt = document.getElementById('toast'); if (tt) tt.style.transition = 'none';
    if (typeof toast === 'function') toast('Orden guardado en el servidor', 'check', 99999);
  }, 2800);
  if (scene === 'edit') setTimeout(() => {
    const s = songs.find(x => x.title === 'Entre dos tierras');
    if (typeof editSong === 'function' && s) { editSong(window.__libSong(s.id)); setTimeout(() => document.querySelector('#sheet [data-a="suggest"]')?.click(), 400); }
  }, 2600);
  if (P.get('mode')) setTimeout(() => document.getElementById(P.get('mode') === 'queue' ? 'pl-queue' : 'pl-lyrics')?.click(), 2200);
})();
