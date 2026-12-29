import { useState } from 'react'
import { useStore } from '../store'
import { PlanStatusButton } from '../ui/PlanStatus'
import { Btn, Card, InfoTip, Notice, Ring, SectionHead, Tile, fmt, todayISO, WEEKDAYS_LONG, parseISO, dateLabel } from '../ui/kit'
import { Icon, Logo } from '../ui/Icon'
import { FastingCard } from '../ui/FastingCard'
import { fastingText, mealTimes } from '../domain/fasting'
import { dayTotals } from '../domain/planner'
import { mealMacros } from '../domain/nutrition'
import { ALLERGEN_LABEL, SLOT_LABEL, STYLE_LABEL } from '../domain/types'
import { RecipeThumb } from './RecipeDetail'
import { macroTarget } from '../domain/rules'

export function OverviewPage({ go }: { go: (p: string) => void }) {
  const { state, act, ctx, target } = useStore()
  const plan = state.plan
  const day = plan?.days.find(d => d.date === todayISO())
  const planned = day ? dayTotals(day, ctx) : null
  const eaten = day ? day.meals.filter(m => state.eaten[m.id]).reduce((s, m) => { const x = mealMacros(m, ctx.recipes, ctx.foods, ctx.oils); return { k: s.k + x.kcal, p: s.p + x.protein, c: s.c + x.carbs, f: s.f + x.fat } }, { k: 0, p: 0, c: 0, f: 0 }) : null
  const mt = macroTarget(state.prefs.styles)
  const pT = (target * mt.protein) / 100 / 4, cT = (target * mt.carbs) / 100 / 4, fT = (target * mt.fat) / 100 / 9
  const [restrOpen, setRestrOpen] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const restr = state.prefs.restrictions
  const nextDay = plan?.days.find(d => d.date > todayISO())
  const times = day && state.profile.fasting ? mealTimes(state.profile.fasting, day.meals.map(m => m.slot)) : null
  const pct = (v: number, t: number) => (t ? Math.round((v / t) * 100) : 0)
  const hour = new Date().getHours(), greet = hour < 11 ? 'Guten Morgen' : hour < 18 ? 'Guten Tag' : 'Guten Abend'
  return (
    <div className="space-y-5">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0"><Logo size={40} />
          <div className="font-serif font-bold text-[1.35rem] text-forest-dark leading-tight min-w-0 truncate">James Nutrition</div></div>
        <div className="flex items-center gap-2 shrink-0"><PlanStatusButton go={go} />
          <button onClick={() => go('einstellungen/profil')} aria-label="Profil öffnen" className="h-11 w-11 rounded-full bg-paper border border-line shadow-(--shadow-card) grid place-items-center text-forest"><Icon name="user" size={22} /></button></div>
      </header>
      <h1 className="text-[1.75rem] leading-tight">{greet}!</h1>
      {!plan && (
        <Card className="bg-gradient-to-br from-moss/70 to-paper text-center py-8">
          <span className="mx-auto h-14 w-14 rounded-full bg-forest text-[#04210f] grid place-items-center mb-3"><Icon name="calendar" size={28} /></span>
          <h2 className="text-2xl mb-1">Bereit für deinen Plan?</h2>
          <p className="text-muted mb-4">Ziel: {fmt(target)} kcal pro Tag · {state.profile.mealCount} {state.profile.mealCount === 1 ? 'Mahlzeit' : 'Mahlzeiten'}</p>
          <Btn onClick={() => go('plan')}>Plan erstellen</Btn>
        </Card>
      )}
      {plan && !day && <Notice level="info">Heute liegt außerhalb des Plans (Planzeitraum {dateLabel(plan.days[0].date)} – {dateLabel(plan.days.at(-1)!.date)}). <button className="underline" onClick={() => go('plan')}>Zum Plan</button></Notice>}
      {day && planned && eaten && (
        <Card className="!p-4">
          <div className="flex justify-between items-center mb-2"><h2 className="text-lg flex items-center gap-1.5">Tagesfortschritt<InfoTip label="Hinweis zum Tagesfortschritt">Gezählt werden Mahlzeiten, die du im Plan als gegessen markierst. Geplant für heute: ≈ {fmt(planned.kcal)} kcal. Makroziele sind Orientierungswerte ({mt.protein}/{mt.carbs}/{mt.fat} % Energieanteil).</InfoTip></h2><span className="text-xs text-muted">{WEEKDAYS_LONG[parseISO(day.date).getDay()]}, {dateLabel(day.date)}</span></div>
          <div className="flex gap-4 items-center">
            <div className="flex flex-col items-center gap-1 shrink-0"><Ring value={eaten.k} max={target} label={fmt(eaten.k)} sub={`von ${fmt(target)} kcal`} className="w-28 h-28" /><span className="rounded-full bg-moss px-2.5 py-0.5 text-xs font-semibold text-forest-dark tnum">{pct(eaten.k, target)} %</span></div>
            <ul className="flex-1 min-w-0 space-y-2.5">
              {([['Eiweiß', eaten.p, pT, '#ff7a2f', 'leaf'], ['Kohlenhydrate', eaten.c, cT, '#a66bff', 'food'], ['Fett', eaten.f, fT, '#19b5c4', 'flame']] as const).map(([l, v, t, col, ic]) => (
                <li key={l}>
                  <div className="flex justify-between gap-2 text-sm"><span className="font-semibold inline-flex items-center gap-1.5"><span style={{ color: col }}><Icon name={ic} size={16} /></span>{l}</span><span className="tnum text-muted whitespace-nowrap">{fmt(v)} / {fmt(t)} g</span></div>
                  <div className="h-2 rounded-full bg-sand/60 mt-1 overflow-hidden" role="img" aria-label={`${l} ${pct(v, t)} Prozent`}><div className="h-full rounded-full" style={{ width: `${Math.min(100, pct(v, t))}%`, background: col, transition: 'width .5s' }} /></div>
                </li>
              ))}
            </ul>
          </div>
        </Card>
      )}
      {state.profile.fasting && <FastingCard fasting={state.profile.fasting} onEdit={() => go('einstellungen/profil')} />}
      <section aria-label="Schnellaktionen">
        <div className="grid grid-cols-2 gap-2.5">
          <Tile icon="fridge" label="Kühlschrank" onClick={() => go('kuehlschrank')} />
          <Tile icon="chart" label="Fortschritt" onClick={() => go('fortschritt')} />
          <Tile icon="food" label="Lebensmittel" onClick={() => go('lebensmittel')} />
          <Tile icon="settings" label="Einstellungen" onClick={() => go('einstellungen')} />
        </div>
      </section>
      {day && (
        <section>
          <SectionHead title="Heute auf dem Plan" action={{ label: 'Alle', onClick: () => go('plan') }} />
          {err && <div role="alert" className="mb-2"><Notice level="error">{err}</Notice></div>}
          <Card className="!p-0 divide-y divide-line overflow-hidden">
            {day.meals.map((m, i) => { const r = ctx.recipes.get(m.recipeId); if (!r) return null; const mm = mealMacros(m, ctx.recipes, ctx.foods, ctx.oils); return (
              <div key={m.id} className="flex items-center gap-3 p-3">
                <RecipeThumb r={r} size={56} />
                <div className="flex-1 min-w-0"><div className="text-xs font-semibold text-forest">{SLOT_LABEL[m.slot]}{times && ` · ${times[i]} Uhr`}</div><div className="font-semibold leading-snug line-clamp-2">{r.name}</div>
                  <div className="text-xs text-muted tnum">{fmt(mm.kcal)} kcal · {fmt(mm.protein)} g Eiweiß</div></div>
                <button aria-pressed={!!state.eaten[m.id]} aria-label={`${r.name} als gegessen markieren`} onClick={() => { const r = act([{ type: 'set_eaten', meal_id: m.id, eaten: !state.eaten[m.id] }]); setErr(r.ok ? null : r.reason) }}
                  className={`h-11 w-11 rounded-full border grid place-items-center shrink-0 transition ${state.eaten[m.id] ? 'bg-forest text-[#04210f] border-forest' : 'bg-paper border-sand text-forest'}`}><Icon name="check" size={20} /></button>
              </div>
            ) })}
          </Card>
        </section>
      )}
      {!day && nextDay && <Card><p>Nächster Plantag: <b>{dateLabel(nextDay.date)}</b></p></Card>}
      <section>
        <SectionHead title="Meine Ernährung" action={{ label: 'Ändern', onClick: () => go('einstellungen/ernaehrung') }} />
        <Card className="!p-0 divide-y divide-line overflow-hidden text-sm">
          <div>
            <button disabled={!restr.length} onClick={() => setRestrOpen(o => !o)} aria-expanded={restrOpen} aria-controls="restr-list" className="w-full disabled:active:bg-transparent flex justify-between gap-3 px-4 min-h-12 items-center text-left active:bg-moss/50">
              <span className="font-medium">Unverträglichkeiten</span>
              <span className="flex items-center gap-2 text-muted">{restr.length ? <span className="rounded-full bg-moss text-forest-dark px-2.5 py-0.5 text-xs font-semibold tnum">{restr.length}</span> : 'keine'}
                {restr.length > 0 && <Icon name="chevronDown" size={18} className={restrOpen ? 'rotate-180 transition' : 'transition'} />}</span>
            </button>
            {restrOpen && restr.length > 0 && (
              <ul id="restr-list" className="px-4 pb-3 space-y-1.5">
                {restr.map(r => (
                  <li key={r.allergen} className="flex justify-between items-center gap-3 rounded-xl bg-moss/40 px-3 min-h-10"><span>{ALLERGEN_LABEL[r.allergen as keyof typeof ALLERGEN_LABEL] ?? r.allergen}</span>
                    <span className={`text-xs font-semibold rounded-full px-2.5 py-0.5 ${r.severity === 'allergy' ? 'bg-danger/10 text-danger' : 'bg-sand/60 text-forest-dark'}`}>{r.severity === 'allergy' ? 'Allergie' : 'Unverträglichkeit'}</span></li>
                ))}
                <li><button onClick={() => go('einstellungen/ernaehrung')} className="text-forest underline text-sm min-h-10">Bearbeiten</button></li>
              </ul>
            )}
          </div>
          {[
            ['Ernährungsart', state.prefs.styles.map(x => STYLE_LABEL[x] ?? x).join(', ')],
            ['Bevorzugtes Öl', state.foods.find(f => f.id === state.prefs.oils.main)?.name ?? 'kein Hauptöl'],
            ['Kalorienziel', `${fmt(target)} kcal (${state.profile.kcalMode === 'auto' ? 'geschätzt' : 'manuell'})`],
            ['Intervallfasten', fastingText(state.profile.fasting)],
          ].map(([k, v]) => (
            <button key={k} onClick={() => go(k === 'Intervallfasten' ? 'einstellungen/profil' : 'einstellungen/ernaehrung')} className="w-full flex justify-between gap-3 px-4 min-h-12 items-center text-left active:bg-moss/50"><span className="font-medium">{k}</span><span className="text-muted text-right">{v}</span></button>
          ))}
        </Card>
      </section>
    </div>
  )
}
