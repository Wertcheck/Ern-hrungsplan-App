import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useStore } from '../store'
import { Btn, Card, Chip, Field, NumInput, Notice, Sheet, fmt, inputCls } from '../ui/kit'
import { foodInputSchema } from '../domain/schemas'
import { blsToFood, hasBlsCode, loadBls, searchBls, type BlsIndex } from '../domain/bls'
import { ALLERGENS, ALLERGEN_LABEL, CATEGORIES, CATEGORY_LABEL, GROUP_LABEL, MICRO_INFO, MICRO_KEYS, PREP_LABEL, type Allergen, type AnimalOrigin, type Category, type Food, type FoodGroup, type MicroKey, type Prep } from '../domain/types'

/** Neues eigenes Lebensmittel: Nährwerte sind leer (nicht 0), damit nichts Ungeprüftes gespeichert wird. */
export const blankFood = (name = ''): Food => ({ id: '', name: name.trim().replace(/^\p{Ll}/u, c => c.toUpperCase()).slice(0, 80), category: 'sonstige', ...CATEGORY_DEFAULTS.sonstige, kcal: NaN, protein: NaN, carbs: NaN, fat: NaN, fiber: 0, allergens: [], traces: [], allergenInfoKnown: false, prep: 'roh', source: 'Eigene Angabe', dataQuality: 'user', custom: true })

/** Gruppe und Herkunft folgen bei neuen Lebensmitteln der Kategorie – im Zweifel „unbekannt“, damit z. B. vegane Pläne nichts Falsches übernehmen. */
export const CATEGORY_DEFAULTS: Record<Category, { group: FoodGroup; animal: AnimalOrigin }> = {
  gemuese: { group: 'gemuese', animal: 'none' }, obst: { group: 'obst', animal: 'none' }, getreide: { group: 'getreide', animal: 'none' }, nuesse: { group: 'nuss_samen', animal: 'none' }, gewuerze: { group: 'gewuerz', animal: 'none' },
  fleisch: { group: 'fleisch', animal: 'meat' }, fisch: { group: 'fisch', animal: 'fish' }, milch: { group: 'milch', animal: 'dairy' },
  oele: { group: 'oel_fett', animal: 'unknown' }, getraenke: { group: 'getraenk', animal: 'unknown' }, sonstige: { group: 'sonstige', animal: 'unknown' },
}

/** Suche ohne Treffer: passende Einträge aus der amtlichen Datenbank übernehmen oder das Lebensmittel selbst anlegen. */
export function AddFoodHelp({ name, onAdded }: { name: string; onAdded: (f: Food) => void }) {
  const { state, act } = useStore()
  const [index, setIndex] = useState<BlsIndex | null>(null)
  const [edit, setEdit] = useState<Food | null>(null)
  const [err, setErr] = useState('')
  const q = name.trim()
  useEffect(() => { let on = true; loadBls().then(i => { if (on) setIndex(i) }).catch(() => {}); return () => { on = false } }, [])
  const hits = useMemo(() => (index && q.length >= 3 ? [true, false].flatMap(basicOnly => searchBls(index, { text: q, basicOnly, limit: 12 })).map(h => h.entry).filter((e, i, a) => a.indexOf(e) === i && !hasBlsCode(state.foods, e.code)).slice(0, 4) : []), [index, q, state.foods])
  const take = (f: Food) => { const r = act([{ type: 'save_food', food: f }]); if (r.ok) onAdded(f); else setErr(r.reason) }
  if (!q) return null
  return (
    <div data-testid="add-food-help"><Card className="!p-3 space-y-3 mt-2">
      <p className="text-sm text-muted">„{q}“ ist nicht in deinen Lebensmitteln.</p>
      <Btn onClick={() => setEdit(blankFood(q))}>„{q}“ selbst anlegen</Btn>
      {hits.length > 0 && index && (
        <div>
          <p className="text-sm font-medium mb-1">Aus der amtlichen Datenbank übernehmen</p>
          <ul className="divide-y divide-line">{hits.map(e => (
            <li key={e.code}><button type="button" className="w-full min-h-11 py-2 text-left" onClick={() => take(blsToFood(e, index.meta))}><span className="block text-sm font-semibold">+ {e.de}</span>
              <span className="block text-xs text-muted">{e.kcal === null ? 'Energie: keine Daten' : `${fmt(e.kcal)} kcal pro 100 g`} · Allergene bitte selbst ergänzen</span></button></li>
          ))}</ul>
        </div>
      )}
      {err && <Notice level="error">{err}</Notice>}
      {edit && createPortal(<FoodEditor food={edit} onClose={() => setEdit(null)} onSaved={f => { setEdit(null); onAdded(f) }} />, document.body)}
    </Card></div>
  )
}

/** Lebensmittel anlegen oder bearbeiten; gespeichert wird über die Action Engine (`save_food`). */
export function FoodEditor({ food, onClose, onSaved }: { food: Food; onClose: () => void; onSaved: (f: Food) => void }) {
  const { act } = useStore()
  const [fail, setFail] = useState('')
  const onSave = (x: Food) => { const r = act([{ type: 'save_food', food: x }]); if (r.ok) onSaved(x); else setFail(r.reason) }
  const isNew = !food.id
  const [f, setF] = useState<Food>(food)
  const [known, setKnown] = useState(food.allergenInfoKnown)
  const [unitG, setUnitG] = useState<number | undefined>(food.unit?.grams)
  const [micros, setMicros] = useState<Partial<Record<MicroKey, number>>>(food.micros ?? {})
  const [unitL, setUnitL] = useState(food.unit?.label ?? 'Stück')
  const r = foodInputSchema.safeParse({ name: f.name, category: f.category, kcal: f.kcal, protein: f.protein, carbs: f.carbs, fat: f.fat, fiber: f.fiber })
  const filled = f.name.trim() !== '' && [f.kcal, f.protein, f.carbs, f.fat].every(Number.isFinite)
  const errs = !filled || r.success ? [] : [...new Set(r.error.issues.map(i => i.message))]
  const num = (k: 'kcal' | 'protein' | 'carbs' | 'fat' | 'fiber', label: string) => <Field label={label}><NumInput value={Number.isFinite(f[k]) ? f[k] : undefined} onChange={v => setF({ ...f, [k]: v ?? (k === 'fiber' ? 0 : NaN), dataQuality: 'user' })} min={0} step={0.1} /></Field>
  const toggleA = (a: Allergen) => setF({ ...f, allergens: f.allergens.includes(a) ? f.allergens.filter(x => x !== a) : [...f.allergens, a] })
  const toggleT = (a: Allergen) => setF({ ...f, traces: (f.traces ?? []).includes(a) ? (f.traces ?? []).filter(x => x !== a) : [...(f.traces ?? []), a] })
  const numChanged = (['kcal', 'protein', 'carbs', 'fat', 'fiber'] as const).some(k => f[k] !== food[k])
  return (
    <Sheet title={isNew ? 'Lebensmittel anlegen' : 'Lebensmittel bearbeiten'} onClose={onClose}>
      <div className="space-y-3">
        <Field label="Bezeichnung"><input className={inputCls} value={f.name} maxLength={80} onChange={e => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Kategorie"><select className={inputCls} value={f.category} onChange={e => { const category = e.target.value as Category; setF({ ...f, category, ...(isNew ? CATEGORY_DEFAULTS[category] : {}) }) }}>{CATEGORIES.map(c => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}</select></Field>
        <p className="text-sm font-medium">Nährwerte pro 100 g <span className="font-normal text-muted">(stehen auf der Packung)</span></p>
        <div className="grid grid-cols-2 gap-2">{num('kcal', 'Kalorien (kcal)')}{num('protein', 'Eiweiß (g)')}{num('carbs', 'Kohlenhydrate, verfügbar (g)')}{num('fat', 'Fett (g)')}{num('fiber', 'Ballaststoffe (g)')}</div>
        <Field label="Tierische Herkunft (für vegan/vegetarisch)">
          <select className={inputCls} value={f.animal} onChange={e => setF({ ...f, animal: e.target.value as AnimalOrigin })}>
            <option value="none">pflanzlich</option><option value="unknown">unbekannt (zusammengesetzt)</option><option value="meat">Fleisch</option><option value="fish">Fisch/Meeresfrüchte</option><option value="dairy">Milchprodukt</option><option value="egg">Ei</option><option value="honey">Honig</option>
          </select>
        </Field>
        <div>
          <p className="text-sm font-medium mb-1">Allergene / Inhaltsstoffe</p>
          <label className="flex items-center gap-2 text-sm mb-2"><input type="checkbox" checked={known} onChange={e => setKnown(e.target.checked)} /> Allergeninformation ist mir bekannt und vollständig</label>
          {!known && <Notice level="warn">Ohne Angabe gilt das Lebensmittel als „Allergene unbekannt“ und wird bei Allergien konsequent nicht verwendet.</Notice>}
          <div className="flex flex-wrap gap-2 mt-2">{ALLERGENS.map(a => <Chip key={a} active={f.allergens.includes(a)} onClick={() => toggleA(a)}>{ALLERGEN_LABEL[a]}</Chip>)}</div>
        </div>
        <details open={!isNew} className="rounded-2xl border border-sand/70 bg-white/[.06] px-3 py-2">
          <summary className="cursor-pointer text-sm font-medium min-h-9 content-center">Weitere Angaben (optional)</summary>
          <div className="space-y-3 mt-2">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Zustand der Mengenangabe"><select className={inputCls} value={f.prep} onChange={e => setF({ ...f, prep: e.target.value as Prep })}>{(Object.keys(PREP_LABEL) as Prep[]).map(p => <option key={p} value={p}>{PREP_LABEL[p]}</option>)}</select></Field>
          <Field label="Lebensmittelgruppe (für Ernährungsweisen)"><select className={inputCls} value={f.group} onChange={e => setF({ ...f, group: e.target.value as FoodGroup })}>{(Object.keys(GROUP_LABEL) as FoodGroup[]).map(g => <option key={g} value={g}>{GROUP_LABEL[g]}</option>)}</select></Field>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Haushaltseinheit (optional)"><input className={inputCls} value={unitL} onChange={e => setUnitL(e.target.value)} placeholder="Stück" /></Field>
          <Field label="Gramm pro Einheit"><NumInput value={unitG} onChange={setUnitG} min={1} /></Field>
        </div>
        <div>
          <p className="text-sm font-medium mb-1">Mögliche Spuren (Kreuzkontamination)</p>
          <div className="flex flex-wrap gap-2">{ALLERGENS.map(a => <Chip key={a} active={(f.traces ?? []).includes(a)} onClick={() => toggleT(a)}>{ALLERGEN_LABEL[a]}</Chip>)}</div>
          <p className="text-xs text-muted mt-1">Bei Allergien werden Spuren standardmäßig ebenfalls ausgeschlossen (einstellbar).</p>
        </div>
        <Field label="Quelle der Nährwerte"><input className={inputCls} value={f.source} onChange={e => setF({ ...f, source: e.target.value, dataQuality: 'user' })} maxLength={200} /></Field>
          </div>
        </details>
        <details className="rounded-2xl border border-sand/70 bg-white/[.06] px-3 py-2">
          <summary className="cursor-pointer text-sm font-medium">Mikronährstoffe pro 100 g (optional)</summary>
          <p className="text-xs text-muted my-2">Leer = „keine Daten“, nie als 0 gerechnet.</p>
          <div className="grid grid-cols-2 gap-2">
            {MICRO_KEYS.map(k => <Field key={k} label={`${MICRO_INFO[k].label} (${MICRO_INFO[k].unit})`}><NumInput value={micros[k]} min={0} step={0.1} onChange={v => setMicros(m => { const n = { ...m }; if (v === undefined) delete n[k]; else n[k] = v; return n })} /></Field>)}
          </div>
        </details>
        <p className="text-xs text-muted">Manuell eingegebene oder geänderte Werte gelten als „Eigene Angabe“, nie als „verifiziert“.</p>
        {!filled && <p className="text-sm text-muted">Trage Bezeichnung, Kalorien, Eiweiß, Kohlenhydrate und Fett ein.</p>}
        {fail && <Notice level="error">{fail}</Notice>}
        {errs.map(e => <Notice key={e} level="error">{e}</Notice>)}
        <div className="flex gap-2 pt-2">
          <Btn disabled={!r.success} onClick={() => onSave({ ...f, id: f.id || `custom-${Date.now().toString(36)}`, name: f.name.trim(), allergenInfoKnown: known, unit: unitG && unitG > 0 ? { label: unitL || 'Stück', grams: unitG } : undefined, micros: Object.keys(micros).length ? micros : undefined, dataQuality: f.custom || numChanged || f.dataQuality === 'user' ? 'user' : f.dataQuality, custom: f.custom ?? false })}>Speichern</Btn>
          <Btn variant="ghost" onClick={onClose}>Abbrechen</Btn>
        </div>
      </div>
    </Sheet>
  )
}
