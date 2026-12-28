/**
 * Brücke zum nativen Capacitor-Plugin `LocalLlm` (Kotlin, Google LiteRT-LM, Gemma 3 1B Instruct 4-Bit).
 * Nur in der Android-App verfügbar; im Browser/PWA ist die lokale KI nicht unterstützt (die frühere WebGPU-Variante bleibt eingestellt).
 */
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { isNative } from '../../native'

export type NativeState = 'idle' | 'downloading' | 'loading' | 'loaded' | 'busy' | 'error'
export interface NativeStatus {
  supported: boolean; state: NativeState; loaded: boolean
  modelPresent: boolean; modelBytes: number; partialBytes: number
  freeDiskBytes: number; availRamBytes: number; totalRamBytes: number; lowMemory: boolean
  loadMs: number | null; lastError: string | null
  /** Tatsächlich genutztes Rechenwerk; gpuCrashed: letzter GPU-Vorgang endete mit Absturz → CPU verwendet */
  backend?: string | null; gpuCrashed?: boolean
}
export interface LocalLlmPlugin {
  status(o: { file?: string }): Promise<NativeStatus>
  download(o: { file: string; url: string; token?: string; sha256?: string; expectedBytes?: number }): Promise<{ bytes: number }>
  cancelDownload(): Promise<void>
  deleteModel(o: { file: string }): Promise<NativeStatus>
  load(o: { file: string; maxTokens?: number; idleSeconds?: number; gpu?: boolean }): Promise<NativeStatus>
  unload(o: { file?: string }): Promise<NativeStatus>
  generate(o: { messages: { role: string; content: string }[]; maxTokens?: number; temperature?: number; timeoutMs?: number }): Promise<{ text: string; ms: number }>
  cancelGenerate(): Promise<void>
  addListener(ev: 'downloadProgress', cb: (p: { received: number; total: number }) => void): Promise<PluginListenerHandle>
  addListener(ev: 'unloaded', cb: (p: { reason: string }) => void): Promise<PluginListenerHandle>
}

let override: LocalLlmPlugin | null = null
const real = registerPlugin<LocalLlmPlugin>('LocalLlm')
/** Nur für Tests: ersetzt das native Plugin. */
export const __setPluginForTests = (p: LocalLlmPlugin | null) => { override = p }
export const plugin = (): LocalLlmPlugin => override ?? real
export const isLocalModelSupported = (): boolean => override !== null || isNative()

/** Fehlercodes des Plugins (call.reject(msg, code)). */
export const errorCode = (e: unknown): string => String((e as { code?: string })?.code ?? 'unknown')
export const errorText = (e: unknown): string => String((e as Error)?.message ?? e).slice(0, 700)
