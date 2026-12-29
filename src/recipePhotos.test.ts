import { describe, expect, it } from 'vitest'
import { PHOTO_ID, photoRefs, splitBackup, toDataUrl } from './recipePhotos'
import { CASE_TODAY as T, baseState } from './ai/local/cases'
import { commit, undo } from './ai/engine'
import { isCloudAllowed } from './ai/cloudPolicy'
import { parseState } from './domain/persistence'

const A = 'p-aaaaaaaa1', B = 'p-bbbbbbbb2', s0 = baseState(), r0 = s0.recipes.find(r => !r.custom)!
const set = (s: typeof s0, photo: string | null) => { const r = commit([{ type: 'set_recipe_photo', recipe_name: r0.name, recipe_id: r0.id, photo }], s, 'user', T); if (!r.ok) throw new Error(r.reason); return r.state }
const photoOf = (s: typeof s0) => s.recipes.find(r => r.id === r0.id)!.photo

describe('Eigene Rezeptfotos', () => {
  it('Standardrezept: setzen, austauschen, rückgängig, entfernen; sonst bleibt alles gleich', () => {
    const s1 = set(s0, A), s2 = set(s1, B)
    expect([photoOf(s1), photoOf(s2)]).toEqual([A, B]); expect(photoOf(undo(s2)!.state)).toBe(A)
    expect(s2.recipes.find(r => r.id === r0.id)).toEqual({ ...r0, photo: B }); expect(s2.plan).toEqual(s0.plan)
    expect(s2.recipes.find(r => r.id === r0.id)!.custom).toBeFalsy()
    expect(set(s2, null).recipes.find(r => r.id === r0.id)).toEqual(r0)
  })
  it('ausgetauschtes Foto bleibt für „Rückgängig“ in Benutzung', () => { expect(photoRefs(set(set(s0, A), B))).toEqual(new Set([A, B])); expect(photoRefs(s0).size).toBe(0) })
  it('ungültige Foto-Angaben und unbekannte Rezepte werden abgelehnt, KI darf keine Fotos setzen', () => {
    for (const c of [{ recipe_id: r0.id, photo: 'https://x.example/a.jpg' }, { recipe_id: r0.id, photo: '../x' }, { recipe_id: 'gibtsnicht', photo: A }]) expect(commit([{ type: 'set_recipe_photo', recipe_name: r0.name, ...c }], s0, 'user', T).ok).toBe(false)
    expect(isCloudAllowed('set_recipe_photo')).toBe(false)
  })
  it('Foto überlebt Laden, strengen Import und die Auffrischung der Standarddaten', () => {
    const raw = JSON.parse(JSON.stringify(set(s0, A)))
    for (const x of [raw, { ...raw, dataVersion: 1 }]) { const r = parseState(x, 'import'); expect(r.ok, r.ok ? '' : r.error).toBe(true); if (r.ok) expect(photoOf(r.state)).toBe(A) }
    raw.recipes.find((r: { id: string }) => r.id === r0.id).photo = 'javascript:x'; expect(parseState(raw, 'import').ok).toBe(false)
  })
  it('Sicherung: Fotos kommen unverändert zurück, Ungültiges wird gezählt', async () => {
    const bytes = Uint8Array.from({ length: 70_000 }, (_, i) => i % 256), url = await toDataUrl(new Blob([bytes]))
    const r = splitBackup({ x: 1, photos: { [A]: url, [B]: 'data:text/html;base64,AAAA', '../x': url } })
    expect(r.state).toEqual({ x: 1 }); expect(r.bad).toBe(2); expect(r.photos.map(p => p.id)).toEqual([A]); expect(new Uint8Array(await r.photos[0].blob.arrayBuffer())).toEqual(bytes)
    expect(splitBackup({ x: 1 })).toEqual({ state: { x: 1 }, photos: [], bad: 0 }); expect(PHOTO_ID.test(A)).toBe(true)
  })
})
