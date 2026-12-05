/* Biblioteca de ejemplo para las capturas de la ficha de Google Play (no se usa en la app).
 * Solo títulos de canciones y discos (datos), con las portadas genéricas de la app: nada de carátulas
 * ni letras con derechos de autor en la ficha. */
(() => {
  const P = new URLSearchParams(location.search);
  document.documentElement.style.setProperty('--sat', '34px');
  document.documentElement.style.setProperty('--sab', '18px');
  if (P.get('theme')) { try { localStorage.setItem('vinilo:theme', P.get('theme')); } catch { /* */ } document.documentElement.dataset.theme = P.get('theme'); }
  const DISCS = [
    ['Extremoduro', 'Agila', 1996, ['So payaso', 'Buscando una luna', 'Pepe Botika', 'Ama, ama, ama y ensancha el alma', 'Prometeo', 'Cuidado']],
    ['Extremoduro', 'Yo, minoría absoluta', 2002, ['Standby', 'A fuego', 'Golfa', 'Ya me han informado', 'Molinos de viento']],
    ['Extremoduro', 'Canciones prohibidas', 1998, ['Salir', 'Tu corazón', 'Si te vas', 'Golondrina']],
    ['Extremoduro', 'La ley innata', 2008, ['Dulce introducción al caos', 'Primer movimiento: el sueño', 'Segundo movimiento: lo de fuera']],
    ['Extremoduro', 'Material defectuoso', 2011, ['Si te vas', 'Desarraigo', 'Mi espíritu imperecedero']],
    ['Extremoduro', 'Rock transgresivo', 1989, ['Jesucristo García', 'Extremaydura', 'Ni princesa ni esclava']],
    ['Fito & Fitipaldis', 'Lo más lejos a tu lado', 2003, ['Soldadito marinero', 'Whisky barato', 'Por la boca vive el pez']],
    ['Platero y Tú', 'Hay poco rock & roll', 1994, ['Hay poco rock & roll', 'Juliette', 'Al cantar']],
    ['Robe', 'Mayéutica', 2021, ['Primer movimiento', 'Segundo movimiento', 'Tercer movimiento']],
    ['Marea', 'Revolcón', 2000, ['Marea', 'Corazón de mimbre', 'El perro verde']],
  ];
  const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };
  const songs = []; let n = 0;
  for (const [artist, album, year, titles] of DISCS) {
    titles.forEach((title, i) => {
      n++;
      const id = hash(artist + album + title).padStart(8, '0').repeat(4);
      const top = artist === 'Extremoduro' ? 40 - n : 12 - (n % 9);
      songs.push({ id, title, artists: [artist], artist, album, albumArtist: artist, duration: 180 + (n * 37) % 160, img: false, it: '',
        year, track: i + 1, disc: 1, genres: [artist === 'Extremoduro' || artist === 'Marea' || artist === 'Platero y Tú' ? 'Rock' : 'Rock español'],
        added: new Date(Date.now() - n * 36e5 * 9).toISOString(), fav: n % 4 === 0, plays: Math.max(0, top),
        lastPlayed: n % 2 ? new Date(Date.now() - n * 6e5).toISOString() : null, lyrics: false });
    });
  }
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
  const play = songs.filter(s => s.artist === 'Extremoduro');
  if (P.has('player')) try {
    localStorage.setItem('vinilo:state', JSON.stringify({ ids: play.map(s => s.id), idx: 0, pos: 74, shuffle: false, repeat: 'off', orig: null }));
  } catch { /* */ }
  window.JFB = {
    session: P.has('connect') ? null : { server: 'https://musica.ejemplo.com', token: 'x', userId: 'u', userName: 'Alex', serverName: 'Casa' },
    async api(path) {
      if (path.startsWith('/api/me')) return { name: 'Alex', avatar: false };
      if (path.startsWith('/api/library/sig')) return { sig: 'demo', busy: false };
      if (path.startsWith('/api/library')) return window.LOCAL.group(songs.map(s => ({ ...s, art: true })));
      if (path === '/api/playlists') return PL;
      if (path.startsWith('/api/playlists/')) return { items: play.slice(0, 12), editable: true };
      return { ok: true };
    },
    img: (id, size) => cover(id, size), realImg: (id, size) => cover(id, size), stream: () => '', avatar: () => '',
    showConnect() { window.__realConnect?.(); }, logout() {},
  };
  // en el navegador no suena nada: para la captura, el reproductor se muestra «sonando»
  if (P.has('player')) setTimeout(() => { document.querySelector('.player')?.classList.remove('paused'); const b = document.getElementById('pl-play'); if (b && typeof I === 'function') b.innerHTML = I('pause'); }, 2600);
  if (P.get('mode')) setTimeout(() => document.getElementById(P.get('mode') === 'queue' ? 'pl-queue' : 'pl-lyrics')?.click(), 2200);
})();
