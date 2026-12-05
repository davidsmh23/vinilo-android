package es.davidsmh.vinilo;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.View;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.widget.FrameLayout;

import androidx.webkit.WebViewAssetLoader;

import com.android.billingclient.api.AcknowledgePurchaseParams;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.ConsumeParams;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;
import com.google.android.gms.ads.AdListener;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.AdSize;
import com.google.android.gms.ads.AdView;
import com.google.android.gms.ads.MobileAds;
import com.google.android.ump.ConsentInformation;
import com.google.android.ump.ConsentRequestParameters;
import com.google.android.ump.UserMessagingPlatform;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Variante «play» (JellyMusic en Google Play): sin servidor propio ni Pocket ID. La interfaz va dentro
 * de la APK (assets, servida en http://appassets.androidplatform.net) y habla con el Jellyfin de cada
 * usuario. Anuncios: un banner de AdMob abajo (nunca en la pantalla de reproducción), con el aviso de
 * consentimiento europeo (UMP). Compras con Google Play Billing: «remove_ads» (pago único) y propinas.
 */
final class Flavor {
    private Flavor() { }

    static final boolean PLAY = true;
    static final String APP_HOST = "appassets.androidplatform.net";
    static final String WEB_ORIGIN = "http://" + APP_HOST;
    static final boolean HAS_UPDATER = false;   // Google Play actualiza la app: no se permite hacerlo por libre

    private static final String PREFS = "raspy";
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static WebViewAssetLoader assets;
    private static MainActivity act;

    static String startUrl(boolean openPlayer) { return WEB_ORIGIN + "/index.html" + (openPlayer ? "?player=1" : ""); }
    static boolean needsLogin() { return false; }   // la conexión con Jellyfin la hace la propia interfaz
    static boolean needsLoginScreen() { return false; }
    static String loginTitle() { return "JellyMusic"; }
    static String loginText() { return ""; }
    static String loginButton() { return ""; }
    static void login(MainActivity a) { }
    static boolean handleIntent(MainActivity a, Intent i) { return false; }
    static void onPageReady(MainActivity a) { }
    static Boolean overrideUrl(MainActivity a, Uri u) { return APP_HOST.equals(u.getHost()) ? Boolean.FALSE : null; }
    static boolean isAppPage(Uri u) { return APP_HOST.equals(u.getHost()); }
    static void onLogout(Context c) { setServer(c, "", "", ""); }
    static void checkUpdate(Activity a) { }

    static WebResourceResponse intercept(WebResourceRequest r) {
        if (assets == null) return null;
        return assets.shouldInterceptRequest(r.getUrl());
    }

    static void onCreate(MainActivity a, FrameLayout root, boolean first) {
        act = a;
        if (assets == null)
            assets = new WebViewAssetLoader.Builder().setDomain(APP_HOST).setHttpAllowed(true)
                    .addPathHandler("/", new WebViewAssetLoader.AssetsPathHandler(a)).build();
        loadServer(a);
        setupBilling(a);
        setupAds(a, root);
    }

    static void onResume(Activity a) { if (billing != null && billing.isReady()) refreshPurchases(); }

    // ---------------------------------------------------------------- servidor Jellyfin del usuario
    private static String server = "", userId = "", token = "";

    private static void loadServer(Context c) {
        SharedPreferences p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        server = p.getString("server", ""); userId = p.getString("user", ""); token = p.getString("token", "");
    }

    /** Lo llama la web al conectar/desconectar: el servicio de audio y los widgets lo necesitan sin la web. */
    static void setServer(Context c, String origin, String user, String tok) {
        server = origin == null ? "" : origin.replaceAll("/+$", ""); userId = user == null ? "" : user; token = tok == null ? "" : tok;
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("server", server).putString("user", userId).putString("token", token).apply();
    }

    private static boolean sameServer(Uri u) {
        if (u == null || server.isEmpty()) return false;
        Uri s = Uri.parse(server);
        return s.getScheme() != null && s.getScheme().equals(u.getScheme()) && s.getHost() != null && s.getHost().equalsIgnoreCase(u.getHost())
                && s.getPort() == u.getPort();
    }

    // Jellyfin (/Audio/<id>/stream) o Navidrome/Subsonic (/rest/stream.view)
    static boolean isOurStream(Uri u) {
        String p = u == null ? null : u.getPath();
        return sameServer(u) && p != null && (p.matches(".*/Audio/[0-9a-fA-F-]{32,36}/(stream|universal).*") || p.matches(".*/rest/stream(\\.view)?"));
    }
    static boolean isOurImage(Uri u) {
        String p = u == null ? null : u.getPath();
        return sameServer(u) && p != null && (p.contains("/Images/") || p.matches(".*/rest/getCoverArt(\\.view)?"));
    }
    private static boolean subsonic() { return userId.startsWith("subsonic:"); }

    static Map<String, String> headersFor(Uri u) {
        if (!sameServer(u) || token.isEmpty() || subsonic()) return Collections.emptyMap();   // Subsonic: la firma va en la URL
        return Collections.singletonMap("Authorization", "MediaBrowser Client=\"JellyMusic\", Device=\"Android\", DeviceId=\"raspy-service\", Version=\"1\", Token=\"" + token + "\"");
    }

    /** Marca la canción como escuchada en Jellyfin (la cuenta de reproducciones del usuario). */
    static void reportPlayed(Context c, String id) {
        if (server.isEmpty() || userId.isEmpty()) return;
        new Thread(() -> {
            try {
                if (subsonic()) {   // Navidrome / Subsonic: scrobble (token = u=…&t=…&s=…&v=…&c=…)
                    HttpURLConnection h = (HttpURLConnection) new URL(server + "/rest/scrobble.view?" + token + "&f=json&submission=true&id=" + Uri.encode(id)).openConnection();
                    h.getResponseCode();
                    h.disconnect();
                    return;
                }
                HttpURLConnection h = (HttpURLConnection) new URL(server + "/UserPlayedItems/" + Uri.encode(id) + "?userId=" + Uri.encode(userId)).openConnection();
                h.setRequestMethod("POST");
                for (Map.Entry<String, String> e : headersFor(Uri.parse(server)).entrySet()) h.setRequestProperty(e.getKey(), e.getValue());
                h.setDoOutput(true);
                try (OutputStream o = h.getOutputStream()) { o.write(new byte[0]); }
                h.getResponseCode();
                h.disconnect();
            } catch (Exception ignored) { }
        }).start();
    }

    // ---------------------------------------------------------------- anuncios (AdMob + consentimiento UMP)
    private static AdView banner;
    private static boolean adLoaded;
    private static boolean adsWanted = true;
    private static final AtomicBoolean adsStarted = new AtomicBoolean(false);
    private static ConsentInformation consent;

    private static void setupAds(MainActivity a, FrameLayout root) {
        consent = UserMessagingPlatform.getConsentInformation(a);
        ConsentRequestParameters params = new ConsentRequestParameters.Builder().build();
        consent.requestConsentInfoUpdate(a, params,
                () -> UserMessagingPlatform.loadAndShowConsentFormIfRequired(a, err -> {
                    if (consent.canRequestAds()) startAds(a, root);
                    pushStore();
                }),
                err -> { if (consent.canRequestAds()) startAds(a, root); });
        if (consent.canRequestAds()) startAds(a, root);   // consentimiento de una sesión anterior
    }

    private static void startAds(MainActivity a, FrameLayout root) {
        if (adsRemoved(a) || !adsStarted.compareAndSet(false, true)) return;
        new Thread(() -> {
            MobileAds.initialize(a, st -> { });
            MAIN.post(() -> {
                if (adsRemoved(a) || a.isFinishing()) return;
                banner = new AdView(a);
                banner.setAdUnitId(BuildConfig.ADMOB_BANNER);
                DisplayMetrics dm = a.getResources().getDisplayMetrics();
                banner.setAdSize(AdSize.getCurrentOrientationAnchoredAdaptiveBannerAdSize(a, (int) (dm.widthPixels / dm.density)));
                FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM);
                banner.setLayoutParams(lp);
                banner.setVisibility(View.GONE);
                banner.setAdListener(new AdListener() {
                    @Override public void onAdLoaded() {
                        if (banner == null) return;
                        adLoaded = true;
                        banner.setAlpha(adsWanted ? 1f : 0f);
                        banner.setVisibility(adsWanted ? View.VISIBLE : View.INVISIBLE);
                        a.relayoutInsets();
                    }
                });
                banner.addOnLayoutChangeListener((v, l, tp, rt, bt, ol, ot, or, ob) -> { if (bt - tp != ob - ot) a.relayoutInsets(); });
                root.addView(banner);
                a.relayoutInsets();
                banner.loadAd(new AdRequest.Builder().build());
            });
        }).start();
    }

    /** Alto del banner en px (la web deja ese hueco abajo con --adh). 0 si no hay anuncio. */
    static int adHeightPx() { return banner != null && adLoaded ? banner.getHeight() : 0; }

    /** Margen inferior del banner (por encima de la barra de gestos). */
    static void placeBanner(int bottomInsetPx) {
        if (banner == null) return;
        FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) banner.getLayoutParams();
        if (lp.bottomMargin != bottomInsetPx) { lp.bottomMargin = bottomInsetPx; banner.setLayoutParams(lp); }
    }

    /** Se oculta con un fundido en la pantalla de reproducción (nunca hay anuncios junto a los controles). */
    static void setAdsVisible(boolean on) {
        adsWanted = on;
        MAIN.post(() -> {
            if (banner == null || !adLoaded) return;
            final AdView b = banner;
            b.animate().cancel();
            if (on) { b.setVisibility(View.VISIBLE); b.animate().alpha(1f).setDuration(380).start(); }
            else b.animate().alpha(0f).setDuration(160).withEndAction(() -> { if (!adsWanted) b.setVisibility(View.INVISIBLE); }).start();
        });
    }

    private static void removeBanner() {
        MAIN.post(() -> {
            if (banner == null) return;
            ((android.view.ViewGroup) banner.getParent()).removeView(banner);
            banner.destroy();
            banner = null;
            adLoaded = false;
            if (act != null) act.relayoutInsets();
        });
    }

    static void privacyOptions(Activity a) { UserMessagingPlatform.showPrivacyOptionsForm(a, err -> pushStore()); }

    // ---------------------------------------------------------------- compras (Google Play Billing)
    static final String REMOVE_ADS = "remove_ads";
    private static final String[] TIPS = { "tip_small", "tip_medium", "tip_large", "tip_099", "tip_299", "tip_1999", "tip_4999" };
    private static BillingClient billing;
    private static final Map<String, ProductDetails> products = new HashMap<>();
    private static boolean thanks;

    private static boolean adsRemoved(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("noads", false); }

    private static void setupBilling(Context c) {
        if (billing != null) return;
        billing = BillingClient.newBuilder(c.getApplicationContext())
                .setListener((res, purchases) -> { if (res.getResponseCode() == BillingClient.BillingResponseCode.OK && purchases != null) for (Purchase p : purchases) handle(p); })
                .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
                .build();
        connect();
    }

    private static void connect() {
        billing.startConnection(new BillingClientStateListener() {
            @Override public void onBillingSetupFinished(BillingResult r) {
                if (r.getResponseCode() != BillingClient.BillingResponseCode.OK) return;
                queryProducts();
                refreshPurchases();
            }
            @Override public void onBillingServiceDisconnected() { MAIN.postDelayed(Flavor::connect, 5000); }
        });
    }

    private static void queryProducts() {
        List<QueryProductDetailsParams.Product> list = new ArrayList<>();
        list.add(QueryProductDetailsParams.Product.newBuilder().setProductId(REMOVE_ADS).setProductType(BillingClient.ProductType.INAPP).build());
        for (String t : TIPS) list.add(QueryProductDetailsParams.Product.newBuilder().setProductId(t).setProductType(BillingClient.ProductType.INAPP).build());
        billing.queryProductDetailsAsync(QueryProductDetailsParams.newBuilder().setProductList(list).build(), (res, result) -> {
            if (res.getResponseCode() != BillingClient.BillingResponseCode.OK || result == null) return;
            for (ProductDetails d : result.getProductDetailsList()) products.put(d.getProductId(), d);
            pushStore();
        });
    }

    private static void refreshPurchases() {
        billing.queryPurchasesAsync(QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.INAPP).build(), (res, list) -> {
            if (res.getResponseCode() == BillingClient.BillingResponseCode.OK) for (Purchase p : list) handle(p);
        });
    }

    private static void handle(Purchase p) {
        if (p.getPurchaseState() != Purchase.PurchaseState.PURCHASED || act == null) return;
        if (p.getProducts().contains(REMOVE_ADS)) {
            act.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("noads", true).apply();
            removeBanner();
            if (!p.isAcknowledged())
                billing.acknowledgePurchase(AcknowledgePurchaseParams.newBuilder().setPurchaseToken(p.getPurchaseToken()).build(), r -> pushStore());
            pushStore();
        } else {   // propina: se consume para poder repetirla
            billing.consumeAsync(ConsumeParams.newBuilder().setPurchaseToken(p.getPurchaseToken()).build(), (r, tok) -> { thanks = true; pushStore(); });
        }
    }

    static void buy(Activity a, String id) {
        ProductDetails d = products.get(id);
        if (billing == null || !billing.isReady() || d == null) {
            MAIN.post(() -> android.widget.Toast.makeText(a, "La tienda de Google Play no está disponible ahora mismo", android.widget.Toast.LENGTH_LONG).show());
            return;
        }
        BillingFlowParams.ProductDetailsParams pd = BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(d).build();
        MAIN.post(() -> billing.launchBillingFlow(a, BillingFlowParams.newBuilder().setProductDetailsParamsList(Collections.singletonList(pd)).build()));
    }

    /** Estado de la tienda para la web: precios, si ya quitó los anuncios y si hay opciones de privacidad. */
    static String storeState() {
        try {
            JSONObject o = new JSONObject();
            o.put("ready", billing != null && billing.isReady());
            o.put("adsRemoved", act != null && adsRemoved(act));
            o.put("privacy", consent != null && consent.getPrivacyOptionsRequirementStatus() == ConsentInformation.PrivacyOptionsRequirementStatus.REQUIRED);
            o.put("thanks", thanks);
            thanks = false;
            JSONArray arr = new JSONArray();
            for (ProductDetails d : products.values()) {
                ProductDetails.OneTimePurchaseOfferDetails off = d.getOneTimePurchaseOfferDetails();
                arr.put(new JSONObject().put("id", d.getProductId()).put("price", off == null ? "" : off.getFormattedPrice()));
            }
            o.put("products", arr);
            return o.toString();
        } catch (Exception e) { return "{}"; }
    }

    private static void pushStore() { if (act != null) act.pushToWeb("window.__raspyStore&&window.__raspyStore(" + storeState() + ")"); }
}
