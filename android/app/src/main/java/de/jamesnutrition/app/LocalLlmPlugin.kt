package de.jamesnutrition.app

import android.app.ActivityManager
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.StatFs
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.Content
import com.google.ai.edge.litertlm.Contents
import com.google.ai.edge.litertlm.Conversation
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import com.google.ai.edge.litertlm.Message
import com.google.ai.edge.litertlm.SamplerConfig
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.CancellationException
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Lokales Sprachmodell (Gemma 3 1B Instruct, 4-Bit) über Google LiteRT-LM – komplett auf dem Gerät.
 *
 * Verantwortung dieses Plugins: Modelldatei laden (separater Download, nicht in der APK), Engine laden/entladen, Text erzeugen.
 * Es kennt KEINE Geschäftslogik: Die Oberfläche (TypeScript) übergibt Prompt und Schema-Prüfung; Ergebnisse laufen dort durch die
 * Action Engine. Es gibt keine API-Schlüssel; ein optionales Download-Token (z. B. für das lizenzpflichtige Hugging-Face-Repository)
 * wird nur für die Dauer des Downloads im Speicher gehalten, nie gespeichert und nur an den ursprünglichen Host gesendet.
 * Außer dem (vom Nutzer ausgelösten) Modell-Download findet keine Netzwerkkommunikation statt; Eingaben verlassen das Gerät nie.
 */
@CapacitorPlugin(name = "LocalLlm")
class LocalLlmPlugin : Plugin() {
    private val io = Executors.newSingleThreadExecutor()          // Download, Laden, Entladen (nie parallel)
    private val infer = Executors.newSingleThreadExecutor()       // Inferenz (höchstens ein Lauf)
    private val main = Handler(Looper.getMainLooper())
    private val lock = Any()
    private var engine: Engine? = null
    private var loadedFile: String? = null
    private var state = "idle"                                      // idle | downloading | loading | loaded | busy | error
    private var lastError: String? = null
    private var loadMs: Long? = null
    private val cancelDownload = AtomicBoolean(false)
    @Volatile private var conversation: Conversation? = null
    private var idleMs = 5 * 60_000L
    private val idleTask = Runnable { io.execute { synchronized(lock) { if (engine != null && state == "loaded") unloadLocked("Inaktivität") } } }  // close() nie auf dem Main-Thread
    @Volatile private var cancelRequested = false
    @Volatile private var destroyed = false

    private fun ctx(): Context = context
    private fun modelsDir(): File = File(ctx().filesDir, "models").also { it.mkdirs() }
    private fun safeName(n: String?): String? = n?.takeIf { Regex("^[A-Za-z0-9._-]{3,80}\\.(litertlm|task)$").matches(it) }
    private fun fail(call: PluginCall, code: String, msg: String) { call.reject(msg, code) }

    private fun mem(): ActivityManager.MemoryInfo {
        val mi = ActivityManager.MemoryInfo()
        (ctx().getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager).getMemoryInfo(mi)
        return mi
    }

    private fun statusObj(file: String?): JSObject {
        val f = file?.let { File(modelsDir(), it) }
        val part = file?.let { File(modelsDir(), "$it.part") }
        val mi = mem()
        return JSObject().apply {
            put("supported", true)
            put("state", synchronized(lock) { state })
            put("loaded", synchronized(lock) { engine != null })
            put("modelPresent", f?.isFile == true)
            put("modelBytes", if (f?.isFile == true) f.length() else 0L)
            put("partialBytes", if (part?.isFile == true) part.length() else 0L)
            put("freeDiskBytes", StatFs(ctx().filesDir.path).availableBytes)
            put("availRamBytes", mi.availMem)
            put("totalRamBytes", mi.totalMem)
            put("lowMemory", mi.lowMemory)
            put("loadMs", loadMs ?: JSObject.NULL)
            put("lastError", lastError ?: JSObject.NULL)
        }
    }

    @PluginMethod
    fun status(call: PluginCall) { call.resolve(statusObj(safeName(call.getString("file")))) }

    // ------------------------------------------------------------------ Download
    @PluginMethod
    fun download(call: PluginCall) {
        val file = safeName(call.getString("file")) ?: return fail(call, "bad_args", "Ungültiger Dateiname.")
        val url = call.getString("url") ?: return fail(call, "bad_args", "Download-Adresse fehlt.")
        val token = call.getString("token")
        val sha = call.getString("sha256")?.lowercase()
        val expected = call.getLong("expectedBytes") ?: 0L
        if (!url.lowercase().startsWith("https://")) return fail(call, "insecure_url", "Nur HTTPS-Adressen sind erlaubt.")
        synchronized(lock) {
            if (state == "downloading") return fail(call, "busy", "Ein Download läuft bereits.")
            if (state == "busy" || state == "loading") return fail(call, "busy", "Das Modell ist gerade beschäftigt.")
            if (engine != null) unloadLocked("neuer Download")
            state = "downloading"; lastError = null
        }
        cancelDownload.set(false)
        io.execute {
            try {
                val bytes = doDownload(url, token, file, expected, sha)
                synchronized(lock) { state = "idle" }
                call.resolve(JSObject().put("bytes", bytes))
            } catch (e: DownloadCancelled) {
                synchronized(lock) { state = "idle" }
                fail(call, "cancelled", "Download abgebrochen (Teildatei bleibt für die Fortsetzung erhalten).")
            } catch (e: CodedError) {
                synchronized(lock) { state = "error"; lastError = e.message }
                fail(call, e.code, e.message ?: "Download fehlgeschlagen.")
            } catch (e: Throwable) {
                synchronized(lock) { state = "error"; lastError = "Download fehlgeschlagen: ${e.javaClass.simpleName}" }
                fail(call, "network", "Download fehlgeschlagen (${e.javaClass.simpleName}). Prüfe die Verbindung und versuche es erneut; die Teildatei wird fortgesetzt.")
            }
        }
    }

    private class CodedError(val code: String, msg: String) : Exception(msg)
    private class DownloadCancelled : Exception()

    private fun open(start: String, token: String?, from: Long): HttpURLConnection {
        var current = URL(start)
        val originHost = current.host
        for (hop in 0..5) {
            val c = current.openConnection() as HttpURLConnection
            c.instanceFollowRedirects = false
            c.connectTimeout = 20_000; c.readTimeout = 30_000
            c.setRequestProperty("User-Agent", "JamesNutrition-ModelDownload")
            c.setRequestProperty("Accept-Encoding", "identity")
            if (token != null && current.host == originHost) c.setRequestProperty("Authorization", "Bearer $token")
            if (from > 0) c.setRequestProperty("Range", "bytes=$from-")
            val code = c.responseCode
            if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                val loc = c.getHeaderField("Location") ?: throw CodedError("network", "Weiterleitung ohne Ziel.")
                c.disconnect()
                current = URL(current, loc)
                if (current.protocol != "https") throw CodedError("insecure_url", "Weiterleitung auf eine unsichere Adresse abgelehnt.")
                continue
            }
            return c
        }
        throw CodedError("network", "Zu viele Weiterleitungen.")
    }

    private fun doDownload(url: String, token: String?, file: String, expected: Long, sha: String?): Long {
        val dir = modelsDir()
        val target = File(dir, file)
        val part = File(dir, "$file.part")
        var have = if (part.isFile) part.length() else 0L
        var c = open(url, token, have)
        when (c.responseCode) {
            401, 403 -> throw CodedError("auth_required", "Der Server verweigert den Zugriff (HTTP ${c.responseCode}). Das Gemma-Repository ist lizenzpflichtig: Lizenz auf der Modellseite akzeptieren und ein Lesetoken eingeben, oder die Modelldatei von einer eigenen Adresse laden.")
            404 -> throw CodedError("not_found", "Modelldatei unter dieser Adresse nicht gefunden (HTTP 404).")
            416 -> { part.delete(); have = 0; c.disconnect(); c = open(url, token, 0) }
        }
        if (c.responseCode != 200 && c.responseCode != 206) throw CodedError("http", "Unerwartete Antwort des Servers (HTTP ${c.responseCode}).")
        if (c.responseCode == 200 && have > 0) { part.delete(); have = 0 }       // Server ignoriert Range → von vorn
        if (c.responseCode == 206) {
            val cr = c.getHeaderField("Content-Range") ?: ""
            if (!cr.startsWith("bytes $have-")) { c.disconnect(); part.delete(); throw CodedError("incomplete", "Fortsetzung vom Server inkonsistent – Teildatei verworfen, bitte erneut starten.") }
        }
        val len = c.contentLengthLong.takeIf { it > 0 }
        val total = if (len != null) len + have else expected
        if (total > 0) {
            val need = total - have + 150L * 1024 * 1024                          // Reserve für Entladen/Temp
            if (StatFs(ctx().filesDir.path).availableBytes < need) throw CodedError("no_space", "Nicht genug freier Speicher: ${(need / 1048576)} MB nötig.")
        }
        val md = if (sha != null && have == 0L) MessageDigest.getInstance("SHA-256") else null
        var received = have
        var lastEmit = 0L
        c.inputStream.use { ins ->
            FileOutputStream(part, have > 0).use { out ->
                val buf = ByteArray(64 * 1024)
                while (true) {
                    if (cancelDownload.get()) throw DownloadCancelled()
                    val n = ins.read(buf)
                    if (n < 0) break
                    out.write(buf, 0, n); md?.update(buf, 0, n); received += n
                    val now = System.currentTimeMillis()
                    if (now - lastEmit > 300) {
                        lastEmit = now
                        notifyListeners("downloadProgress", JSObject().put("received", received).put("total", total))
                    }
                }
            }
        }
        c.disconnect()
        notifyListeners("downloadProgress", JSObject().put("received", received).put("total", total))
        if (total > 0 && received != total) throw CodedError("incomplete", "Download unvollständig ($received von $total Bytes). Erneut starten setzt fort.")
        if (sha != null) {
            val actual = if (md != null) md.digest().joinToString("") { "%02x".format(it) } else sha256(part)
            if (actual != sha) { part.delete(); throw CodedError("checksum", "Prüfsumme stimmt nicht überein – Datei verworfen.") }
        }
        if (target.exists()) target.delete()
        if (!part.renameTo(target)) throw IOException("Umbenennen fehlgeschlagen")
        return target.length()
    }

    private fun sha256(f: File): String {
        val md = MessageDigest.getInstance("SHA-256")
        f.inputStream().use { i -> val b = ByteArray(1 shl 16); while (true) { val n = i.read(b); if (n < 0) break; md.update(b, 0, n) } }
        return md.digest().joinToString("") { "%02x".format(it) }
    }

    @PluginMethod
    fun cancelDownload(call: PluginCall) { cancelDownload.set(true); call.resolve() }

    @PluginMethod
    fun deleteModel(call: PluginCall) {
        val file = safeName(call.getString("file")) ?: return fail(call, "bad_args", "Ungültiger Dateiname.")
        synchronized(lock) { if (state == "busy" || state == "loading" || state == "downloading") return fail(call, "busy", "Das Modell ist gerade beschäftigt. Erst abbrechen.") }
        io.execute {
            synchronized(lock) { if (engine != null) unloadLocked("Modell gelöscht") }
            File(modelsDir(), file).delete(); File(modelsDir(), "$file.part").delete()
            synchronized(lock) { state = "idle"; lastError = null }
            call.resolve(statusObj(file))
        }
    }

    // ------------------------------------------------------------------ Laden / Entladen
    @PluginMethod
    fun load(call: PluginCall) {
        val file = safeName(call.getString("file")) ?: return fail(call, "bad_args", "Ungültiger Dateiname.")
        val maxTokens = (call.getInt("maxTokens") ?: 1024).coerceIn(256, 4096)
        idleMs = ((call.getInt("idleSeconds") ?: 300).coerceIn(30, 3600)) * 1000L
        val useGpu = call.getBoolean("gpu") ?: false
        val f = File(modelsDir(), file)
        if (!f.isFile) return fail(call, "no_model", "Das Modell ist nicht heruntergeladen.")
        synchronized(lock) {
            if (engine != null && loadedFile == file && state == "loaded") { scheduleIdle(); return call.resolve(statusObj(file)) }
            if (state == "loading" || state == "busy" || state == "downloading") return fail(call, "busy", "Das Modell ist gerade beschäftigt.")
            state = "loading"; lastError = null                                    // atomarer Übergang (kein TOCTOU)
        }
        val mi = mem()
        val need = f.length() + 700L * 1024 * 1024                                  // Modell + KV-Cache/Arbeitsspeicher (grobe Reserve)
        if (mi.availMem < need) {
            synchronized(lock) { state = if (engine != null) "loaded" else "idle" }
            return fail(call, "no_memory", "Nicht genug freier Arbeitsspeicher (${mi.availMem / 1048576} MB frei, ca. ${need / 1048576} MB nötig). Andere Apps schließen und erneut versuchen.")
        }
        io.execute {
            val t0 = System.currentTimeMillis()
            try {
                synchronized(lock) { if (engine != null) unloadLocked("anderes Modell") }
                val cfg = EngineConfig(modelPath = f.absolutePath, backend = if (useGpu) Backend.GPU() else Backend.CPU(), maxNumTokens = maxTokens, cacheDir = ctx().cacheDir.absolutePath)
                val e = Engine(cfg)
                try { e.initialize() } catch (t: Throwable) { try { e.close() } catch (_: Throwable) {}; throw t }
                if (destroyed) { try { e.close() } catch (_: Throwable) {}; throw IllegalStateException("App beendet") }
                synchronized(lock) { engine = e; loadedFile = file; state = "loaded"; loadMs = System.currentTimeMillis() - t0; scheduleIdle() }
                call.resolve(statusObj(file))
            } catch (t: Throwable) {                                                // inkl. OutOfMemoryError / Native-Fehler: kontrolliert abbrechen
                synchronized(lock) { engine = null; loadedFile = null; state = "error"; lastError = "Laden fehlgeschlagen: ${t.javaClass.simpleName}: ${t.message?.take(160)}" }
                fail(call, if (t is OutOfMemoryError) "no_memory" else "load_failed", lastError ?: "Laden fehlgeschlagen.")
            }
        }
    }

    @PluginMethod
    fun unload(call: PluginCall) {
        synchronized(lock) { if (state == "busy" || state == "loading") return fail(call, "busy", "Das Modell ist gerade beschäftigt. Erst abbrechen.") }
        io.execute { synchronized(lock) { unloadLocked("manuell") }; call.resolve(statusObj(safeName(call.getString("file")))) }
    }

    /** Muss unter `lock` laufen. Gibt Konversation und Engine frei (Speicher wird an das System zurückgegeben). */
    private fun unloadLocked(@Suppress("UNUSED_PARAMETER") reason: String) {
        main.removeCallbacks(idleTask)
        try { conversation?.cancelProcess() } catch (_: Throwable) {}
        try { conversation?.close() } catch (_: Throwable) {}
        conversation = null
        try { engine?.close() } catch (_: Throwable) {}
        engine = null; loadedFile = null
        if (state != "error") state = "idle"
        notifyListeners("unloaded", JSObject().put("reason", reason))
    }

    private fun scheduleIdle() { main.removeCallbacks(idleTask); main.postDelayed(idleTask, idleMs) }

    override fun handleOnDestroy() { destroyed = true; Thread { synchronized(lock) { unloadLocked("App beendet") } }.start() }

    // ------------------------------------------------------------------ Erzeugen
    /** messages: [{role: 'system'|'user'|'assistant', content}] – letzte Nachricht muss vom Nutzer sein. */
    @PluginMethod
    fun generate(call: PluginCall) {
        val arr: JSArray = call.getArray("messages") ?: return fail(call, "bad_args", "messages fehlt.")
        val timeoutMs = (call.getInt("timeoutMs") ?: 90_000).coerceIn(5_000, 300_000).toLong()
        val temperature = (call.getDouble("temperature") ?: 0.1).coerceIn(0.0, 1.5)
        val maxOut = (call.getInt("maxTokens") ?: 200).coerceIn(8, 1024)
        val eng: Engine
        synchronized(lock) {
            eng = engine ?: return fail(call, "not_loaded", "Das Modell ist nicht geladen.")
            if (state != "loaded") return fail(call, "busy", "Das Modell ist gerade beschäftigt.")
            state = "busy"; main.removeCallbacks(idleTask); cancelRequested = false
        }
        infer.execute {
            val t0 = System.currentTimeMillis()
            var conv: Conversation? = null
            val watchdog = Handler(Looper.getMainLooper())
            val cancelTask = Runnable { try { conv?.cancelProcess() } catch (_: Throwable) {} }
            try {
                var system = ""
                val hist = ArrayList<Message>()
                var lastUser: String? = null
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    val role = o.optString("role"); val text = o.optString("content")
                    when (role) {
                        "system" -> system = text
                        "user" -> { lastUser?.let { hist.add(Message.user(it)) }; lastUser = text }
                        "assistant" -> { lastUser?.let { hist.add(Message.user(it)); lastUser = null }; hist.add(Message.model(text)) }
                    }
                }
                val prompt = lastUser ?: throw IllegalArgumentException("Letzte Nachricht muss vom Nutzer sein.")
                val cc = ConversationConfig(
                    systemInstruction = if (system.isNotBlank()) Contents.of(system) else null,
                    initialMessages = hist,
                    samplerConfig = SamplerConfig(topK = 40, topP = 0.95, temperature = temperature, seed = 0),
                    maxOutputToken = maxOut,
                )
                conv = eng.createConversation(cc)
                conversation = conv
                if (cancelRequested) throw CancellationException()                  // Abbruch kam vor der Konversation an
                watchdog.postDelayed(cancelTask, timeoutMs)
                val reply = conv.sendMessage(prompt)
                val text = reply.contents.contents.filterIsInstance<Content.Text>().joinToString("") { it.text }
                synchronized(lock) { if (engine != null) state = "loaded"; scheduleIdle() }
                call.resolve(JSObject().put("text", text).put("ms", System.currentTimeMillis() - t0))
            } catch (t: Throwable) {
                val timedOut = !cancelRequested && System.currentTimeMillis() - t0 >= timeoutMs
                if (t is IllegalArgumentException) {                                    // schlechte Eingabe: Modell bleibt geladen
                    synchronized(lock) { if (engine != null) state = "loaded"; scheduleIdle() }
                    fail(call, "bad_args", t.message ?: "Ungültige Eingabe.")
                } else if (cancelRequested || t is CancellationException) {              // Nutzerabbruch: kein Fehler, kein Entladen
                    synchronized(lock) { if (engine != null) state = "loaded"; scheduleIdle() }
                    fail(call, "cancelled", "Abgebrochen.")
                } else {
                    // Echter Engine-Fehler/Zeitüberschreitung: Modell vorsichtshalber entladen; der nächste Aufruf lädt es frisch.
                    synchronized(lock) { lastError = "Inferenzfehler: ${t.javaClass.simpleName}: ${t.message?.take(160)}"; if (engine != null) unloadLocked("Fehler"); state = "error" }
                    fail(call, if (timedOut) "timeout" else if (t is OutOfMemoryError) "no_memory" else "inference_failed", if (timedOut) "Zeitüberschreitung bei der lokalen Erzeugung." else (lastError ?: "Inferenzfehler"))
                }
            } finally {
                watchdog.removeCallbacks(cancelTask)
                try { conv?.close() } catch (_: Throwable) {}
                conversation = null
            }
        }
    }

    @PluginMethod
    fun cancelGenerate(call: PluginCall) { cancelRequested = true; try { conversation?.cancelProcess() } catch (_: Throwable) {}; call.resolve() }
}
