package de.jamesnutrition.app;

import android.os.Bundle;
import android.os.Environment;

import com.getcapacitor.BridgeActivity;

import java.io.File;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SecureStorePlugin.class);
        registerPlugin(LocalLlmPlugin.class);
        super.onCreate(savedInstanceState);
        deleteOldCaptures();
    }

    /** Die Kamera-Aufnahme liegt in voller Größe (mit Aufnahmeort) im App-Ordner; gebraucht wird nur die verkleinerte Kopie. */
    private void deleteOldCaptures() {
        File dir = getExternalFilesDir(Environment.DIRECTORY_PICTURES);
        File[] files = dir == null ? null : dir.listFiles((d, name) -> name.startsWith("JPEG_"));
        if (files == null) return;
        long limit = System.currentTimeMillis() - 60 * 60 * 1000L;
        for (File f : files) if (f.lastModified() < limit) f.delete();
    }
}
