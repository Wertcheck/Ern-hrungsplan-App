import { describe, expect, it } from 'vitest'
import { defaultState } from '../domain/defaults'
import { commit } from '../ai/engine'

const T = '2026-06-01'
const base = () => defaultState()

describe('Einkauf/Fortschritt über die Action Engine', () => {
  it('manueller Eintrag mit bestätigter Warnung (acknowledged) wird angenommen, Chat-Weg ohne Flag nicht', () => {
    const s = base()
    s.prefs = { ...s.prefs, customExclusions: ['Banane'] }
    const plain = commit([{ type: 'update_shopping_list', op: 'add', name: 'Banane' }], s, 'user', T)
    expect(plain.ok).toBe(false)
    const ack = commit([{ type: 'update_shopping_list', op: 'add', name: 'Banane', acknowledged: true }], s, 'user', T)
    expect(ack.ok).toBe(true)
    if (ack.ok) expect(ack.state.shopping.manual.map(m => m.name)).toContain('Banane')
  })
  it('hinzufügen, abhaken, entfernen, wiederherstellen', () => {
    let s = base()
    let r = commit([{ type: 'update_shopping_list', op: 'add', name: 'Brot', amount: '1' }], s, 'user', T); expect(r.ok).toBe(true); if (r.ok) s = r.state
    r = commit([{ type: 'update_shopping_list', op: 'check', name: 'Brot' }], s, 'user', T); expect(r.ok).toBe(true); if (r.ok) s = r.state
    expect(s.shopping.manual[0].checked).toBe(true)
    const f = s.foods[0]
    r = commit([{ type: 'update_shopping_list', op: 'remove', name: f.name }], s, 'user', T); expect(r.ok).toBe(true); if (r.ok) s = r.state
    expect(s.shopping.removed).toContain(f.id)
    r = commit([{ type: 'shopping_reset', op: 'restore_removed' }], s, 'user', T); expect(r.ok).toBe(true); if (r.ok) expect(r.state.shopping.removed).toEqual([])
  })
  it('Gewicht eintragen und Einwilligung setzen', () => {
    const s = base()
    const w = commit([{ type: 'update_weight', kg: 80, date: T }], s, 'user', T)
    expect(w.ok && w.state.weights.some(x => x.date === T && x.kg === 80)).toBe(true)
    const c = commit([{ type: 'set_consent', key: 'share_body', value: true }, { type: 'set_consent', key: 'voice', value: true }], s, 'user', T)
    expect(c.ok && c.state.ai.share.body && c.state.ai.voiceConsent).toBe(true)
  })
})
