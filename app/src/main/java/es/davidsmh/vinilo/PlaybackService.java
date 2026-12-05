package es.davidsmh.vinilo;

import android.app.PendingIntent;
import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.webkit.CookieManager;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DataSourceBitmapLoader;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.datasource.ResolvingDataSource;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;

import com.google.common.util.concurrent.Futures;
import com.google.common.util.concurrent.ListenableFuture;
import com.google.common.util.concurrent.MoreExecutors;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.Executors;

/**
 * Reproduccion en segundo plano con Media3: ExoPlayer + MediaSession. Media3 pone la notificacion,
 * los controles de la pantalla de bloqueo, el foco de audio, los botones de auriculares/Bluetooth y
 * pausa al desconectar los auriculares. El audio y las caratulas se piden a vinilo.davidsmh.es con
 * la cookie de sesion del WebView (Pocket ID); solo se admiten URLs de nuestro propio servidor.
 */
@UnstableApi
public class PlaybackService extends MediaSessionService {
    private ExoPlayer player;
    private MediaSession session;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private String reportedKey = "";
    private static PlaybackService instance;
    private String widgetKey = "", widgetArt = "";

    // ---------------------------------------------------------------- temporizador de apagado
    private long sleepAtMs = 0;
    private boolean sleepEotOn = false;
    private int fadeStep = 0;
    static long sleepAt() { PlaybackService s = instance; return s == null ? 0 : s.sleepAtMs; }
    static boolean sleepEot() { PlaybackService s = instance; return s != null && s.sleepEotOn; }

    /** ms > 0: parar dentro de ms; eot: al acabar la cancion; ambos 0/false: quitarlo. */
    static void sleep(int ms, boolean eot) {
        PlaybackService s = instance;
        if (s == null || s.player == null) return;
        s.handler.removeCallbacks(s.fadeRun);
        s.player.setVolume(1f);
        s.sleepAtMs = 0; s.sleepEotOn = false;
        s.player.setPauseAtEndOfMediaItems(false);
        if (eot) { s.sleepEotOn = true; s.player.setPauseAtEndOfMediaItems(true); }
        else if (ms > 0) { s.sleepAtMs = System.currentTimeMillis() + ms; s.fadeStep = 0; s.handler.postDelayed(s.fadeRun, ms); }
    }

    /** Al llegar la hora: 8 s bajando el volumen y pausa (como en las apps de musica). */
    private final Runnable fadeRun = new Runnable() {
        @Override
        public void run() {
            if (player == null) return;
            fadeStep++;
            if (fadeStep <= 16) { player.setVolume(1f - fadeStep / 16f); handler.postDelayed(this, 500); return; }
            player.pause(); player.setVolume(1f); sleepAtMs = 0; fadeStep = 0;
        }
    };

    /** El reproductor, si el servicio está vivo (lo usan los botones de los widgets). */
    static ExoPlayer player() { PlaybackService s = instance; return s == null ? null : s.player; }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        DataSource.Factory http = new DefaultHttpDataSource.Factory()
                .setUserAgent("JellyMusic-Android")
                .setConnectTimeoutMs(15000)
                .setReadTimeoutMs(30000)
                .setAllowCrossProtocolRedirects(false);
        // Credenciales de cada variante (cookie de Pocket ID o token de Jellyfin) en cada peticion de audio/caratula
        DataSource.Factory withCookie = new ResolvingDataSource.Factory(http, spec -> {
            java.util.Map<String, String> h = Flavor.headersFor(spec.uri);
            return h.isEmpty() ? spec : spec.withAdditionalHeaders(h);
        });

        player = new ExoPlayer.Builder(this)
                .setMediaSourceFactory(new DefaultMediaSourceFactory(new androidx.media3.datasource.DefaultDataSource.Factory(this, withCookie)))
                .setAudioAttributes(new AudioAttributes.Builder()
                        .setUsage(C.USAGE_MEDIA)
                        .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                        .build(), true)
                .setHandleAudioBecomingNoisy(true)
                .setWakeMode(C.WAKE_MODE_NETWORK)
                .build();

        PendingIntent open = PendingIntent.getActivity(this, 0,
                new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        session = new MediaSession.Builder(this, player)
                .setSessionActivity(open)
                .setBitmapLoader(new DataSourceBitmapLoader(
                        MoreExecutors.listeningDecorator(Executors.newSingleThreadExecutor()), new androidx.media3.datasource.DefaultDataSource.Factory(this, withCookie)))
                .setCallback(new MediaSession.Callback() {
                    @NonNull
                    @Override
                    public ListenableFuture<List<MediaItem>> onAddMediaItems(@NonNull MediaSession s,
                            @NonNull MediaSession.ControllerInfo c, @NonNull List<MediaItem> items) {
                        // Media3 no pasa la URI (localConfiguration) del controlador a la sesion: va en
                        // requestMetadata.mediaUri y se reconstruye aqui, validando que sea nuestra.
                        List<MediaItem> out = new ArrayList<>();
                        for (MediaItem m : items) {
                            Uri u = m.requestMetadata.mediaUri;
                            if (Flavor.isOurStream(u) || LocalMusic.isLocal(u)) out.add(m.buildUpon().setUri(u).build());
                        }
                        return Futures.immediateFuture(out);
                    }
                })
                .build();

        player.addListener(new Player.Listener() {
            @Override
            public void onMediaItemTransition(@Nullable MediaItem item, int reason) {
                if (reason != Player.MEDIA_ITEM_TRANSITION_REASON_PLAYLIST_CHANGED) reportedKey = "";
            }

            @Override
            public void onPlayWhenReadyChanged(boolean pwr, int reason) {
                // «al acabar la cancion»: ya se ha parado; se desactiva para que la siguiente suene normal
                if (reason == Player.PLAY_WHEN_READY_CHANGE_REASON_END_OF_MEDIA_ITEM && sleepEotOn) {
                    sleepEotOn = false; player.setPauseAtEndOfMediaItems(false);
                }
            }

            @Override
            public void onEvents(@NonNull Player p, @NonNull Player.Events e) {
                if (e.containsAny(Player.EVENT_MEDIA_ITEM_TRANSITION, Player.EVENT_PLAY_WHEN_READY_CHANGED,
                        Player.EVENT_PLAYBACK_STATE_CHANGED, Player.EVENT_MEDIA_METADATA_CHANGED)) updateWidgets();
            }
        });
        handler.post(reportTick);
    }

    /** Marca la cancion como escuchada en Jellyfin al pasar la mitad (o 4 min), como la web. */
    private final Runnable reportTick = new Runnable() {
        @Override
        public void run() {
            try {
                MediaItem cur = player.getCurrentMediaItem();
                long dur = player.getDuration(), pos = player.getCurrentPosition();
                if (cur != null && player.isPlaying() && dur > 30000 && pos >= Math.min(dur / 2, 240000)) {
                    String key = player.getCurrentMediaItemIndex() + ":" + cur.mediaId;
                    if (!key.equals(reportedKey)) {
                        reportedKey = key;
                        final String id = cur.mediaId;
                        if (!id.startsWith("loc")) Flavor.reportPlayed(PlaybackService.this, id);   // las locales las cuenta la web
                    }
                }
            } catch (Exception ignored) { }
            handler.postDelayed(this, 5000);
        }
    };

    /** Pasa a los widgets la canción actual y si suena (solo cuando cambia algo). */
    private void updateWidgets() {
        MediaItem cur = player.getCurrentMediaItem();
        boolean playing = player.getPlayWhenReady() && player.getPlaybackState() != Player.STATE_ENDED;
        String id = cur == null ? "" : cur.mediaId;
        String title = cur == null ? null : String.valueOf(cur.mediaMetadata.title);
        String artist = cur == null ? null : String.valueOf(cur.mediaMetadata.artist);
        // la carátula se identifica por su URL (lleva la huella de Jellyfin): si editas la portada, cambia y se vuelve a bajar
        String art = cur == null || cur.mediaMetadata.artworkUri == null ? "" : cur.mediaMetadata.artworkUri.toString();
        String key = id + "|" + playing + "|" + title + "|" + artist + "|" + art;
        if (key.equals(widgetKey)) return;
        boolean newArt = !art.equals(widgetArt);
        widgetKey = key; widgetArt = art;
        Widgets.save(this, title, artist, playing, art);
        Widgets.refreshAll(this);
        if (newArt && !art.isEmpty()) Widgets.fetchArt(this, art, art, () -> Widgets.refreshAll(this));
    }

    @Nullable
    @Override
    public MediaSession onGetSession(@NonNull MediaSession.ControllerInfo controllerInfo) {
        return session;
    }

    @Override
    public void onTaskRemoved(@Nullable Intent rootIntent) {
        // Al quitar la app de recientes: si no esta sonando, se cierra todo; si suena, sigue.
        if (player == null || !player.getPlayWhenReady() || player.getMediaItemCount() == 0) stopSelf();
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        instance = null;
        if (player != null) {
            MediaItem cur = player.getCurrentMediaItem();
            if (cur != null) Widgets.save(this, String.valueOf(cur.mediaMetadata.title), String.valueOf(cur.mediaMetadata.artist), false, widgetArt);
        }
        if (session != null) { session.release(); session = null; }
        if (player != null) { player.release(); player = null; }
        Widgets.refreshAll(this);
        super.onDestroy();
    }
}
