package es.davidsmh.vinilo;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.Bitmap;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.view.Window;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.Player;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionToken;
import androidx.webkit.ScriptHandler;
import androidx.webkit.WebSettingsCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import com.google.common.util.concurrent.ListenableFuture;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Locale;
import java.util.List;
import java.util.concurrent.Executor;

/**
 * JellyMusic: la interfaz es la web dentro de un WebView; el audio lo reproduce PlaybackService
 * (Media3) y la web lo controla con window.ViniloNative. El servicio avisa a la web con
 * window.__viniloState({...}). Lo que cambia entre la APK de GitHub (home: vinilo.davidsmh.es tras
 * Pocket ID) y la de Google Play (play: interfaz empaquetada + Jellyfin de cada usuario, anuncios y
 * compras) vive en la clase Flavor de cada variante.
 */
public class MainActivity extends Activity {
    static final String EXTRA_PENDING_URL = "pending_url";
    static final String EXTRA_OPEN_PLAYER = "open_player";   // desde un widget: abrir la pantalla de reproducción
    private static final int REQ_FILE = 41;
    private static final int REQ_AUDIO = 42;   // permiso para leer la música del dispositivo
    private static final int REQ_WRITE = 43;   // Android 10+: el usuario permite modificar un archivo concreto
    private static final int REQ_WPERM = 44;   // Android 8-9: permiso de escritura en el almacenamiento
    private Runnable pendingWrite, pendingWriteDenied;
    private android.webkit.ValueCallback<Uri[]> fileCallback;
    private boolean openPlayerPending;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Executor mainExec = main::post;
    private FrameLayout root;
    private WebView web;
    private LinearLayout loginView;
    private Button loginBtn;
    private TextView status;
    private ProgressBar spinner;
    private volatile boolean appPage;   // la página cargada es la nuestra (el puente solo responde ahí)

    // reproductor (MediaController conectado a PlaybackService)
    private ListenableFuture<MediaController> controllerFuture;
    private MediaController controller;
    private final List<Runnable> pendingCmds = new ArrayList<>();
    private volatile String stateJson = "null";
    private boolean started;

    // margenes del sistema (barra de estado, muesca, barra de gestos) y alto del anuncio en px CSS
    private String insetsJs = "";
    private ScriptHandler insetsScript;
    private int insT, insB, insL, insR, insIme;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.bg));
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.bg));
        web.setVisibility(View.INVISIBLE);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        loginView = buildLogin();
        root.addView(loginView, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        setupEdgeToEdge(root);
        setupBack();

        setupWebView();
        openPlayerPending = getIntent().getBooleanExtra(EXTRA_OPEN_PLAYER, false);
        Flavor.onCreate(this, root, b == null);

        if (b != null) web.restoreState(b);
        if (Flavor.handleIntent(this, getIntent())) return;   // vuelta del login (home)
        if (!Flavor.needsLogin()) {
            showLoading("");
            if (b == null) loadStart(openPlayerPending);   // desde un widget: la web arranca con el reproductor abierto
        } else showLogin(null);
    }

    void loadStart(boolean openPlayer) { web.loadUrl(Flavor.startUrl(openPlayer)); }

    /** Ejecuta JS en la web (solo si es la nuestra). */
    void pushToWeb(String js) { main.post(() -> { if (appPage) web.evaluateJavascript(js, null); }); }

    @Override
    protected void onResume() {
        super.onResume();
        Flavor.onResume(this);
    }

    // ------------------------------------------------------------------ reproductor
    @Override
    protected void onStart() {
        super.onStart();
        started = true;
        web.onResume();
        SessionToken token = new SessionToken(this, new ComponentName(this, PlaybackService.class));
        controllerFuture = new MediaController.Builder(this, token).buildAsync();
        controllerFuture.addListener(() -> {
            try {
                controller = controllerFuture.get();
            } catch (Exception e) {
                return;
            }
            controller.addListener(playerListener);
            updateState();
            for (Runnable r : pendingCmds) r.run();
            pendingCmds.clear();
            pushState();
            main.post(ticker);
        }, mainExec);
    }

    @Override
    protected void onStop() {
        started = false;
        main.removeCallbacks(ticker);
        if (controller != null) controller.removeListener(playerListener);
        if (controllerFuture != null) MediaController.releaseFuture(controllerFuture);
        controller = null;
        web.onPause();   // la musica sigue en el servicio; la web no gasta bateria
        super.onStop();
    }

    private final Player.Listener playerListener = new Player.Listener() {
        @Override
        public void onEvents(@NonNull Player p, @NonNull Player.Events events) {
            updateState();
            pushState();
        }
    };

    /** Mientras suena y la app esta a la vista, la web recibe la posicion cada medio segundo. */
    private final Runnable ticker = new Runnable() {
        @Override
        public void run() {
            if (!started) return;
            if (controller != null && controller.isPlaying()) { updateState(); pushState(); }
            main.postDelayed(this, 500);
        }
    };

    /** Foto del estado del reproductor (hilo principal) para la web. */
    private void updateState() {
        MediaController c = controller;
        if (c == null) return;
        try {
            JSONObject o = new JSONObject();
            JSONArray ids = new JSONArray();
            for (int i = 0; i < c.getMediaItemCount(); i++) ids.put(c.getMediaItemAt(i).mediaId);
            o.put("ids", ids);
            o.put("idx", c.getCurrentMediaItemIndex());
            o.put("pos", Math.max(0, c.getCurrentPosition()));
            long d = c.getDuration();
            o.put("dur", d > 0 ? d : 0);
            o.put("playing", c.getPlayWhenReady() && c.getPlaybackState() != Player.STATE_ENDED);
            o.put("buffering", c.getPlaybackState() == Player.STATE_BUFFERING);
            o.put("sleepAt", PlaybackService.sleepAt());
            o.put("sleepEot", PlaybackService.sleepEot());
            int rm = c.getRepeatMode();
            o.put("repeat", rm == Player.REPEAT_MODE_ONE ? "one" : rm == Player.REPEAT_MODE_ALL ? "all" : "off");
            stateJson = o.toString();
        } catch (Exception ignored) { }
    }

    private void pushState() {
        if (!appPage) return;
        web.evaluateJavascript("window.__viniloState&&window.__viniloState(" + stateJson + ")", null);
    }

    /** Ejecuta en el hilo principal con el controlador conectado (si aun no lo esta, en cola). */
    private void withController(Runnable r) {
        main.post(() -> {
            if (controller != null) r.run();
            else pendingCmds.add(r);
        });
    }

    private static List<MediaItem> parseItems(String json) {
        List<MediaItem> out = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(json);
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.getJSONObject(i);
                Uri uri = Uri.parse(o.optString("url"));
                if (!Flavor.isOurStream(uri) && !LocalMusic.isLocal(uri)) continue;
                MediaMetadata.Builder md = new MediaMetadata.Builder()
                        .setTitle(o.optString("title"))
                        .setArtist(o.optString("artist"))
                        .setAlbumTitle(o.optString("album"));
                String art = o.optString("art");
                if (!art.isEmpty() && (Flavor.isOurImage(Uri.parse(art)) || LocalMusic.isLocal(Uri.parse(art)))) md.setArtworkUri(Uri.parse(art));
                out.add(new MediaItem.Builder()
                        .setMediaId(o.optString("id"))
                        .setUri(uri)
                        .setRequestMetadata(new MediaItem.RequestMetadata.Builder().setMediaUri(uri).build())
                        .setMediaMetadata(md.build())
                        .build());
            }
        } catch (Exception ignored) { }
        return out;
    }

    /** API para la web. Solo responde si la pagina cargada es la nuestra (no Pocket ID ni otras). */
    private class Bridge {
        private boolean ours() { return appPage; }

        @JavascriptInterface
        public void setQueue(String json, int idx, int posMs, boolean play, boolean keep) {
            if (!ours()) return;
            final List<MediaItem> items = parseItems(json);
            if (items.isEmpty()) return;
            final int i = Math.max(0, Math.min(idx, items.size() - 1));
            withController(() -> {
                MediaController c = controller;
                MediaItem cur = c.getCurrentMediaItem();
                if (keep && cur != null && cur.mediaId.equals(items.get(i).mediaId)) {
                    // misma cancion sonando (aleatorio on/off): se cambia la cola alrededor sin cortar
                    int ci = c.getCurrentMediaItemIndex(), n = c.getMediaItemCount();
                    if (ci + 1 < n) c.removeMediaItems(ci + 1, n);
                    if (ci > 0) c.removeMediaItems(0, ci);
                    if (i > 0) c.addMediaItems(0, items.subList(0, i));
                    if (i + 1 < items.size()) c.addMediaItems(items.subList(i + 1, items.size()));
                } else {
                    c.setMediaItems(items, i, Math.max(0, posMs));
                    c.prepare();
                    c.setPlayWhenReady(play);
                }
            });
        }

        @JavascriptInterface public void play() { if (ours()) withController(() -> { if (controller.getPlaybackState() == Player.STATE_IDLE) controller.prepare(); if (controller.getPlaybackState() == Player.STATE_ENDED) controller.seekToDefaultPosition(); controller.play(); }); }
        @JavascriptInterface public void pause() { if (ours()) withController(() -> controller.pause()); }
        @JavascriptInterface public void seek(int ms) { if (ours()) withController(() -> controller.seekTo(Math.max(0, ms))); }
        @JavascriptInterface public void skipTo(int i) { if (ours()) withController(() -> { if (i >= 0 && i < controller.getMediaItemCount()) { controller.seekToDefaultPosition(i); controller.prepare(); controller.play(); } }); }
        @JavascriptInterface public void move(int from, int to) { if (ours()) withController(() -> { int n = controller.getMediaItemCount(); if (from >= 0 && from < n && to >= 0 && to < n) controller.moveMediaItem(from, to); }); }
        @JavascriptInterface public void remove(int i) { if (ours()) withController(() -> { if (i >= 0 && i < controller.getMediaItemCount()) controller.removeMediaItem(i); }); }
        /** Para la música y vacía la cola (al desconectar el servidor). */
        @JavascriptInterface public void stop() { if (ours()) withController(() -> { controller.stop(); controller.clearMediaItems(); }); }

        @JavascriptInterface
        public void add(String json, int at) {
            if (!ours()) return;
            final List<MediaItem> items = parseItems(json);
            if (items.isEmpty()) return;
            withController(() -> controller.addMediaItems(Math.max(0, Math.min(at, controller.getMediaItemCount())), items));
        }

        /** Datos nuevos de una canción de la cola (editada): se sustituyen sin cortar la reproducción. */
        @JavascriptInterface
        public void updateItem(String json, int index) {
            if (!ours()) return;
            final List<MediaItem> items = parseItems("[" + json + "]");
            if (items.isEmpty()) return;
            withController(() -> {
                if (index < 0 || index >= controller.getMediaItemCount()) return;
                if (!controller.getMediaItemAt(index).mediaId.equals(items.get(0).mediaId)) return;
                controller.replaceMediaItem(index, items.get(0));
            });
        }

        @JavascriptInterface
        public void setRepeat(String mode) {
            if (!ours()) return;
            final int m = "one".equals(mode) ? Player.REPEAT_MODE_ONE : "all".equals(mode) ? Player.REPEAT_MODE_ALL : Player.REPEAT_MODE_OFF;
            withController(() -> controller.setRepeatMode(m));
        }

        /** Estado actual, sin esperar: si aun no hay conexion con el servicio devuelve "null" y la web
         *  espera al primer aviso (__viniloState). */
        @JavascriptInterface
        public String getState() { return ours() ? stateJson : "null"; }

        /** Temporizador de apagado: ms = 0 lo quita; eot = parar al acabar la cancion. */
        @JavascriptInterface
        public void setSleepTimer(int ms, boolean eot) {
            if (!ours()) return;
            main.post(() -> { PlaybackService.sleep(ms, eot); updateState(); pushState(); });
        }

        @JavascriptInterface
        public void setDarkTheme(boolean dark) {
            if (!ours()) return;
            main.post(() -> applyBars(dark));
        }

        /** Vibracion haptica del sistema (no necesita permiso). */
        @JavascriptInterface
        public void haptic(String kind) {
            main.post(() -> web.performHapticFeedback(
                    "long".equals(kind) ? HapticFeedbackConstants.LONG_PRESS
                            : Build.VERSION.SDK_INT >= 27 ? HapticFeedbackConstants.KEYBOARD_PRESS : HapticFeedbackConstants.VIRTUAL_KEY,
                    HapticFeedbackConstants.FLAG_IGNORE_VIEW_SETTING));
        }

        @JavascriptInterface public String version() {
            try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return "?"; }
        }

        @JavascriptInterface public boolean canUpdate() { return Flavor.HAS_UPDATER; }
        @JavascriptInterface public void checkUpdate() { if (ours() && Flavor.HAS_UPDATER) main.post(() -> Flavor.checkUpdate(MainActivity.this)); }

        /** La web ya está lista (con el reproductor abierto si venía de un widget): mostrarla. */
        @JavascriptInterface public void reveal() { if (ours()) main.post(MainActivity.this::revealWeb); }

        @JavascriptInterface public void sessionExpired() { if (ours() && Flavor.needsLoginScreen()) main.post(() -> showLogin("La sesión ha caducado. Vuelve a entrar.")); }

        // ---- música del dispositivo (ver LocalMusic y static/local.js)
        @JavascriptInterface public String localPermission() { return LocalMusic.hasPermission(MainActivity.this) ? "granted" : "denied"; }
        @JavascriptInterface public void requestLocalPermission() {
            if (!ours()) return;
            main.post(() -> {
                if (LocalMusic.hasPermission(MainActivity.this)) { pushToWeb("window.__localPerm&&window.__localPerm('granted')"); return; }
                requestPermissions(new String[]{ LocalMusic.permissionName() }, REQ_AUDIO);
            });
        }
        @JavascriptInterface public String localFolders() { return ours() ? LocalMusic.folders(MainActivity.this) : "[]"; }
        @JavascriptInterface public String localSongs(String folders) { return ours() ? LocalMusic.songs(MainActivity.this, folders) : "[]"; }
        @JavascriptInterface public String localSig(String folders) { return ours() ? LocalMusic.sig(MainActivity.this, folders) : ""; }
        /** Edita las etiquetas de una canción del dispositivo; la respuesta llega a window.__localEdit(id, ok, error). */
        @JavascriptInterface public void editLocal(int reqId, String mediaId, String json) {
            if (!ours() || !mediaId.matches("\\d+")) return;
            main.post(() -> startLocalEdit(reqId, Long.parseLong(mediaId), json));
        }

        // ---- búsqueda de datos de canciones (Deezer no deja consultarse desde una web: CORS). Asíncrono: la
        //      respuesta llega a window.__http(id, ok, texto|base64). Solo a los dominios de Deezer.
        @JavascriptInterface public void httpGet(int id, String url, boolean binary) {
            if (!ours()) return;
            new Thread(() -> {
                String out; boolean ok = false;
                try {
                    Uri u = Uri.parse(url);
                    String host = u.getHost() == null ? "" : u.getHost();
                    boolean allowed = "https".equals(u.getScheme()) && (binary ? host.endsWith(".dzcdn.net") : host.equals("api.deezer.com"));
                    if (!allowed) throw new SecurityException("host no permitido");
                    java.net.HttpURLConnection h = (java.net.HttpURLConnection) new java.net.URL(url).openConnection();
                    h.setConnectTimeout(8000); h.setReadTimeout(15000);
                    h.setRequestProperty("User-Agent", "JellyMusic-Android");
                    try (java.io.InputStream in = h.getInputStream(); java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream()) {
                        byte[] buf = new byte[16384]; int n, total = 0;
                        while ((n = in.read(buf)) > 0) { bo.write(buf, 0, n); total += n; if (total > 8 * 1024 * 1024) throw new java.io.IOException("demasiado grande"); }
                        out = binary ? android.util.Base64.encodeToString(bo.toByteArray(), android.util.Base64.NO_WRAP) : bo.toString("UTF-8");
                        ok = h.getResponseCode() < 400;
                    }
                } catch (Exception e) { out = String.valueOf(e.getMessage()); }
                pushToWeb("window.__http&&window.__http(" + id + "," + ok + "," + JSONObject.quote(out) + ")");
            }).start();
        }

        // ---- servidor Jellyfin del usuario y tienda (solo hacen algo en la versión de Google Play)
        @JavascriptInterface public void setServer(String server, String userId, String token) { if (ours()) Flavor.setServer(MainActivity.this, server, userId, token); }
        @JavascriptInterface public String storeState() { return ours() ? Flavor.storeState() : "{}"; }
        @JavascriptInterface public void buy(String id) { if (ours()) Flavor.buy(MainActivity.this, id); }
        @JavascriptInterface public void privacyOptions() { if (ours()) main.post(() -> Flavor.privacyOptions(MainActivity.this)); }
        @JavascriptInterface public void setAdsVisible(boolean on) { if (ours()) Flavor.setAdsVisible(on); }

        @JavascriptInterface
        public void logout() {
            if (!ours()) return;
            main.post(() -> {
                if (controller != null) { controller.stop(); controller.clearMediaItems(); }
                Flavor.onLogout(MainActivity.this);
                web.clearHistory();
                if (Flavor.needsLoginScreen()) {
                    web.loadUrl("about:blank");
                    showLogin("Has cerrado sesión.");
                } else loadStart(false);
            });
        }
    }

    /** Iconos de las barras claros u oscuros segun lo que haya detras (la app dibuja de borde a borde). */
    private void applyBars(boolean dark) {
        View d = getWindow().getDecorView();
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) {
                int m = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                c.setSystemBarsAppearance(dark ? 0 : m, m);
            }
        } else {
            int f = d.getSystemUiVisibility();
            f = dark ? (f & ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR) : (f | View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
            if (Build.VERSION.SDK_INT >= 27)
                f = dark ? (f & ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR) : (f | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
            d.setSystemUiVisibility(f);
        }
        web.setBackgroundColor(getColor(dark ? R.color.dark_bg : R.color.light_bg));
    }

    /**
     * De borde a borde: la web se dibuja detras de la barra de estado, la muesca y la barra de gestos
     * (sin franjas negras). El WebView no informa de las barras del sistema en env(safe-area-inset-*),
     * asi que se le pasan los margenes reales como --sat/--sab/--sal/--sar (px CSS) antes de pintar,
     * y el alto del anuncio (versión de Play) como --adh.
     */
    @SuppressWarnings("deprecation")
    private void setupEdgeToEdge(View rootView) {
        Window w = getWindow();
        if (Build.VERSION.SDK_INT < 35) {   // desde Android 15 ya son transparentes de borde a borde
            w.setStatusBarColor(Color.TRANSPARENT);
            w.setNavigationBarColor(Color.TRANSPARENT);
        }
        if (Build.VERSION.SDK_INT >= 29) {
            w.setStatusBarContrastEnforced(false);
            w.setNavigationBarContrastEnforced(false);
        }
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams lp = w.getAttributes();
            lp.layoutInDisplayCutoutMode = Build.VERSION.SDK_INT >= 30
                    ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                    : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            w.setAttributes(lp);
        }
        if (Build.VERSION.SDK_INT >= 30) w.setDecorFitsSystemWindows(false);
        else w.getDecorView().setSystemUiVisibility(w.getDecorView().getSystemUiVisibility()
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        applyBars((getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_YES);

        rootView.setOnApplyWindowInsetsListener((v, ins) -> {
            int top, bottom, left, right, ime;
            if (Build.VERSION.SDK_INT >= 30) {
                Insets sb = ins.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                top = sb.top; bottom = sb.bottom; left = sb.left; right = sb.right;
                ime = ins.getInsets(WindowInsets.Type.ime()).bottom;
            } else {
                top = ins.getSystemWindowInsetTop(); bottom = ins.getSystemWindowInsetBottom();
                left = ins.getSystemWindowInsetLeft(); right = ins.getSystemWindowInsetRight();
                if (Build.VERSION.SDK_INT >= 28 && ins.getDisplayCutout() != null) top = Math.max(top, ins.getDisplayCutout().getSafeInsetTop());
                ime = bottom > v.getHeight() / 4 ? bottom : 0;   // en Android < 11 el teclado llega como margen inferior
            }
            // con el teclado abierto la vista se encoge (al ir de borde a borde, adjustResize ya no lo hace)
            v.setPadding(0, 0, 0, ime > bottom ? ime : 0);
            insT = top; insB = bottom; insL = left; insR = right; insIme = ime;
            applyInsets();
            loginView.setPadding(dp(28) + left, dp(32) + top, dp(28) + right, dp(32) + bottom);
            return ins;
        });
    }

    /** Recalcula los márgenes para la web (al cambiar las barras o al aparecer/desaparecer el anuncio). */
    void relayoutInsets() { root.post(this::applyInsets); }

    private void applyInsets() {
        int bottom = insIme > 0 ? 0 : insB;
        Flavor.placeBanner(insIme > 0 ? insIme : insB);
        float d = getResources().getDisplayMetrics().density;
        setInsets(insT / d, bottom / d, insL / d, insR / d, insIme > 0 ? 0 : Flavor.adHeightPx() / d);
    }

    private void setInsets(float t, float b, float l, float r, float ad) {
        String js = String.format(Locale.ROOT,
                "(function(){window.__insets={t:%1$.1f,b:%2$.1f,l:%3$.1f,r:%4$.1f,ad:%5$.1f};(function a(){var d=document.documentElement;" +
                "if(!d)return setTimeout(a,0);d.style.setProperty('--sat','%1$.1fpx');d.style.setProperty('--sab','%2$.1fpx');" +
                "d.style.setProperty('--sal','%3$.1fpx');d.style.setProperty('--sar','%4$.1fpx');d.style.setProperty('--adh','%5$.1fpx');})();})();", t, b, l, r, ad);
        if (js.equals(insetsJs)) return;
        insetsJs = js;
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {   // antes del primer pintado
            if (insetsScript != null) insetsScript.remove();
            insetsScript = WebViewCompat.addDocumentStartJavaScript(web, js, Collections.singleton(Flavor.WEB_ORIGIN));
        }
        web.evaluateJavascript(js, null);
    }

    /** «Atrás»: cierra el reproductor, menús y vistas de la web (history); en la raíz, la app pasa a
     *  segundo plano en vez de cerrarse (la música sigue sonando). Android 13+: OnBackInvokedCallback. */
    private void setupBack() {
        if (Build.VERSION.SDK_INT >= 33)
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::goBack);
    }

    private void goBack() {
        if (web.getVisibility() == View.VISIBLE && web.canGoBack()) web.goBack();
        else moveTaskToBack(true);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() { goBack(); }

    // ------------------------------------------------------------------ WebView y acceso
    private void setupWebView() {
        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(web, false);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSupportMultipleWindows(false);
        s.setMediaPlaybackRequiresUserGesture(true);   // la web no reproduce: lo hace el servicio
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_AUTHENTICATION))
            WebSettingsCompat.setWebAuthenticationSupport(s, WebSettingsCompat.WEB_AUTHENTICATION_SUPPORT_FOR_APP);
        web.addJavascriptInterface(new Bridge(), "ViniloNative");

        web.setWebChromeClient(new WebChromeClient() {
            // <input type="file"> (cambiar la carátula al editar una canción): sin esto el WebView no abre nada
            @Override
            public boolean onShowFileChooser(WebView v, android.webkit.ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                try {
                    startActivityForResult(params.createIntent(), REQ_FILE);
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                Boolean f = Flavor.overrideUrl(MainActivity.this, u);
                if (f != null) return f;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                if (LocalMusic.HOST.equals(r.getUrl().getHost())) return LocalMusic.serve(MainActivity.this, r.getUrl());   // carátulas locales
                return Flavor.intercept(r);
            }

            @Override
            public void onPageStarted(WebView v, String url, Bitmap f) {
                appPage = Flavor.isAppPage(Uri.parse(url));
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                CookieManager.getInstance().flush();
                if (!insetsJs.isEmpty()) v.evaluateJavascript(insetsJs, null);
                if (Flavor.isAppPage(Uri.parse(url)) && !Flavor.needsLogin()) {
                    // desde un widget, la pantalla de carga se queda hasta que la web avisa (reveal) de que el
                    // reproductor ya está abierto: así no se ve Inicio antes. Si no avisa en 5 s, se muestra igual.
                    if (openPlayerPending) { openPlayerPending = false; main.postDelayed(MainActivity.this::revealWeb, 5000); }
                    else revealWeb();
                    Flavor.onPageReady(MainActivity.this);
                    pushState();
                }
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) showLogin("No se pudo conectar. Comprueba tu conexión e inténtalo de nuevo.");
            }
        });
    }

    private LinearLayout buildLogin() {
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        l.setGravity(Gravity.CENTER);
        l.setPadding(dp(28), dp(32), dp(28), dp(32));
        l.setBackgroundColor(getColor(R.color.bg));
        l.setClickable(true);

        FrameLayout logo = new FrameLayout(this);
        GradientDrawable lb = new GradientDrawable(GradientDrawable.Orientation.TL_BR,
                new int[]{getColor(R.color.grad_start), getColor(R.color.grad_end)});
        lb.setCornerRadius(dp(26));
        logo.setBackground(lb);
        logo.setElevation(dp(6));
        ImageView mark = new ImageView(this);
        mark.setImageResource(R.drawable.ic_fg);
        logo.addView(mark, new FrameLayout.LayoutParams(-1, -1));
        LinearLayout.LayoutParams llp = new LinearLayout.LayoutParams(dp(96), dp(96));
        llp.bottomMargin = dp(28);
        l.addView(logo, llp);

        TextView title = new TextView(this);
        title.setText(Flavor.loginTitle());
        title.setTextColor(getColor(R.color.text));
        title.setTextSize(32);
        title.setTypeface(Typeface.create("sans-serif", Typeface.BOLD));
        title.setLetterSpacing(-0.02f);
        title.setGravity(Gravity.CENTER);
        l.addView(title);

        TextView sub = new TextView(this);
        sub.setText(Flavor.loginText());
        sub.setTextColor(getColor(R.color.text_dim));
        sub.setTextSize(15);
        sub.setLineSpacing(0, 1.15f);
        sub.setGravity(Gravity.CENTER);
        sub.setPadding(0, dp(10), 0, dp(36));
        l.addView(sub);

        loginBtn = new Button(this);
        loginBtn.setText(Flavor.needsLoginScreen() ? Flavor.loginButton() : "Reintentar");
        loginBtn.setAllCaps(false);
        loginBtn.setTextColor(getColor(R.color.on_accent));
        loginBtn.setTextSize(16);
        loginBtn.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        GradientDrawable g = new GradientDrawable();
        g.setColor(getColor(R.color.accent));
        g.setCornerRadius(dp(28));
        loginBtn.setBackground(g);
        loginBtn.setStateListAnimator(null);
        loginBtn.setOnClickListener(v -> {
            if (Flavor.needsLoginScreen()) Flavor.login(this);
            else { showLoading(""); loadStart(false); }
        });
        LinearLayout.LayoutParams blp = new LinearLayout.LayoutParams(-1, dp(56));
        blp.leftMargin = blp.rightMargin = dp(8);
        l.addView(loginBtn, blp);

        spinner = new ProgressBar(this);
        spinner.setIndeterminateTintList(ColorStateList.valueOf(getColor(R.color.accent)));
        spinner.setVisibility(View.GONE);
        l.addView(spinner, new LinearLayout.LayoutParams(dp(40), dp(40)));

        status = new TextView(this);
        status.setTextColor(getColor(R.color.text_dim));
        status.setTextSize(14);
        status.setGravity(Gravity.CENTER);
        status.setPadding(0, dp(18), 0, 0);
        l.addView(status);
        return l;
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        setIntent(i);
        // app ya abierta: el reproductor se abre al instante (sin animación) mientras Android la trae al frente
        if (i.getBooleanExtra(EXTRA_OPEN_PLAYER, false) && web.getVisibility() == View.VISIBLE)
            web.evaluateJavascript("window.__openPlayer&&window.__openPlayer(true)", null);
        Flavor.handleIntent(this, i);
    }

    private void revealWeb() {
        web.setVisibility(View.VISIBLE);
        loginView.setVisibility(View.GONE);
    }

    void setStatus(String msg) { status.setText(msg == null ? "" : msg); }

    void showLoading(String msg) {
        loginView.setVisibility(View.VISIBLE);
        loginBtn.setVisibility(View.GONE);
        spinner.setVisibility(View.VISIBLE);
        status.setText(msg);
    }

    void showLogin(String msg) {
        web.setVisibility(View.INVISIBLE);
        loginView.setVisibility(View.VISIBLE);
        loginBtn.setVisibility(View.VISIBLE);
        spinner.setVisibility(View.GONE);
        status.setText(msg == null ? "" : msg);
    }

    // ------------------------------------------------------------------ editar canciones del dispositivo
    private void localEditDone(int reqId, String err) {
        pushToWeb("window.__localEdit&&window.__localEdit(" + reqId + "," + (err == null) + "," + JSONObject.quote(err == null ? "" : err) + ")");
    }

    private void startLocalEdit(int reqId, long id, String json) {
        Uri uri = android.content.ContentUris.withAppendedId(android.provider.MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, id);
        Runnable run = () -> new Thread(() -> localEditDone(reqId, LocalMusic.editTags(this, uri, id, json))).start();
        Runnable deny = () -> localEditDone(reqId, "No has dado permiso para modificar el archivo");
        try {
            if (Build.VERSION.SDK_INT >= 30) {   // aviso del sistema: «¿Permitir que JellyMusic modifique este archivo?»
                android.app.PendingIntent pi = android.provider.MediaStore.createWriteRequest(getContentResolver(), Collections.singletonList(uri));
                pendingWrite = run; pendingWriteDenied = deny;
                startIntentSenderForResult(pi.getIntentSender(), REQ_WRITE, null, 0, 0, 0);
            } else if (Build.VERSION.SDK_INT == 29) {
                try {
                    android.os.ParcelFileDescriptor fd = getContentResolver().openFileDescriptor(uri, "rw");
                    if (fd != null) fd.close();
                    run.run();
                } catch (android.app.RecoverableSecurityException rse) {
                    pendingWrite = run; pendingWriteDenied = deny;
                    startIntentSenderForResult(rse.getUserAction().getActionIntent().getIntentSender(), REQ_WRITE, null, 0, 0, 0);
                }
            } else if (checkSelfPermission(android.Manifest.permission.WRITE_EXTERNAL_STORAGE) == android.content.pm.PackageManager.PERMISSION_GRANTED) {
                run.run();
            } else {
                pendingWrite = run; pendingWriteDenied = deny;
                requestPermissions(new String[]{ android.Manifest.permission.WRITE_EXTERNAL_STORAGE }, REQ_WPERM);
            }
        } catch (Exception e) {
            localEditDone(reqId, "No se pudo pedir permiso para modificar el archivo");
        }
    }

    private void finishWrite(boolean ok) {
        Runnable r = ok ? pendingWrite : pendingWriteDenied;
        pendingWrite = null; pendingWriteDenied = null;
        if (r != null) r.run();
    }

    @Override
    public void onRequestPermissionsResult(int req, @NonNull String[] perms, @NonNull int[] res) {
        super.onRequestPermissionsResult(req, perms, res);
        if (req == REQ_WPERM) { finishWrite(res.length > 0 && res[0] == android.content.pm.PackageManager.PERMISSION_GRANTED); return; }
        if (req != REQ_AUDIO) return;
        boolean ok = res.length > 0 && res[0] == android.content.pm.PackageManager.PERMISSION_GRANTED;
        // denegado «para siempre»: Android ya no muestra el diálogo; se abren los ajustes de la app
        if (!ok && !shouldShowRequestPermissionRationale(LocalMusic.permissionName())) {
            try { startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))); } catch (Exception ignored) { }
        }
        pushToWeb("window.__localPerm&&window.__localPerm('" + (ok ? "granted" : "denied") + "')");
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQ_WRITE) { finishWrite(res == RESULT_OK); return; }
        if (req == REQ_FILE && fileCallback != null) {
            fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(res, data));
            fileCallback = null;
        }
    }

    @Override
    protected void onSaveInstanceState(@NonNull Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onDestroy() {
        web.removeJavascriptInterface("ViniloNative");
        web.destroy();
        super.onDestroy();
    }

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }
}
