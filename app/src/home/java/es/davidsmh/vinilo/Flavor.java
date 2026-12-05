package es.davidsmh.vinilo;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.util.Collections;
import java.util.Map;

/**
 * Variante «home» (APK de GitHub, solo para el dueño): la interfaz la sirve vinilo.davidsmh.es tras
 * Pocket ID (login en Chrome + PKCE, ver AppLogin), con las descargas de Tapedeck («Compartir») y el
 * aviso de versiones nuevas de GitHub.
 */
final class Flavor {
    private Flavor() { }

    static final boolean PLAY = false;
    static final String WEB_ORIGIN = Api.BASE;
    static final String APP_HOST = Api.HOST;
    static final boolean HAS_UPDATER = true;
    private static final String LOGIN_SCHEME = "vinilo";   // vuelta del login en Chrome: vinilo://auth?code=… (lo fija el servidor)
    private static String pendingShare;

    static String startUrl(boolean openPlayer) { return Api.BASE + "/" + (openPlayer ? "?player=1" : ""); }

    /** ¿Hace falta la pantalla de acceso nativa? (sin cookie de Pocket ID) */
    static boolean needsLogin() { return !Api.hasSession(); }
    /** ¿Esta variante tiene pantalla de acceso nativa? */
    static boolean needsLoginScreen() { return true; }

    static String loginTitle() { return "Raspy Music"; }
    static String loginText() { return "Tu música de Jellyfin, y descargas con Tapedeck.\nInicia sesión con Pocket ID para continuar."; }
    static String loginButton() { return "Entrar con Pocket ID"; }

    static void login(MainActivity a) {
        AppLogin.start(a, Api.BASE);
        a.setStatus("Completa el inicio de sesión en Chrome; volverás aquí solo.");
    }

    static void onCreate(MainActivity a, FrameLayout root, boolean first) {
        if (first) Updater.check(a);
        rememberShare(a.getIntent());
    }

    /** Intents propios: vuelta del login en Chrome y enlaces de «Compartir» pendientes. true = consumido. */
    static boolean handleIntent(MainActivity a, Intent i) {
        Uri d = i == null ? null : i.getData();
        if (AppLogin.isCallback(d, LOGIN_SCHEME)) {
            a.showLoading("Entrando…");
            AppLogin.finish(a, d, Api.BASE, (ok, msg) -> { if (ok) a.loadStart(false); else a.showLogin(msg); });
            return true;
        }
        if (rememberShare(i) && Api.hasSession()) flushShare(a);
        return false;
    }

    private static boolean rememberShare(Intent i) {
        String u = i == null ? null : i.getStringExtra(MainActivity.EXTRA_PENDING_URL);
        if (!Api.isMediaUrl(u)) return false;
        pendingShare = u;
        return true;
    }

    /** La descarga que llegó por «Compartir» mientras no había sesión. */
    static void flushShare(Activity a) {
        final String url = pendingShare;
        if (url == null) return;
        pendingShare = null;
        new Thread(() -> {
            int r = Api.enqueueM4a(url);
            a.runOnUiThread(() -> {
                if (r == Api.AUTH) { pendingShare = url; return; }
                Toast.makeText(a, r == Api.OK ? "Descarga M4A en cola ✔" : "No se pudo enviar la descarga", Toast.LENGTH_LONG).show();
            });
        }).start();
    }

    static void onPageReady(MainActivity a) { flushShare(a); }

    /** Navegación del WebView: null = decide MainActivity; true/false = resultado. */
    static Boolean overrideUrl(MainActivity a, Uri u) {
        String path = u.getPath() == null ? "" : u.getPath();
        // sesión caducada (oauth2-proxy manda al login): se entra otra vez por Chrome, no en el WebView
        if (Api.ID_HOST.equals(u.getHost()) || (Api.HOST.equals(u.getHost()) && path.startsWith("/oauth2/sign_in"))) {
            a.showLogin("Tu sesión ha caducado. Vuelve a entrar.");
            return true;
        }
        if ("https".equals(u.getScheme()) && Api.HOST.equals(u.getHost())) return false;
        return null;
    }

    static boolean isAppPage(Uri u) {
        String p = u.getPath() == null ? "" : u.getPath();
        return Api.HOST.equals(u.getHost()) && !p.startsWith("/oauth2");
    }

    static WebResourceResponse intercept(WebResourceRequest r) { return null; }

    static void onLogout(Context c) { CookieManager.getInstance().removeAllCookies(v -> CookieManager.getInstance().flush()); }

    // ---------------------------------------------------------------- reproductor y widgets
    static boolean isOurStream(Uri u) { return Api.isOurStream(u); }
    static boolean isOurImage(Uri u) { return Api.isOurImage(u); }

    /** Cabeceras para pedir audio y carátulas (la cookie de la sesión de Pocket ID). */
    static Map<String, String> headersFor(Uri u) {
        if (u == null || !Api.HOST.equals(u.getHost())) return Collections.emptyMap();
        String c = CookieManager.getInstance().getCookie(Api.BASE);
        return c == null ? Collections.emptyMap() : Collections.singletonMap("Cookie", c);
    }

    static void reportPlayed(Context c, String id) {
        if (id.matches("^[0-9a-f]{32}$")) new Thread(() -> Api.post("/api/played/" + id, null)).start();
    }

    static void setServer(Context c, String origin, String userId, String token) { }

    // ---------------------------------------------------------------- tienda y anuncios (no hay en esta variante)
    static void checkUpdate(Activity a) { Updater.check(a, true); }
    static String storeState() { return "{}"; }
    static void buy(Activity a, String id) { }
    static void privacyOptions(Activity a) { }
    static void setAdsVisible(boolean on) { }
    static int adHeightPx() { return 0; }
    static void placeBanner(int bottomInsetPx) { }
    static void onResume(Activity a) { }
}
