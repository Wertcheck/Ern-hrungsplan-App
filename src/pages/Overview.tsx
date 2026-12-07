import { useStore } from '../store'
import { Btn, Card, Notice, Ring, SectionHead, Tile, fmt, todayISO, WEEKDAYS_LONG, parseISO, dateLabel } from '../ui/kit'
import { Icon, Logo } from '../ui/Icon'
import { useAi } from '../ai/AiProvider'
import { dayTotals } from '../domain/planner'
import { mealMacros } from '../domain/nutrition'
import { SLOT_LABEL, STYLE_LABEL } from '../domain/types'
import { RecipeThumb } from './RecipeDetail'
import { macroTarget } from '../domain/rules'

export function OverviewPage({ go }: { go: (p: string) => void }) {
  const { state, update, ctx, target, analysis } = useStore()
  const ai = useAi()
  const plan = state.plan
  const day = plan?.days.find(d => d.date === todayISO())
  const planned = day ? dayTotals(day, ctx) : null
  const eaten = day ? day.meals.filter(m => state.eaten[m.id]).reduce((s, m) => { const x = mealMacros(m, ctx.recipes, ctx.foods, ctx.oils); return { k: s.k + x.kcal, p: s.p + x.protein, c: s.c + x.carbs, f: s.f + x.fat } }, { k: 0, p: 0, c: 0, f: 0 }) : null
  const mt = macroTarget(state.prefs.styles)
  const pT = (target * mt.protein) / 100 / 4, cT = (target * mt.carbs) / 100 / 4, fT = (target * mt.fat) / 100 / 9
  const errors = analysis?.issues.filter(i => i.level === 'error') ?? []
  const nextDay = plan?.days.find(d => d.date > todayISO())
  const pct = (v: number, t: number) => (t ? Math.round((v / t) * 100) : 0)
  const hour = new Date().getHours(), greet = hour < 11 ? 'Guten Morgen' : hour < 18 ? 'Guten Tag' : 'Guten Abend'
  return (
    <div className="space-y-5">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0"><Logo size={40} />
          <div className="min-w-0"><div className="font-serif font-bold text-[1.35rem] text-forest-dark leading-tight">James Nutrition</div><div className="text-sm text-muted leading-tight">Der smarte Ernährungscoach</div></div></div>
        <button onClick={() => go('einstellungen/profil')} aria-label="Profil öffnen" className="h-11 w-11 rounded-full bg-paper border border-line shadow-(--shadow-card) grid place-items-center text-forest shrink-0"><Icon name="user" size={22} /></button>
      </header>
      <div><h1 className="text-[1.75rem] leading-tight">{greet}!</h1>
        <p className="text-muted">{plan && day ? 'So läuft dein Tag bisher.' : 'Dein Ernährungsplan wartet auf dich.'}</p></div>
      {!plan && (
        <Card className="bg-gradient-to-br from-moss/70 to-paper text-center py-8">
          <span className="mx-auto h-14 w-14 rounded-full bg-forest text-white grid place-items-center mb-3"><Icon name="calendar" size={28} /></span>
          <h2 className="text-2xl mb-1">Bereit für deinen Plan?</h2>
          <p className="text-muted mb-4">Ziel: {fmt(target)} kcal pro Tag · {state.profile.mealCount} Mahlzeiten</p>
          <Btn onClick={() => go('plan')}>Plan erstellen</Btn>
        </Card>
      )}
      {errors.map((e, i) => <Notice key={i} level="error">{e.text}</Notice>)}
      {plan && !day && <Notice level="info">Heute liegt außerhalb des Plans (Planzeitraum {dateLabel(plan.days[0].date)} – {dateLabel(plan.days.at(-1)!.date)}). <button className="underline" onClick={() => go('plan')}>Zum Plan</button></Notice>}
      {day && planned && eaten && (
        <Card className="!p-5">
          <div className="flex justify-between items-baseline mb-3"><h2 className="text-xl">Tagesfortschritt</h2><span className="text-sm text-muted">{WEEKDAYS_LONG[parseISO(day.date).getDay()]}, {dateLabel(day.date)}</span></div>
          <div className="flex flex-wrap gap-x-5 gap-y-4 items-center">
            <Ring value={eaten.k} max={target} label={fmt(eaten.k)} sub={`von ${fmt(target)} kcal`} />
            <ul className="flex-1 min-w-52 space-y-3.5">
              {([['Eiweiß', eaten.p, pT, '#2f5d2a', 'leaf'], ['Kohlenhydrate', eaten.c, cT, '#d18a1c', 'food'], ['Fett', eaten.f, fT, '#7d52b8', 'flame']] as const).map(([l, v, t, col]) => (
                <li key={l}>
                  <div className="flex justify-between text-sm"><span className="font-semibold">{l}</span><span className="tnum text-muted">{fmt(v)} / {fmt(t)} g · {pct(v, t)} %</span></div>
                  <div className="h-2.5 rounded-full bg-sand/60 mt-1 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${Math.min(100, pct(v, t))}%`, background: col, transition: 'width .5s' }} /></div>
                </li>
              ))}
            </ul>
          </div>
          <p className="text-xs text-muted mt-3.5">Gezählt werden Mahlzeiten, die du im Plan als gegessen markierst. Geplant für heute: ≈ {fmt(planned.kcal)} kcal. Makroziele sind Orientierungswerte ({mt.protein}/{mt.carbs}/{mt.fat} % Energieanteil).</p>
        </Card>
      )}
      <section aria-label="Schnellaktionen">
        <SectionHead title="Schnellaktionen" />
        <div className="grid grid-cols-2 gap-3">
          <Tile tone="accent" icon="bot" label="Berater fragen" sub="Plan, Rezepte, Nährwerte" onClick={() => ai.setOpen(true)} />
          <Tile icon="fridge" label="Kühlschrank" sub={`${(state.pantry ?? []).length} Lebensmittel`} onClick={() => go('kuehlschrank')} />
          <Tile icon="cart" label="Einkaufsliste" sub="Aus deinem Plan" onClick={() => go('einkauf')} />
          <Tile icon="chart" label="Fortschritt" sub="Gewicht & Verlauf" onClick={() => go('fortschritt')} />
        </div>
      </section>
      {day && (
        <section>
          <SectionHead title="Heute auf dem Plan" action={{ label: 'Alle', onClick: () => go('plan') }} />
          <Card className="!p-0 divide-y divide-line overflow-hidden">
            {day.meals.map(m => { const r = ctx.recipes.get(m.recipeId); if (!r) return null; const mm = mealMacros(m, ctx.recipes, ctx.foods, ctx.oils); return (
              <div key={m.id} className="flex items-center gap-3 p-3">
                <RecipeThumb r={r} size={56} />
                <div className="flex-1 min-w-0"><div className="text-xs font-semibold text-forest">{SLOT_LABEL[m.slot]}</div><div className="truncate font-semibold">{r.name}</div>
                  <div className="text-xs text-muted tnum">{fmt(mm.kcal)} kcal · {fmt(mm.protein)} g Eiweiß</div></div>
                <button aria-pressed={!!state.eaten[m.id]} aria-label={`${r.name} als gegessen markieren`} onClick={() => update(st => ({ ...st, eaten: { ...st.eaten, [m.id]: !st.eaten[m.id] } }))}
                  className={`h-11 w-11 rounded-full border grid place-items-center shrink-0 transition ${state.eaten[m.id] ? 'bg-forest text-white border-forest' : 'bg-paper border-sand text-forest'}`}><Icon name="check" size={20} /></button>
              </div>
            ) })}
          </Card>
        </section>
      )}
      {!day && nextDay && <Card><p>Nächster Plantag: <b>{dateLabel(nextDay.date)}</b></p></Card>}
      <section>
        <SectionHead title="Meine Ernährung" action={{ label: 'Ändern', onClick: () => go('einstellungen/ernaehrung') }} />
        <Card className="!p-0 divide-y divide-line overflow-hidden text-sm">
          {[
            ['Unverträglichkeiten', state.prefs.restrictions.map(r => `${r.allergen} (${r.severity === 'allergy' ? 'Allergie' : 'Unv.'})`).join(', ') || 'keine'],
            ['Ernährungsart', state.prefs.styles.map(x => STYLE_LABEL[x] ?? x).join(', ')],
            ['Bevorzugtes Öl', state.foods.find(f => f.id === state.prefs.oils.main)?.name ?? 'kein Hauptöl'],
            ['Kalorienziel', `${fmt(target)} kcal (${state.profile.kcalMode === 'auto' ? 'geschätzt' : 'manuell'})`],
          ].map(([k, v]) => (
            <button key={k} onClick={() => go('einstellungen/ernaehrung')} className="w-full flex justify-between gap-3 px-4 min-h-12 items-center text-left active:bg-moss/50"><span className="font-medium">{k}</span><span className="text-muted text-right">{v}</span></button>
          ))}
        </Card>
      </section>
    </div>
  )
}
