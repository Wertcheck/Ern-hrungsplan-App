import { useEffect, useMemo, useState } from 'react'
import { useStore } from '../store'
import { Btn, Card, Chip, Field, InfoTip, NumInput, Notice, inputCls, cx, fmt } from '../ui/kit'
import { macroCommands, macroEnergy, profileCommands, type EngineCommand, type MacroDraft } from '../ai/profileCommands'
import { lastUndoable } from '../domain/changelog'
import { ActionPreviewSheet } from './ActionPreview'
import { ACTIVITY_LABEL, estimateKcal } from '../domain/nutrition'
import { DEFAULT_FASTING, FASTING_CAUTION, FASTING_PRESETS, WINDOW_MAX, WINDOW_MIN, fastingEnd, withFasting } from '../domain/fasting'
import { mealSetup } from '../domain/planner'
import { profileSchema } from '../domain/schemas'
import { analyzePrefs } from '../domain/rules'
import { allDiets, getDiet } from '../domain/diets'
import { customRuleSchema } from '../domain/schemas'
import { ALLERGENS, ALLERGEN_LABEL, CATEGORIES, CATEGORY_LABEL, GROUP_LABEL, MAIN_SLOTS, MAX_SNACKS, SLOT_LABEL, STYLE_LABEL, type MainSlot, type Activity, type Allergen, type CustomRule, type FoodGroup, type Goal, type Profile, type RuleKind, type Style, type Severity } from '../domain/types'

export const GOAL_LABEL: Record<Goal, string> = { halten: 'Gewicht halten', reduzieren: 'Gewicht reduzieren', aufbauen: 'Gewicht aufbauen', ausgewogen: 'Allgemein ausgewogen ernähren' }

export function profileErrors(p: Profile): Record<string, string> {
  const r = profileSchema.safeParse(p)
  const out: Record<string, string> = {}
  if (!r.success) for (const i of r.error.issues) out[String(i.path[0])] = i.message.includes('expected') || i.message.includes('Invalid') ? 'Ungültiger Wert' : i.message
  return out
}

/** Hauptmahlzeiten einzeln an-/abwählen und Snacks zählen. */
function MealsField({ p, set, error }: { p: Profile; set: (patch: Partial<Profile>) => void; error?: string }) {
  const { mains, snacks, count } = mealSetup(p)
  const save = (m: MainSlot[], n: number) => set({ mealCount: m.length + n, skipMeals: MAIN_SLOTS.filter(x => !m.includes(x)) })
  const step = 'h-11 w-11 rounded-full bg-moss text-xl disabled:opacity-40'
  return (
    <fieldset className="col-span-full" data-testid="meals-field">
      <legend className="text-sm font-medium mb-1.5">Mahlzeiten pro Tag: {count}</legend>
      <div className="flex flex-wrap gap-2">
        {MAIN_SLOTS.map(s => <Chip key={s} active={mains.includes(s)} onClick={() => { const m = MAIN_SLOTS.filter(x => (x === s ? !mains.includes(x) : mains.includes(x))); if (m.length) save(m, snacks) }}>{SLOT_LABEL[s]}</Chip>)}
      </div>
      <div className="flex items-center gap-3 mt-3">
        <span className="text-sm">Snacks</span>
        <button type="button" aria-label="Weniger Snacks" className={step} disabled={snacks <= 0} onClick={() => save(mains, snacks - 1)}>−</button>
        <span className="font-semibold w-6 text-center tnum" aria-live="polite" data-testid="snack-count">{snacks}</span>
        <button type="button" aria-label="Mehr Snacks" className={step} disabled={snacks >= MAX_SNACKS} onClick={() => save(mains, snacks + 1)}>+</button>
      </div>
      <p className="text-xs text-muted mt-1.5">{count < 3 ? 'Mit so wenigen Mahlzeiten ist ein hohes Kalorienziel oft nicht erreichbar.' : 'Tippe eine Hauptmahlzeit an, um sie wegzulassen. Mindestens eine bleibt.'}</p>
      {error && <p className="text-xs text-danger mt-1">{error}</p>}
    </fieldset>
  )
}

/** Intervallfasten: Form (oder eigene Stundenzahl) und Beginn des Essensfensters. */
function FastingField({ p, set, error }: { p: Profile; set: (patch: Partial<Profile>) => void; error?: string }) {
  const f = p.fasting, [own, setOwn] = useState(false)
  const save = (x: Profile['fasting']) => { const n = withFasting(p, x); set({ fasting: n.fasting, skipMeals: n.skipMeals, mealCount: n.mealCount }) }
  const hours = (h: number) => save({ ...(f ?? DEFAULT_FASTING), hours: h })
  const custom = !!f && (own || !(FASTING_PRESETS as readonly number[]).includes(f.hours))
  const step = 'h-11 w-11 rounded-full bg-moss text-xl disabled:opacity-40'
  return (
    <fieldset className="col-span-full" data-testid="fasting-field">
      <legend className="text-sm font-medium mb-1.5">Intervallfasten</legend>
      <div className="flex flex-wrap gap-2">
        <Chip active={!f} onClick={() => { setOwn(false); save(undefined) }}>Aus</Chip>
        {FASTING_PRESETS.map(h => <Chip key={h} active={!custom && f?.hours === h} onClick={() => { setOwn(false); hours(h) }}>{24 - h}:{h}</Chip>)}
        <Chip active={custom} onClick={() => { setOwn(true); if (!f) save(DEFAULT_FASTING) }}>Eigene</Chip>
      </div>
      {f && custom && (
        <div className="flex items-center gap-3 mt-3">
          <span className="text-sm">Essensfenster</span>
          <button type="button" aria-label="Fenster kürzer" className={step} disabled={f.hours <= WINDOW_MIN} onClick={() => hours(f.hours - 1)}>−</button>
          <span className="font-semibold w-14 text-center tnum" aria-live="polite">{f.hours} Std.</span>
          <button type="button" aria-label="Fenster länger" className={step} disabled={f.hours >= WINDOW_MAX} onClick={() => hours(f.hours + 1)}>+</button>
        </div>
      )}
      {f && (
        <>
          <label className="flex flex-wrap items-center gap-3 mt-3 text-sm">Essen ab
            <input type="time" aria-label="Beginn des Essensfensters" value={f.start} onChange={e => { if (e.target.value) save({ ...f, start: e.target.value.slice(0, 5) }) }} className="rounded-2xl border border-sand bg-field px-3.5 py-2.5 min-h-11 text-base" />
            <span className="text-muted">bis {fastingEnd(f)} Uhr</span></label>
          <p className="text-xs text-muted mt-2">Die Hauptmahlzeiten oben passen sich dem Fenster an. Du kannst sie danach selbst ändern.</p>
          <p className="text-xs text-muted mt-1.5">{FASTING_CAUTION}</p>
        </>
      )}
      {error && <p className="text-xs text-danger mt-1">{error}</p>}
    </fieldset>
  )
}

/** Eingabefelder des Profils (rein darstellend). Wer sie speichert, entscheidet der Aufrufer: direkt (Ersteinrichtung) oder über die Action Engine. */
function ProfileFields({ p, set }: { p: Profile; set: (patch: Partial<Profile>) => void }) {
  const err = profileErrors(p)
  const est = useMemo(() => estimateKcal(p), [p])
  const valid = !err.age && !err.heightCm && !err.weightKg
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Field label="Alter (Jahre)" error={err.age}><NumInput value={p.age} onChange={v => set({ age: v ?? NaN })} min={14} max={100} /></Field>
        <Field label="Größe (cm)" error={err.heightCm}><NumInput value={p.heightCm} onChange={v => set({ heightCm: v ?? NaN })} min={120} max={230} /></Field>
        <Field label="Gewicht (kg)" error={err.weightKg}><NumInput value={p.weightKg} onChange={v => set({ weightKg: v ?? NaN })} step={0.1} min={30} max={300} /></Field>
        <Field label="Zielgewicht (optional)" error={err.targetWeightKg}><NumInput value={p.targetWeightKg} onChange={v => set({ targetWeightKg: v })} step={0.1} /></Field>
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Geschlecht" hint="Nur für den Grundumsatz.">
          <select className={inputCls} value={p.sex} onChange={e => set({ sex: e.target.value as Profile['sex'] })}>
            <option value="f">weiblich</option><option value="m">männlich</option><option value="d">divers / keine Angabe</option>
          </select>
        </Field>
        <Field label="Aktivitätsniveau">
          <select className={inputCls} value={p.activity} onChange={e => set({ activity: e.target.value as Activity })}>
            {Object.entries(ACTIVITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="Ernährungsziel">
          <select className={inputCls} value={p.goal} onChange={e => set({ goal: e.target.value as Goal })}>
            {Object.entries(GOAL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <MealsField p={p} set={set} error={err.mealCount ?? err.skipMeals} />
        <FastingField p={p} set={set} error={err.fasting} />
        <label className="col-span-full flex items-start gap-3 min-h-11 py-1 text-sm text-ink">
          <input type="checkbox" className="mt-0.5 h-5 w-5 accent-forest shrink-0" checked={p.extraMeals !== false} onChange={e => set({ extraMeals: e.target.checked })} />
          <span>Zwischenmahlzeiten bei hohem Kalorienziel ergänzen<span className="block text-xs text-muted">Nur wenn das Ziel sonst sehr große Portionen bräuchte.</span></span>
        </label>
        <Field label="Personen"><NumInput value={p.persons} onChange={v => set({ persons: v ?? 1 })} min={1} max={10} /></Field>
      </div>

      <Card className="!bg-moss/40">
        <div className="flex flex-wrap gap-2 mb-3">
          <Chip active={p.kcalMode === 'auto'} onClick={() => set({ kcalMode: 'auto' })}>Automatisch schätzen</Chip>
          <Chip active={p.kcalMode === 'manual'} onClick={() => set({ kcalMode: 'manual' })}>Manuell festlegen</Chip>
        </div>
        {p.kcalMode === 'manual' ? (
          <>
          <Field label="Tägliches Kalorienziel (kcal)" error={err.kcalManual} hint="Zulässig: 1.200 – 4.500 kcal">
            <NumInput value={p.kcalManual} onChange={v => set({ kcalManual: v ?? NaN })} step={50} min={1200} max={4500} />
          </Field>
          {valid && Number.isFinite(p.kcalManual) && <p className="text-sm text-muted mt-2" data-testid="kcal-manual-info">Manuell festgelegt – wird <b>nicht</b> aus Körperdaten berechnet. Zum Vergleich: geschätzter Bedarf für dein Profil {fmt(est.target)} kcal ({p.kcalManual >= est.target ? '+' : '−'}{fmt(Math.abs(Math.round(p.kcalManual - est.target)))} kcal Unterschied).</p>}
          </>
        ) : (
          <div>
            <p className="font-serif text-3xl text-forest-dark">{fmt(valid ? est.target : 0)} <span className="text-base font-sans text-muted">kcal / Tag</span></p>
            <p className="text-sm font-medium mt-2">Zugrunde liegende Annahmen</p>
            <ul className="text-sm text-muted list-disc pl-5 space-y-0.5 mt-1">{valid && est.notes.map(n => <li key={n}>{n}</li>)}</ul>
          </div>
        )}
        {p.kcalMode === 'manual' && p.kcalManual < 1500 && <div className="mt-3"><Notice level="warn">Ein sehr niedriges Kalorienziel sollte nicht ohne ärztliche Begleitung verfolgt werden.</Notice></div>}
      </Card>
    </div>
  )
}

/**
 * Profil: In der Ersteinrichtung (`direct`) gibt es noch keinen Plan und keinen Verlauf – dort wird direkt gespeichert.
 * Sonst (Einstellungen) arbeitet das Formular mit einem Entwurf: „Änderungen prüfen“ → Engine-Vorschau → „Übernehmen“ (Plan ab heute neu,
 * Änderungsprotokoll, Undo). Das Formular schreibt den Zustand nie am Action-Engine-Weg vorbei.
 */
export function ProfileForm({ direct = false, onValidity }: { direct?: boolean; onValidity?: (valid: boolean) => void }) {
  return direct ? <DirectProfileForm onValidity={onValidity} /> : <EngineProfileForm />
}

/**
 * Ersteinrichtung: das Formular arbeitet mit einem lokalen Entwurf; sobald dieser gültig ist, wird er sofort (ohne Vorschau, da noch kein Plan existiert)
 * über `update_user_profile`/… der Action Engine übernommen. Ungültige Zwischenstände (z. B. halb getipptes Alter) werden nicht übernommen.
 * Ein geleertes Zielgewicht lässt sich über die Engine nicht löschen (siehe profileCommands) und bleibt dann unverändert.
 */
function DirectProfileForm({ onValidity }: { onValidity?: (valid: boolean) => void }) {
  const { state, act } = useStore()
  const [draft, setDraft] = useState<Profile>(state.profile)
  const [fail, setFail] = useState<string | null>(null)
  const ok = Object.keys(profileErrors(draft)).length === 0
  useEffect(() => { onValidity?.(ok) }, [ok]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = (patch: Partial<Profile>) => {
    const next = { ...draft, ...patch }
    setDraft(next)
    if (Object.keys(profileErrors(next)).length) return
    const cmds = profileCommands(state.profile, next)
    if (!cmds.length) { setFail(null); return }
    const r = act(cmds, 'user', { silent: !state.onboarded })
    setFail(r.ok ? null : r.reason)
  }
  return <><ProfileFields p={draft} set={set} />{fail && <div className="mt-3"><Notice level="error">{fail}</Notice></div>}</>
}

function EngineProfileForm() {
  const { state, undoLast, saveError } = useStore()
  const saved = state.profile, savedKey = JSON.stringify(saved)
  const [draft, setDraft] = useState<Profile>(saved)
  const [preview, setPreview] = useState<EngineCommand[] | null>(null)
  const [applied, setApplied] = useState<string | null>(null)
  useEffect(() => { setDraft(saved) }, [savedKey]) // eslint-disable-line react-hooks/exhaustive-deps -- Entwurf folgt externen Änderungen (Chat, Undo)
  const cmds = useMemo(() => profileCommands(saved, draft), [saved, draft])
  const hasErr = Object.keys(profileErrors(draft)).length > 0
  const last = lastUndoable(state)
  return (
    <div className="space-y-4">
      <ProfileFields p={draft} set={patch => { setApplied(null); setDraft(d => ({ ...d, ...patch })) }} />
      {cmds.length > 0 && (
        <Notice level="info">
          <div className="flex flex-wrap items-center gap-2">
            <span>Ungespeicherte Änderungen am Profil ({cmds.length}).</span>
            <Btn className="!px-4 !py-1.5 !min-h-9 text-sm" disabled={hasErr} onClick={() => setPreview(cmds)}>Änderungen prüfen</Btn>
            <Btn variant="ghost" className="!px-4 !py-1.5 !min-h-9 text-sm" onClick={() => setDraft(saved)}>Verwerfen</Btn>
          </div>
        </Notice>
      )}
      {applied && last && last.label === applied && (
        <Notice level="info">
          <div className="flex flex-wrap items-center gap-2">
            <span>{saveError ? '⚠ Geändert, aber nicht dauerhaft gespeichert' : 'Übernommen'}: {applied}.</span>
            <Btn variant="ghost" className="!px-4 !py-1.5 !min-h-9 text-sm" onClick={() => { undoLast(); setApplied(null) }}>Rückgängig</Btn>
          </div>
        </Notice>
      )}
      <MacroGoalsCard />
      {preview && <ActionPreviewSheet title="Profiländerung prüfen" commands={preview} onClose={() => setPreview(null)} onApplied={setApplied} />}
    </div>
  )
}

/** Eigene Makroziele (Gramm pro Tag). Alle Änderungen laufen über `update_macros` der Action Engine (Plan ab heute neu, Undo). */
function MacroGoalsCard() {
  const { state, undoLast, target, saveError } = useStore()
  const goals = state.profile.macroGoals, key = JSON.stringify(goals ?? null)
  const fromGoals = (): MacroDraft => ({ proteinG: goals?.proteinG, carbsG: goals?.carbsG, fatG: goals?.fatG })
  const [d, setD] = useState<MacroDraft>(fromGoals)
  const [preview, setPreview] = useState<EngineCommand[] | null>(null)
  const [applied, setApplied] = useState<string | null>(null)
  useEffect(() => { setD(fromGoals()) }, [key]) // eslint-disable-line react-hooks/exhaustive-deps -- folgt externen Änderungen (Chat, Undo)
  const cmds = useMemo(() => macroCommands(goals, d), [goals, d])
  const sum = macroEnergy(d), any = d.proteinG !== undefined || d.carbsG !== undefined || d.fatG !== undefined
  const bad = [d.proteinG, d.carbsG, d.fatG].some(v => v !== undefined && (!Number.isFinite(v) || v < 0))
  const last = lastUndoable(state)
  const set = (patch: Partial<MacroDraft>) => { setApplied(null); setD(x => ({ ...x, ...patch })) }
  return (
    <Card className="!bg-moss/40">
      <h3 className="text-lg font-semibold mb-1">Makroziele (optional)</h3>
      <p className="text-sm text-muted mb-3">Gramm pro Tag; leere Felder folgen deiner Ernährungsweise. Änderungen gelten ab heute.</p>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Eiweiß (g)"><NumInput value={d.proteinG} onChange={v => set({ proteinG: v })} min={0} max={600} /></Field>
        <Field label="Kohlenh. (g)"><NumInput value={d.carbsG} onChange={v => set({ carbsG: v })} min={0} max={1000} /></Field>
        <Field label="Fett (g)"><NumInput value={d.fatG} onChange={v => set({ fatG: v })} min={0} max={500} /></Field>
      </div>
      {any && !bad && (
        <p className="text-sm mt-3" data-testid="macro-energy">Energie aus diesen Zielen: <b>{fmt(sum)} kcal</b>{target > 0 && <> ({fmt((sum / target) * 100)} % deines Kalorienziels von {fmt(target)} kcal)</>}. Verbindlich prüft und rechnet die Ernährungs-Engine.</p>
      )}
      {bad && <div className="mt-3"><Notice level="error">Bitte nur Zahlen ab 0 eingeben.</Notice></div>}
      <div className="flex flex-wrap gap-2 mt-3">
        <Btn disabled={cmds.length === 0 || bad} onClick={() => setPreview(cmds)}>Makroziele prüfen</Btn>
        {goals && <Btn variant="ghost" onClick={() => setPreview([{ type: 'update_macros', reset: true }])}>Zurücksetzen (folgt Ernährungsweise)</Btn>}
        {cmds.length > 0 && <Btn variant="ghost" onClick={() => setD(fromGoals())}>Verwerfen</Btn>}
      </div>
      {applied && last && last.label === applied && (
        <div className="mt-3"><Notice level="info"><div className="flex flex-wrap items-center gap-2"><span>{saveError ? '⚠ Geändert, aber nicht dauerhaft gespeichert' : 'Übernommen'}: {applied}.</span>
          <Btn variant="ghost" className="!px-4 !py-1.5 !min-h-9 text-sm" onClick={() => { undoLast(); setApplied(null) }}>Rückgängig</Btn></div></Notice></div>
      )}
      {preview && <ActionPreviewSheet title="Makroziele prüfen" commands={preview} onClose={() => setPreview(null)} onApplied={setApplied} />}
    </Card>
  )
}

export function StyleForm() {
  const { state, act } = useStore()
  const { styles } = state.prefs
  const [fail, setFail] = useState<string | null>(null)
  const toggle = (s: Style) => {
    let next = styles.includes(s) ? styles.filter(x => x !== s) : [...styles, s]
    if (s === 'mischkost' && next.includes(s)) next = ['mischkost']
    else if (s !== 'mischkost') next = next.filter(x => x !== 'mischkost')
    if (!next.length) next = ['mischkost']
    const r = act([{ type: 'set_diets', styles: next, mode: 'set' }], 'user')
    setFail(r.ok ? null : r.reason)
  }
  const a = analyzePrefs(state.prefs)
  // Neutrale, alphabetische Reihenfolge – keine Weise wird hervorgehoben oder empfohlen
  const list = allDiets().filter(d => (Object.keys(STYLE_LABEL) as string[]).includes(d.id)).sort((x, y) => x.label.localeCompare(y.label, 'de'))
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">{list.map(d => <Chip key={d.id} active={styles.includes(d.id as Style)} onClick={() => toggle(d.id as Style)} title={d.summary}>{d.label}</Chip>)}</div>
      <InfoTip label="Hinweis zu Ernährungsweisen">Kompatible Weisen lassen sich kombinieren. Alle sind gleichrangig; die App bewertet keine Weise als medizinisch überlegen. Bei einem Wechsel wird der Plan auf Regelverstöße geprüft.</InfoTip>
      {fail && <Notice level="error">{fail}</Notice>}
      {a.conflicts.map(c => <Notice key={c} level="error">Widerspruch: {c} Ein Plan kann so nicht erstellt werden.</Notice>)}
      {a.tensions.map(c => <Notice key={c} level="warn">{c}</Notice>)}
      {a.infos.map(c => <Notice key={c} level="info">{c}</Notice>)}
      {a.other.map(c => <Notice key={c} level="warn">{c}</Notice>)}
      <div className="space-y-2">
        {styles.map(id => { const d = getDiet(id); if (!d) return null; return (
          <details key={id} className="rounded-2xl border border-sand/70 bg-white/[.06] px-3 py-2">
            <summary className="cursor-pointer text-sm font-medium">Regeln: {d.label} – {d.summary}</summary>
            <ul className="list-disc pl-5 text-sm text-muted mt-2 space-y-0.5">{d.definition.map(x => <li key={x}>{x}</li>)}</ul>
            {(d.gapNotes ?? []).length > 0 && <div className="mt-2"><p className="text-sm font-medium">Allgemeine Hinweise (keine Diagnose)</p><ul className="list-disc pl-5 text-sm text-muted space-y-0.5">{d.gapNotes!.map(x => <li key={x}>{x}</li>)}</ul></div>}
          </details>
        ) })}
      </div>
    </div>
  )
}

const RULE_LABEL: Record<RuleKind, string> = {
  exclude_group: 'Lebensmittelgruppe ausschließen', exclude_category: 'Kategorie ausschließen', exclude_term: 'Begriff im Namen ausschließen',
  max_carb_pct: 'Rezepte: max. Kohlenhydrat-Energieanteil (%)', min_protein_pct: 'Rezepte: min. Eiweiß-Energieanteil (%)', max_fat_pct: 'Rezepte: max. Fett-Energieanteil (%)',
}

/** Eigene Regeln: gelten zusätzlich zu den gewählten Ernährungsweisen als harte Bedingungen. */
export function RulesForm() {
  const { state, act } = useStore()
  const rules = state.prefs.customRules
  const [fail, setFail] = useState<string | null>(null)
  const run = (cmd: Record<string, unknown>) => { const r = act([cmd], 'user'); setFail(r.ok ? null : r.reason); return r.ok }
  const [kind, setKind] = useState<RuleKind>('exclude_group')
  const [val, setVal] = useState<string>('fisch')
  const [name, setName] = useState('')
  const numeric = kind.endsWith('_pct')
  const changeKind = (k: RuleKind) => { setKind(k); setVal(k === 'exclude_group' ? 'fisch' : k === 'exclude_category' ? 'fisch' : k === 'exclude_term' ? '' : '25') }
  const parsed = customRuleSchema.safeParse({ id: 'x', name: name.trim() || RULE_LABEL[kind], kind, value: numeric ? Number(val) : val, enabled: true })
  const valid = parsed.success && (numeric ? Number(val) > 0 && Number(val) <= 100 : val.trim().length > 0)
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">Zusätzliche feste Bedingungen. Allergien haben stets Vorrang.</p>
      {fail && <Notice level="error">{fail}</Notice>}
      <ul className="space-y-1.5">
        {rules.map(r => (
          <li key={r.id} className="flex items-center gap-2 rounded-2xl bg-white/[.06] border border-sand/70 px-3 py-2 text-sm">
            <input type="checkbox" className="h-5 w-5 accent-[#35e07a]" checked={r.enabled} aria-label={`${r.name} aktiv`} onChange={() => run({ type: 'set_custom_rule', op: 'toggle', id: r.id })} />
            <span className={cx('flex-1', !r.enabled && 'text-muted line-through')}><b>{r.name}</b> · {RULE_LABEL[r.kind]}: {String(r.value)}</span>
            <button className="text-muted hover:text-danger px-2" aria-label={`${r.name} löschen`} onClick={() => run({ type: 'set_custom_rule', op: 'remove', id: r.id })}>×</button>
          </li>
        ))}
      </ul>
      <div className="grid md:grid-cols-[2fr_1.2fr_1fr_auto] gap-2 items-end">
        <Field label="Regeltyp"><select className={inputCls} value={kind} onChange={e => changeKind(e.target.value as RuleKind)}>{(Object.keys(RULE_LABEL) as RuleKind[]).map(k => <option key={k} value={k}>{RULE_LABEL[k]}</option>)}</select></Field>
        <Field label="Wert">
          {kind === 'exclude_group' ? <select className={inputCls} value={val} onChange={e => setVal(e.target.value)}>{(Object.keys(GROUP_LABEL) as FoodGroup[]).map(g => <option key={g} value={g}>{GROUP_LABEL[g]}</option>)}</select>
            : kind === 'exclude_category' ? <select className={inputCls} value={val} onChange={e => setVal(e.target.value)}>{CATEGORIES.map(c => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}</select>
            : <input className={inputCls} value={val} maxLength={60} inputMode={numeric ? 'numeric' : 'text'} onChange={e => setVal(e.target.value)} placeholder={numeric ? '1–100' : 'z. B. Koriander'} />}
        </Field>
        <Field label="Name (optional)"><input className={inputCls} value={name} maxLength={60} onChange={e => setName(e.target.value)} /></Field>
        <button disabled={!valid} className="rounded-full bg-forest text-[#04210f] px-5 min-h-11 disabled:opacity-40" onClick={() => { const rule: CustomRule = { id: `rule-${Date.now().toString(36)}`, name: name.trim() || RULE_LABEL[kind], kind, value: numeric ? Number(val) : val.trim(), enabled: true }; if (run({ type: 'set_custom_rule', op: 'add', rule })) setName('') }}>Hinzufügen</button>
      </div>
    </div>
  )
}

export function RestrictionForm() {
  const { state, act } = useStore()
  const rs = state.prefs.restrictions
  const [custom, setCustom] = useState('')
  const [fail, setFail] = useState<string | null>(null)
  const run = (cmd: Record<string, unknown>) => { const r = act([cmd], 'user'); setFail(r.ok ? null : r.reason); return r.ok }
  const get = (a: Allergen) => rs.find(r => r.allergen === a)?.severity
  const setSev = (a: Allergen, sev: Severity | null) => { run({ type: 'set_restriction', allergen: a, severity: sev }) }
  const addCustom = () => {
    const t = custom.trim()
    if (!t || t.length > 40 || state.prefs.customExclusions.includes(t)) return
    if (run({ type: 'custom_exclusion', op: 'add', term: t })) setCustom('')
  }
  return (
    <div className="space-y-4">
      {fail && <Notice level="error">{fail}</Notice>}
      <div className="space-y-2">
        {ALLERGENS.map(a => {
          const sev = get(a)
          return (
            <div key={a} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 rounded-2xl bg-white/[.06] border border-sand/70 px-3 py-2">
              <span className="font-medium">{ALLERGEN_LABEL[a]}</span>
              <div className="flex flex-wrap gap-1.5">
                <Chip active={!sev} onClick={() => setSev(a, null)}>Kein</Chip>
                <Chip active={sev === 'intolerance'} onClick={() => setSev(a, 'intolerance')} tone="warn">Unverträglich</Chip>
                <Chip active={sev === 'allergy'} onClick={() => setSev(a, 'allergy')} tone="danger">Allergie</Chip>
              </div>
            </div>
          )
        })}
      </div>
      <Notice level="info"><b>Allergie</b> = strikter Ausschluss, auch bei unbekannter Zusammensetzung (z. B. eigene Lebensmittel ohne Allergenangabe). <b>Unverträglichkeit</b> = Lebensmittel mit diesem Inhaltsstoff werden ebenfalls nicht verwendet. Allergenangaben sind Richtwerte; Spuren und Kreuzkontaminationen werden nicht erfasst. Bei medizinisch relevanten Allergien immer Etiketten prüfen.</Notice>
      {rs.some(r => r.severity === 'intolerance') && (
        <div>
          <p className="font-medium text-sm mb-1">Ausnahmen: vertrage ich trotzdem</p>
          <div className="flex flex-wrap gap-2">
            {[...new Set((state.prefs.tolerated ?? []).map(t => t.foodId))].map(id => { const name = state.foods.find(f => f.id === id)?.name ?? id; return <Chip key={id} active onClick={() => { run({ type: 'set_tolerated', food_id: id, value: false }) }}>{name} ×</Chip> })}
          </div>
          <p className="text-xs text-muted mt-1">Hinzufügen unter „Meine Lebensmittel“: beim Lebensmittel auf „Vertrage ich“ tippen. Bei Allergien gibt es keine Ausnahmen.</p>
        </div>
      )}
      <label className="flex items-start gap-2 text-sm rounded-2xl bg-white/[.06] border border-sand/70 px-3 py-2">
        <input type="checkbox" className="h-5 w-5 mt-0.5 accent-[#35e07a]" checked={state.prefs.strictTraces} onChange={e => { run({ type: 'set_strict_traces', value: e.target.checked }) }} />
        <span><b>Strenge Spurenregel bei Allergien</b> – auch Lebensmittel mit möglichen Spuren (Kreuzkontamination, z. B. Nuss-Spuren in Haferflocken) werden bei Allergien nicht verwendet. Empfohlen für echte Allergien; für Unverträglichkeiten ohne Wirkung.</span>
      </label>
      <div>
        <p className="font-medium text-sm mb-1">Sonstige individuelle Ausschlüsse</p>
        <div className="flex gap-2">
          <input className={inputCls} value={custom} maxLength={40} placeholder="z. B. Kürbis, Koriander" onChange={e => setCustom(e.target.value)} onKeyDown={e => e.key === 'Enter' && addCustom()} aria-label="Ausschluss hinzufügen" />
          <button onClick={addCustom} className="rounded-full bg-forest text-[#04210f] px-5 min-h-11">Hinzufügen</button>
        </div>
        <div className="flex flex-wrap gap-2 mt-2">
          {state.prefs.customExclusions.map(t => <Chip key={t} active tone="danger" onClick={() => { run({ type: 'custom_exclusion', op: 'remove', term: t }) }}>{t} ×</Chip>)}
        </div>
      </div>
    </div>
  )
}

export function OilForm() {
  const { state, act } = useStore()
  const [fail, setFail] = useState<string | null>(null)
  const o = state.prefs.oils
  const oils = state.foods.filter(f => f.category === 'oele' && f.oil)
  const patch = (p: Partial<typeof o>) => { const r = act([{ type: 'update_oil_preferences', ...p }], 'user'); setFail(r.ok ? null : r.reason) }
  const status = (id: string) => (o.excluded.includes(id) ? 'ex' : o.preferred.includes(id) ? 'pref' : '')
  const setStatus = (id: string, st: '' | 'pref' | 'ex') => patch({
    preferred: st === 'pref' ? [...o.preferred.filter(x => x !== id), id] : o.preferred.filter(x => x !== id),
    excluded: st === 'ex' ? [...o.excluded.filter(x => x !== id), id] : o.excluded.filter(x => x !== id),
    main: st === 'ex' && o.main === id ? null : o.main, warm: st === 'ex' && o.warm === id ? null : o.warm, cold: st === 'ex' && o.cold === id ? null : o.cold,
  })
  const usable = oils.filter(f => !o.excluded.includes(f.id))
  const sel = (key: 'main' | 'warm' | 'cold', label: string, filter: (f: typeof oils[number]) => boolean, hint: string) => (
    <Field label={label} hint={hint}>
      <select className={inputCls} value={o[key] ?? ''} onChange={e => patch({ [key]: e.target.value || null } as never)}>
        <option value="">{key === 'main' ? 'Kein Hauptöl' : 'Automatisch'}</option>
        {usable.filter(filter).map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
      </select>
    </Field>
  )
  return (
    <div className="space-y-4">
      {fail && <Notice level="error">{fail}</Notice>}
      <div className="grid sm:grid-cols-2 gap-2">
        {oils.map(f => (
          <div key={f.id} className={cx('rounded-2xl border px-3 py-2 bg-white/[.06]', status(f.id) === 'ex' ? 'border-danger/40' : 'border-sand/70')}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">{f.name}</span>
              <div className="flex gap-1">
                <Chip active={status(f.id) === 'pref'} onClick={() => setStatus(f.id, status(f.id) === 'pref' ? '' : 'pref')}>Bevorzugt</Chip>
                <Chip active={status(f.id) === 'ex'} tone="danger" onClick={() => setStatus(f.id, status(f.id) === 'ex' ? '' : 'ex')}>Nein</Chip>
              </div>
            </div>
            <p className="text-xs text-muted mt-1">{f.oil!.coldOk && 'kalt ✓'} {f.oil!.warmOk ? '· warm ✓' : '· nicht erhitzen'} · {f.oil!.note} ({fmt(f.kcal)} kcal/100 g)</p>
          </div>
        ))}
      </div>
      <div className="grid sm:grid-cols-3 gap-3">
        {sel('main', 'Hauptöl', () => true, 'Wird bevorzugt verwendet, wenn geeignet.')}
        {sel('warm', 'Für warme Zubereitung', f => f.oil!.warmOk, 'Braten, Backen, Dünsten')}
        {sel('cold', 'Für kalte Zubereitung', f => f.oil!.coldOk, 'Salate, Dips, Dressings')}
      </div>
      <p className="text-xs text-muted">Öle zählen voll mit (1 EL ≈ 10 g ≈ 88 kcal).</p>
    </div>
  )
}
