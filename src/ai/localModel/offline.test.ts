import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CASE_TODAY, baseState } from '../local/cases'
import { commit, evaluateBatch } from '../engine'
import { __setPluginForTests, type LocalLlmPlugin, type NativeStatus } from './bridge'
import { loadSettings, saveSettings } from './config'
import { interpretLocal } from './provider'
import { resetHostForTests } from './nativeEngine'

/** Offline-Nachweis: Die lokale Aktionsausführung (Gemma → Engine → Zustand) braucht kein Netzwerk – jeder fetch/XHR/WebSocket würde den Test scheitern lassen. */
const st = (o: Partial<NativeStatus> = {}): NativeStatus => ({ supported: true, state: 'idle', loaded: false, modelPresent: true, modelBytes: 5e8, partialBytes: 0, freeDiskBytes: 1e10, availRamBytes: 4e9, totalRamBytes: 8e9, lowMemory: false, loadMs: null, lastError: null, ...o })
const mem = new Map<string, string>()
vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => mem.clear() })
let net = 0
beforeEach(() => {
  mem.clear(); resetHostForTests(); saveSettings({ ...loadSettings(), enabled: true }); net = 0
  vi.stubGlobal('fetch', () => { net++; return Promise.reject(new Error('offline')) })
  vi.stubGlobal('XMLHttpRequest', function () { net++; throw new Error('offline') })
  vi.stubGlobal('WebSocket', function () { net++; throw new Error('offline') })
  let loaded = false
  __setPluginForTests({
    status: async () => st({ loaded }), download: async () => ({ bytes: 1 }), cancelDownload: async () => undefined, deleteModel: async () => st(),
    load: async () => { loaded = true; return st({ loaded: true }) }, unload: async () => { loaded = false; return st() },
    generate: async () => ({ text: '{"type":"set_recipe_favorite","recipe_name":"' + baseState().recipes[0].name + '","favorite":true}', ms: 3 }),
    cancelGenerate: async () => undefined, addListener: async () => ({ remove: async () => undefined }),
  } as unknown as LocalLlmPlugin)
})
afterEach(() => { __setPluginForTests(null); resetHostForTests(); vi.unstubAllGlobals() })

describe('Offline: lokale KI ohne Netzwerk', () => {
  it('Gemma-Absicht → Engine-Vorschau → Übernahme, ohne einen einzigen Netzwerkaufruf', async () => {
    const state = baseState()
    const r = await interpretLocal(`Mach ${state.recipes[0].name} zum Favoriten`, state, CASE_TODAY)
    expect(JSON.stringify(r)).toMatch(/set_recipe_favorite/)
    const cmds = (r as { commands?: unknown[] }).commands ?? []
    expect(evaluateBatch(cmds, state, CASE_TODAY).ok).toBe(true)
    const c = commit(cmds, state, 'assistant', CASE_TODAY)
    expect(c.ok && c.state.recipes[0].favorite).toBe(true)
    expect(net).toBe(0)
  })
})
