package de.jamesnutrition.app

/** Eine Nachricht des Verlaufs; `role` ist "user" oder "assistant". */
data class Turn(val role: String, val text: String)
data class PromptParts(val system: String, val history: List<Turn>, val prompt: String)

/**
 * Bringt den Verlauf in die Form, die das Chat-Template von Gemma verlangt: strikt abwechselnd user/assistant, beginnend mit user;
 * die letzte Nutzernachricht wird als Eingabe gesendet. Gleiche Rollen in Folge werden zusammengefasst. Ohne Android-Abhängigkeit (JVM-Test).
 */
object PromptHistory {
    fun build(messages: List<Turn>): PromptParts {
        var system = ""
        val turns = ArrayList<Turn>()
        for (m in messages) {
            if (m.role == "system") { system = m.text; continue }
            if (m.role != "user" && m.role != "assistant" || m.text.isBlank()) continue
            val last = turns.lastOrNull()
            if (last == null && m.role == "assistant") continue
            if (last?.role == m.role) turns[turns.size - 1] = Turn(m.role, last.text + "\n" + m.text) else turns.add(m)
        }
        val prompt = turns.lastOrNull()
        require(prompt != null && prompt.role == "user") { "Letzte Nachricht muss vom Nutzer sein." }
        return PromptParts(system, turns.dropLast(1), prompt.text)
    }

    /** Fehler beim Aufbereiten der Eingabe (nicht der Engine): Das Modell ist unbeschädigt und bleibt geladen. */
    fun isTemplateError(message: String?): Boolean = message != null && (message.contains("apply template", true) || message.contains("roles must alternate", true))
}
