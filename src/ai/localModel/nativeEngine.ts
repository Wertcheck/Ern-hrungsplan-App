/**
 * Adapter: natives Plugin → `LlmEngine` des vorhandenen Lebenszyklus-Moduls (`LlmEngineHost`, src/ai/local/host.ts, unverändert wiederverwendet).
 * Der Host sorgt für „nie zwei Läufe gleichzeitig“, Zeitlimit, Abbruch und kontrollierte Wiederherstellung nach Fehlern.
 */
import { LlmEngineHost, type ChatMessage, type ChatOptions, type ChatStats, type LlmEngine } from '../local/host'
import { CONTEXT_TOKENS, activeFile, loadSettings, saveSettings } from './config'
import { errorCode, plugin } from './bridge'

async function loadNative(): Promise<void> {
  const s = loadSettings()
  const st = await plugin().load({ file: activeFile(), maxTokens: CONTEXT_TOKENS, idleSeconds: s.idleSeconds, ...(s.gpu ? { gpu: true } : {}) })
  if (st?.gpuCrashed) saveSettings({ ...loadSettings(), gpu: false })   // nach einem Absturz dauerhaft zurück auf CPU
}

export class NativeLlmEngine implements LlmEngine {
  async chat(messages: ChatMessage[], opts: ChatOptions): Promise<{ text: string; stats: ChatStats }> {
    const t0 = Date.now()
    const onAbort = () => { void plugin().cancelGenerate().catch(() => undefined) }
    opts.signal?.addEventListener('abort', onAbort, { once: true })
    try {
      const gen = () => plugin().generate({ messages, maxTokens: opts.maxTokens, temperature: 0.1 })
      let r: { text: string; ms: number }
      try {
        // Nach „Stopp“ rechnet das Plugin noch kurz weiter („busy“) → kurz warten statt als Modellfehler melden
        for (let i = 0; ; i++) {
          try { r = await gen(); break } catch (e) { if (errorCode(e) !== 'busy' || i >= 40 || opts.signal?.aborted) throw e; await new Promise(res => setTimeout(res, 250)); if (opts.signal?.aborted) throw e }
        }
      } catch (e) {
        // Das Plugin gibt das Modell nach Inaktivität selbst frei → bei „not_loaded“ einmal nachladen und wiederholen
        if (errorCode(e) !== 'not_loaded') throw e
        await loadNative()
        r = await gen()
      }
      return { text: r.text, stats: { ttftMs: null, totalMs: r.ms ?? Date.now() - t0, prefillTps: null, decodeTps: null, completionTokens: null } }
    } finally { opts.signal?.removeEventListener('abort', onAbort) }
  }
  async resetChat() { /* jede Anfrage startet eine frische Konversation im Plugin */ }
  interrupt() { void plugin().cancelGenerate().catch(() => undefined) }
  async unload() { await plugin().unload({ file: activeFile() }) }
}

let host: LlmEngineHost | null = null
/** Gemeinsamer Host (laden bei Bedarf). Das Plugin entlädt das Modell selbst nach Inaktivität; der Host lädt bei Bedarf neu. */
export function getHost(): LlmEngineHost {
  host ??= new LlmEngineHost(async () => {
    await loadNative()
    return new NativeLlmEngine()
  }, { timeoutMs: 100_000 })
  return host
}
export function resetHostForTests() { host = null }
/** Entlädt das Modell und verwirft den Host (ein beendeter Host wäre dauerhaft unbrauchbar); der nächste Zugriff erzeugt einen frischen. */
export async function releaseHost(): Promise<void> { const h = host; host = null; if (h) await h.dispose().catch(() => undefined); await plugin().unload({ file: activeFile() }) }
