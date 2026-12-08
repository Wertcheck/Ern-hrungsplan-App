package de.jamesnutrition.app

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import java.io.File
import java.nio.file.Files
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicBoolean

/** Echter Download-Pfad gegen einen lokalen HTTP-Server (keine Modelldatei, keine externe Verbindung). */
class ModelDownloaderTest {
    private lateinit var dir: File
    private val data = ByteArray(300_000) { (it * 31 + 7).toByte() }
    private val name = "Gemma3-1B-IT_q4_ekv1280_sm8550.litertlm"
    private var mode = "ok"
    private val seenAuth = mutableListOf<String?>()
    private fun sha(b: ByteArray) = MessageDigest.getInstance("SHA-256").digest(b).joinToString("") { "%02x".format(it) }

    /** Minimaler HTTP/1.1-Server (nur JVM): ein Request je Verbindung. */
    private class Tiny(val handler: (Map<String, String>) -> Resp) {
        class Resp(val status: Int, val headers: Map<String, String> = emptyMap(), val body: ByteArray = ByteArray(0), val declared: Long = body.size.toLong())
        val ss = java.net.ServerSocket(0, 50, java.net.InetAddress.getByName("127.0.0.1"))
        val port get() = ss.localPort
        init {
            Thread {
                while (!ss.isClosed) try {
                    val s = ss.accept()
                    Thread {
                        try {
                            val r = s.getInputStream().bufferedReader(Charsets.ISO_8859_1)
                            r.readLine()
                            val h = HashMap<String, String>()
                            while (true) { val l = r.readLine() ?: break; if (l.isEmpty()) break; val i = l.indexOf(':'); h[l.substring(0, i).lowercase()] = l.substring(i + 1).trim() }
                            val resp = handler(h)
                            val o = s.getOutputStream()
                            val head = StringBuilder("HTTP/1.1 ${resp.status} X\r\nConnection: close\r\nContent-Length: ${resp.declared}\r\n")
                            resp.headers.forEach { (k, v) -> head.append("$k: $v\r\n") }
                            o.write((head.toString() + "\r\n").toByteArray(Charsets.ISO_8859_1)); o.write(resp.body); o.flush()
                        } catch (_: Exception) {} finally { try { s.close() } catch (_: Exception) {} }
                    }.start()
                } catch (_: Exception) {}
            }.start()
        }
        fun stop() = ss.close()
    }
    private lateinit var server: Tiny
    private fun url(p: String = "/m") = "http://127.0.0.1:${server.port}$p"

    @Before fun setUp() {
        dir = Files.createTempDirectory("models").toFile()
        server = Tiny { h ->
            seenAuth += h["authorization"]
            when (mode) {
                "404" -> Tiny.Resp(404)
                "403" -> Tiny.Resp(403)
                "truncated" -> Tiny.Resp(200, body = data.copyOfRange(0, 1000), declared = data.size.toLong())
                "noRange" -> Tiny.Resp(200, body = data)
                "redirectHttp" -> Tiny.Resp(302, mapOf("Location" to "http://127.0.0.1:1/x"))
                else -> {
                    val r = h["range"]
                    if (r != null) {
                        val from = r.removePrefix("bytes=").removeSuffix("-").toInt()
                        Tiny.Resp(206, mapOf("Content-Range" to "bytes $from-${data.size - 1}/${data.size}"), data.copyOfRange(from, data.size))
                    } else Tiny.Resp(200, body = data)
                }
            }
        }
    }
    @After fun tearDown() { server.stop(); dir.deleteRecursively() }

    private fun dl(free: Long = Long.MAX_VALUE, cancel: AtomicBoolean = AtomicBoolean(false), prog: (Long, Long) -> Unit = { _, _ -> }) = ModelDownloader(dir, { free }, cancel, true, prog)
    private fun code(block: () -> Unit): String = try { block(); fail("kein Fehler"); "" } catch (e: ModelDownloader.CodedError) { e.code }

    @Test fun vollstaendigerDownloadMitPruefsumme() {
        var last = 0L
        val n = dl(prog = { r, _ -> last = r }).download(url(), null, name, data.size.toLong(), sha(data))
        assertEquals(data.size.toLong(), n); assertEquals(data.size.toLong(), last)
        assertTrue(File(dir, name).readBytes().contentEquals(data)); assertFalse(File(dir, "$name.part").exists())
    }
    @Test fun teildateiWirdFortgesetzt() {
        File(dir, "$name.part").writeBytes(data.copyOfRange(0, 100_000))
        dl().download(url(), null, name, data.size.toLong(), sha(data))
        assertTrue(File(dir, name).readBytes().contentEquals(data))
    }
    @Test fun serverOhneRangeLaedtVonVorn() {
        mode = "noRange"; File(dir, "$name.part").writeBytes(ByteArray(5000) { 1 })
        dl().download(url(), null, name, data.size.toLong(), sha(data))
        assertTrue(File(dir, name).readBytes().contentEquals(data))
    }
    @Test fun abgeschnittenerDownloadIstUnvollstaendigUndTeildateiBleibt() {
        mode = "truncated"
        val c = code { try { dl().download(url(), null, name, 0, null) } catch (e: java.io.IOException) { throw ModelDownloader.CodedError("incomplete", "io") } }
        assertEquals("incomplete", c); assertFalse(File(dir, name).exists())
    }
    @Test fun falschePruefsummeVerwirftDatei() {
        assertEquals("checksum", code { dl().download(url(), null, name, 0, "0".repeat(64)) })
        assertFalse(File(dir, name).exists()); assertFalse(File(dir, "$name.part").exists())
    }
    @Test fun zuWenigSpeicher() {
        assertEquals("no_space", code { dl(free = 1000).download(url(), null, name, 0, null) })
        assertFalse(File(dir, name).exists())
    }
    @Test fun nichtGefundenUndZugriffVerweigert() {
        mode = "404"; assertEquals("not_found", code { dl().download(url(), null, name, 0, null) })
        mode = "403"; assertEquals("auth_required", code { dl().download(url(), null, name, 0, null) })
    }
    @Test fun abbruchLaesstTeildateiFuerFortsetzung() {
        val cancel = AtomicBoolean(true)
        try { dl(cancel = cancel).download(url(), null, name, 0, null); fail() } catch (_: ModelDownloader.DownloadCancelled) {}
        assertFalse(File(dir, name).exists())
    }
    @Test fun unsichereWeiterleitungWirdAbgelehnt() {
        mode = "redirectHttp"
        val c = code { ModelDownloader(dir, { Long.MAX_VALUE }, AtomicBoolean(false), false).download(url(), "tok", name, 0, null) }
        assertEquals("insecure_url", c)
    }
    @Test fun tokenWirdAlsBearerNurAnUrsprungGesendet() {
        dl().download(url(), "geheim", name, 0, null)
        assertEquals("Bearer geheim", seenAuth.first())
    }
    @Test fun beschaedigteVorhandeneDateiWirdBeiNeuemDownloadErsetzt() {
        File(dir, name).writeBytes(ByteArray(10))
        dl().download(url(), null, name, data.size.toLong(), sha(data))
        assertEquals(data.size.toLong(), File(dir, name).length())
    }
}
