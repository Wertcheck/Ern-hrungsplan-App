/**
 * Verbindung zum Backend (Adresse + Token). Die Adresse ist unkritisch (localStorage), das Token liegt im sicheren Speicher.
 *  - Browser/PWA mit Vite-/Reverse-Proxy: keine Adresse nötig (`/api` desselben Ursprungs).
 *  - Android-App: Adresse nötig (https://…); ohne Eintrag ist die Cloud-KI nicht eingerichtet und die App arbeitet vollständig lokal.
 * Nie wird ein Token geloggt oder in den KI-Kontext übernommen.
 */
import { isNative } from './native'
import { secureGet, secureRemove, secureSet } from './secureStore'

const URL_KEY = 'lexono-backend-url-v1', TOKEN_KEY = 'backend-token'

export interface Connection { baseUrl: string | null; token: string | null }
let state: Connection = { baseUrl: null, token: null }
const subs = new Set<() => void>()
const emit = () => subs.forEach(f => f())

export const subscribeConnection = (f: () => void): (() => void) => { subs.add(f); return () => { subs.delete(f) } }
export const getConnection = (): Connection => state

/** Gültig: https://host[:port][/pfad]. Klartext-http nur für localhost/127.0.0.1 (Entwicklung). */
export function normalizeBaseUrl(input: string): { ok: true; url: string } | { ok: false; error: string } {
  const t = input.trim().replace(/\/+$/, '')
  if (!t) return { ok: false, error: 'Bitte eine Adresse eingeben.' }
  let u: URL
  try { u = new URL(t) } catch { return { ok: false, error: 'Das ist keine gültige Adresse (Beispiel: https://meinserver.example).' } }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) return { ok: false, error: 'Aus Sicherheitsgründen ist nur HTTPS erlaubt (http nur für localhost).' }
  if (u.username || u.password) return { ok: false, error: 'Zugangsdaten gehören nicht in die Adresse; das Token wird getrennt eingegeben.' }
  return { ok: true, url: `${u.protocol}//${u.host}${u.pathname === '/' ? '' : u.pathname.replace(/\/$/, '')}` }
}

export async function initConnection(): Promise<void> {
  let baseUrl: string | null = null
  try { baseUrl = localStorage.getItem(URL_KEY) } catch { /* Speicher gesperrt */ }
  let token: string | null = null
  try { token = await secureGet(TOKEN_KEY) } catch { token = null }
  state = { baseUrl, token }
  emit()
}

export async function saveConnection(baseUrl: string | null, token: string | null): Promise<void> {
  try { if (baseUrl) localStorage.setItem(URL_KEY, baseUrl); else localStorage.removeItem(URL_KEY) } catch { /* ignorieren */ }
  if (token) await secureSet(TOKEN_KEY, token); else await secureRemove(TOKEN_KEY)
  state = { baseUrl, token }
  emit()
}

/** Basis-URL der API. null = nicht eingerichtet (nur in der Android-App möglich). */
export function apiBase(): string | null {
  if (state.baseUrl) return `${state.baseUrl}/api`
  return isNative() ? null : '/api'
}
export const authHeader = (): Record<string, string> => (state.token ? { Authorization: `Bearer ${state.token}` } : {})
