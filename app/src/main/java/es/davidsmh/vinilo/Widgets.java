package es.davidsmh.vinilo;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Shader;
import android.os.Bundle;
import android.webkit.CookieManager;
import android.widget.RemoteViews;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Widgets de la pantalla de inicio: minimalistas, sin nada que configurar y con los colores de
 * Material You (Android 12+: salen del fondo de pantalla; antes, el rosa de Vinilo).
 *  - Disco:   cuadrado redondeado, carátula en círculo (con el agujero de un vinilo) y ▶ abajo a la derecha.
 *  - Galleta: forma ondulada de nueve lóbulos con la carátula en círculo.
 *  - Círculo: un disco: la carátula dentro de un aro de color.
 *  - Sol:     forma de doce ondas; la carátula se recorta con la misma forma.
 *  - Píldora: cápsula alargada con carátula, título, artista y ▶.
 * El estado lo guarda PlaybackService (preferencias + carátula cuadrada en disco).
 */
final class Widgets {
    private Widgets() { }

    static final String ACT_TOGGLE = "es.davidsmh.vinilo.widget.TOGGLE";
    private static final String PREFS = "widget";
    private static final int MASK_VINYL = 0, MASK_SUN = 1;

    /** Base: cada forma es un proveedor con su diseño y su recorte de carátula. */
    public abstract static class Base extends AppWidgetProvider {
        abstract int layout();
        int mask() { return MASK_VINYL; }
        @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { for (int id : ids) m.updateAppWidget(id, build(c, layout(), mask())); }
        @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) { m.updateAppWidget(id, build(c, layout(), mask())); }
    }
    public static class DiscWidget extends Base { int layout() { return R.layout.widget_disc; } }
    public static class CookieWidget extends Base { int layout() { return R.layout.widget_cookie; } }
    public static class CircleWidget extends Base { int layout() { return R.layout.widget_circle; } }
    public static class SunWidget extends Base { int layout() { return R.layout.widget_sun; } @Override int mask() { return MASK_SUN; } }
    public static class PillWidget extends Base { int layout() { return R.layout.widget_pill; } }

    private static final Class<?>[] ALL = { DiscWidget.class, CookieWidget.class, CircleWidget.class, SunWidget.class, PillWidget.class };

    /** ▶/⏸ de los widgets: manda al reproductor si está vivo; si no, abre la app. */
    public static class Action extends BroadcastReceiver {
        @Override
        public void onReceive(Context c, Intent i) {
            androidx.media3.exoplayer.ExoPlayer p = PlaybackService.player();
            if (p == null || p.getMediaItemCount() == 0) {
                c.startActivity(new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                return;
            }
            if (p.getPlayWhenReady() && p.getPlaybackState() != androidx.media3.common.Player.STATE_ENDED) p.pause();
            else {
                if (p.getPlaybackState() == androidx.media3.common.Player.STATE_IDLE) p.prepare();
                if (p.getPlaybackState() == androidx.media3.common.Player.STATE_ENDED) p.seekToDefaultPosition();
                p.play();
            }
        }
    }

    // ------------------------------------------------------------------ estado (lo escribe el servicio)
    static void save(Context c, String title, String artist, boolean playing, String artId) {
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putString("title", title).putString("artist", artist).putBoolean("playing", playing)
                .putString("artId", artId).apply();
    }

    /** Descarga la carátula (con la cookie de la sesión) y la guarda cuadrada; cada widget la recorta a su forma. */
    static void fetchArt(Context c, String url, String id, Runnable done) {
        new Thread(() -> {
            try {
                Bitmap b;
                if (url.startsWith("content://")) {   // carátula de una canción del dispositivo
                    try (InputStream in = c.getContentResolver().openInputStream(android.net.Uri.parse(url))) { b = BitmapFactory.decodeStream(in); }
                } else {
                    HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
                    for (java.util.Map.Entry<String, String> e : Flavor.headersFor(android.net.Uri.parse(url)).entrySet()) h.setRequestProperty(e.getKey(), e.getValue());
                    h.setConnectTimeout(8000); h.setReadTimeout(15000);
                    try (InputStream in = h.getInputStream()) { b = BitmapFactory.decodeStream(in); }
                }
                if (b == null) return;
                int side = Math.min(b.getWidth(), b.getHeight());
                Bitmap sq = Bitmap.createScaledBitmap(Bitmap.createBitmap(b, (b.getWidth() - side) / 2, (b.getHeight() - side) / 2, side, side), 300, 300, true);
                try (FileOutputStream o = new FileOutputStream(new File(c.getFilesDir(), "widget_art.png"))) { sq.compress(Bitmap.CompressFormat.PNG, 100, o); }
                c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("artFile", id).apply();
                done.run();
            } catch (Exception ignored) { }
        }).start();
    }

    static void refreshAll(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        for (Class<?> k : ALL) {
            int[] ids = m.getAppWidgetIds(new ComponentName(c, k));
            if (ids.length == 0) continue;
            try {
                Base w = (Base) k.getDeclaredConstructor().newInstance();
                RemoteViews v = build(c, w.layout(), w.mask());
                for (int id : ids) m.updateAppWidget(id, v);
            } catch (Exception ignored) { }
        }
    }

    // ------------------------------------------------------------------ recortes de la carátula
    /** Círculo con el agujero central de un vinilo (del color del fondo del widget). */
    private static Bitmap vinyl(Context c, Bitmap src) {
        int s = src.getWidth();
        Bitmap out = Bitmap.createBitmap(s, s, Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(out);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setShader(new BitmapShader(src, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP));
        cv.drawCircle(s / 2f, s / 2f, s / 2f, p);
        Paint hole = new Paint(Paint.ANTI_ALIAS_FLAG);
        hole.setColor(c.getColor(R.color.wd_bg));
        cv.drawCircle(s / 2f, s / 2f, s * .055f, hole);
        Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
        ring.setStyle(Paint.Style.STROKE); ring.setStrokeWidth(s * .012f); ring.setColor(0x33000000);
        cv.drawCircle(s / 2f, s / 2f, s * .055f + s * .006f, ring);
        return out;
    }

    /** Forma de doce ondas suaves (la misma del fondo del widget «Sol»). */
    private static Bitmap sun(Bitmap src) {
        int s = src.getWidth();
        Bitmap out = Bitmap.createBitmap(s, s, Bitmap.Config.ARGB_8888);
        Path path = new Path();
        float cx = s / 2f, R = s / 2f / 1.045f;
        for (int i = 0; i <= 240; i++) {
            double t = 2 * Math.PI * i / 240;
            double r = R * (1 + .045 * Math.cos(12 * t));
            float x = (float) (cx + r * Math.cos(t - Math.PI / 2)), y = (float) (cx + r * Math.sin(t - Math.PI / 2));
            if (i == 0) path.moveTo(x, y); else path.lineTo(x, y);
        }
        path.close();
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setShader(new BitmapShader(src, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP));
        new Canvas(out).drawPath(path, p);
        return out;
    }

    // ------------------------------------------------------------------ pintar
    static RemoteViews build(Context c, int layout, int mask) {
        SharedPreferences sp = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String title = sp.getString("title", null), artist = sp.getString("artist", null);
        boolean playing = sp.getBoolean("playing", false);
        RemoteViews v = new RemoteViews(c.getPackageName(), layout);
        if (layout == R.layout.widget_pill) {
            v.setTextViewText(R.id.w_title, title != null ? title : "JellyMusic");
            v.setTextViewText(R.id.w_artist, artist != null ? artist : "Toca para elegir música");
        }
        File art = new File(c.getFilesDir(), "widget_art.png");
        Bitmap b = art.exists() && sp.getString("artId", "").equals(sp.getString("artFile", "-")) ? BitmapFactory.decodeFile(art.getPath()) : null;
        if (b != null) v.setImageViewBitmap(R.id.w_art, mask == MASK_SUN ? sun(b) : vinyl(c, b));
        else v.setImageViewResource(R.id.w_art, R.drawable.wd_ph);
        v.setImageViewResource(R.id.w_play, playing ? R.drawable.ic_w_pause : R.drawable.ic_w_play);
        v.setContentDescription(R.id.w_play, playing ? "Pausar" : "Reproducir");

        int flags = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent open = PendingIntent.getActivity(c, 1, new Intent(c, MainActivity.class)
                .putExtra(MainActivity.EXTRA_OPEN_PLAYER, title != null)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP), flags);
        v.setOnClickPendingIntent(R.id.w_art, open);
        if (layout == R.layout.widget_disc || layout == R.layout.widget_pill) v.setOnClickPendingIntent(android.R.id.background, open);
        else v.setOnClickPendingIntent(R.id.w_shape, open);
        // sin el servicio vivo no hay cola que reanudar: el ▶ abre la app
        v.setOnClickPendingIntent(R.id.w_play, PlaybackService.player() == null ? open
                : PendingIntent.getBroadcast(c, 2, new Intent(c, Action.class).setAction(ACT_TOGGLE), flags));
        return v;
    }
}
