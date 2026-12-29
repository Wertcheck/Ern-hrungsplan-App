import { useMemo, useState } from 'react'
import { useStore } from '../store'
import { Btn, Card, Chip, Notice, PageTitle, fmt, inputCls, cx, CatIcon } from '../ui/kit'
import { BlsBrowser } from './BlsBrowser'
import { AddFoodHelp, FoodEditor, blankFood } from './FoodEditor'
import { foodViolation, isTolerated } from '../domain/rules'
import { ALLERGEN_LABEL, CATEGORIES, CATEGORY_LABEL, PREP_LABEL, QUALITY_LABEL, type Category, type Food } from '../domain/types'

type Filter = 'alle' | 'favoriten' | 'bevorzugt' | 'ausgeschlossen' | 'eigene'

const savedText = (f: Food) => `„${f.name}“ ist gespeichert. Du kannst es jetzt in Rezepten, im Kühlschrank und im Berater verwenden.`

export function FoodsPage() {
  const { state, act } = useStore()
  const [err, setErr] = useState('')
  const [info, setInfo] = useState('')
  const [q, setQ] = useState('')
  const [cat, setCat] = useState<Category | 'alle'>('alle')
  const [filter, setFilter] = useState<Filter>('alle')
  const [edit, setEdit] = useState<Food | null>(null)
  const [tab, setTab] = useState<'meine' | 'bls'>('meine')
  const { prefs } = state
  const list = useMemo(() => {
    const t = q.trim().toLowerCase()
    return state.foods.filter(f =>
      (cat === 'alle' || f.category === cat) && (!t || f.name.toLowerCase().includes(t)) &&
      (filter === 'alle' || (filter === 'favoriten' && prefs.favoriteFoods.includes(f.id)) || (filter === 'bevorzugt' && prefs.preferredFoods.includes(f.id)) ||
        (filter === 'ausgeschlossen' && prefs.excludedFoods.includes(f.id)) || (filter === 'eigene' && f.custom))
    ).sort((a, b) => a.name.localeCompare(b.name, 'de'))
  }, [state.foods, q, cat, filter, prefs])

  const run = (cmd: Record<string, unknown>): boolean => { const r = act([cmd]); setErr(r.ok ? '' : r.reason); setInfo(''); return r.ok }
  const PREF = { favoriteFoods: ['favorite', 'unfavorite'], preferredFoods: ['preferred', 'not_preferred'], excludedFoods: ['excluded', 'allowed'] } as const
  const toggle = (key: 'favoriteFoods' | 'preferredFoods' | 'excludedFoods', f: Food) =>
    run({ type: 'update_food_preferences', food_name: f.name, food_id: f.id, preference: PREF[key][prefs[key].includes(f.id) ? 1 : 0] })
  const remove = (f: Food) => {
    const used = state.recipes.filter(r => r.ingredients.some(i => i.foodId === f.id))
    if (used.length && !confirm(`„${f.name}“ wird in ${used.length} Rezept(en) verwendet (${used.slice(0, 3).map(r => r.name).join(', ')}…). Falls das Lebensmittel im Plan vorkommt, lehnt die Engine das Löschen ab (zuerst austauschen). Trotzdem löschen?`)) return
    if (!used.length && !confirm(`„${f.name}“ löschen?`)) return
    run({ type: 'remove_food', food_name: f.name, food_id: f.id })
  }

  return (
    <div>
      <PageTitle title="Meine Lebensmittel" sub={`${state.foods.length} Lebensmittel`} right={<Btn className="shrink-0 whitespace-nowrap" onClick={() => setEdit(blankFood(q))}>+ Eigenes</Btn>} />
      <div className="flex gap-2 mb-3" role="tablist" aria-label="Datenbestand">
        <Chip active={tab === 'meine'} onClick={() => setTab('meine')}>Meine Lebensmittel</Chip>
        <Chip active={tab === 'bls'} onClick={() => setTab('bls')}>BLS-Datenbank (7.140)</Chip>
      </div>
      {tab === 'bls' ? <BlsBrowser /> : <>
      {err && <div className="mb-3"><Notice level="error">{err}</Notice></div>}
      {info && <div className="mb-3" role="status"><Notice level="info">{info}</Notice></div>}
      <input className={cx(inputCls, 'mb-3')} placeholder="Lebensmittel suchen…" value={q} onChange={e => setQ(e.target.value)} aria-label="Lebensmittel suchen" />
      <div className="flex gap-2 overflow-x-auto pb-2 items-start">
        <Chip active={cat === 'alle'} onClick={() => setCat('alle')}>Alle</Chip>
        {CATEGORIES.map(c => <Chip key={c} active={cat === c} onClick={() => setCat(c)}><span className="inline-flex items-center gap-1.5"><CatIcon category={c} size={16} />{CATEGORY_LABEL[c]}</span></Chip>)}
      </div>
      <div className="flex gap-2 flex-wrap mb-4">
        {(['alle', 'favoriten', 'bevorzugt', 'ausgeschlossen', 'eigene'] as Filter[]).map(f => <Chip key={f} active={filter === f} onClick={() => setFilter(f)}>{f[0].toUpperCase() + f.slice(1)}</Chip>)}
      </div>
      <div className="grid md:grid-cols-2 gap-2.5">
        {list.map(f => {
          const viol = foodViolation(f, { ...prefs, excludedFoods: [] })
          const ex = prefs.excludedFoods.includes(f.id)
          const hit = prefs.restrictions.filter(r => f.allergens.includes(r.allergen)), tol = hit.some(r => isTolerated(f.id, r.allergen, prefs)), canTol = hit.length > 0 && hit.every(r => r.severity === 'intolerance')
          const allTol = hit.every(r => isTolerated(f.id, r.allergen, prefs))
          return (
            <Card key={f.id} className={cx('!p-3', ex && 'opacity-70')}>
              <div className="flex gap-3">
                <div aria-hidden className="h-12 w-12 shrink-0 rounded-2xl bg-gradient-to-br from-moss to-sand grid place-items-center text-forest"><CatIcon category={f.category} size={24} /></div>
                <div className="flex-1 min-w-0">
                  <button onClick={() => setEdit(f)} className="font-semibold text-left hover:underline min-h-11 -my-2 pr-3">{f.name}</button>
                  <div className="text-xs text-muted">{fmt(f.kcal)} kcal · E {fmt(f.protein, 1)} · KH {fmt(f.carbs, 1)} · F {fmt(f.fat, 1)} · Bst {fmt(f.fiber, 1)}</div>
                  <div className="flex flex-wrap gap-1 mt-1 text-[11px]">
                    {f.allergens.map(a => <span key={a} className="rounded-full bg-sand/60 px-2 py-0.5">{ALLERGEN_LABEL[a]}</span>)}
                    {!f.allergenInfoKnown && <span className="rounded-full bg-warn/15 text-warn px-2 py-0.5">Allergene unbekannt</span>}
                    {(f.traces ?? []).filter(a => !f.allergens.includes(a)).map(a => <span key={'t' + a} className="rounded-full bg-sand/40 px-2 py-0.5" title="Mögliche Spuren (Näherung)">Spuren: {ALLERGEN_LABEL[a]}</span>)}
                    <span className="rounded-full bg-sand/40 text-sandtext px-2 py-0.5" title={f.sourceRef?.name ?? f.source}>{QUALITY_LABEL[f.dataQuality]} · {PREP_LABEL[f.prep]}</span>
                    {f.micros && Object.keys(f.micros).length > 0 && <span className="rounded-full bg-moss px-2 py-0.5">Mikronährstoffe</span>}
                    {(f.missingFields ?? []).length > 0 && <span className="rounded-full bg-warn/15 text-warn px-2 py-0.5" title="Für diese Werte liefert die Quelle keine Daten">keine Daten: {(f.missingFields ?? []).map(k => ({ kcal: 'Energie', protein: 'Eiweiß', fat: 'Fett', carbs: 'Kohlenhydrate', fiber: 'Ballaststoffe' } as Record<string, string>)[k] ?? k).join(', ')}</span>}
                    {viol && <span className="rounded-full bg-danger/10 text-danger px-2 py-0.5">wird wegen Einstellungen nicht verwendet</span>}
                    {tol && canTol && <span className="rounded-full bg-moss px-2 py-0.5">Ausnahme trotz {hit.filter(r => isTolerated(f.id, r.allergen, prefs)).map(r => ALLERGEN_LABEL[r.allergen]).join(', ')}</span>}
                  </div>
                </div>
              </div>
              <div className="flex gap-1.5 mt-2 flex-wrap">
                <Chip active={prefs.favoriteFoods.includes(f.id)} onClick={() => toggle('favoriteFoods', f)}>Favorit</Chip>
                <Chip active={prefs.preferredFoods.includes(f.id)} onClick={() => toggle('preferredFoods', f)}>Bevorzugen</Chip>
                <Chip active={ex} tone="danger" onClick={() => toggle('excludedFoods', f)}>Ausschließen</Chip>
                {canTol && <Chip active={allTol} onClick={() => run({ type: 'set_tolerated', food_id: f.id, value: !allTol })}>Vertrage ich</Chip>}
                <button className="ml-auto text-sm text-muted hover:text-danger px-3 min-h-11" onClick={() => remove(f)} aria-label={`${f.name} löschen`}>Löschen</button>
              </div>
            </Card>
          )
        })}
      </div>
      {list.length === 0 && (q.trim() ? <AddFoodHelp name={q} onAdded={f => { setCat('alle'); setFilter('alle'); setQ(f.name); setInfo(savedText(f)) }} /> : <p className="text-center text-muted py-10">Keine Lebensmittel gefunden.</p>)}
      </>}
      {edit && <FoodEditor food={edit} onClose={() => setEdit(null)} onSaved={f => { if (!edit.id) { setTab('meine'); setCat('alle'); setFilter('alle'); setQ(f.name); setInfo(savedText(f)) } setEdit(null) }} />}
    </div>
  )
}
