package de.jamesnutrition.app

import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Modell-Download (reines JVM, ohne Android-Abhängigkeiten → mit lokalem HTTP-Server unit-testbar).
 * Range-Fortsetzung, Weiterleitungen (Token nur an den Ursprungshost), Speicher-/Größen-/Prüfsummenprüfung, Teildatei `.part`.
 * [allowHttp] ist nur für Tests gedacht; das Plugin erlaubt ausschließlich HTTPS.
 */
class ModelDownloader(
    private val modelsDir: File,
    private val freeBytes: () -> Long,
    private val cancel: AtomicBoolean,
    private val allowHttp: Boolean = false,
    private val onProgress: (Long, Long) -> Unit = { _, _ -> },
) {
    class CodedError(val code: String, msg: String) : Exception(msg)
    class DownloadCancelled : Exception()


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
                if (current.protocol != "https" && !allowHttp) throw CodedError("insecure_url", "Weiterleitung auf eine unsichere Adresse abgelehnt.")
                continue
            }
            return c
        }
        throw CodedError("network", "Zu viele Weiterleitungen.")
    }

    fun download(url: String, token: String?, file: String, expected: Long, sha: String?): Long {
        val dir = modelsDir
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
            if (freeBytes() < need) throw CodedError("no_space", "Nicht genug freier Speicher: ${(need / 1048576)} MB nötig.")
        }
        val md = if (sha != null && have == 0L) MessageDigest.getInstance("SHA-256") else null
        var received = have
        var lastEmit = 0L
        c.inputStream.use { ins ->
            FileOutputStream(part, have > 0).use { out ->
                val buf = ByteArray(64 * 1024)
                while (true) {
                    if (cancel.get()) throw DownloadCancelled()
                    val n = ins.read(buf)
                    if (n < 0) break
                    out.write(buf, 0, n); md?.update(buf, 0, n); received += n
                    val now = System.currentTimeMillis()
                    if (now - lastEmit > 300) {
                        lastEmit = now
                        onProgress(received, total)
                    }
                }
            }
        }
        c.disconnect()
        onProgress(received, total)
        if (total > 0 && received != total) throw CodedError("incomplete", "Download unvollständig ($received von $total Bytes). Erneut starten setzt fort.")
        if (sha != null) {
            val actual = if (md != null) md.digest().joinToString("") { "%02x".format(it) } else sha256(part)
            if (actual != sha) { part.delete(); throw CodedError("checksum", "Prüfsumme stimmt nicht überein – Datei verworfen.") }
        }
        if (target.exists()) target.delete()
        if (!part.renameTo(target)) throw IOException("Umbenennen fehlgeschlagen")
        return target.length()
    }

    fun sha256(f: File): String {
        val md = MessageDigest.getInstance("SHA-256")
        f.inputStream().use { i -> val b = ByteArray(1 shl 16); while (true) { val n = i.read(b); if (n < 0) break; md.update(b, 0, n) } }
        return md.digest().joinToString("") { "%02x".format(it) }
    }
}
