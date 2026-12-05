// Aplica el tema antes de pintar (evita el destello claro/oscuro). Sin scripts en línea por la CSP.
(function () {
  try {
    var m = localStorage.getItem('vinilo:theme') || 'system';
    document.documentElement.setAttribute('data-theme', m);
  } catch (e) { /* almacenamiento bloqueado: tema del sistema */ }
})();
