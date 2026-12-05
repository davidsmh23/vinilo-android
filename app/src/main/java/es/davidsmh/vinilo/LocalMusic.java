package es.davidsmh.vinilo;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Shader;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.util.LruCache;
import android.util.Size;
import android.webkit.WebResourceResponse;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/**
 * Música del dispositivo (MediaStore). La web la pide con ViniloNative.localSongs/localFolders y la mezcla
 * con la de Jellyfin (ver static/local.js). Las carátulas se sirven a la web en https://jm.local/art/<id>
 * (interceptado en MainActivity, nunca sale a la red) y al reproductor como content://…/albumart.
 */
final class LocalMusic {
    private LocalMusic() { }

    static final String HOST = "jm.local";
    private static final Uri AUDIO = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
    private static final LruCache<String, byte[]> ART = new LruCache<String, byte[]>(16 * 1024 * 1024) {
        @Override protected int sizeOf(String k, byte[] v) { return v.length; }
    };

    static String permissionName() {
        return Build.VERSION.SDK_INT >= 33 ? Manifest.permission.READ_MEDIA_AUDIO : Manifest.permission.READ_EXTERNAL_STORAGE;
    }

    static boolean hasPermission(Context c) { return c.checkSelfPermission(permissionName()) == PackageManager.PERMISSION_GRANTED; }

    /** Archivo del dispositivo (content://media/…): el reproductor lo acepta igual que un stream del servidor. */
    static boolean isLocal(Uri u) { return u != null && "content".equals(u.getScheme()) && "media".equals(u.getAuthority()); }

    // ---------------------------------------------------------------- consultas
    private static String folderOf(Cursor c, int iRel, int iData) {
        if (iRel >= 0) { String r = c.getString(iRel); if (r != null) return r; }
        if (iData >= 0) {   // Android < 10: ruta absoluta → relativa al almacenamiento
            String d = c.getString(iData);
            if (d != null) {
                File parent = new File(d).getParentFile();
                String p = parent == null ? "" : parent.getAbsolutePath();
                p = p.replaceFirst("^/storage/emulated/\\d+/?", "").replaceFirst("^/sdcard/?", "").replaceFirst("^/storage/[^/]+/?", "");
                return p.isEmpty() ? "" : p + "/";
            }
        }
        return "";
    }

    private static Cursor query(Context ctx, String[] extraCols) {
        List<String> cols = new ArrayList<>();
        cols.add(MediaStore.Audio.Media._ID);
        for (String s : extraCols) cols.add(s);
        if (Build.VERSION.SDK_INT >= 29) cols.add(MediaStore.Audio.Media.RELATIVE_PATH);
        else cols.add(MediaStore.Audio.Media.DATA);
        String sel = MediaStore.Audio.Media.IS_MUSIC + " != 0 AND " + MediaStore.Audio.Media.DURATION + " >= 20000";
        return ctx.getContentResolver().query(AUDIO, cols.toArray(new String[0]), sel, null, MediaStore.Audio.Media.DATE_ADDED + " DESC");
    }

    private static boolean inFolders(String folder, List<String> wanted) {
        if (wanted.isEmpty()) return true;
        for (String w : wanted) if (folder.startsWith(w)) return true;
        return false;
    }

    private static List<String> parseFolders(String json) {
        List<String> out = new ArrayList<>();
        try { JSONArray a = new JSONArray(json == null ? "[]" : json); for (int i = 0; i < a.length(); i++) out.add(a.getString(i)); } catch (Exception ignored) { }
        return out;
    }

    /** Carpetas que contienen música, con cuántas canciones hay en cada una. */
    static String folders(Context ctx) {
        if (!hasPermission(ctx)) return "[]";
        TreeMap<String, Integer> m = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
        try (Cursor c = query(ctx, new String[0])) {
            if (c == null) return "[]";
            int iRel = c.getColumnIndex(MediaStore.Audio.Media.RELATIVE_PATH), iData = c.getColumnIndex(MediaStore.Audio.Media.DATA);
            while (c.moveToNext()) { String f = folderOf(c, iRel, iData); m.put(f, m.getOrDefault(f, 0) + 1); }
        } catch (Exception ignored) { }
        JSONArray a = new JSONArray();
        try { for (Map.Entry<String, Integer> e : m.entrySet()) a.put(new JSONObject().put("path", e.getKey()).put("count", e.getValue())); } catch (Exception ignored) { }
        return a.toString();
    }

    /** Firma barata (n.º de canciones + la más reciente) para notar cambios sin leerlo todo. */
    static String sig(Context ctx, String foldersJson) {
        if (!hasPermission(ctx)) return "";
        List<String> wanted = parseFolders(foldersJson);
        int n = 0; long top = 0;
        try (Cursor c = query(ctx, new String[]{ MediaStore.Audio.Media.DATE_ADDED })) {
            if (c == null) return "";
            int iRel = c.getColumnIndex(MediaStore.Audio.Media.RELATIVE_PATH), iData = c.getColumnIndex(MediaStore.Audio.Media.DATA);
            while (c.moveToNext()) {
                if (!inFolders(folderOf(c, iRel, iData), wanted)) continue;
                n++; top = Math.max(top, c.getLong(1));
            }
        } catch (Exception ignored) { }
        return n + ":" + top;
    }

    /** Canciones (de las carpetas elegidas; lista vacía = todas), en JSON para la web. */
    static String songs(Context ctx, String foldersJson) {
        if (!hasPermission(ctx)) return "[]";
        List<String> wanted = parseFolders(foldersJson);
        String albumArtist = "album_artist";   // existe en MediaStore desde siempre, aunque la constante es de la API 30
        List<String> cols = new ArrayList<>();
        cols.add(MediaStore.Audio.Media.TITLE); cols.add(MediaStore.Audio.Media.ARTIST); cols.add(MediaStore.Audio.Media.ALBUM);
        cols.add(albumArtist); cols.add(MediaStore.Audio.Media.DURATION); cols.add(MediaStore.Audio.Media.TRACK);
        cols.add(MediaStore.Audio.Media.YEAR); cols.add(MediaStore.Audio.Media.DATE_ADDED);
        if (Build.VERSION.SDK_INT >= 30) cols.add(MediaStore.Audio.Media.GENRE);
        JSONArray out = new JSONArray();
        Cursor c;
        try { c = query(ctx, cols.toArray(new String[0])); } catch (Exception e) {   // algún fabricante sin album_artist
            cols.remove(albumArtist);
            c = query(ctx, cols.toArray(new String[0]));
        }
        if (c == null) return "[]";
        try (Cursor cur = c) {
            int iRel = cur.getColumnIndex(MediaStore.Audio.Media.RELATIVE_PATH), iData = cur.getColumnIndex(MediaStore.Audio.Media.DATA);
            int iId = cur.getColumnIndex(MediaStore.Audio.Media._ID), iT = cur.getColumnIndex(MediaStore.Audio.Media.TITLE), iAr = cur.getColumnIndex(MediaStore.Audio.Media.ARTIST);
            int iAl = cur.getColumnIndex(MediaStore.Audio.Media.ALBUM), iAA = cur.getColumnIndex(albumArtist), iDu = cur.getColumnIndex(MediaStore.Audio.Media.DURATION);
            int iTr = cur.getColumnIndex(MediaStore.Audio.Media.TRACK), iY = cur.getColumnIndex(MediaStore.Audio.Media.YEAR), iAd = cur.getColumnIndex(MediaStore.Audio.Media.DATE_ADDED);
            int iG = Build.VERSION.SDK_INT >= 30 ? cur.getColumnIndex(MediaStore.Audio.Media.GENRE) : -1;
            while (cur.moveToNext()) {
                String folder = folderOf(cur, iRel, iData);
                if (!inFolders(folder, wanted)) continue;
                long id = cur.getLong(iId);
                JSONObject o = new JSONObject();
                o.put("id", id);
                o.put("uri", ContentUris.withAppendedId(AUDIO, id).toString());
                o.put("title", cur.getString(iT));
                o.put("artist", cur.getString(iAr));
                o.put("album", cur.getString(iAl));
                if (iAA >= 0) o.put("albumArtist", cur.getString(iAA));
                o.put("duration", cur.getLong(iDu));
                o.put("track", cur.getInt(iTr));
                o.put("year", cur.getInt(iY));
                o.put("added", cur.getLong(iAd));
                if (iG >= 0) o.put("genre", cur.getString(iG));
                o.put("folder", folder);
                out.put(o);
            }
        } catch (Exception ignored) { }
        return out.toString();
    }

    // ---------------------------------------------------------------- editar etiquetas (título, artista, álbum, carátula)
    /**
     * Reescribe las etiquetas del archivo (MP3, M4A, FLAC, OGG…) con jaudiotagger. El archivo es de otra app, así que
     * se copia a la caché, se etiqueta ahí y se vuelve a escribir por MediaStore (el permiso lo pidió MainActivity).
     * Devuelve null si fue bien, o el mensaje de error para el usuario.
     */
    static String editTags(Context ctx, Uri uri, long id, String json) {
        File tmp = null;
        try {
            JSONObject o = new JSONObject(json);
            ContentResolver cr = ctx.getContentResolver();
            String name = null, path = null;
            try (Cursor c = cr.query(uri, new String[]{ MediaStore.Audio.Media.DISPLAY_NAME, MediaStore.Audio.Media.DATA }, null, null, null)) {
                if (c != null && c.moveToFirst()) { name = c.getString(0); path = c.getString(1); }
            }
            String ext = name != null && name.contains(".") ? name.substring(name.lastIndexOf('.') + 1).toLowerCase(java.util.Locale.ROOT) : "";
            if (ext.isEmpty()) return "No se reconoce el tipo de archivo";
            tmp = new File(ctx.getCacheDir(), "edit-" + id + "." + ext);
            try (java.io.InputStream in = cr.openInputStream(uri); java.io.OutputStream out = new java.io.FileOutputStream(tmp)) {
                if (in == null) return "No se pudo abrir el archivo";
                copy(in, out);
            }
            org.jaudiotagger.tag.TagOptionSingleton.getInstance().setAndroid(true);
            org.jaudiotagger.audio.AudioFile af = org.jaudiotagger.audio.AudioFileIO.read(tmp);
            org.jaudiotagger.tag.Tag tag = af.getTagOrCreateAndSetDefault();
            tag.setField(org.jaudiotagger.tag.FieldKey.TITLE, o.getString("title"));
            tag.setField(org.jaudiotagger.tag.FieldKey.ARTIST, o.getString("artist"));
            String album = o.optString("album", "");
            if (album.isEmpty()) tag.deleteField(org.jaudiotagger.tag.FieldKey.ALBUM);
            else tag.setField(org.jaudiotagger.tag.FieldKey.ALBUM, album);
            String cover = o.optString("cover", "");
            if (!cover.isEmpty()) {
                byte[] img = android.util.Base64.decode(cover, android.util.Base64.DEFAULT);
                tag.deleteArtworkField();
                org.jaudiotagger.tag.images.Artwork a = org.jaudiotagger.tag.images.ArtworkFactory.getNew();
                a.setBinaryData(img);
                a.setMimeType("image/jpeg");
                a.setPictureType(3);   // portada frontal
                tag.setField(a);
            }
            af.commit();
            try (java.io.OutputStream out = cr.openOutputStream(uri, "wt"); java.io.InputStream in = new java.io.FileInputStream(tmp)) {
                if (out == null) return "No se pudo escribir el archivo";
                copy(in, out);
            }
            ART.evictAll();
            if (path != null) android.media.MediaScannerConnection.scanFile(ctx, new String[]{ path }, null, null);   // que Android relea los datos
            return null;
        } catch (org.jaudiotagger.audio.exceptions.CannotReadException e) {
            return "Este formato de archivo no admite edición";
        } catch (SecurityException e) {
            return "Android no ha dado permiso para modificar el archivo";
        } catch (Exception e) {
            return "No se pudo modificar el archivo (" + e.getClass().getSimpleName() + ")";
        } finally {
            if (tmp != null) //noinspection ResultOfMethodCallIgnored
                tmp.delete();
        }
    }

    private static void copy(java.io.InputStream in, java.io.OutputStream out) throws java.io.IOException {
        byte[] buf = new byte[65536]; int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
    }

    // ---------------------------------------------------------------- carátulas
    /** https://jm.local/art/<id>?s=<px> → JPEG de la carátula (o una genérica), con caché en memoria. */
    static WebResourceResponse serve(Context ctx, Uri u) {
        List<String> seg = u.getPathSegments();
        if (seg.size() != 2 || !"art".equals(seg.get(0)) || !seg.get(1).matches("\\d+")) return notFound();
        int size = 300;
        try { size = Math.max(64, Math.min(1000, Integer.parseInt(u.getQueryParameter("s")))); } catch (Exception ignored) { }
        long id = Long.parseLong(seg.get(1));
        String key = id + ":" + size;
        byte[] data = ART.get(key);
        if (data == null) {
            Bitmap b = hasPermission(ctx) ? cover(ctx, id, size) : null;
            if (b == null) b = generic(id, size);
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            b.compress(Bitmap.CompressFormat.JPEG, 88, o);
            data = o.toByteArray();
            ART.put(key, data);
        }
        Map<String, String> h = new HashMap<>();
        h.put("Cache-Control", "max-age=86400");
        h.put("Access-Control-Allow-Origin", "*");
        return new WebResourceResponse("image/jpeg", null, 200, "OK", h, new ByteArrayInputStream(data));
    }

    private static WebResourceResponse notFound() {
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", new HashMap<>(), new ByteArrayInputStream(new byte[0]));
    }

    private static Bitmap cover(Context ctx, long id, int size) {
        Uri item = ContentUris.withAppendedId(AUDIO, id);
        ContentResolver cr = ctx.getContentResolver();
        if (Build.VERSION.SDK_INT >= 29) {
            try { return cr.loadThumbnail(item, new Size(size, size), null); } catch (Exception ignored) { }
            return null;
        }
        MediaMetadataRetriever r = new MediaMetadataRetriever();
        try {
            r.setDataSource(ctx, item);
            byte[] pic = r.getEmbeddedPicture();
            if (pic == null) return null;
            BitmapFactory.Options op = new BitmapFactory.Options();
            op.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(pic, 0, pic.length, op);
            op.inSampleSize = Math.max(1, Math.min(op.outWidth, op.outHeight) / size);
            op.inJustDecodeBounds = false;
            Bitmap b = BitmapFactory.decodeByteArray(pic, 0, pic.length, op);
            return b == null ? null : Bitmap.createScaledBitmap(b, size, size, true);
        } catch (Exception e) {
            return null;
        } finally {
            try { r.release(); } catch (Exception ignored) { }
        }
    }

    /** Portada genérica (vinilo sobre degradado), con el tono según la canción: como la de la web. */
    private static Bitmap generic(long id, int size) {
        Bitmap b = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(b);
        float hue = (float) ((id * 47) % 360);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setShader(new LinearGradient(0, 0, size, size, Color.HSVToColor(new float[]{ hue, .45f, .95f }),
                Color.HSVToColor(new float[]{ (hue + 40) % 360, .65f, .55f }), Shader.TileMode.CLAMP));
        cv.drawRect(0, 0, size, size, p);
        p.setShader(null);
        float cx = size / 2f, r = size * .34f;
        p.setColor(0xFF16141A); cv.drawCircle(cx, cx, r, p);
        p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(Math.max(1, size / 200f)); p.setColor(0x22FFFFFF);
        for (float k = .55f; k < 1f; k += .12f) cv.drawCircle(cx, cx, r * k, p);
        p.setStyle(Paint.Style.FILL);
        p.setColor(Color.HSVToColor(new float[]{ hue, .45f, .95f })); cv.drawCircle(cx, cx, r * .32f, p);
        p.setColor(0xFF16141A); cv.drawCircle(cx, cx, r * .06f, p);
        return b;
    }
}
