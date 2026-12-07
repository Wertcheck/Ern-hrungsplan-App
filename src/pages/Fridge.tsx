import { useMemo, useState } from 'react'
import { useStore } from '../store'
import { Btn, Card, Chip, EmptyState, Notice, PageTitle, SectionHead, Sheet, CAT_EMOJI, cx, inputCls } from '../ui/kit'
import { Icon } from '../ui/Icon'
import { commit as engineCommit, undo as engineUndo } from '../ai/engine'
import { matchRecipes, missingToShoppingActions } from '../domain/pantry'
import { normalize } from '../domain/bls'
import { todayISO } from '../ui/kit'
import { shoppingNames } from '../domain/shopping'
import { RecipeDetail, RecipeThumb } from './RecipeDetail'
import type { Recipe } from '../domain/types'

/**
 * Kühlschrank: vorhandene Lebensmittel manuell erfassen. Alle Änderungen laufen über die Action Engine
 * (`update_pantry`, `update_shopping_list`) – mit Vorschau-Text, Änderungsprotokoll und Rückgängig.
 * Die Rezeptvorschläge sind rein deterministisch (Zutaten-Abgleich), keine KI und keine Mengenprüfung.
 */
export function FridgePage() {
  const { state, update, ctx } = useStore()
  const [q, setQ] = useState('')
  const [msg, setMsg] = useState<{ level: 'info' | 'error'; text: string; undo?: boolean } | null>(null)
  const [open, setOpen] = useState<Recipe | null>(null)
  const pantry = state.pantry ?? []
  const byId = useMemo(() => new Map(state.foods.map(f => [f.id, f])), [state.foods])

  const run = (actions: Record<string, unknown>[], okText: string) => {
    let result: { ok: boolean; text: string } = { ok: false, text: '' }
    update(s => {
      const c = engineCommit(actions, s, 'user', todayISO())
      result = c.ok ? { ok: true, text: okText } : { ok: false, text: c.reason }
      return c.ok ? c.state : s
    })
    setMsg({ level: result.ok ? 'info' : 'error', text: result.text, undo: result.ok })
  }
  const add = (name: string) => { run([{ type: 'update_pantry', op: 'add', food_name: name }], `${name} ist jetzt im Kühlschrank.`); setQ('') }
  const remove = (name: string) => run([{ type: 'update_pantry', op: 'remove', food_name: name }], `${name} wurde entfernt.`)

  const suggestions = useMemo(() => {
    const t = normalize(q)
    if (!t) return []
    return state.foods.filter(f => f.category !== 'oele' && f.category !== 'gewuerze' && !pantry.includes(f.id) && normalize(f.name).includes(t)).slice(0, 8)
  }, [q, state.foods, pantry])

  const matches = useMemo(() => matchRecipes(ctx.eligible, ctx.foods, pantry), [ctx, pantry])
  // schon gelistet = manuelle Einträge UND aus dem Plan berechnete Artikel (sonst entstünden Doppelungen)
  const listed = useMemo(() => new Set(shoppingNames(state.plan, ctx.recipes, ctx.foods, ctx.oils, state.plan?.persons ?? state.profile.persons, state.shopping).map(normalize)), [state.plan, state.shopping, state.profile.persons, ctx])

  const toList = (m: (typeof matches)[number]) => {
    const acts = missingToShoppingActions(m, ctx.foods, state.profile.persons).filter(a => !listed.has(normalize(a.name)))
    if (!acts.length) return setMsg({ level: 'info', text: 'Alle fehlenden Zutaten stehen schon auf der Einkaufsliste (manuell oder aus deinem Plan).' })
    run(acts, `${acts.length} Zutat(en) für „${m.recipe.name}“ auf die Einkaufsliste gesetzt.`)
  }

  return (
    <div className="space-y-5">
      <PageTitle title="Kühlschrank" sub="Was hast du da? Daraus schlage ich passende Rezepte vor." />

      <Card>
        <label className="block text-sm font-semibold mb-1.5" htmlFor="fridge-q">Lebensmittel hinzufügen</label>
        <div className="relative">
          <Icon name="search" size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
          <input id="fridge-q" className={cx(inputCls, 'pl-10')} placeholder="z. B. Skyr, Brokkoli, Hähnchen …" value={q} onChange={e => setQ(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && suggestions[0]) add(suggestions[0].name) }} autoComplete="off" />
        </div>
        {q.trim() && suggestions.length === 0 && <p className="text-sm text-muted mt-2">Kein passendes Lebensmittel in deiner Liste. Eigene Lebensmittel legst du unter „Meine Lebensmittel“ an – Nährwerte denke ich mir nicht aus.</p>}
        {suggestions.length > 0 && <ul className="flex flex-wrap gap-2 mt-3" aria-label="Vorschläge">{suggestions.map(f => <li key={f.id}><Chip onClick={() => add(f.name)}>{CAT_EMOJI[f.category]} {f.name} <Icon name="plus" size={14} /></Chip></li>)}</ul>}
      </Card>

      {msg && (
        <Notice level={msg.level}>
          <span className="flex items-center justify-between gap-3">{msg.text}
            {msg.undo && <button className="underline font-semibold shrink-0" onClick={() => { update(s => engineUndo(s)?.state ?? s); setMsg({ level: 'info', text: 'Rückgängig gemacht.' }) }}>Rückgängig</button>}</span>
        </Notice>
      )}

      <section>
        <SectionHead title={`Im Kühlschrank (${pantry.length})`} action={pantry.length ? { label: 'Leeren', onClick: () => { if (confirm('Kühlschrank leeren?')) run([{ type: 'update_pantry', op: 'clear' }], 'Kühlschrank geleert.') } } : undefined} />
        {pantry.length === 0
          ? <EmptyState icon="fridge" title="Noch nichts erfasst" text="Tippe oben ein Lebensmittel ein – oder schreibe dem Berater: „Ich habe Skyr und Brokkoli im Kühlschrank.“" />
          : <ul className="flex flex-wrap gap-2">{pantry.map(id => { const f = byId.get(id); return f ? (
              <li key={id}><span className="inline-flex items-center gap-1.5 rounded-full bg-moss text-forest-dark pl-3.5 pr-1.5 min-h-10 text-sm font-medium">{CAT_EMOJI[f.category]} {f.name}
                <button aria-label={`${f.name} entfernen`} onClick={() => remove(f.name)} className="h-8 w-8 grid place-items-center rounded-full hover:bg-white/60"><Icon name="close" size={16} /></button></span></li>
            ) : null })}</ul>}
      </section>

      {pantry.length > 0 && (
        <section>
          <SectionHead title="Passende Rezepte" />
          {matches.length === 0 && <p className="text-muted">Mit diesen Lebensmitteln passt noch kein Rezept zu deinen Einstellungen. Ergänze weitere Zutaten.</p>}
          <div className="grid md:grid-cols-2 gap-3 [&>*]:min-w-0">
            {matches.slice(0, 12).map(m => {
              const pct = Math.round(m.coverage * 100)
              return (
                <Card key={m.recipe.id} className="!p-3.5 space-y-2.5">
                  <button className="flex gap-3 items-center text-left w-full" onClick={() => setOpen(m.recipe)}>
                    <RecipeThumb r={m.recipe} size={56} />
                    <span className="min-w-0 flex-1"><span className="block font-semibold truncate">{m.recipe.name}</span>
                      <span className="block text-xs text-muted">{m.have.length} von {m.have.length + m.missing.length} Hauptzutaten vorhanden · {m.recipe.minutes} Min.</span></span>
                  </button>
                  <div className="h-2 rounded-full bg-sand/60 overflow-hidden" role="img" aria-label={`${pct} % der Hauptzutaten vorhanden`}><div className="h-full rounded-full bg-forest" style={{ width: `${pct}%` }} /></div>
                  {m.missing.length > 0
                    ? <p className="text-sm break-words"><span className="text-muted">Fehlt: </span>{m.missing.map(i => ctx.foods.get(i.foodId)?.name).filter(Boolean).join(', ')}</p>
                    : <p className="text-sm text-forest-dark font-medium">Alle Hauptzutaten vorhanden.</p>}
                  {m.missing.length > 0 && <Btn variant="soft" className="!min-h-10 !py-1.5 text-sm w-full text-center" onClick={() => toList(m)}><Icon name="cart" size={18} />Fehlendes auf die Einkaufsliste</Btn>}
                </Card>
              )
            })}
          </div>
          <p className="text-xs text-muted mt-3">Abgeglichen wird nur, ob ein Lebensmittel vorhanden ist, nicht wie viel. Öle und Gewürze zählen als Grundausstattung. Nur Rezepte, die zu deinen Allergien und Ernährungsweisen passen.</p>
        </section>
      )}

      <Card className="text-sm text-muted flex gap-3 items-start">
        <Icon name="camera" size={20} className="shrink-0 mt-0.5" />
        <p>Foto-Erkennung für den Kühlschrank ist noch nicht eingebaut. Erfassen geht von Hand oder per Nachricht an den Berater.</p>
      </Card>

      {open && (
        <Sheet title={open.name} onClose={() => setOpen(null)}>
          <RecipeDetail recipe={open} factor={1} />
        </Sheet>
      )}
    </div>
  )
}
