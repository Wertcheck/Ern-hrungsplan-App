import { describe, it, expect } from 'vitest'
import { defaultState } from './defaults'
import { buildContext } from './planner'
import { matchRecipes, missingToShoppingActions } from './pantry'
import { evaluate, commit, undo } from '../ai/engine'
import { parseState } from './persistence'

const base = () => defaultState()
const foodId = (s: ReturnType<typeof base>, name: string) => s.foods.find(f => f.name === name)!.id

describe('Kühlschrank (pantry)', () => {
  it('Standardzustand hat leeren Kühlschrank; ältere Dateien ohne pantry bleiben ladbar und importierbar', () => {
    const s = base(); expect(s.pantry).toEqual([])
    const old = JSON.parse(JSON.stringify(s)); delete old.pantry
    for (const mode of ['load', 'import'] as const) {
      const r = parseState(old, mode); expect(r.ok).toBe(true)
      if (r.ok) { expect(r.state.pantry).toEqual([]); expect(r.warnings).toEqual([]) }
    }
  })
  it('ungültiger pantry-Abschnitt: Import wird abgelehnt', () => {
    const bad = { ...JSON.parse(JSON.stringify(base())), pantry: [1, 2] }
    expect(parseState(bad, 'import').ok).toBe(false)
    const r = parseState(bad, 'load'); expect(r.ok && r.state.pantry).toEqual([])
  })
  it('update_pantry: hinzufügen, doppelt abgelehnt, unbekanntes Lebensmittel abgelehnt, entfernen, leeren – Klasse A, Undo', () => {
    const s = base(), skyr = foodId(s, 'Skyr (natur)')
    const ev = evaluate({ type: 'update_pantry', op: 'add', food_name: 'Skyr' }, s); expect(ev.ok && ev.cls).toBe('A')
    const c = commit([{ type: 'update_pantry', op: 'add', food_name: 'Skyr' }], s, 'user'); expect(c.ok).toBe(true)
    if (!c.ok) return
    expect(c.state.pantry).toEqual([skyr])
    expect(evaluate({ type: 'update_pantry', op: 'add', food_name: 'Skyr' }, c.state).ok).toBe(false)
    expect(evaluate({ type: 'update_pantry', op: 'add', food_name: 'Zauberpulver' }, c.state).ok).toBe(false)
    const u = undo(c.state); expect(u?.state.pantry).toEqual([])
    const r = commit([{ type: 'update_pantry', op: 'remove', food_name: 'Skyr' }], c.state, 'user'); expect(r.ok && r.state.pantry).toEqual([])
    expect(evaluate({ type: 'update_pantry', op: 'clear' }, base()).ok).toBe(false)
    const cl = evaluate({ type: 'update_pantry', op: 'clear' }, c.state); expect(cl.ok && cl.next.pantry).toEqual([])
  })
  it('matchRecipes: nur Rezepte mit mindestens einer vorhandenen Hauptzutat, sortiert nach Deckung; Öle/Gewürze zählen nicht', () => {
    const s = base(), ctx = buildContext(s.foods, s.recipes, s.prefs)
    expect(matchRecipes(ctx.eligible, ctx.foods, [])).toEqual([])
    const r0 = ctx.eligible[0]
    const mains = r0.ingredients.filter(i => !['oele', 'gewuerze'].includes(ctx.foods.get(i.foodId)?.category ?? 'oele') && !i.foodId.startsWith('__'))
    const pantry = mains.map(i => i.foodId)
    const m = matchRecipes(ctx.eligible, ctx.foods, pantry)
    const hit = m.find(x => x.recipe.id === r0.id)!
    expect(hit.coverage).toBe(1); expect(hit.missing).toEqual([])
    expect(m[0].coverage).toBeGreaterThanOrEqual(m.at(-1)!.coverage)
    const only = matchRecipes(ctx.eligible, ctx.foods, [pantry[0]]).find(x => x.recipe.id === r0.id)!
    expect(only.have.length).toBe(1); expect(only.coverage).toBeLessThanOrEqual(1)
  })
  it('missingToShoppingActions: fehlende Zutaten laufen als Einkaufsaktionen durch die Engine', () => {
    const s = base(), ctx = buildContext(s.foods, s.recipes, s.prefs)
    const m = matchRecipes(ctx.eligible, ctx.foods, [s.foods.find(f => f.category === 'fleisch' || f.category === 'gemuese')!.id]).find(x => x.missing.length > 0)!
    const acts = missingToShoppingActions(m, ctx.foods, 2)
    expect(acts.length).toBe(m.missing.length)
    const c = commit(acts, s, 'user'); expect(c.ok).toBe(true)
    if (c.ok) expect(c.state.shopping.manual.length).toBe(acts.length)
  })
})

describe('KI-Kontext Kühlschrank (Datenminimierung)', () => {
  it('nur bei passender Frage und Freigabe der Einkaufsdaten; nur Namen, keine Mengen', async () => {
    const { buildAiContext } = await import('./../ai/context')
    const s = base(); s.onboarded = true; s.pantry = [foodId(s, 'Skyr (natur)')]
    const ctx = buildContext(s.foods, s.recipes, s.prefs)
    const off = buildAiContext({ ...s, ai: { ...s.ai, share: { ...s.ai.share, shopping: false } } }, ctx, 'Was kann ich mit meinem Kühlschrank kochen?', '2026-12-07', 2000)
    expect(off.payload.pantry).toBeUndefined()
    const on = buildAiContext({ ...s, ai: { ...s.ai, share: { ...s.ai.share, shopping: true } } }, ctx, 'Was kann ich mit meinem Kühlschrank kochen?', '2026-12-07', 2000)
    expect(on.payload.pantry).toEqual(['Skyr (natur)'])
    const none = buildAiContext({ ...s, ai: { ...s.ai, share: { ...s.ai.share, shopping: true } } }, ctx, 'Erkläre Keto', '2026-12-07', 2000)
    expect(none.payload.pantry).toBeUndefined()
  })
})

describe('Einkaufsliste: Namen für die Doppelungsprüfung', () => {
  it('enthält Plan-Artikel und manuelle Einträge', async () => {
    const { shoppingNames } = await import('./shopping')
    const { generatePlan } = await import('./planner')
    const s = defaultState()
    s.plan = generatePlan({ profile: s.profile, foods: s.foods, recipes: s.recipes, prefs: s.prefs, startDate: '2026-11-16', days: 3, seed: 2 })
    s.shopping.manual.push({ id: 'm1', name: 'Spülmittel', amount: '1', checked: false })
    const ctx = buildContext(s.foods, s.recipes, s.prefs)
    const names = shoppingNames(s.plan, ctx.recipes, ctx.foods, ctx.oils, 1, s.shopping)
    expect(names).toContain('Spülmittel')
    expect(names.length).toBeGreaterThan(5)
    const planFood = ctx.recipes.get(s.plan.days[0].meals[0].recipeId)!.ingredients.map(i => ctx.foods.get(i.foodId)?.name).find(n => n && names.includes(n))
    expect(planFood).toBeTruthy()
  })
})
