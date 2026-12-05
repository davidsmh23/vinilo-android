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
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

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
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executor;
import java.util.concurrent.TimeUnit;

/**
 * Vinilo: la interfaz es la web (vinilo.davidsmh.es) dentro de un WebView; el audio lo reproduce
 * PlaybackService (Media3) y la web lo controla con window.ViniloNative. El servicio avisa a la
 * web con window.__viniloState({...}). Sesion: cookie de oauth2-proxy tras Pocket ID.
 */
public class MainActivity extends Activity {
    static final String EXTRA_PENDING_URL = "pending_url";
    static final String EXTRA_OPEN_PLAYER = "open_player";   // desde un widget: abrir la pantalla de reproducción
    private static final int REQ_FILE = 41;
    private android.webkit.ValueCallback<Uri[]> fileCallback;
    private boolean openPlayerPending;
    private static final String HOME_URL = Api.BASE + "/";
    private static final String LOGIN_SCHEME = "vinilo";   // vuelta del login en Chrome: vinilo://auth?code=…

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Executor mainExec = main::post;
    private WebView web;
    private LinearLayout loginView;
    private Button loginBtn;
    private TextView status;
    private ProgressBar spinner;
    private String pendingUrl;
    private volatile String currentHost = "";

    // reproductor (MediaController conectado a PlaybackService)
    private ListenableFuture<MediaController> controllerFuture;
    private MediaController controller;
    private final List<Runnable> pendingCmds = new ArrayList<>();
    private volatile CountDownLatch connected = new CountDownLatch(1);
    private volatile String stateJson = "null";
    private boolean started;
    private boolean darkBars;

    // margenes del sistema (barra de estado, muesca, barra de gestos) en px CSS, para la web
    private String insetsJs = "";
    private ScriptHandler insetsScript;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.bg));
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.bg));
        web.setVisibility(View.INVISIBLE);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        loginView = buildLogin();
        root.addView(loginView, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        setupEdgeToEdge(root);

        setupWebView();
        if (b == null) Updater.check(this);
        pendingUrl = safePending(getIntent());
        openPlayerPending = getIntent().getBooleanExtra(EXTRA_OPEN_PLAYER, false);

        if (b != null) web.restoreState(b);
        if (AppLogin.isCallback(getIntent().getData(), LOGIN_SCHEME)) completeLogin(getIntent().getData());
        else if (Api.hasSession()) {
            showLoading("Entrando…");
            if (b == null) web.loadUrl(openPlayerPending ? HOME_URL + "?player=1" : HOME_URL);   // desde un widget: la web arranca con el reproductor abierto
        } else showLogin(null);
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
                connected.countDown();
                return;
            }
            controller.addListener(playerListener);
            updateState();
            connected.countDown();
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
            o.put("sleepEot", PlaybackService.sleepEot());   // la web muestra el indicador de carga
            int rm = c.getRepeatMode();
            o.put("repeat", rm == Player.REPEAT_MODE_ONE ? "one" : rm == Player.REPEAT_MODE_ALL ? "all" : "off");
            stateJson = o.toString();
        } catch (Exception ignored) { }
    }

    private void pushState() {
        if (!Api.HOST.equals(currentHost)) return;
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
                if (!Api.isOurStream(uri)) continue;
                MediaMetadata.Builder md = new MediaMetadata.Builder()
                        .setTitle(o.optString("title"))
                        .setArtist(o.optString("artist"))
                        .setAlbumTitle(o.optString("album"));
                String art = o.optString("art");
                if (!art.isEmpty() && Api.isOurImage(Uri.parse(art))) md.setArtworkUri(Uri.parse(art));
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

    /** API para la web. Solo responde si la pagina cargada es la nuestra (no Pocket ID). */
    private class Bridge {
        private boolean ours() { return Api.HOST.equals(currentHost); }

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
         *  espera al primer aviso (__viniloState). Antes esperaba hasta 2 s y congelaba la web al abrir. */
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

        @JavascriptInterface public void checkUpdate() { if (ours()) main.post(() -> Updater.check(MainActivity.this, true)); }

        /** La web ya está lista (con el reproductor abierto si venía de un widget): mostrarla. */
        @JavascriptInterface public void reveal() { if (ours()) main.post(MainActivity.this::revealWeb); }

        @JavascriptInterface public void sessionExpired() { if (ours()) main.post(() -> showLogin("La sesión ha caducado. Vuelve a entrar.")); }

        @JavascriptInterface
        public void logout() {
            if (!ours()) return;
            main.post(() -> {
                if (controller != null) { controller.stop(); controller.clearMediaItems(); }
                CookieManager.getInstance().removeAllCookies(v -> CookieManager.getInstance().flush());
                web.clearHistory();
                web.loadUrl("about:blank");
                showLogin("Has cerrado sesión.");
            });
        }
    }

    /** Iconos de las barras claros u oscuros segun lo que haya detras (la app dibuja de borde a borde). */
    private void applyBars(boolean dark) {
        darkBars = dark;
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
     * asi que se le pasan los margenes reales como --sat/--sab/--sal/--sar (px CSS) antes de pintar.
     */
    private void setupEdgeToEdge(View root) {
        Window w = getWindow();
        w.setStatusBarColor(Color.TRANSPARENT);
        w.setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= 29) {
            w.setStatusBarContrastEnforced(false);
            w.setNavigationBarContrastEnforced(false);
        }
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams lp = w.getAttributes();
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            w.setAttributes(lp);
        }
        if (Build.VERSION.SDK_INT >= 30) w.setDecorFitsSystemWindows(false);
        else w.getDecorView().setSystemUiVisibility(w.getDecorView().getSystemUiVisibility()
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        applyBars((getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_YES);

        root.setOnApplyWindowInsetsListener((v, ins) -> {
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
            float d = getResources().getDisplayMetrics().density;
            setInsets(top / d, ime > 0 ? 0 : bottom / d, left / d, right / d);
            loginView.setPadding(dp(28) + left, dp(32) + top, dp(28) + right, dp(32) + bottom);
            return ins;
        });
    }

    private void setInsets(float t, float b, float l, float r) {
        String js = String.format(Locale.ROOT,
                "(function(){window.__insets={t:%1$.1f,b:%2$.1f,l:%3$.1f,r:%4$.1f};(function a(){var d=document.documentElement;" +
                "if(!d)return setTimeout(a,0);d.style.setProperty('--sat','%1$.1fpx');d.style.setProperty('--sab','%2$.1fpx');" +
                "d.style.setProperty('--sal','%3$.1fpx');d.style.setProperty('--sar','%4$.1fpx');})();})();", t, b, l, r);
        if (js.equals(insetsJs)) return;
        insetsJs = js;
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {   // antes del primer pintado
            if (insetsScript != null) insetsScript.remove();
            insetsScript = WebViewCompat.addDocumentStartJavaScript(web, js, Collections.singleton(Api.BASE));
        }
        web.evaluateJavascript(js, null);
    }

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
        // Passkeys (WebAuthn) en el WebView via Credential Manager; requiere assetlinks.json en id.davidsmh.es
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
                String path = u.getPath() == null ? "" : u.getPath();
                // sesion caducada (oauth2-proxy manda al login): se entra otra vez por Chrome, no en el WebView
                if (Api.ID_HOST.equals(u.getHost()) || (Api.HOST.equals(u.getHost()) && path.startsWith("/oauth2/sign_in"))) {
                    showLogin("Tu sesión ha caducado. Vuelve a entrar.");
                    return true;
                }
                if ("https".equals(u.getScheme()) && Api.HOST.equals(u.getHost())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true;
            }

            @Override
            public void onPageStarted(WebView v, String url, Bitmap f) {
                Uri u = Uri.parse(url);
                String p = u.getPath() == null ? "" : u.getPath();
                // el puente solo funciona en nuestras paginas (no en las de Pocket ID ni en /oauth2)
                currentHost = Api.HOST.equals(u.getHost()) && !p.startsWith("/oauth2") ? Api.HOST : String.valueOf(u.getHost());
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                CookieManager.getInstance().flush();
                Uri u = Uri.parse(url);
                String p = u.getPath() == null ? "" : u.getPath();
                if (!insetsJs.isEmpty()) v.evaluateJavascript(insetsJs, null);
                if (Api.HOST.equals(u.getHost()) && !p.startsWith("/oauth2") && Api.hasSession()) {
                    // desde un widget, la pantalla de carga se queda hasta que la web avisa (reveal) de que el
                    // reproductor ya está abierto: así no se ve Inicio antes. Si no avisa en 5 s, se muestra igual.
                    if (openPlayerPending) { openPlayerPending = false; main.postDelayed(MainActivity.this::revealWeb, 5000); }
                    else revealWeb();
                    flushPending();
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
        title.setText("Vinilo");
        title.setTextColor(getColor(R.color.text));
        title.setTextSize(32);
        title.setTypeface(Typeface.create("sans-serif", Typeface.BOLD));
        title.setLetterSpacing(-0.02f);
        title.setGravity(Gravity.CENTER);
        l.addView(title);

        TextView sub = new TextView(this);
        sub.setText("Tu música de Jellyfin, y descargas con Tapedeck.\nInicia sesión con Pocket ID para continuar.");
        sub.setTextColor(getColor(R.color.text_dim));
        sub.setTextSize(15);
        sub.setLineSpacing(0, 1.15f);
        sub.setGravity(Gravity.CENTER);
        sub.setPadding(0, dp(10), 0, dp(36));
        l.addView(sub);

        loginBtn = new Button(this);
        loginBtn.setText("Entrar con Pocket ID");
        loginBtn.setAllCaps(false);
        loginBtn.setTextColor(getColor(R.color.on_accent));
        loginBtn.setTextSize(16);
        loginBtn.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        GradientDrawable g = new GradientDrawable();
        g.setColor(getColor(R.color.accent));
        g.setCornerRadius(dp(28));
        loginBtn.setBackground(g);
        loginBtn.setStateListAnimator(null);
        // Pocket ID se abre en Chrome: dentro del WebView las passkeys no funcionan (ver AppLogin)
        loginBtn.setOnClickListener(v -> {
            AppLogin.start(this, Api.BASE);
            status.setText("Completa el inicio de sesión en Chrome; volverás aquí solo.");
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

    /** Envia la descarga que llego por Compartir mientras no habia sesion. */
    private void flushPending() {
        final String url = pendingUrl;
        if (url == null) return;
        pendingUrl = null;
        new Thread(() -> {
            int r = Api.enqueueM4a(url);
            runOnUiThread(() -> {
                if (r == Api.AUTH) { pendingUrl = url; return; }
                Toast.makeText(this, r == Api.OK ? "Descarga M4A en cola ✔" : "No se pudo enviar la descarga", Toast.LENGTH_LONG).show();
            });
        }).start();
    }

    /** Vuelta del login en Chrome: canjear el codigo por la sesion y entrar. */
    private void completeLogin(Uri data) {
        showLoading("Entrando…");
        AppLogin.finish(this, data, Api.BASE, (ok, msg) -> {
            if (ok) web.loadUrl(HOME_URL);
            else showLogin(msg);
        });
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        // app ya abierta: el reproductor se abre al instante (sin animación) mientras Android la trae al frente
        if (i.getBooleanExtra(EXTRA_OPEN_PLAYER, false) && web.getVisibility() == View.VISIBLE)
            web.evaluateJavascript("window.__openPlayer&&window.__openPlayer(true)", null);
        if (AppLogin.isCallback(i.getData(), LOGIN_SCHEME)) { completeLogin(i.getData()); return; }
        String u = safePending(i);
        if (u != null) {
            pendingUrl = u;
            if (Api.hasSession()) flushPending();
        }
    }

    private static String safePending(Intent i) {
        String u = i == null ? null : i.getStringExtra(EXTRA_PENDING_URL);
        return Api.isMediaUrl(u) ? u : null;
    }

    private void revealWeb() {
        web.setVisibility(View.VISIBLE);
        loginView.setVisibility(View.GONE);
    }

    private void showLoading(String msg) {
        loginView.setVisibility(View.VISIBLE);
        loginBtn.setVisibility(View.GONE);
        spinner.setVisibility(View.VISIBLE);
        status.setText(msg);
    }

    private void showLogin(String msg) {
        web.setVisibility(View.INVISIBLE);
        loginView.setVisibility(View.VISIBLE);
        loginBtn.setVisibility(View.VISIBLE);
        spinner.setVisibility(View.GONE);
        status.setText(msg == null ? "" : msg);
    }

    @Override
    public void onBackPressed() {
        // «atras» cierra el reproductor, menus y vistas de la web (history); en la raiz, la app pasa
        // a segundo plano en vez de cerrarse (la musica sigue sonando)
        if (web.getVisibility() == View.VISIBLE && web.canGoBack()) web.goBack();
        else moveTaskToBack(true);
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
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
