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
        assertTrue(m.startsWith("Die Modelldatei passt nicht zur eingebauten Runtime"))
        assertTrue(m.contains("nicht gelöscht") && m.contains("Backends CPU/GPU"))
        assertTrue(!m.contains("\n"))
    }
    @Test fun detail_is_truncated_and_summary_lists_known_facts() {
        val m = ModelDiagnosis.friendly("x".repeat(500), npuOnly, listOf("CPU"))
        assertTrue(m.length < 600 && m.contains("SoC sm8550") && m.contains("NPU QUALCOMM"))
    }
    @Test fun oom_and_corruption_are_distinguished() {
        assertTrue(ModelDiagnosis.friendly("java.lang.OutOfMemoryError", cpuGpu, listOf("CPU")).startsWith("Nicht genug Arbeitsspeicher"))
        assertTrue(ModelDiagnosis.friendly("INVALID_ARGUMENT: bad", cpuGpu, listOf("CPU")).startsWith("Die Modelldatei ist beschädigt"))
    }
}
