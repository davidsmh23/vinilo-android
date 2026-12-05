package es.davidsmh.vinilo;

import android.net.Uri;
import android.webkit.CookieManager;

import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Cliente minimo de Vinilo: reutiliza la cookie de sesion (oauth2-proxy + Pocket ID) del WebView. */
final class Api {
    static final String HOST = "vinilo.davidsmh.es";
    static final String BASE = "https://" + HOST;
    static final String ID_HOST = "id.davidsmh.es";
    static final String COOKIE_NAME = "_oauth2_proxy_vinilo";
    static final int OK = 0, AUTH = 1, ERROR = 2;

    private static final Pattern URL_RE = Pattern.compile("https?://[^\\s<>\"]+");
    private static final Pattern ID_RE = Pattern.compile("^[0-9a-f]{32}$");
    private static final String[] MEDIA_DOMAINS = {"youtube.com", "youtu.be", "youtube-nocookie.com", "soundcloud.com", "bandcamp.com"};

    static boolean hasSession() {
        String c = CookieManager.getInstance().getCookie(BASE);
        return c != null && c.contains(COOKIE_NAME);
    }

    /** Solo se reproduce audio de nuestro servidor: https://vinilo.davidsmh.es/api/stream/<id>. */
    static boolean isOurStream(Uri u) {
        if (u == null || !"https".equals(u.getScheme()) || !HOST.equals(u.getHost())) return false;
        List<String> seg = u.getPathSegments();
        return seg.size() == 3 && "api".equals(seg.get(0)) && "stream".equals(seg.get(1)) && ID_RE.matcher(seg.get(2)).matches();
    }

    static boolean isOurImage(Uri u) {
        return u != null && "https".equals(u.getScheme()) && HOST.equals(u.getHost()) && u.getPath() != null && u.getPath().startsWith("/api/img/");
    }

    /** Saca la primera URL de musica del texto compartido ("Mira esto https://music.youtube.com/watch?v=..."). */
    static String extractUrl(String text) {
        if (text == null) return null;
        Matcher m = URL_RE.matcher(text);
        while (m.find()) {
            String u = m.group().replaceAll("[)\\].,;]+$", "");
            if (isMediaUrl(u)) return u;
        }
        return null;
    }

    /** Misma lista que el servidor de Tapedeck: cualquier app puede mandar texto a «Compartir». */
    static boolean isMediaUrl(String url) {
        if (url == null) return false;
        try {
            Uri u = Uri.parse(url);
            String h = u.getHost();
            if (h == null || !("https".equals(u.getScheme()) || "http".equals(u.getScheme()))) return false;
            h = h.toLowerCase(Locale.ROOT);
            for (String d : MEDIA_DOMAINS) if (h.equals(d) || h.endsWith("." + d)) return true;
        } catch (Exception ignored) { }
        return false;
    }

    /** POST con la cookie del WebView. Llamar fuera del hilo de UI. */
    static int post(String path, JSONObject json) {
        String cookie = CookieManager.getInstance().getCookie(BASE);
        if (cookie == null || !cookie.contains(COOKIE_NAME)) return AUTH;
        try {
            HttpURLConnection c = (HttpURLConnection) new URL(BASE + path).openConnection();
            c.setInstanceFollowRedirects(false); // un 302 a /oauth2/sign_in = sesion caducada
            c.setConnectTimeout(10000);
            c.setReadTimeout(30000);
            c.setRequestMethod("POST");
            c.setRequestProperty("Cookie", cookie);
            if (json != null) {
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json");
                byte[] body = json.toString().getBytes(StandardCharsets.UTF_8);
                try (OutputStream o = c.getOutputStream()) { o.write(body); }
            }
            int code = c.getResponseCode();
            // oauth2-proxy renueva la cookie con Set-Cookie: guardarla para no perder la sesion
            List<String> sc = c.getHeaderFields().get("Set-Cookie");
            if (sc != null) {
                CookieManager cm = CookieManager.getInstance();
                for (String s : sc) cm.setCookie(BASE, s);
                cm.flush();
            }
            c.disconnect();
            if (code >= 200 && code < 300) return OK;
            if (code == 301 || code == 302 || code == 401 || code == 403) return AUTH;
            return ERROR;
        } catch (Exception e) {
            return ERROR;
        }
    }

    static int enqueueM4a(String url) {
        try {
            return post("/api/tapedeck/download", new JSONObject().put("url", url).put("format", "m4a"));
        } catch (Exception e) {
            return ERROR;
        }
    }
}
