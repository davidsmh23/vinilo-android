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
import android.graphics.RectF;
import android.graphics.Shader;
import android.os.Build;
import android.os.Bundle;
import android.util.SizeF;
import android.widget.RemoteViews;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.Map;

/**
 * Widget único de la pantalla de inicio: la portada (casi cuadrada, esquinas suaves) y debajo
 * atrás · reproducir/pausa · siguiente, con los colores de Material You (Android 12+: salen del fondo
 * de pantalla; antes, el rosa de la app). Se puede cambiar de tamaño: si queda bajito (una fila) pasa
 * a la versión apaisada, con la portada a la izquierda. El estado lo guarda PlaybackService
 * (preferencias + carátula cuadrada en disco).
 */
final class Widgets {
    private Widgets() { }

    static final String ACT_TOGGLE = "es.davidsmh.vinilo.widget.TOGGLE";
    static final String ACT_PREV = "es.davidsmh.vinilo.widget.PREV";
    static final String ACT_NEXT = "es.davidsmh.vinilo.widget.NEXT";
    private static final String PREFS = "widget";
    /** Por debajo de esta altura (dp) el widget es una fila: diseño apaisado. */
    private static final int WIDE_BELOW_DP = 130;

    public static class PlayerWidget extends AppWidgetProvider {
        @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { for (int id : ids) m.updateAppWidget(id, forWidget(c, m, id)); }
        @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) { m.updateAppWidget(id, forWidget(c, m, id)); }
    }

    /** Botones del widget: mandan al reproductor si está vivo; si no, abren la app. */
    public static class Action extends BroadcastReceiver {
        @Override
        public void onReceive(Context c, Intent i) {
            androidx.media3.exoplayer.ExoPlayer p = PlaybackService.player();
            if (p == null || p.getMediaItemCount() == 0) {
                c.startActivity(new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                return;
            }
            String a = i.getAction();
            if (ACT_PREV.equals(a)) { p.seekToPrevious(); if (!p.getPlayWhenReady()) p.play(); return; }   // >3 s: al principio; si no, la anterior
            if (ACT_NEXT.equals(a)) { p.seekToNext(); if (!p.getPlayWhenReady()) p.play(); return; }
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

    /** Descarga la carátula (con las credenciales del servidor) y la guarda cuadrada. */
    static void fetchArt(Context c, String url, String id, Runnable done) {
        new Thread(() -> {
            try {
                Bitmap b;
                if (url.startsWith("content://")) {   // carátula de una canción del dispositivo
                    try (InputStream in = c.getContentResolver().openInputStream(android.net.Uri.parse(url))) { b = BitmapFactory.decodeStream(in); }
                } else {
                    HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
                    for (Map.Entry<String, String> e : Flavor.headersFor(android.net.Uri.parse(url)).entrySet()) h.setRequestProperty(e.getKey(), e.getValue());
                    h.setConnectTimeout(8000); h.setReadTimeout(15000);
                    try (InputStream in = h.getInputStream()) { b = BitmapFactory.decodeStream(in); }
                }
                if (b == null) return;
                int side = Math.min(b.getWidth(), b.getHeight());
                Bitmap sq = Bitmap.createScaledBitmap(Bitmap.createBitmap(b, (b.getWidth() - side) / 2, (b.getHeight() - side) / 2, side, side), 480, 480, true);
                try (FileOutputStream o = new FileOutputStream(new File(c.getFilesDir(), "widget_art.png"))) { sq.compress(Bitmap.CompressFormat.PNG, 100, o); }
                c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("artFile", id).apply();
                done.run();
            } catch (Exception ignored) { }
        }).start();
    }

    static void refreshAll(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        int[] ids = m.getAppWidgetIds(new ComponentName(c, PlayerWidget.class));
        for (int id : ids) m.updateAppWidget(id, forWidget(c, m, id));
    }

    // ------------------------------------------------------------------ pintar
    /** Android 12+: los dos diseños y el sistema elige según el tamaño real; antes, según la altura mínima. */
    private static RemoteViews forWidget(Context c, AppWidgetManager m, int id) {
        if (Build.VERSION.SDK_INT >= 31) {
            Map<SizeF, RemoteViews> sizes = new HashMap<>();
            sizes.put(new SizeF(110f, 50f), build(c, R.layout.widget_player_wide));
            sizes.put(new SizeF(110f, WIDE_BELOW_DP), build(c, R.layout.widget_player));
            return new RemoteViews(sizes);
        }
        Bundle o = m.getAppWidgetOptions(id);
        int h = o == null ? 200 : o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 200);
        return build(c, h < WIDE_BELOW_DP ? R.layout.widget_player_wide : R.layout.widget_player);
    }

    /** Carátula con las esquinas redondeadas (como la de la app). */
    private static Bitmap rounded(Bitmap src) {
        int s = src.getWidth();
        Bitmap out = Bitmap.createBitmap(s, s, Bitmap.Config.ARGB_8888);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setShader(new BitmapShader(src, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP));
        float r = s * .09f;
        new Canvas(out).drawRoundRect(new RectF(0, 0, s, s), r, r, p);
        return out;
    }

    static RemoteViews build(Context c, int layout) {
        SharedPreferences sp = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String title = sp.getString("title", null), artist = sp.getString("artist", null);
        boolean playing = sp.getBoolean("playing", false);
        RemoteViews v = new RemoteViews(c.getPackageName(), layout);
        File art = new File(c.getFilesDir(), "widget_art.png");
        Bitmap b = art.exists() && sp.getString("artId", "").equals(sp.getString("artFile", "-")) ? BitmapFactory.decodeFile(art.getPath()) : null;
        if (b != null) v.setImageViewBitmap(R.id.w_art, rounded(b));
        else v.setImageViewResource(R.id.w_art, R.drawable.wd_ph);
        v.setContentDescription(R.id.w_art, title != null ? title + (artist != null ? " · " + artist : "") : "JellyMusic");
        v.setImageViewResource(R.id.w_play, playing ? R.drawable.ic_w_pause : R.drawable.ic_w_play);
        v.setContentDescription(R.id.w_play, playing ? "Pausar" : "Reproducir");

        int flags = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent open = PendingIntent.getActivity(c, 1, new Intent(c, MainActivity.class)
                .putExtra(MainActivity.EXTRA_OPEN_PLAYER, title != null)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP), flags);
        v.setOnClickPendingIntent(R.id.w_art, open);
        v.setOnClickPendingIntent(android.R.id.background, open);
        boolean alive = PlaybackService.player() != null;   // sin el servicio vivo no hay cola: los botones abren la app
        v.setOnClickPendingIntent(R.id.w_play, alive ? PendingIntent.getBroadcast(c, 2, new Intent(c, Action.class).setAction(ACT_TOGGLE), flags) : open);
        v.setOnClickPendingIntent(R.id.w_prev, alive ? PendingIntent.getBroadcast(c, 3, new Intent(c, Action.class).setAction(ACT_PREV), flags) : open);
        v.setOnClickPendingIntent(R.id.w_next, alive ? PendingIntent.getBroadcast(c, 4, new Intent(c, Action.class).setAction(ACT_NEXT), flags) : open);
        return v;
    }
}
