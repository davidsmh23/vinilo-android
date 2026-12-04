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
import android.webkit.CookieManager;
import android.widget.RemoteViews;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.Map;

/**
 * Widgets de la pantalla de inicio, minimalistas y sin nada que configurar.
 *  - «Vinilo» (PlayerWidget): redimensionable; el diseño se adapta al tamaño: mini (carátula + ▶),
 *    alargado (carátula, título, ▶ ⏭), cuadrado (carátula grande + título) y grande (⏮ ▶ ⏭).
 *  - «Vinilo · Carátula» (CoverWidget): solo la portada con un ▶ en la esquina.
 * Claro/oscuro según el dispositivo (colores w_* en values/values-night). El estado lo guarda el
 * servicio de reproducción (preferencias + carátula en disco) para sobrevivir a reinicios.
 */
final class Widgets {
    private Widgets() { }

    static final String ACT_TOGGLE = "es.davidsmh.vinilo.widget.TOGGLE";
    static final String ACT_NEXT = "es.davidsmh.vinilo.widget.NEXT";
    static final String ACT_PREV = "es.davidsmh.vinilo.widget.PREV";
    private static final String PREFS = "widget";

    /** Proveedor «Vinilo» (adaptable). */
    public static class PlayerWidget extends AppWidgetProvider {
        @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { for (int id : ids) push(c, m, id, false); }
        @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) { push(c, m, id, false); }
    }

    /** Proveedor «Vinilo · Carátula». */
    public static class CoverWidget extends AppWidgetProvider {
        @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { for (int id : ids) push(c, m, id, true); }
        @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) { push(c, m, id, true); }
    }

    /** Botones de los widgets: mandan al reproductor si está vivo; si no, abren la app. */
    public static class Action extends BroadcastReceiver {
        @Override
        public void onReceive(Context c, Intent i) {
            androidx.media3.exoplayer.ExoPlayer p = PlaybackService.player();
            if (p == null || p.getMediaItemCount() == 0) {
                c.startActivity(new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                return;
            }
            String a = i.getAction();
            if (ACT_TOGGLE.equals(a)) {
                if (p.getPlayWhenReady() && p.getPlaybackState() != androidx.media3.common.Player.STATE_ENDED) p.pause();
                else {
                    if (p.getPlaybackState() == androidx.media3.common.Player.STATE_IDLE) p.prepare();
                    if (p.getPlaybackState() == androidx.media3.common.Player.STATE_ENDED) p.seekToDefaultPosition();
                    p.play();
                }
            } else if (ACT_NEXT.equals(a)) { if (p.hasNextMediaItem()) p.seekToNextMediaItem(); }
            else if (ACT_PREV.equals(a)) p.seekToPrevious();
        }
    }

    // ------------------------------------------------------------------ estado (lo escribe el servicio)
    static void save(Context c, String title, String artist, boolean playing, String artId) {
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putString("title", title).putString("artist", artist).putBoolean("playing", playing)
                .putString("artId", artId).apply();
    }

    /** Descarga la carátula (con la cookie de la sesión), la redondea y la guarda para los widgets. */
    static void fetchArt(Context c, String url, String id, Runnable done) {
        new Thread(() -> {
            try {
                HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
                String ck = CookieManager.getInstance().getCookie(Api.BASE);
                if (ck != null) h.setRequestProperty("Cookie", ck);
                h.setConnectTimeout(8000); h.setReadTimeout(15000);
                Bitmap b;
                try (InputStream in = h.getInputStream()) { b = BitmapFactory.decodeStream(in); }
                if (b == null) return;
                Bitmap r = rounded(Bitmap.createScaledBitmap(b, 360, 360, true), 34);
                try (FileOutputStream o = new FileOutputStream(new File(c.getFilesDir(), "widget_art.png"))) { r.compress(Bitmap.CompressFormat.PNG, 100, o); }
                c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("artFile", id).apply();
                done.run();
            } catch (Exception ignored) { }
        }).start();
    }

    private static Bitmap rounded(Bitmap src, float r) {
        Bitmap out = Bitmap.createBitmap(src.getWidth(), src.getHeight(), Bitmap.Config.ARGB_8888);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setShader(new BitmapShader(src, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP));
        new Canvas(out).drawRoundRect(new RectF(0, 0, src.getWidth(), src.getHeight()), r, r, p);
        return out;
    }

    /** Repinta todos los widgets con el estado guardado. */
    static void refreshAll(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        for (int id : m.getAppWidgetIds(new ComponentName(c, PlayerWidget.class))) push(c, m, id, false);
        for (int id : m.getAppWidgetIds(new ComponentName(c, CoverWidget.class))) push(c, m, id, true);
    }

    // ------------------------------------------------------------------ pintar
    private static void push(Context c, AppWidgetManager m, int id, boolean cover) {
        RemoteViews v;
        if (cover) v = build(c, R.layout.widget_cover);
        else if (Build.VERSION.SDK_INT >= 31) {   // Android 12+: el sistema elige el diseño según el tamaño real
            Map<SizeF, RemoteViews> sizes = new HashMap<>();
            sizes.put(new SizeF(50f, 40f), build(c, R.layout.widget_mini));
            sizes.put(new SizeF(200f, 40f), build(c, R.layout.widget_bar));
            sizes.put(new SizeF(110f, 150f), build(c, R.layout.widget_square));
            sizes.put(new SizeF(240f, 140f), build(c, R.layout.widget_large));
            v = new RemoteViews(sizes);
        } else {
            Bundle o = m.getAppWidgetOptions(id);
            int w = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH), hgt = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT);
            int layout = w >= 240 && hgt >= 140 ? R.layout.widget_large : hgt >= 150 ? R.layout.widget_square : w >= 200 ? R.layout.widget_bar : R.layout.widget_mini;
            v = build(c, layout);
        }
        m.updateAppWidget(id, v);
    }

    private static RemoteViews build(Context c, int layout) {
        SharedPreferences sp = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String title = sp.getString("title", null), artist = sp.getString("artist", null);
        boolean playing = sp.getBoolean("playing", false);
        RemoteViews v = new RemoteViews(c.getPackageName(), layout);
        if (layout != R.layout.widget_cover && layout != R.layout.widget_mini) {
            v.setTextViewText(R.id.w_title, title != null ? title : "Vinilo");
            v.setTextViewText(R.id.w_artist, artist != null ? artist : "Toca para elegir música");
        }
        File art = new File(c.getFilesDir(), "widget_art.png");
        String artId = sp.getString("artId", ""), artFile = sp.getString("artFile", "-");
        Bitmap b = art.exists() && artId.equals(artFile) ? BitmapFactory.decodeFile(art.getPath()) : null;
        if (b != null) v.setImageViewBitmap(R.id.w_art, b); else v.setImageViewResource(R.id.w_art, R.drawable.widget_ph);
        v.setImageViewResource(R.id.w_play, playing ? R.drawable.ic_w_pause : R.drawable.ic_w_play);
        v.setContentDescription(R.id.w_play, playing ? "Pausar" : "Reproducir");

        int flags = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent open = PendingIntent.getActivity(c, 1, new Intent(c, MainActivity.class)
                .putExtra(MainActivity.EXTRA_OPEN_PLAYER, title != null)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP), flags);
        v.setOnClickPendingIntent(android.R.id.background, open);
        v.setOnClickPendingIntent(R.id.w_art, open);
        // sin el servicio vivo no hay cola que reanudar: el ▶ abre la app
        v.setOnClickPendingIntent(R.id.w_play, PlaybackService.player() == null ? open : action(c, ACT_TOGGLE, 2));
        if (layout == R.layout.widget_bar || layout == R.layout.widget_large) v.setOnClickPendingIntent(R.id.w_next, action(c, ACT_NEXT, 3));
        if (layout == R.layout.widget_large) v.setOnClickPendingIntent(R.id.w_prev, action(c, ACT_PREV, 4));
        return v;
    }

    private static PendingIntent action(Context c, String a, int code) {
        return PendingIntent.getBroadcast(c, code, new Intent(c, Action.class).setAction(a),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }
}
