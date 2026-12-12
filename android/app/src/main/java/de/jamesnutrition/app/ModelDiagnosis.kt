package de.jamesnutrition.app

/**
 * Reine JVM-Logik (ohne LiteRT-LM-Typen, daher unit-testbar) für das Laden des Sprachmodells:
 * - Auswahl der Backends anhand der Metadaten, die die Runtime aus der Modelldatei selbst liest (`ModelInfo`),
 * - verständliche deutsche Fehlermeldung statt abgeschnittener nativer Meldung (z. B. "Failed to create engine: NOT_FOUND").
 * Es wird nichts geraten: Fehlen Metadaten, wird wie bisher ein CPU-Versuch gemacht, und die Meldung nennt, was bekannt ist.
 */
data class ModelProbe(
    val readable: Boolean,
    val modelType: String? = null,
    val backends: List<String> = emptyList(),   // "CPU" | "GPU" | "NPU" (Text-Modalität)
    val npuBrand: String? = null,
    val soc: String? = null,
    val minRuntime: String? = null,
    val maxContext: Int? = null,
    val probeError: String? = null,
    /** Bezeichner der im Dateikopf (erste MB) gefundenen Modellteile, z. B. tf_lite_prefill_decode, Tokenizer, Backend-Angaben. */
    val parts: List<String> = emptyList(),
) {
    /** `tf_lite_aux` ist laut LiteRT-LM-Quellcode das Kennzeichen eines vorab für die NPU kompilierten (AOT-)Modells. */
    val aotNpu: Boolean get() = parts.any { it == "tf_lite_aux" }

    fun summary(): String = if (!readable) "Metadaten nicht lesbar${probeError?.let { " ($it)" } ?: ""}"
    else listOfNotNull(
        modelType?.let { "Typ $it" },
        "Backends ${if (backends.isEmpty()) "unbekannt" else backends.joinToString("/")}",
        soc?.takeIf { it.isNotBlank() }?.let { "SoC $it" },
        npuBrand?.takeIf { it != "UNKNOWN" }?.let { "NPU $it" },
        minRuntime?.takeIf { it.isNotBlank() }?.let { "min. Runtime $it" },
        maxContext?.takeIf { it > 0 }?.let { "Kontext $it" },
        parts.takeIf { it.isNotEmpty() }?.let { "Dateiteile " + it.joinToString(", ") },
    ).joinToString(", ")
}

sealed class BackendPlan {
    /** Reihenfolge der Versuche (nur CPU/GPU – NPU braucht herstellerspezifische Bibliotheken, die die App nicht mitliefert). */
    data class Try(val order: List<String>) : BackendPlan()
    data class Unusable(val code: String, val message: String) : BackendPlan()
}

object ModelDiagnosis {
    private val PART = Regex("(?i)(tf_?lite[a-z_0-9]*|tokenizer[a-z_0-9]*|[a-z_]*metadata[a-z_]*|prefill[a-z_0-9]*|decode[a-z_0-9]*|embedder[a-z_0-9]*|[a-z_]*weights|npu|cpu|gpu|qualcomm|sm\\d{4}|[a-z_]*constraint[a-z_]*)")

    /** Liest druckbare ASCII-Folgen (>= 3 Zeichen) aus dem Dateikopf und behält nur Modellteil-/Backend-Bezeichner (ohne Inhalte). */
    fun headerParts(head: ByteArray, max: Int = 24): List<String> {
        val out = LinkedHashSet<String>(); val sb = StringBuilder()
        fun flush() { if (sb.length >= 3) PART.findAll(sb).forEach { m -> if (m.value.length in 3..32) out.add(m.value.lowercase()) }; sb.setLength(0) }
        for (b in head) { val c = b.toInt() and 0xFF; if (c in 0x20..0x7E) sb.append(c.toChar()) else flush() }
        flush()
        return out.take(max)
    }

    fun plan(p: ModelProbe, preferGpu: Boolean): BackendPlan {
        val pref = if (preferGpu) listOf("GPU", "CPU") else listOf("CPU", "GPU")
        if (!p.readable || p.backends.isEmpty()) return BackendPlan.Try(listOf(if (preferGpu) "GPU" else "CPU"))   // nichts bekannt: wie bisher ein Versuch
        val usable = pref.filter { it in p.backends }
        if (usable.isNotEmpty()) return BackendPlan.Try(usable)
        return BackendPlan.Unusable(
            "model_backend",
            "Diese Modelldatei ist nur für ${p.backends.joinToString("/")}${p.soc?.takeIf { it.isNotBlank() }?.let { " ($it)" } ?: ""} ausgelegt und läuft auf CPU/GPU nicht. " +
                "Die App unterstützt dafür derzeit nur CPU/GPU. Die Datei bleibt erhalten; bitte unter „Erweitert“ eine CPU-fähige .litertlm-Datei laden.",
        )
    }

    /** Übersetzt die native Meldung in einen kurzen, verständlichen Text; die Rohmeldung bleibt gekürzt als Detail erhalten. */
    fun friendly(raw: String?, p: ModelProbe, tried: List<String>): String {
        val r = (raw ?: "").replace(Regex("\\s+"), " ").trim()
        val head = when {
            r.contains("NOT_FOUND", ignoreCase = true) && p.aotNpu ->
                "Diese Datei ist ein vorab für die NPU kompiliertes Modell (enthält tf_lite_aux${p.soc?.takeIf { it.isNotBlank() }?.let { ", SoC $it" } ?: ""}) und startet auf ${tried.joinToString("/")} nicht. " +
                    "NPU-Betrieb ist in dieser App nicht aktiviert (Qualcomm-Bibliotheken fehlen). Bitte eine CPU/GPU-fähige .litertlm-Datei verwenden."
            r.contains("NOT_FOUND", ignoreCase = true) ->
                "Modelldatei und Runtime passen nicht zusammen: Engine nicht erstellbar (${tried.joinToString("/")}), ein Modellteil fehlt."
            r.contains("out of memory", ignoreCase = true) || r.contains("OutOfMemory") -> "Nicht genug Arbeitsspeicher zum Laden des Modells."
            r.contains("INVALID_ARGUMENT", ignoreCase = true) || r.contains("DATA_LOSS", ignoreCase = true) -> "Die Modelldatei ist beschädigt oder hat ein falsches Format."
            r.contains("UNIMPLEMENTED", ignoreCase = true) || r.contains("UNSUPPORTED", ignoreCase = true) -> "Die Modelldatei nutzt Funktionen, die diese Runtime-Version nicht unterstützt."
            else -> "Laden fehlgeschlagen."
        }
        return "$head Datei bleibt erhalten. Modell: ${p.summary()}. Detail: ${r.take(120)}"
    }
}
