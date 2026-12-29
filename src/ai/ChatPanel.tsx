import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useStore } from '../store'
import { Btn, Notice, Sheet, cx } from '../ui/kit'
import { Icon, type IconName } from '../ui/Icon'
import { useAi } from './AiProvider'
import { localLlmState, type LocalLlmState } from './localModel/provider'
import { validateProposal } from './actions'
import type { ChatAction, ChatMessage } from '../domain/types'
import { useVoiceInput } from '../speech/useVoiceInput'
import { TranscriptSheet, VoiceButton, VoiceConsentSheet, VoiceStatusLine } from '../speech/VoiceUi'

const SUGGESTIONS: { icon: IconName; text: string }[] = [
  { icon: 'flame', text: 'Heute 4.000 kcal essen' },
  { icon: 'refresh', text: 'Tausche das Mittagessen heute' },
  { icon: 'fridge', text: 'Was kochen mit dem Kühlschrank?' },
  { icon: 'cart', text: 'Setze Milch auf die Einkaufsliste' },
  { icon: 'chart', text: 'Wie läuft mein Fortschritt?' },
  { icon: 'leaf', text: 'Was fehlt im Plan?' },
]
const TYPE_LABEL: Record<string, string> = { swap_meal: 'Mahlzeit austauschen', add_meal: 'Mahlzeit ergänzen', remove_meal: 'Mahlzeit entfernen', set_portion: 'Portion anpassen', create_recipe: 'Neues Rezept', exclude_food: 'Lebensmittel ausschließen', add_shopping_item: 'Zur Einkaufsliste', update_calorie_target: 'Kalorienziel ändern', update_macros: 'Makroziele ändern', set_diets: 'Ernährungsweise ändern', update_food_preferences: 'Lebensmittel-Präferenz', update_shopping_list: 'Einkaufsliste ändern', regenerate_plan: 'Plan neu berechnen', update_nutrition_goal: 'Ernährungsziel ändern', update_activity_level: 'Aktivitätsniveau ändern', update_weight: 'Gewicht eintragen', update_target_weight: 'Zielgewicht ändern', update_pantry: 'Kühlschrank ändern' }
const PROVIDER_LABEL: Record<string, string> = { openai: 'OpenAI', anthropic: 'Claude', mock: 'Test-Anbieter', local: 'Lokal' }

/** Minimale, sichere Darstellung: **fett** und Aufzählungen; alles andere bleibt Text (React escaped). */
function Rich({ text }: { text: string }) {
  const parts = (s: string): ReactNode[] => s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith('**') && p.endsWith('**') ? <b key={i}>{p.slice(2, -2)}</b> : <Fragment key={i}>{p}</Fragment>))
  return <div className="space-y-1.5 text-[15px] leading-relaxed">{text.split('\n').map((l, i) => (l.trim() === '' ? <div key={i} className="h-1" /> : <p key={i} className={l.startsWith('• ') ? 'pl-3 -indent-3' : ''}>{parts(l)}</p>))}</div>
}

function ActionCard({ msg, a }: { msg: ChatMessage; a: ChatAction }) {
  const { state, ctx, saveError } = useStore()
  const ai = useAi()
  const batch = a.proposal.type === 'batch'
  const v = useMemo(() => (a.status === 'pending' && !batch ? validateProposal(a.proposal, state, ctx) : null), [a, state, ctx, batch])
  const tone = a.status === 'applied' ? 'border-forest bg-moss/60' : a.status === 'rejected' ? 'border-danger/40 bg-danger/5' : 'border-sand bg-white/[.06]'
  return (
    <div className={cx('rounded-2xl border p-3 mt-2 text-sm', tone)}>
      <div className="font-semibold mb-1">{v?.ok ? v.preview.title : a.summary?.title ?? TYPE_LABEL[String(a.proposal.type)] ?? 'Vorschlag'}</div>
      {a.status !== 'pending' && a.summary && <ul className="space-y-0.5 text-[13px] text-muted">{a.summary.lines.slice(0, 2).map((l, i) => <li key={i}>{l}</li>)}</ul>}
      {batch && a.status === 'pending' && a.summary && <ul className="space-y-0.5 text-[13px]">{a.summary.lines.map((l, i) => <li key={i} className={l.startsWith('⚠') ? 'text-warn' : ''}>{l}</li>)}</ul>}
      {v?.ok && <><ul className="space-y-0.5 text-[13px]">{v.preview.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>{v.preview.warnings.map(w => <div key={w} className="text-warn text-xs mt-1">⚠ {w}</div>)}</>}
      {a.status === 'pending' && v && !v.ok && <div className="text-danger text-xs">Von der Engine abgelehnt: {v.reason}</div>}
      {a.status === 'rejected' && <div className="text-danger text-xs">Abgelehnt: {a.note ?? 'Engine-Prüfung nicht bestanden'}</div>}
      {a.status === 'applied' && !saveError && <div className="text-forest-dark text-xs">✓ Übernommen und im Plan gespeichert (geprüft durch die Ernährungs-Engine){batch ? ' · rückgängig machbar' : ''}</div>}
      {a.status === 'applied' && saveError && <div role="alert" className="text-danger text-xs">⚠ Die Änderung ist in der App sichtbar, konnte aber nicht dauerhaft gespeichert werden (Speicher voll oder blockiert). Bitte Daten exportieren; „Rückgängig“ ist möglich.</div>}
      {a.status === 'dismissed' && <div className="text-muted text-xs">Verworfen</div>}
      {a.status === 'pending' && (v?.ok || batch) && (
        <div className="flex gap-2 mt-2">
          <Btn className="!px-4 !py-1.5 !min-h-9 text-sm" onClick={() => ai.applyAction(msg.id, a.id)}>{batch ? 'Bestätigen' : 'Übernehmen'}</Btn>
          <Btn variant="ghost" className="!px-4 !py-1.5 !min-h-9 text-sm" onClick={() => ai.dismissAction(msg.id, a.id)}>Verwerfen</Btn>
        </div>
      )}
    </div>
  )
}

function Bubble({ m }: { m: ChatMessage }) {
  const mine = m.role === 'user'
  return (
    <div className={cx('flex', mine ? 'justify-end' : 'justify-start')}>
      <div className={cx('max-w-[92%] rounded-3xl px-4 py-3 shadow-(--shadow-card)', mine ? 'bg-forest text-[#04210f] rounded-br-lg' : 'bg-paper border border-line rounded-bl-lg')}>
        {mine ? <p className="whitespace-pre-wrap text-[15px]">{m.content}</p> : m.content ? <Rich text={m.content} /> : null}
        {m.error && <div role="alert" className="mt-2 text-xs rounded-xl bg-danger/10 text-danger px-2.5 py-1.5">{m.error}</div>}
        {m.actions?.map(a => <ActionCard key={a.id} msg={m} a={a} />)}
        {!mine && m.provider && <div className="mt-2 text-[11px] text-muted">{PROVIDER_LABEL[m.provider] ?? m.provider}{m.model ? ` · ${m.model}` : ''}</div>}
      </div>
    </div>
  )
}

function Consent() {
  const { act } = useStore()
  const ai = useAi()
  return (
    <div className="rounded-2xl bg-moss/50 border border-olive/40 p-3.5 text-[13px] leading-snug space-y-1.5">
      <p className="font-semibold">Bevor die Cloud-KI antwortet</p>
      <p>Mit deiner Einwilligung gehen Fragen und ein <b>minimal nötiger Ernährungskontext</b> {ai.direct ? 'direkt an Claude (Anthropic)' : 'über dein Backend an OpenAI oder Claude'}.</p>
      <details className="text-[13px]"><summary className="cursor-pointer font-semibold text-forest">Was wird gesendet?</summary><div className="mt-1.5"><p>Fragen und der <b>minimal nötige Ernährungskontext</b> (Ernährungsweisen, Allergien/Ausschlüsse, Kalorienziel – und nur bei Bedarf Plan-Ausschnitt, Rezeptnamen usw.) werden {ai.direct ? 'direkt an Claude (Anthropic) gesendet.' : 'über deinen Server (Backend) an den gewählten Anbieter (OpenAI oder Claude) gesendet – bei aktivem Ersatzanbieter im Fehlerfall auch an diesen.'} Körperdaten, Einkaufsliste und Gewichtsverlauf nur, wenn du sie unter Einstellungen freigibst. <b>Zusätzlich</b> gehen die letzten bis zu 12 Chat-Nachrichten mit (auch frühere Antworten, die Plan- oder Gewichtsangaben enthalten können) sowie bei passenden Fragen Lebensmittelnamen und Nährstoffbilanz. Freitext (eigene Regeln, Ausschlüsse, deine Nachrichten) wird nicht gefiltert – schreibe keine Namen oder Kontaktdaten hinein. Löschen kannst du den Verlauf in den KI-Einstellungen.</p></div></details>
      <p className="text-muted">Sonst antwortet der lokale Berater ohne Datenübertragung.</p>
      <div className="flex gap-2 pt-1"><Btn onClick={() => act([{ type: 'set_consent', key: 'ai', value: true }], 'user')}>Einverstanden</Btn><Btn variant="ghost" onClick={() => ai.setOpen(true)}>Lokal bleiben</Btn></div>
    </div>
  )
}

export function ChatPanel() {
  const { state } = useStore()
  const ai = useAi()
  const [input, setInput] = useState('')
  const [showData, setShowData] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => () => { delete document.body.dataset.typing }, [])
  useEffect(() => { if (state.ai.chat.length || ai.draft) end.current?.scrollIntoView({ block: 'end' }) }, [state.ai.chat.length, ai.draft?.content])
  const submit = () => { const t = input.trim(); if (!t) return; setInput(''); void ai.send(t) }
  const voice = useVoiceInput()
  const [showStatus, setShowStatus] = useState(false)
  const cloud = ai.mode === 'cloud', kind = ai.aiMode.kind
  const [llm, setLlm] = useState<LocalLlmState | null>(null)
  const nMsgs = state.ai.chat.length
  useEffect(() => { let on = true; void localLlmState().then(r => { if (on) setLlm(r) }).catch(() => undefined); return () => { on = false } }, [nMsgs, showStatus, ai.busy])
  const provider = ai.status?.provider
  const preview = showData ? ai.previewContext(input || 'Plan Mahlzeit tausch Rezept') : null
  return (
    <section aria-label="Ernährungsberater" className="flex flex-col h-full bg-cream">
      <header className="flex items-center gap-2 px-3 py-2.5 border-b border-line bg-paper/90">
        <button className="lg:hidden h-10 w-10 rounded-full bg-moss text-forest-dark grid place-items-center" aria-label="Zurück zur App" onClick={() => ai.setOpen(false)}><Icon name="chevronLeft" size={22} /></button>
        <span className="hidden min-[440px]:grid h-10 w-10 rounded-2xl bg-forest text-[#04210f] place-items-center shrink-0" aria-hidden><Icon name="coach" size={22} /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[1.05rem] leading-tight truncate">Ernährungsberater</h2>
          <button onClick={() => setShowStatus(v => !v)} aria-expanded={showStatus} aria-controls="ai-status" data-testid="ai-mode"
            className={cx('flex items-center gap-1.5 text-[12px] leading-tight text-left max-w-full min-h-6 py-0.5 -ml-0.5 rounded-full', kind === 'error' ? 'text-danger font-medium' : 'text-muted')}>
            <span aria-hidden className={cx('h-2 w-2 rounded-full shrink-0', kind === 'cloud' ? 'bg-forest' : kind === 'error' ? 'bg-danger' : 'bg-olive')} />
            <span>{cloud ? `${ai.direct && ai.localFirst ? 'Lokal, Ersatz: ' : 'Cloud · '}${PROVIDER_LABEL[provider ?? ''] ?? provider}` : ai.aiMode.label}</span>
            <Icon name="chevronDown" size={14} className={showStatus ? 'rotate-180 transition shrink-0' : 'transition shrink-0'} />
          </button>
          {(!cloud || (ai.direct && ai.localFirst)) && llm && <p data-testid="local-llm" data-kind={llm.kind} className={cx('text-[12px] leading-tight pl-3.5', llm.kind === 'active' ? 'text-forest font-medium' : 'text-muted')}>{llm.label}</p>}
        </div>
        {ai.undoLabel && <button className="h-10 w-10 grid place-items-center rounded-full text-forest hover:bg-moss/60" data-testid="undo-btn" aria-label="Rückgängig" title={ai.undoLabel} onClick={() => ai.undoChange()}><Icon name="undo" size={20} /></button>}
        <button className="h-10 w-10 grid place-items-center rounded-full text-forest hover:bg-moss/60" aria-label="Daten" title="Welche Daten gesendet werden" onClick={() => setShowData(true)}><Icon name="info" size={20} /></button>
        <button className="h-10 w-10 grid place-items-center rounded-full text-forest hover:bg-moss/60" aria-label="Neu" title="Neue Unterhaltung" onClick={() => { if (!state.ai.chat.length || confirm('Unterhaltung löschen?')) ai.newConversation() }}><Icon name="plus" size={20} /></button>
        <button className="hidden lg:grid h-10 w-10 rounded-full bg-moss place-items-center" aria-label="Berater schließen" onClick={() => ai.setOpen(false)}><Icon name="close" size={20} /></button>
      </header>
      {showStatus && (
        <div id="ai-status" className="px-4 py-3 border-b border-line bg-paper text-sm space-y-1.5" data-testid="ai-status-detail">
          {cloud
            ? <p><b>Cloud-KI verfügbar:</b> {PROVIDER_LABEL[provider ?? ''] ?? provider} · {ai.status?.model}. Änderungen prüft immer die Engine (Vorschau, Änderungsprotokoll, Rückgängig).</p>
            : kind === 'error'
              ? <><p className="text-danger"><b>Cloud-KI nicht verfügbar:</b> {ai.modeReason}.</p>
                <p className="text-muted">Du hast die KI-Nutzung freigegeben, aber der Anbieter ist nicht erreichbar oder nicht fertig eingerichtet. Bis dahin antwortet der lokale Berater (ohne KI, ohne Datenübertragung) mit seiner Ernährungs-Engine.</p></>
              : <><p><b>{llm ? llm.label : 'Lokaler Berater'}.</b> {llm ? `${llm.reason} ` : ''}{ai.modeReason ? `${ai.modeReason}.` : 'Es werden keine Nutzerdaten übertragen.'} Nur die Statusabfrage beim Server (ohne Nutzerdaten) ist möglich.</p>
              <p className="text-muted">Einfache Fragen und Befehle beantwortet die App weiterhin lokal mit ihrer Ernährungs-Engine; Änderungen laufen wie immer über die Engine mit Änderungsprotokoll und Rückgängig.</p></>}
          <button className="text-forest underline min-h-10" onClick={() => { ai.setOpen(false); location.hash = '#/einstellungen/server' }}>KI &amp; Server einstellen</button>
        </div>
      )}
      {kind === 'error' && !showStatus && (
        <div role="status" data-testid="ai-error-banner" className="px-4 py-2 border-b border-danger/30 bg-danger/10 text-[13px] text-danger flex items-center gap-2">
          <Icon name="alert" size={16} className="shrink-0" /><span className="flex-1 min-w-0">Cloud-KI nicht verfügbar: {ai.modeReason}. Der lokale Berater antwortet.</span>
          <button className="underline min-h-9 shrink-0" onClick={() => { ai.setOpen(false); location.hash = '#/einstellungen/server' }}>Prüfen</button>
        </div>
      )}
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-3" aria-live="polite">
        {!state.ai.consent && <Consent />}
        {state.ai.chat.length === 0 && !ai.draft && (
          <div className="py-1 space-y-3">
            <div className="rounded-2xl bg-moss/50 border border-line px-3.5 py-3">
              <h3 className="text-base mb-0.5">Wobei kann ich helfen?</h3>
              <p className="text-[13px] text-muted leading-snug">Frag zu Plan, Nährwerten, Rezepten – Änderungen erst nach deiner Bestätigung, jederzeit rückgängig.</p>
            </div>
            <ul className="flex flex-wrap gap-2">{SUGGESTIONS.map(s => <li key={s.text}><button onClick={() => void ai.send(s.text)} className="flex items-center gap-1.5 rounded-full bg-field border border-line pl-2.5 pr-3.5 min-h-9 text-left text-[13px] leading-tight hover:border-forest active:bg-moss/50"><span className="text-forest shrink-0"><Icon name={s.icon} size={16} /></span>{s.text}</button></li>)}</ul>
          </div>
        )}
        {state.ai.chat.map(m => <Bubble key={m.id} m={m} />)}
        {ai.draft && (
          <div className="flex justify-start"><div className="max-w-[92%] rounded-3xl rounded-bl-lg px-4 py-3 bg-paper border border-sand/80">
            {ai.draft.content ? <Rich text={ai.draft.content} /> : <span className="text-muted text-sm" role="status">Berater denkt nach …</span>}
            <span className="inline-block w-1.5 h-4 bg-forest/60 ml-0.5 animate-pulse align-middle" aria-hidden />
            {ai.draft.provider && <div className="mt-2 text-[11px] text-muted">{PROVIDER_LABEL[ai.draft.provider] ?? ai.draft.provider} · {ai.draft.model}{ai.draft.fallbackUsed ? ' (Ersatzanbieter)' : ''}</div>}
          </div></div>
        )}
        <div ref={end} />
      </div>
      <div className="border-t border-sand/70 bg-paper/90 p-3 safe-b">
        {voice.available && <VoiceStatusLine v={voice} />}
        <div className="flex gap-2 items-end">
          {voice.available && <VoiceButton v={voice} disabled={ai.busy} />}
          <textarea aria-label="Nachricht an den Berater" rows={1} maxLength={4000} value={input} onChange={e => setInput(e.target.value)} placeholder="Nachricht an den Berater …"
            onFocus={() => { document.body.dataset.typing = '1' }} onBlur={() => { delete document.body.dataset.typing }}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit() } }}
            className="flex-1 resize-none rounded-3xl border border-sand bg-field px-4 py-2.5 min-h-11 max-h-32 [field-sizing:content] focus:border-forest outline-none" />
          {ai.busy ? <Btn variant="danger" className="!px-0 w-12 !min-h-12 shrink-0" onClick={ai.stop} aria-label="Antwort abbrechen"><Icon name="close" size={20} /></Btn> : <Btn onClick={submit} disabled={!input.trim()} className="!px-0 w-12 !min-h-12 shrink-0" aria-label="Senden"><Icon name="send" size={20} /></Btn>}
        </div>
      </div>
      <TranscriptSheet v={voice} />
      <VoiceConsentSheet v={voice} />
      {showData && preview && (
        <Sheet title="Gesendete Daten" onClose={() => setShowData(false)} wide>
          <Notice level="info">{cloud ? `Bei der nächsten Anfrage gehen diese Angaben ${ai.direct ? 'direkt' : 'über dein Backend'} an ${PROVIDER_LABEL[provider ?? ''] ?? provider}.` : 'Im lokalen Modus wird nichts übertragen. So würde der Kontext bei aktivierter KI aussehen.'} Je nach Frage wird weniger gesendet; Vorschau für den aktuellen Text im Eingabefeld.</Notice>
          <p className="text-sm mt-3"><b>Enthaltene Bereiche:</b> {preview.included.join(', ')}</p>
          <pre className="mt-2 text-xs bg-white/[.06] border border-sand rounded-2xl p-3 overflow-auto max-h-[50vh]">{preview.json}</pre>
          <p className="text-xs text-muted mt-2">{preview.chars.toLocaleString('de-DE')} Zeichen. Die Vorschau zeigt den Ernährungskontext; der Chatverlauf (bis 12 Nachrichten) kommt zusätzlich dazu. Freitext wird nicht gefiltert.</p>
        </Sheet>
      )}
    </section>
  )
}
