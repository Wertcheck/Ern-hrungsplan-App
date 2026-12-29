import type { Food } from '../domain/types'
import { createPortal } from 'react-dom'
import { AddFoodHelp, FoodEditor, blankFood } from './FoodEditor'
import { useMemo, useState } from 'react'
import { useStore } from '../store'
import { Btn, Card, Chip, Field, NumInput, Notice, PageTitle, Sheet, fmt, inputCls } from '../ui/kit'
import { recipeMacros } from '../domain/nutrition'
import { recipeInputSchema } from '../domain/schemas'
import { SLOT_LABEL, type Ingredient, type MealSlot, type Recipe } from '../domain/types'
import { OIL_COLD, OIL_WARM } from '../domain/types'
import { RecipeDetail, RecipeHero } from './RecipeDetail'
import { Icon } from '../ui/Icon'
import { PhotoPicker } from '../ui/PhotoPicker'
import { RecipePhoto } from '../ui/RecipePhoto'

export function RecipesPage() {
  const { state, act, ctx } = useStore()
  const [err, setErr] = useState('')
  const [q, setQ] = useState('')
  const [slot, setSlot] = useState<MealSlot | 'alle'>('alle')
  const [fav, setFav] = useState(false)
  const [onlyOk, setOnlyOk] = useState(false)
  const [open, setOpen] = useState<Recipe | null>(null)
  const [factor, setFactor] = useState(1)
  const [edit, setEdit] = useState<Recipe | null>(null)
  const list = useMemo(() => {
    const t = q.trim().toLowerCase()
    return state.recipes.filter(r => (slot === 'alle' || r.slots.includes(slot)) && (!fav || r.favorite) && (!onlyOk || !ctx.rejected.has(r.id)) &&
      (!t || r.name.toLowerCase().includes(t) || r.ingredients.some(i => ctx.foods.get(i.foodId)?.name.toLowerCase().includes(t))))
  }, [state.recipes, q, slot, fav, onlyOk, ctx])
  const run = (cmd: Record<string, unknown>): boolean => { const r = act([cmd]); setErr(r.ok ? '' : r.reason); return r.ok }
  const toggleFav = (r: Recipe) => run({ type: 'set_recipe_favorite', recipe_name: r.name, recipe_id: r.id, favorite: !r.favorite })
  const cur = open && (state.recipes.find(r => r.id === open.id) ?? open)
  const setPhoto = (r: Recipe, photo: string | null) => run({ type: 'set_recipe_photo', recipe_name: r.name, recipe_id: r.id, photo })
  const del = (r: Recipe) => {
    const inPlan = state.plan?.days.some(d => d.meals.some(m => m.recipeId === r.id))
    if (!confirm(inPlan ? `„${r.name}“ ist im Plan enthalten. Beim Löschen verschwinden diese Mahlzeiten aus dem Plan. Löschen?` : `„${r.name}“ löschen?`)) return
    if (run({ type: 'delete_recipe', recipe_name: r.name, recipe_id: r.id })) setOpen(null)
  }
  return (
    <div>
      <PageTitle title="Rezepte" sub={`${ctx.eligible.length} von ${state.recipes.length} passend`} right={<Btn className="shrink-0 whitespace-nowrap" onClick={() => setEdit({ id: '', name: '', slots: ['mittag'], minutes: 20, ingredients: [], steps: [''], tags: [], custom: true })}><Icon name="plus" size={18} />Neu</Btn>} />
      {err && <div className="mb-3"><Notice level="error">{err}</Notice></div>}
      <div className="relative mb-3"><Icon name="search" size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
        <input className={`${inputCls} pl-10`} placeholder="Rezept oder Zutat suchen…" value={q} onChange={e => setQ(e.target.value)} aria-label="Rezepte suchen" /></div>
      <div className="flex gap-2 mb-4 overflow-x-auto no-scrollbar -mx-4 px-4 pb-1">
        <Chip active={slot === 'alle'} onClick={() => setSlot('alle')}>Alle</Chip>
        {(Object.keys(SLOT_LABEL) as MealSlot[]).map(s => <Chip key={s} active={slot === s} onClick={() => setSlot(s)}>{SLOT_LABEL[s]}</Chip>)}
        <Chip active={fav} onClick={() => setFav(!fav)}><Icon name="star" size={15} />Favoriten</Chip>
        <Chip active={onlyOk} onClick={() => setOnlyOk(!onlyOk)}>Nur passende</Chip>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
        {list.map(r => {
          const m = recipeMacros(r, ctx.foods, ctx.oils)
          const bad = ctx.rejected.get(r.id)
          return (
            <Card key={r.id} className={`!p-0 overflow-hidden relative ${bad ? 'bg-paper/60' : ''}`}>
              <button className="block w-full text-left" onClick={() => { setOpen(r); setFactor(1) }}>
                <RecipeHero r={r} className="h-28" />
                <div className="p-3">
                  <div className="font-semibold leading-snug line-clamp-2 min-h-[2.6em]">{r.name}</div>
                  <div className="text-xs text-muted mt-1 tnum">≈ {fmt(m.kcal)} kcal · {fmt(m.protein)} g Eiweiß</div>
                  <div className="text-xs text-muted mt-0.5 inline-flex items-center gap-1"><Icon name="clock" size={13} />{r.minutes} Min.</div>
                  {bad && <div className="mt-1.5 flex items-start gap-1 text-xs leading-snug text-ink/75"><Icon name="info" size={14} className="shrink-0 mt-px text-warn" /><span className="line-clamp-4 break-words">Passt nicht: {String(bad)}</span></div>}
                </div>
              </button>
              <button aria-label="Favorit" aria-pressed={!!r.favorite} onClick={() => toggleFav(r)} className={`absolute top-2 right-2 h-11 w-11 rounded-full bg-paper/90 grid place-items-center shadow-sm ${r.favorite ? 'text-warn' : 'text-muted'}`}><Icon name="star" size={20} style={r.favorite ? { fill: 'currentColor' } : undefined} /></button>
            </Card>
          )
        })}
      </div>
      {list.length === 0 && <p className="text-center text-muted py-10">Keine Rezepte gefunden.</p>}
      {open && cur && (
        <Sheet title={cur.name} onClose={() => setOpen(null)}>
          {ctx.rejected.get(open.id) && <Notice level="warn">Passt nicht zu deinen Einstellungen: {String(ctx.rejected.get(open.id))}. Der Planer verwendet dieses Rezept nicht.</Notice>}
          <RecipeDetail recipe={cur} factor={factor} onFactor={setFactor} onPhoto={x => setPhoto(cur, x)} />
          {err && <div className="mt-4"><Notice level="error">{err}</Notice></div>}
          <div className="flex gap-2 mt-4"><Btn variant="soft" onClick={() => { setEdit(cur); setOpen(null) }}>Bearbeiten</Btn><Btn variant="ghost" onClick={() => del(open)}>Löschen</Btn></div>
        </Sheet>
      )}
      {edit && <RecipeEditor recipe={edit} onClose={() => setEdit(null)} onSave={r => {
        if (run({ type: 'save_recipe', recipe: r })) setEdit(null)
      }} />}
    </div>
  )
}

function RecipeEditor({ recipe, onClose, onSave }: { recipe: Recipe; onClose: () => void; onSave: (r: Recipe) => void }) {
  const { state } = useStore()
  const [r, setR] = useState<Recipe>({ ...recipe, steps: recipe.steps.length ? recipe.steps : [''] })
  const [add, setAdd] = useState('')
  const [newFood, setNewFood] = useState<Food | null>(null)
  const takeFood = (f: Food) => { setR(o => ({ ...o, ingredients: [...o.ingredients, { foodId: f.id, grams: 100 }] })); setAdd(''); setNewFood(null) }
  const parsed = recipeInputSchema.safeParse({ name: r.name, slots: r.slots, ingredients: r.ingredients })
  const errs = parsed.success ? [] : [...new Set(parsed.error.issues.map(i => i.message))]
  const options = state.foods.filter(f => !r.ingredients.some(i => i.foodId === f.id) && (!add || f.name.toLowerCase().includes(add.toLowerCase()))).slice(0, 6)
  const setIng = (idx: number, p: Partial<Ingredient>) => setR({ ...r, ingredients: r.ingredients.map((i, k) => (k === idx ? { ...i, ...p } : i)) })
  return (
    <Sheet title={recipe.id ? 'Rezept bearbeiten' : 'Rezept erstellen'} onClose={onClose} wide>
      <div className="space-y-3">
        <Field label="Name"><input className={inputCls} value={r.name} maxLength={80} onChange={e => setR({ ...r, name: e.target.value })} /></Field>
        <div className="space-y-2">
          <RecipePhoto id={r.id} photo={r.photo} kind="hero" className="w-full h-44 rounded-3xl" fallback={null} />
          <PhotoPicker recipeId={r.id} photo={r.photo} onChange={x => setR(o => ({ ...o, photo: x ?? undefined }))} />
        </div>
        <div><p className="text-sm font-medium mb-1">Geeignet für</p><div className="flex flex-wrap gap-2">{(Object.keys(SLOT_LABEL) as MealSlot[]).map(s => <Chip key={s} active={r.slots.includes(s)} onClick={() => setR({ ...r, slots: r.slots.includes(s) ? r.slots.filter(x => x !== s) : [...r.slots, s] })}>{SLOT_LABEL[s]}</Chip>)}</div></div>
        <Field label="Zubereitungszeit (Min.)"><NumInput value={r.minutes} onChange={v => setR({ ...r, minutes: v ?? 0 })} min={1} /></Field>
        <div>
          <p className="text-sm font-medium mb-1">Zutaten (Gramm pro 1 Portion)</p>
          <ul className="space-y-1.5">
            {r.ingredients.map((i, k) => (
              <li key={k} className="flex items-center gap-2">
                <span className="flex-1 text-sm">{i.foodId === OIL_WARM ? 'Öl (warm, dein Öl)' : i.foodId === OIL_COLD ? 'Öl (kalt, dein Öl)' : state.foods.find(f => f.id === i.foodId)?.name ?? i.foodId}</span>
                <div className="w-24"><NumInput aria-label="Gramm" value={i.grams} onChange={v => setIng(k, { grams: v ?? 0 })} min={0.1} step={1} /></div>
                <button aria-label="Zutat entfernen" className="h-9 w-9 rounded-full bg-moss" onClick={() => setR({ ...r, ingredients: r.ingredients.filter((_, x) => x !== k) })}>×</button>
              </li>
            ))}
          </ul>
          <input className={`${inputCls} mt-2`} placeholder="Zutat suchen und hinzufügen…" value={add} onChange={e => setAdd(e.target.value)} />
          <div className="flex flex-wrap gap-2 mt-2">
            {options.map(f => <Chip key={f.id} onClick={() => { setR({ ...r, ingredients: [...r.ingredients, { foodId: f.id, grams: 100 }] }); setAdd('') }}>+ {f.name}</Chip>)}
            {add.trim() && options.length > 0 && !state.foods.some(f => f.name.toLowerCase() === add.trim().toLowerCase()) && <Chip onClick={() => setNewFood(blankFood(add))}>„{add.trim()}“ selbst anlegen</Chip>}
            <Chip onClick={() => setR({ ...r, ingredients: [...r.ingredients, { foodId: OIL_WARM, grams: 10 }] })}>+ Öl (warm)</Chip>
            <Chip onClick={() => setR({ ...r, ingredients: [...r.ingredients, { foodId: OIL_COLD, grams: 10 }] })}>+ Öl (kalt)</Chip>
          </div>
          {add.trim() && options.length === 0 && <AddFoodHelp name={add} onAdded={takeFood} />}
          {newFood && createPortal(<FoodEditor food={newFood} onClose={() => setNewFood(null)} onSaved={takeFood} />, document.body)}
        </div>
        <Field label="Zubereitung (ein Schritt pro Zeile)"><textarea className={inputCls} rows={4} value={r.steps.join('\n')} onChange={e => setR({ ...r, steps: e.target.value.split('\n') })} /></Field>
        {errs.map(e => <Notice key={e} level="error">{e}</Notice>)}
        <div className="flex gap-2">
          <Btn disabled={!parsed.success} onClick={() => onSave({ ...r, id: r.id || `custom-r-${Date.now().toString(36)}`, name: r.name.trim(), steps: r.steps.map(s => s.trim()).filter(Boolean), custom: r.custom ?? true })}>Speichern</Btn>
          <Btn variant="ghost" onClick={onClose}>Abbrechen</Btn>
        </div>
      </div>
    </Sheet>
  )
}
