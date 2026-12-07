import { describe, expect, it } from 'vitest'
import { handleBack, type BackEnv } from './native'

const env = (o: Partial<{ dialog: boolean; overlay: boolean }> = {}) => {
  const calls: string[] = []
  const e: BackEnv = { hasDialog: () => !!o.dialog, closeDialog: () => { calls.push('closeDialog') }, emitBack: () => { calls.push('emitBack'); return !!o.overlay }, goBack: () => { calls.push('goBack') } }
  return { e, calls }
}

describe('Android-Zurück-Taste', () => {
  it('offenes Dialogfenster schließt zuerst – sonst nichts', () => {
    const { e, calls } = env({ dialog: true, overlay: true }), min: string[] = []
    expect(handleBack(true, () => min.push('m'), e)).toBe('dialog'); expect(calls).toEqual(['closeDialog']); expect(min).toEqual([])
  })
  it('offener Berater (Overlay) schließt vor dem Seitenverlauf', () => {
    const { e, calls } = env({ overlay: true }), min: string[] = []
    expect(handleBack(true, () => min.push('m'), e)).toBe('overlay'); expect(calls).toEqual(['emitBack']); expect(min).toEqual([])
  })
  it('sonst Seitenverlauf zurück, wenn vorhanden', () => {
    const { e, calls } = env(), min: string[] = []
    expect(handleBack(true, () => min.push('m'), e)).toBe('history'); expect(calls).toEqual(['emitBack', 'goBack']); expect(min).toEqual([])
  })
  it('auf der Startseite: App in den Hintergrund, nie hart beenden', () => {
    const { e } = env(), min: string[] = []
    expect(handleBack(false, () => min.push('m'), e)).toBe('minimize'); expect(min).toEqual(['m'])
  })
})
