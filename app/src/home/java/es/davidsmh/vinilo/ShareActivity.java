package es.davidsmh.vinilo;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.widget.Toast;

/** Destino del menu Compartir: sin interfaz, encola la descarga M4A en Tapedeck y se cierra. */
public class ShareActivity extends Activity {
    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        final String url = Api.extractUrl(getIntent().getStringExtra(Intent.EXTRA_TEXT));
        if (url == null) {
            Toast.makeText(this, "Solo enlaces de YouTube, YouTube Music, SoundCloud o Bandcamp", Toast.LENGTH_LONG).show();
            finish();
            return;
        }
        final Context app = getApplicationContext();
        Toast.makeText(app, "Enviando a Tapedeck…", Toast.LENGTH_SHORT).show();
        new Thread(() -> {
            int r = Api.enqueueM4a(url);
            runOnUiThread(() -> {
                if (r == Api.OK) {
                    Toast.makeText(app, "Descarga M4A en cola ✔", Toast.LENGTH_LONG).show();
                } else if (r == Api.AUTH) {
                    // sin sesion: abrir la app para iniciar sesion; la descarga se envia despues
                    Toast.makeText(app, "Inicia sesión en Raspy Music para continuar", Toast.LENGTH_LONG).show();
                    startActivity(new Intent(app, MainActivity.class)
                            .putExtra(MainActivity.EXTRA_PENDING_URL, url)
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP));
                } else {
                    Toast.makeText(app, "No se pudo contactar con Raspy Music", Toast.LENGTH_LONG).show();
                }
                finish();
            });
        }).start();
    }
}
