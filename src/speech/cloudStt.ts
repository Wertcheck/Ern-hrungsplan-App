import type { AiClient } from '../ai/client'
import { apiBase } from '../connection'
import type { AudioInput, SpeechToTextProvider, Transcript } from '../ai/providers'

/** Spracherkennung über das eigene Backend. Das Audio verlässt das Gerät → Einwilligung erforderlich (`transcribeWithConsent`). Keine Schlüssel im Client. */
export class BackendSttProvider implements SpeechToTextProvider {
  readonly id = 'backend-transcribe'
  readonly sendsAudioOffDevice = true
  constructor(private client: Pick<AiClient, 'transcribe'>, private online: () => boolean = () => (typeof navigator === 'undefined' ? true : navigator.onLine), private provider: () => 'openai' | 'mock' = () => 'openai') {}
  isAvailable() { return apiBase() !== null && this.online() }
  async transcribe(audio: AudioInput, opts: { language?: string; signal?: AbortSignal } = {}): Promise<Transcript> {
    const r = await this.client.transcribe(audio.blob, opts.language ?? 'de', opts.signal, this.provider())
    return { text: r.text.trim(), language: opts.language ?? 'de', providerId: this.id }
  }
}
