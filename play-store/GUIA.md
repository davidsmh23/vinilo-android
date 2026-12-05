# Publicar JellyMusic en Google Play — guía paso a paso

Ya está hecho (no tienes que tocarlo):
- AAB firmado con la clave de subida (`~/.raspy-upload.jks`, alias `raspy-upload`, en las copias de seguridad). Cada tag `v*` genera el artefacto **JellyMusic-play** en GitHub Actions (`JellyMusic-play.aab`).
- Paquete: `es.davidsmh.jellymusic` · Android 16 (API 36) · facturación Play Billing 8 · AdMob + consentimiento UMP.
- Política de privacidad: https://davidsmh.es/jellymusic/privacidad/
- Textos de la ficha y gráficos: `FICHA.md` y `graficos/`.

---

## 0. Antes de empezar (5 min)

1. **Alias de correo** `jellymusic@davidsmh.es` → tu Gmail: Cloudflare → davidsmh.es → *Email* → *Email Routing* → *Routing rules* → *Create address*: `jellymusic` → *Send to an email* → tu Gmail → *Save*. (Mi token de Cloudflare no tiene permiso para hacerlo.)

## 1. Cuenta de desarrollador (tú; tarda de horas a días)

1. https://play.google.com/console/signup → **Personal** (lo que elegiste).
2. Paga los **25 $** (pago único) y verifica la identidad con el **DNI**.
3. Verifica el teléfono y el acceso a un dispositivo Android con la app *Google Play Console*.
4. Nombre de desarrollador visible: puedes poner tu nombre o un nombre comercial; el email de contacto público será `jellymusic@davidsmh.es`.

## 2. Crear la app

*Inicio → Crear aplicación*:
- Nombre: `JellyMusic` · Idioma: Español (España) · **Aplicación** · **Gratis**.
- Acepta las declaraciones (políticas del programa, leyes de exportación de EE. UU.).

## 3. Configurar la app (panel «Configura tu aplicación»)

### Política de privacidad
`https://davidsmh.es/jellymusic/privacidad/`

### Acceso a la aplicación
**Toda o parte de la funcionalidad está restringida** → *Añadir instrucciones*:
- Nombre: `Servidor de demostración de Jellyfin`
- Usuario: `demo` · Contraseña: *(vacía; escribe «sin contraseña» en instrucciones)*
- Instrucciones:
```
JellyMusic needs a Jellyfin music server. Use the public Jellyfin demo server (the app UI is in Spanish):
1. Open the app. In the server field type: https://demo.jellyfin.org/stable and tap "Continuar".
2. In the sign-in form type the username: demo. Leave the password empty. Tap "Iniciar sesión".
3. The Home screen loads the demo library (a few songs) to test playback, lyrics, queue and playlists.
"Quitar anuncios" (remove ads) and "Apoyar JellyMusic" (tips) are in the profile sheet: tap the round avatar at the top right.
```

### Anuncios
**Sí, mi aplicación contiene anuncios.**

### Clasificación de contenido (cuestionario IARC)
- Email: `jellymusic@davidsmh.es` · Categoría: **Todas las demás tipos de aplicaciones** (no juego; si pregunta por «Herramientas, utilidades, productividad…», también vale).
- Violencia, sexo, lenguaje, sustancias, juegos de azar: **No** a todo.
- ¿Los usuarios pueden interactuar o intercambiar contenido? **No** (cada uno escucha su propio servidor; no hay chat ni contenido compartido entre usuarios).
- ¿Comparte la ubicación del usuario con otros usuarios? **No**.
- ¿Compras de productos digitales? **Sí**.
- ¿Navegador web o buscador sin restricciones? **No**.
- Resultado esperado: PEGI 3 / Para todos.

### Público objetivo
- Edades: **18 años o más** (fuera del programa Familias y sus requisitos extra de anuncios).
- ¿Podría atraer a niños sin querer? **No**.

### Aplicación de noticias / gubernamental / funciones financieras / salud
**No** a todo.

### ID de publicidad
**Sí** — usa el ID de publicidad → finalidad: **Publicidad o marketing**. (El SDK de AdMob añade el permiso `AD_ID`.)

### Seguridad de los datos
- ¿Recoge o comparte datos de usuario? **Sí** (por AdMob).
- ¿Todos los datos se cifran en tránsito? **Sí**.
- ¿Ofreces una forma de solicitar la eliminación? **No** (no hay cuenta ni servidor del desarrollador; los datos locales se borran al desconectar/desinstalar). Si el formulario lo exige, pon la URL de la política.
- Tipos de datos (todos marcados como **Recogidos** y **Compartidos**, procesamiento **no efímero**, **no opcional** salvo lo que cubre el consentimiento):

| Categoría | Tipo | Finalidades |
|---|---|---|
| Ubicación | Ubicación aproximada | Publicidad o marketing; Prevención del fraude, seguridad y cumplimiento |
| Actividad en apps | Interacciones con la aplicación | Publicidad o marketing; Analíticas |
| Información y rendimiento de apps | Registros de fallos; Diagnósticos; Otros datos de rendimiento | Analíticas; Prevención del fraude |
| Dispositivo u otros IDs | Dispositivo u otros IDs | Publicidad o marketing; Prevención del fraude, seguridad y cumplimiento |

La música del dispositivo (permiso `READ_MEDIA_AUDIO`) tampoco se declara: se lee y se queda en el móvil. Ese permiso no necesita formulario propio en Play Console (solo fotos/vídeos lo necesitan).
No declares los datos de Jellyfin (servidor, usuario, token, lo que escuchas): van del móvil **al servidor que elige el usuario**, no al desarrollador; tampoco las compras (las procesa Google Play).

### Permisos de servicio en primer plano
Tipo **Reproducción de contenido multimedia** (`mediaPlayback`):
- Descripción: `JellyMusic plays the user's music in the background with a media notification and lock-screen controls. Playback starts only when the user taps play and stops when the user pauses or the sleep timer ends.`
- Vídeo: graba la pantalla del móvil (30 s): darle a play, salir de la app, mostrar la notificación y los controles. Súbelo a YouTube como **oculto** y pega el enlace.

### Ficha de Play Store principal
Textos de `FICHA.md`; gráficos de `graficos/`; mínimo **2 capturas** del móvil (mejor 4–8).

## 4. Primera versión: prueba cerrada (obligatoria en cuentas personales)

1. *Probar y publicar → Pruebas → Prueba cerrada → Crear canal* (o usa «Alpha»).
2. *Testers*: crea una lista de correos con **al menos 12 personas** (amigos, familia; cuentas Google en Android). Cada uno debe aceptar la invitación desde el enlace de inscripción e instalar la app.
3. *Crear versión* → acepta **Firma de aplicaciones de Play** (recomendado) → sube `JellyMusic-play.aab` (Actions → última ejecución con tag → artefacto *JellyMusic-play*).
4. Notas de la versión: `Primera versión de JellyMusic.`
5. *Revisar versión* → *Iniciar lanzamiento*. La primera revisión tarda de horas a ~7 días.

**Requisito:** 12 testers inscritos **durante 14 días seguidos**. Después: *Panel → Solicitar acceso a producción* (cuestionario sobre la prueba) → revisión (~7 días).

## 5. Productos de compra (tras subir la primera AAB)

1. *Configuración → Perfil de pagos*: crea el perfil de comerciante (datos fiscales y cuenta bancaria). Necesario para vender.
2. *Monetizar → Productos → Productos únicos* (in-app) → crea, con estado **Activo**:

| ID | Nombre | Precio (ES) |
|---|---|---|
| `remove_ads` | Quitar anuncios | 0,99 € |
| `tip_small` | Un café | 1,99 € |
| `tip_medium` | Un desayuno | 4,99 € |
| `tip_large` | Una comida | 9,99 € |
| `tip_099` | Propina 0,99 € | 0,99 € |
| `tip_299` | Propina 2,99 € | 2,99 € |
| `tip_1999` | Propina 19,99 € | 19,99 € |
| `tip_4999` | Propina 49,99 € | 49,99 € |

Los IDs tienen que ser **exactamente** estos (la app los busca por ID). Deja que Play convierta los precios al resto de países.
3. Para probar compras sin pagar: *Configuración → Pruebas de licencias* → añade tu Gmail.

## 6. AdMob (anuncios reales)

1. https://admob.google.com → registrarte con tu cuenta de Google → datos de pago/fiscales.
2. *Apps → Añadir app → Android → ¿Publicada en tienda? No* (luego la vinculas) → nombre `JellyMusic`.
3. *Bloques de anuncios → Banner* → nombre `Banner inferior`.
4. Pásame los dos IDs (no son secretos): **ID de la app** `ca-app-pub-XXXX~YYYY` y **ID del bloque** `ca-app-pub-XXXX/ZZZZ`. Los meto como secretos del repo (`ADMOB_APP_ID`, `ADMOB_BANNER_ID`) y saco una versión nueva.
5. *Privacidad y mensajes → RGPD*: crea el mensaje de consentimiento europeo (la app ya lo muestra con UMP) y publícalo.
6. `app-ads.txt`: AdMob te da una línea `google.com, pub-XXXX, DIRECT, f08c47fec0942fa0`; pásamela y la publico en `https://davidsmh.es/app-ads.txt` (el sitio web de la ficha debe ser `https://davidsmh.es`).

Hasta que me des los IDs, la app usa los **anuncios de prueba** de Google: es lo correcto para la prueba cerrada.

## 7. Impuestos

Los ingresos (anuncios y compras) son rendimientos de actividad económica. Consulta con un gestor si te conviene darte de alta (IAE/autónomo) o cómo declararlos; Google aplica el IVA de las ventas en la UE por ti.
