/**
 * Konfiguration des lokalen Modells. Bewusst NICHT im synchronisierten AppState (kein Modellwechsel/Migration nötig):
 * geräteabhängige Einstellung in localStorage.
 */
export const MODEL = {
  name: 'Gemma 3 1B Instruct',
  quant: '4-Bit (int4)',
  runtime: 'Google LiteRT-LM',
  file: 'Gemma3-1B-IT_multi-prefill-seq_q4_ekv4096.litertlm',
  /** Standard-Adresse (Hugging Face, lizenzpflichtig): CPU/GPU-fähige Variante OHNE SoC-Suffix (die *_sm8550-Datei ist ein AOT-NPU-Modell und startet auf CPU/GPU nicht). Aus der Cloud NICHT abrufbar/verifiziert → in der App änderbar. */
  defaultUrl: 'https://huggingface.co/litert-community/Gemma3-1B-IT/resolve/main/Gemma3-1B-IT_multi-prefill-seq_q4_ekv4096.litertlm',
  /** ungefähre Größe laut Modellseite/Drittangaben (Anzeige „ca.“), nicht verbindlich */
  approxBytes: 560 * 1024 * 1024,
  license: 'Gemma Terms of Use',
  licenseUrl: 'https://ai.google.dev/gemma/terms',
} as const

/** Plausibilitätsgrenze: kleinere Dateien sind sicher abgeschnitten/beschädigt (das 4-Bit-Modell hat mehrere hundert MB). */
/** Gesamtkontext (Prompt + Antwort) beim Laden. Der Aktions-Prompt allein braucht grob 1000–1300 Token; mit dem Plugin-Standard 1024 lief jede Anfrage über. Das Plugin begrenzt auf den Kontext der Modelldatei. */
export const CONTEXT_TOKENS = 2048
export const MIN_MODEL_BYTES = 200 * 1024 * 1024
export type ModelHealth = 'missing' | 'incomplete' | 'suspect' | 'ok'
/** Zustand der lokalen Modelldatei aus dem nativen Status: fehlt / Teildatei vorhanden / verdächtig klein / ok. */
export function modelHealth(st: { modelPresent: boolean; modelBytes: number; partialBytes: number }): ModelHealth {
  if (!st.modelPresent) return st.partialBytes > 0 ? 'incomplete' : 'missing'
  return st.modelBytes < MIN_MODEL_BYTES ? 'suspect' : 'ok'
}

export interface LocalModelSettings { enabled: boolean; idleSeconds: number; url: string; /** lokaler Dateiname (Endung .litertlm/.task entscheidet über das Format der Runtime) */ file: string; /** GPU statt CPU (Test, standardmäßig aus) */ gpu?: boolean }

/** Dateiname aus der URL (nur .litertlm/.task, sicherer Zeichensatz); sonst Standardname. Die Endung muss erhalten bleiben. */
export function fileNameForUrl(url: string): string {
  try {
    const n = decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '')
    return /^[A-Za-z0-9._-]{3,120}\.(litertlm|task)$/.test(n) && !n.includes('..') ? n : MODEL.file
  } catch { return MODEL.file }
}
const KEY = 'james-local-model'
export const DEFAULTS: LocalModelSettings = { enabled: false, idleSeconds: 300, url: MODEL.defaultUrl, file: MODEL.file }
const ls = (): Storage | null => { try { return localStorage } catch { return null } }

export function loadSettings(): LocalModelSettings {
  try {
    const raw = ls()?.getItem(KEY); if (!raw) return { ...DEFAULTS }
    const o = JSON.parse(raw) as Partial<LocalModelSettings>
    return {
      enabled: o.enabled === true,
      ...(o.gpu === true ? { gpu: true } : {}),
      idleSeconds: Number.isFinite(o.idleSeconds) ? Math.min(3600, Math.max(30, Math.round(o.idleSeconds as number))) : DEFAULTS.idleSeconds,
      url: typeof o.url === 'string' && o.url.startsWith('https://') ? o.url : DEFAULTS.url,
      file: typeof o.file === 'string' && /^[A-Za-z0-9._-]{3,120}\.(litertlm|task)$/.test(o.file) && !o.file.includes('..') ? o.file : DEFAULTS.file,
    }
  } catch { return { ...DEFAULTS } }
}
const listeners = new Set<() => void>()
export function saveSettings(s: LocalModelSettings): void { try { ls()?.setItem(KEY, JSON.stringify(s)) } catch { /* Speicher nicht verfügbar */ } listeners.forEach(f => f()) }
export const subscribeSettings = (f: () => void): (() => void) => { listeners.add(f); return () => { listeners.delete(f) } }

/** Aktuell verwendete lokale Modelldatei. */
export const activeFile = (): string => loadSettings().file
