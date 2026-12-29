package de.jamesnutrition.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class PromptHistoryTest {
    private fun t(vararg p: String) = p.map { Turn(if (it.startsWith("u")) "user" else if (it.startsWith("a")) "assistant" else "system", it) }

    @Test fun leading_assistant_is_dropped_and_roles_alternate() {
        val r = PromptHistory.build(t("s", "a0", "u1", "a1", "u2", "a2", "u3"))
        assertEquals("s", r.system)
        assertEquals(listOf("u1", "a1", "u2", "a2"), r.history.map { it.text })
        assertEquals("u3", r.prompt)
    }
    @Test fun same_roles_are_merged() {
        val r = PromptHistory.build(t("u1", "u2", "a1", "a2", "u3"))
        assertEquals(listOf("user", "assistant"), r.history.map { it.role })
        assertEquals("u1\nu2", r.history[0].text)
    }
    @Test fun last_message_must_be_user() { assertThrows(IllegalArgumentException::class.java) { PromptHistory.build(t("s", "u1", "a1")) } }
    @Test fun template_errors_are_recognised() {
        assertTrue(PromptHistory.isTemplateError("INTERNAL: Failed to apply template: invalid operation: Conversation roles must alternate user/assistant"))
        assertFalse(PromptHistory.isTemplateError("RESOURCE_EXHAUSTED")); assertFalse(PromptHistory.isTemplateError(null))
    }
}
