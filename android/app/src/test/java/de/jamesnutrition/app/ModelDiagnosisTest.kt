package de.jamesnutrition.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ModelDiagnosisTest {
    private val npuOnly = ModelProbe(true, "LLM", listOf("NPU"), "QUALCOMM", "sm8550", "0.8.0", 1280)
    private val cpuGpu = ModelProbe(true, "LLM", listOf("CPU", "GPU"), null, null, null, 4096)

    @Test fun unreadable_falls_back_to_single_cpu_attempt() {
        assertEquals(BackendPlan.Try(listOf("CPU")), ModelDiagnosis.plan(ModelProbe(false, probeError = "x"), false))
        assertEquals(BackendPlan.Try(listOf("GPU")), ModelDiagnosis.plan(ModelProbe(false), true))
    }
    @Test fun no_backend_info_falls_back_to_cpu() { assertEquals(BackendPlan.Try(listOf("CPU")), ModelDiagnosis.plan(ModelProbe(true), false)) }
    @Test fun cpu_gpu_file_orders_by_preference() {
        assertEquals(BackendPlan.Try(listOf("CPU", "GPU")), ModelDiagnosis.plan(cpuGpu, false))
        assertEquals(BackendPlan.Try(listOf("GPU", "CPU")), ModelDiagnosis.plan(cpuGpu, true))
    }
    @Test fun only_supported_backends_are_tried() { assertEquals(BackendPlan.Try(listOf("CPU")), ModelDiagnosis.plan(cpuGpu.copy(backends = listOf("CPU")), true)) }
    @Test fun npu_only_file_is_reported_not_attempted() {
        val r = ModelDiagnosis.plan(npuOnly, false) as BackendPlan.Unusable
        assertEquals("model_backend", r.code)
        assertTrue(r.message.contains("NPU") && r.message.contains("sm8550") && r.message.contains("bleibt erhalten"))
    }
    @Test fun not_found_gets_german_message_without_stacktrace() {
        val m = ModelDiagnosis.friendly("LiteRtlLmJniException: Failed to create engine: NOT_FOUND\n  at a.b.c(Native Method)\n  at x", cpuGpu, listOf("CPU"))
        assertTrue(m.startsWith("Modelldatei und Runtime passen nicht zusammen"))
        assertTrue(m.contains("Datei bleibt erhalten") && m.contains("Backends CPU/GPU"))
        assertTrue(!m.contains("\n"))
    }
    @Test fun detail_is_truncated_and_summary_lists_known_facts() {
        val m = ModelDiagnosis.friendly("x".repeat(500), npuOnly, listOf("CPU"))
        assertTrue(m.length < 600 && m.contains("SoC sm8550") && m.contains("NPU QUALCOMM"))
    }
    @Test fun header_parts_keep_only_section_and_backend_names() {
        val head = ("\u0000\u0001LITERTLM\u0002tf_lite_prefill_decode\u0000hello world secret\u0000backend_constraint\u0000npu\u0000sm8550\u0000tokenizer\u0000ab\u0000").toByteArray(Charsets.ISO_8859_1)
        val p = ModelDiagnosis.headerParts(head)
        assertTrue(p.containsAll(listOf("tf_lite_prefill_decode", "backend_constraint", "npu", "sm8550", "tokenizer")))
        assertTrue(p.none { it.contains("secret") || it.contains("hello") })
    }
    @Test fun header_parts_are_bounded() { assertTrue(ModelDiagnosis.headerParts(("tf_lite_a\u0000".repeat(100)).toByteArray(), 5).size <= 5) }
    @Test fun summary_includes_parts() { assertTrue(cpuGpu.copy(parts = listOf("tf_lite_prefill_decode")).summary().contains("Dateiteile tf_lite_prefill_decode")) }
    @Test fun aot_npu_file_gets_specific_diagnosis() {
        val p = npuOnly.copy(backends = listOf("CPU", "GPU", "NPU"), parts = listOf("tf_lite_prefill_decode", "tf_lite_aux", "tf_lite_embedder", "npu"))
        assertTrue(p.aotNpu)
        val m = ModelDiagnosis.friendly("Failed to create engine: NOT_FOUND", p, listOf("CPU", "GPU"))
        assertTrue(m.startsWith("Diese Datei ist ein vorab für die NPU kompiliertes Modell") && m.contains("CPU/GPU-fähige"))
        assertTrue(!ModelProbe(true, parts = listOf("tf_lite_prefill_decode")).aotNpu)
    }
    @Test fun oom_and_corruption_are_distinguished() {
        assertTrue(ModelDiagnosis.friendly("java.lang.OutOfMemoryError", cpuGpu, listOf("CPU")).startsWith("Nicht genug Arbeitsspeicher"))
        assertTrue(ModelDiagnosis.friendly("INVALID_ARGUMENT: bad", cpuGpu, listOf("CPU")).startsWith("Die Modelldatei ist beschädigt"))
    }
}
