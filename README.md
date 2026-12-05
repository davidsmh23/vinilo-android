# Raspy Music (Android)

App Android de https://vinilo.davidsmh.es: reproductor de música sobre Jellyfin con las descargas
de Tapedeck integradas. Inicio de sesión con Pocket ID (passkeys incluidas).

- **Interfaz:** la web de Vinilo dentro de un WebView (misma interfaz en el móvil y en el navegador).
- **Audio nativo:** Media3/ExoPlayer en un servicio (`PlaybackService`): sigue sonando con la
  pantalla apagada o la app cerrada, con controles en la notificación, la pantalla de bloqueo, los
  auriculares y el Bluetooth. La web lo maneja con `window.ViniloNative` y el servicio le avisa con
  `window.__viniloState()`. Solo se reproduce audio de `vinilo.davidsmh.es/api/stream/<id>`.
- **Compartir → «Descargar con Vinilo»:** desde YouTube Music, YouTube o SoundCloud encola la
  canción en Tapedeck como M4A sin abrir nada.
- **Actualizaciones:** la app mira la última Release de este repo (por eso es público) y ofrece
  instalarla.

La APK se compila **solo en GitHub Actions** (workflow «Build APK»): `workflow_dispatch` para probar
que compila (artefacto) y `git tag vX.Y.Z && git push origin vX.Y.Z` para publicar la Release.
Firma propia (secretos `KEYSTORE_B64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`); su huella
SHA-256 debe estar en `assetlinks.json` de id.davidsmh.es para que funcionen las passkeys.
