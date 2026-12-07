package de.lexono.nutrition;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.AEADBadTagException;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Sicherer Schlüsselspeicher für Zugangsdaten (z. B. Backend-Token).
 * Werte werden mit AES-256-GCM verschlüsselt; der Schlüssel liegt im Android Keystore und ist nicht auslesbar.
 * Der verschlüsselte Wert liegt in privaten SharedPreferences der App. Kein Cloud-Backup (siehe Manifest: allowBackup=false).
 */
@CapacitorPlugin(name = "SecureStore")
public class SecureStorePlugin extends Plugin {
    private static final String KEY_ALIAS = "lexono_secure_store_v1";
    private static final String PREFS = "lexono_secure_store";
    private static final String KEYSTORE = "AndroidKeyStore";
    private static final String TRANSFORMATION = "AES/GCM/NoPadding";

    private synchronized SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance(KEYSTORE);
        ks.load(null);
        if (ks.containsAlias(KEY_ALIAS)) {
            return (SecretKey) ks.getKey(KEY_ALIAS, null);
        }
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE);
        kg.init(new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build());
        return kg.generateKey();
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    @PluginMethod
    public void set(PluginCall call) {
        String name = call.getString("key");
        String value = call.getString("value");
        if (name == null || name.isEmpty() || value == null) {
            call.reject("key und value sind erforderlich");
            return;
        }
        try {
            Cipher c = Cipher.getInstance(TRANSFORMATION);
            c.init(Cipher.ENCRYPT_MODE, key());
            byte[] iv = c.getIV();
            byte[] enc = c.doFinal(value.getBytes(StandardCharsets.UTF_8));
            byte[] out = new byte[iv.length + enc.length];
            System.arraycopy(iv, 0, out, 0, iv.length);
            System.arraycopy(enc, 0, out, iv.length, enc.length);
            prefs().edit().putString(name, Base64.encodeToString(out, Base64.NO_WRAP)).apply();
            call.resolve();
        } catch (Exception e) {
            call.reject("Speichern fehlgeschlagen");
        }
    }

    @PluginMethod
    public void get(PluginCall call) {
        String name = call.getString("key");
        if (name == null || name.isEmpty()) {
            call.reject("key ist erforderlich");
            return;
        }
        String stored = prefs().getString(name, null);
        JSObject ret = new JSObject();
        if (stored == null) {
            ret.put("value", JSObject.NULL);
            call.resolve(ret);
            return;
        }
        try {
            byte[] all = Base64.decode(stored, Base64.NO_WRAP);
            if (all.length < 13) throw new IllegalStateException("ungueltig");
            byte[] iv = new byte[12];
            byte[] enc = new byte[all.length - 12];
            System.arraycopy(all, 0, iv, 0, 12);
            System.arraycopy(all, 12, enc, 0, enc.length);
            Cipher c = Cipher.getInstance(TRANSFORMATION);
            c.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, iv));
            ret.put("value", new String(c.doFinal(enc), StandardCharsets.UTF_8));
            call.resolve(ret);
        } catch (AEADBadTagException | KeyPermanentlyInvalidatedException e) {
            // Wert/Schlüssel dauerhaft unbrauchbar (z. B. nach Wiederherstellung auf anderem Gerät): Eintrag verwerfen, Nutzer meldet sich neu an
            prefs().edit().remove(name).apply();
            ret.put("value", JSObject.NULL);
            call.resolve(ret);
        } catch (Exception e) {
            // Vorübergehender Keystore-Fehler: Token NICHT löschen, sondern Fehler melden (nächster Versuch kann gelingen)
            call.reject("Lesen fehlgeschlagen");
        }
    }

    @PluginMethod
    public void remove(PluginCall call) {
        String name = call.getString("key");
        if (name == null || name.isEmpty()) {
            call.reject("key ist erforderlich");
            return;
        }
        prefs().edit().remove(name).apply();
        call.resolve();
    }
}
