import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useStore } from '../store'
import { AiClient, AiError } from './client'
import { buildAiContext, type BuiltContext } from './context'
import { confirmProposal } from './actions'
import { isCloudAllowed } from './cloudPolicy'
import { localAnswer, planInfo } from './local'
import { catalogInfo } from './catalogInfo'
import { deriveAiMode, type AiMode } from './mode'
import type { AiStatus, ProposalLike } from './types'
import type { ChatAction, ChatMessage } from '../domain/types'
import { buildContext } from '../domain/planner'
import { commit as engineCommit, evaluate as engineEvaluate, evaluateBatch, undo as engineUndo } from './engine'
import type { NluResult, Pending } from './nlu'
import { IntentRouter, RulesIntentProvider } from './providers'
import { aiAllowed } from './engineExt'
import { verifyApplied } from './verify'
import { ACK_CARD, ackKind, ackTarget, ackText, forbiddenMentions, modelFacts, talkKind } from './persona'
import { errorText } from './localModel/bridge'
import { LOCAL_PROVIDER_ID, LocalModelIntentProvider, chatLocal, localModelReady, localModelUnavailableReason } from './localModel/provider'
import { lastUndoable } from '../domain/changelog'
import { APP_BACK_EVENT } from '../native'
import { apiBase, subscribeConnection } from '../connection'
import { DirectClaude } from './direct/claude'
import { directKey, directSettings, subscribeDirect } from './direct/config'

const MAX_CHAT = 60
/** Grenzen des gespeicherten Chat-Schemas (`aiSchema`): Überschreitung würde beim Laden den gesamten KI-Abschnitt zurücksetzen. */
const fitSummary = (title: string, lines: string[]) => ({ title: title.slice(0, 200), lines: lines.slice(0, 10).map(l => l.slice(0, 400)) })
const HISTORY_SENT = 12
const uid = () => `c${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`
export const todayISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10) }

export interface Draft { content: string; provider?: string; model?: string; fallbackUsed?: boolean }
export interface AiApi {
  client: AiClient
  open: boolean; setOpen: (v: boolean) => void
  status: AiStatus | null; statusError: AiError | null; refreshStatus: () => Promise<void>
  /** Eigener API-Schlüssel in der App ist hinterlegt */
  direct: boolean
  /** Erst Regeln und Gemma, die Cloud nur als Ersatz */
  localFirst: boolean
  /** cloud = Anbieter-KI; local = lokaler Berater (ohne KI) */
  mode: 'cloud' | 'local'; modeReason: string
  /** Drei Zustände: local (bewusst), cloud, error (Cloud gewünscht, aber nicht nutzbar) */
  aiMode: AiMode
  busy: boolean; draft: Draft | null
  send: (text: string) => Promise<void>; stop: () => void
  newConversation: () => void; clearAll: () => void
  applyAction: (msgId: string, actionId: string) => void; dismissAction: (msgId: string, actionId: string) => void
  previewContext: (text: string) => BuiltContext
  /** letzte rückgängig machbare Änderung (Beschriftung) oder null */
  undoLabel: string | null; undoChange: () => void
  lastContext: BuiltContext | null
}
const Ctx = createContext<AiApi | null>(null)
export const useAi = () => { const c = useContext(Ctx); if (!c) throw new Error('AiProvider fehlt'); return c }

export function AiProvider({ children, client }: { children: ReactNode; client?: AiClient }) {
  const { state, update, ctx, analysis, target } = useStore()
  const cl = useMemo(() => client ?? new AiClient(), [client])
  // Eigener API-Schlüssel in der App: Claude direkt, ohne Server (hat Vorrang vor einem Server)
  const directCfg = useSyncExternalStore(subscribeDirect, () => (directKey() ? `${directSettings().use}|${directSettings().model}` : ''))
  const direct = useMemo(() => (directCfg ? new DirectClaude() : null), [directCfg]), cloud = direct ?? cl
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState<AiStatus | null>(null)
  const [statusError, setStatusError] = useState<AiError | null>(null)
  const [statusLoaded, setStatusLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [lastContext, setLast] = useState<BuiltContext | null>(null)
  const abort = useRef<AbortController | null>(null)
  const sendLock = useRef(false)   // sofort wirksame Sperre gegen parallele Sendungen (busy rendert erst später)
  const pendingNlu = useRef<Pending | null>(null)
  /** Nachricht mit der offenen Rückfrage: nur ihre eigenen Karten schließen sie. */
  const pendingMsg = useRef<string | null>(null)
  // Absichtserkennung über austauschbare Provider (AP2): Tier 0 Regeln, danach optional das lokale Modell (nur wenn heruntergeladen und aktiviert, nie off-device). Cloud-Chat läuft weiter über AiClient + Engine-Prüfung.
  const skipLocalModel = !!direct && state.ai.consent && directCfg.startsWith('always')
  const router = useMemo(() => new IntentRouter(skipLocalModel ? [new RulesIntentProvider()] : [new RulesIntentProvider(), new LocalModelIntentProvider()]), [skipLocalModel])
  const stateRef = useRef(state); stateRef.current = state

  const refreshStatus = useCallback(async () => {
    try { setStatus(await cloud.status()); setStatusError(null) } catch (e) { setStatus(null); setStatusError(e as AiError) } finally { setStatusLoaded(true) }
  }, [cloud])
  useEffect(() => { void refreshStatus() }, [refreshStatus])
  useEffect(() => subscribeConnection(() => void refreshStatus()), [refreshStatus]) // Server-Adresse/Token geändert → Status neu laden
  // Android-Zurück-Taste: offener Berater schließt sich zuerst
  useEffect(() => { const h = (e: Event) => { if (open) { setOpen(false); e.preventDefault() } }; window.addEventListener(APP_BACK_EVENT, h); return () => window.removeEventListener(APP_BACK_EVENT, h) }, [open])
  useEffect(() => { const on = () => void refreshStatus(); window.addEventListener('online', on); window.addEventListener('offline', on); return () => { window.removeEventListener('online', on); window.removeEventListener('offline', on) } }, [refreshStatus])

  const [lastFail, setLastFail] = useState<string | null>(null)
  const serverConfigured = !!direct || apiBase() !== null
  const baseMode = useMemo(() => deriveAiMode(state.ai.consent, status, statusError, !statusLoaded, serverConfigured), [state.ai.consent, status, statusError, statusLoaded, serverConfigured])
  // Backend erreichbar, aber die letzte Anfrage ist gescheitert (Anbieterfehler, Zeitüberschreitung …): sichtbar als Fehler, Senden bleibt möglich (Wiederholung)
  const aiMode = useMemo(() => (baseMode.kind === 'cloud' && lastFail ? deriveAiMode(true, status, null, false, true, lastFail) : baseMode), [baseMode, lastFail, status])
  const mode: 'cloud' | 'local' = baseMode.kind === 'cloud' ? 'cloud' : 'local', modeReason = aiMode.reason
  /** Lokal zuerst: ohne Cloud immer; mit eigenem Schlüssel, solange „Nur als Ersatz“ gewählt ist. */
  const localFirst = mode === 'local' || (!!direct && !skipLocalModel)

  const commit = useCallback((m: ChatMessage) => update(s => ({ ...s, ai: { ...s.ai, chat: [...s.ai.chat, m].slice(-MAX_CHAT) } })), [update])
  /**
   * Vorschläge (Cloud-KI oder lokaler Berater) laufen ausnahmslos durch die Action Engine: Typ-Freigabe → Schema/Geschäftsregeln/Klasse → Vorschau.
   * Anwenden erst nach Bestätigung (`applyAction`), mit erneuter Prüfung, Änderungsprotokoll und Undo.
   */
  const toActions = useCallback((props: ProposalLike[], extraRejected: { type: string; reason: string }[] = []): ChatAction[] => {
    const st = stateRef.current, today = todayISO()
    const acts: ChatAction[] = props.map(raw => {
      if (!raw || typeof raw !== 'object') return { id: uid(), proposal: { type: 'unknown' }, status: 'rejected' as const, note: 'Ungültiger Vorschlag' }
      if (!isCloudAllowed(raw.type)) return { id: uid(), proposal: raw, status: 'rejected' as const, note: 'Dieser Aktionstyp darf von der KI nicht vorgeschlagen werden' }
      const ev = engineEvaluate(raw, st, today)
      if (!ev.ok) return { id: uid(), proposal: raw, status: 'rejected' as const, note: ev.reason }
      const meal = typeof raw.meal_id === 'string' ? raw.meal_id : undefined
      // Warnungen zuerst, damit sie bei der Kürzung nicht verloren gehen
      return { id: uid(), proposal: { type: 'batch', actions: [raw], cls: ev.cls, source: 'assistant', ...(meal ? { group: `meal:${meal}` } : {}) }, status: 'pending' as const, summary: fitSummary(ev.preview.title, [...ev.preview.warnings.map(w => `⚠ ${w}`), ...ev.preview.lines]) }
    })
    for (const r of extraRejected) acts.push({ id: uid(), proposal: { type: r.type }, status: 'rejected', note: r.reason })
    return acts
  }, [])

  const previewContext = useCallback((text: string) => buildAiContext(state, ctx, text, todayISO(), target), [state, ctx, target])

  const answerLocally = useCallback((text: string, note?: string) => {
    const st = stateRef.current, c = buildContext(st.foods, st.recipes, st.prefs)
    const a = localAnswer(text, st, c, analysis, target, todayISO(), { kind: aiMode.kind, reason: aiMode.reason })
    commit({ id: uid(), role: 'assistant', content: (note ? `${note}\n\n` : '') + a.text, ts: new Date().toISOString(), provider: 'local', model: talkKind(text) ? 'Ernährungsberater' : 'Lokaler Berater (ohne KI)', actions: a.proposals.length ? toActions(a.proposals) : undefined })
  }, [analysis, target, commit, toActions, aiMode])


  /** Tier 0: deterministische Regel-Erkennung (kein Netz, keine KI). Liefert true, wenn die Nachricht damit vollständig behandelt wurde. */
  const handleRules = useCallback(async (text: string, signal?: AbortSignal): Promise<boolean> => {
    const st = stateRef.current, today = todayISO()
    let label = 'Regel-Erkennung (lokal, ohne KI)'
    const say = (content: string, actions?: ChatAction[], id = uid()) => commit({ id, role: 'assistant', content, ts: new Date().toISOString(), provider: 'local', model: label, actions })
    const pend = pendingNlu.current; pendingNlu.current = null
    const route = await router.route({ text, state: st, today, pending: pend, signal })
    if (route.providerId === LOCAL_PROVIDER_ID) label = 'Gemma 3 1B (lokal auf dem Gerät)'
    const r: NluResult = route.result
    const fromGemma = route.providerId === LOCAL_PROVIDER_ID
    const mkAction = (label: string, cmds: unknown[]): ChatAction => {
      // Zweite Sicherungsschicht: Vorschläge des lokalen Modells tragen die Quelle „assistant“ – Nur-Nutzer-Aktionen scheitern schon in der Vorschau und beim Übernehmen
      if (fromGemma && cmds.some(c => !aiAllowed(String((c as { type?: string })?.type)))) return { id: uid(), proposal: { type: 'batch', actions: cmds }, status: 'rejected', note: 'Diese Aktion darf nur du selbst auslösen', summary: { title: label, lines: [] } }
      const b = evaluateBatch(cmds, st, today)
      if (!b.ok) { const bad = b.items.find(i => !i.ev.ok)!.ev as { reason: string }; return { id: uid(), proposal: { type: 'batch', actions: cmds }, status: 'rejected', note: bad.reason, summary: { title: label, lines: [] } } }
      const ok = b.items.map(i => (i.ev as { preview: { title: string; lines: string[]; warnings: string[] } }).preview)
      return { id: uid(), proposal: { type: 'batch', actions: cmds, cls: b.cls, ...(fromGemma ? { source: 'assistant' as const } : {}), ...(label ? { choice: true } : {}) }, status: 'pending', summary: fitSummary(label || ok.map(o => o.title).join(' + '), [...ok.flatMap(o => o.warnings.map(w => `⚠ ${w}`)), ...ok.flatMap(o => o.lines)]) }
    }
    switch (r.kind) {
      case 'none': return false
      case 'undo': { const l = lastUndoable(st); if (!l) { say('Es gibt nichts rückgängig zu machen.'); return true } const saved = update(s => engineUndo(s)?.state ?? s); say(`${saved ? 'Rückgängig gemacht' : '⚠ Rückgängig gemacht, aber nicht dauerhaft gespeichert (Speicher voll oder blockiert)'}: ${l.label}`); return true }
      case 'refuse': say(r.text); return true
      case 'clarify': {
        const qid = uid(); if (r.pending) { pendingNlu.current = r.pending; pendingMsg.current = qid }
        const acts = r.options.map(o => mkAction(o.label, o.commands)).filter(a => a.status === 'pending')
        say([r.question, ...r.notes].join('\n'), acts.length ? acts : undefined, qid); return true
      }
      case 'commands': {
        const b = evaluateBatch(r.commands, st, today)
        if (!b.ok) { const bad = b.items.filter(i => !i.ev.ok).map(i => (i.ev as { reason: string }).reason); say(`Das kann ich so nicht umsetzen: ${bad.join(' ')}\nNichts wurde geändert.`); return true }
        if (b.cls === 'A' && !r.confirm) {
          // Auf dem aktuellen Zustand ausführen (nicht auf `st`), sonst ginge die eben geschriebene Nachricht verloren
          const box: { c?: ReturnType<typeof engineCommit> } = {}
          const saved = update(s => { const x = engineCommit(r.commands, s, 'user', today); box.c = x; return x.ok ? x.state : s })
          const c = box.c!
          if (!c.ok) { say(`Das kann ich so nicht umsetzen: ${c.reason}`); return true }
          const pv = b.items.map(i => (i.ev as { preview: { lines: string[] } }).preview.lines).flat()
          say(`${saved ? '✓ Erledigt' : '⚠ Nicht dauerhaft gespeichert (Speicher voll oder blockiert)'}: ${c.label}\n${pv.slice(0, 4).map(l => `• ${l}`).join('\n')}${r.notes.length ? `\n${r.notes.join('\n')}` : ''}\nMit „Rückgängig“ kannst du die Änderung zurücknehmen.`)
        } else say(`${r.confirm ? (route.providerId === LOCAL_PROVIDER_ID ? 'Das lokale Modell hat folgende Änderung erkannt. ' : 'Das klingt nach einer dauerhaften Angabe für dein Profil. ') : ''}Bitte prüfen und bestätigen – ich speichere erst nach deiner Bestätigung.${r.notes.length ? `\n${r.notes.join('\n')}` : ''}`, [mkAction('', r.commands)])
        return true
      }
    }
  }, [commit, update, router])

  /** Freies Gespräch mit dem lokalen Modell, nur wenn der regelbasierte Berater nichts Passendes hat und das Modell aktiviert/geladen werden kann. */
  const tryLocalModelChat = useCallback(async (text: string, reply2model = false, cloudNext = false): Promise<boolean> => {
    const st = stateRef.current, c = buildContext(st.foods, st.recipes, st.prefs)
    if (!reply2model && !localAnswer(text, st, c, analysis, target, todayISO()).fallback) return false
    if (!(await localModelReady())) return false
    const ctl = new AbortController(); abort.current = ctl; setBusy(true); setDraft({ content: '', provider: 'local', model: 'Gemma 3 1B (lokal)' })
    try {
      // Verlauf ohne die soeben geschriebene Nutzernachricht, mit alternierenden Rollen (Chat-Template des Modells)
      const prior = st.ai.chat.filter(m => !m.error && m.content.trim())
      if (prior.length && prior[prior.length - 1].role === 'user' && prior[prior.length - 1].content === text) prior.pop()
      const alt: { role: 'user' | 'assistant'; content: string }[] = []
      for (const m of [...prior.slice(-6), { role: 'user' as const, content: text }]) { if (alt.length && alt[alt.length - 1].role === m.role) alt[alt.length - 1] = { role: m.role, content: m.content }; else alt.push({ role: m.role, content: m.content }) }
      const t0 = Date.now()
      const reply = await chatLocal(alt[0]?.role === 'assistant' ? alt.slice(1) : alt, ctl.signal, modelFacts(st, c, todayISO()))
      if (!reply.trim() || ctl.signal.aborted) return ctl.signal.aborted
      const bad = forbiddenMentions(reply, st)
      commit({ id: uid(), role: 'assistant', content: reply + (bad.length ? `\n\nAchtung: „${bad.join('“, „')}“ passt nicht zu deinen Angaben im Profil – bitte weglassen oder ersetzen.` : ''), ts: new Date().toISOString(), provider: 'local', model: `Gemma 3 1B (lokal auf dem Gerät) · ${((Date.now() - t0) / 1000).toFixed(1).replace('.', ',')} s` })
      return true
    } catch (e) {
      if (ctl.signal.aborted) return true
      if (cloudNext) return false   // die Cloud-KI übernimmt die Antwort
      // Ehrlich und konkret: warum das Modell nicht geantwortet hat. `error` hält die Meldung aus dem Modellverlauf heraus.
      commit({ id: uid(), role: 'assistant', content: 'Diese Frage konnte mein lokales Sprachmodell gerade nicht beantworten. Deinen Plan anzeigen und ändern kann ich weiterhin – oder stell die Frage einfach noch einmal.', error: `Gemma: ${errorText(e).slice(0, 400)}`, ts: new Date().toISOString(), provider: 'local', model: 'Gemma 3 1B (Fehler)' })
      return true
    } finally { setBusy(false); setDraft(null); abort.current = null }
  }, [analysis, target, commit])

  const send = useCallback(async (raw: string) => {
    const text = raw.trim().slice(0, 4000)
    if (!text || busy || sendLock.current) return
    sendLock.current = true
    try {
    commit({ id: uid(), role: 'user', content: text, ts: new Date().toISOString() })
    // „Ja danke“, „Ok“, „Nein“: zuerst die offene Rückfrage, dann die offene Vorschau (ehrlich: noch nichts geändert), dann die Rückfrage des Modells
    const ack = ackKind(text), asked = !!pendingNlu.current
    const tell = (content: string) => commit({ id: uid(), role: 'assistant', content, ts: new Date().toISOString(), provider: 'local', model: 'Ernährungsberater' })
    if (ack === 'no' && asked) { pendingNlu.current = null; tell(ACK_CARD.no); return }
    let toModel = false   // „Ja danke“ auf eine Frage der Cloud-KI ist kein bloßer Dank
    if (ack && !asked) {
      const to = ackTarget(stateRef.current.ai.chat)
      toModel = to === 'model'
      if (to === 'card') { tell(ACK_CARD[ack]); return }
      if (mode === 'local') {
        if (to === 'model' && await tryLocalModelChat(text, true)) return
        const why = toModel ? await localModelUnavailableReason().catch(() => null) : null
        if (why) tell(`${why} Deinen Plan kann ich weiterhin anzeigen und ändern.`); else if (talkKind(text)) answerLocally(text); else tell(ackText(ack))
        return
      }
    }
    // Begrüßung/Dank/Hilfe: immer sofort, offline, ohne Sprachmodell und ohne Cloud
    if ((talkKind(text) && !(ack && (asked || toModel))) || /^\s*hilfe\s*[!?.]*\s*$/i.test(text)) { answerLocally(text); return }
    // „Ist … im Katalog?“: in jeder Betriebsart aus den gespeicherten Lebensmitteln – ein Sprachmodell kennt den Katalog nicht vollständig
    if (catalogInfo(text, stateRef.current)) { answerLocally(text); return }
    // Reine Plan-Fragen: sofort aus dem gespeicherten Plan, ohne Umweg über das Sprachmodell
    if (localFirst) { const st = stateRef.current; if (planInfo(text, st, buildContext(st.foods, st.recipes, st.prefs), todayISO())) { answerLocally(text); return } }
    // Absichtserkennung (Regeln, dann lokales Modell) – abbrechbar, mit Ladeanzeige, weil das lokale Modell einige Sekunden brauchen kann
    const rctl = new AbortController(); abort.current = rctl; setBusy(true)
    let handled = false
    try { handled = await handleRules(text, rctl.signal) } catch { handled = false } finally { setBusy(false); abort.current = null }
    if (handled || rctl.signal.aborted) return
    if (localFirst) {
      const st = stateRef.current
      if (mode === 'cloud' && !localAnswer(text, st, buildContext(st.foods, st.recipes, st.prefs), analysis, target, todayISO()).fallback) { answerLocally(text); return }
      if (await tryLocalModelChat(text, false, mode === 'cloud')) return
    }
    if (mode === 'local') {
      // Technischer Hinweis nur, wenn der Berater selbst keine Antwort hat
      const st = stateRef.current, answered = !localAnswer(text, st, buildContext(st.foods, st.recipes, st.prefs), analysis, target, todayISO()).fallback
      const why = answered ? null : await localModelUnavailableReason().catch(() => null)
      const cloud = aiMode.kind === 'error' ? `Cloud-KI nicht verfügbar (${aiMode.reason}) – der lokale Berater antwortet:` : undefined
      answerLocally(text, why ? `${why}${cloud ? ' ' + cloud : ' Bis dahin antwortet der regelbasierte Berater:'}` : cloud); return
    }
    const built = buildAiContext(stateRef.current, ctx, text, todayISO(), target)
    setLast(built)
    const hist = [...stateRef.current.ai.chat.filter(m => !m.error && m.provider !== 'local' && m.content.trim()), { role: 'user' as const, content: text }].slice(-HISTORY_SENT).map(m => ({ role: m.role, content: m.content }))
    const messages = hist[0]?.role === 'assistant' ? hist.slice(1) : hist
    setBusy(true); setDraft({ content: '' })
    const ctl = new AbortController(); abort.current = ctl
    let acc = '', provider: string | undefined, model: string | undefined, fb = false, pending: { proposals: ProposalLike[]; rejected: { type: string; reason: string }[] } | null = null, errMsg: string | undefined
    try {
      await cloud.chat({ messages, context: built.payload }, {
        meta: m => { provider = m.provider; model = m.model; fb = m.fallback_used; setDraft(d => ({ ...(d ?? { content: acc }), provider, model, fallbackUsed: fb })) },
        delta: t => { acc += t; setDraft({ content: acc, provider, model, fallbackUsed: fb }) },
        actions: a => { pending = a },
        error: e => { errMsg = e.message },
      }, ctl.signal)
    } catch (e) {
      const err = e as AiError
      errMsg = err.code === 'aborted' ? 'Abgebrochen.' : err.message
      if (err.code === 'offline' || err.code === 'backend_unreachable') void refreshStatus()
      if (err.code === 'http' && err.apiCode === 'cost_limit_reached') void refreshStatus()
    } finally {
      setBusy(false); setDraft(null); abort.current = null
    }
    const hadText = acc.trim().length > 0
    setLastFail(errMsg && errMsg !== 'Abgebrochen.' ? errMsg.slice(0, 120) : null)
    commit({ id: uid(), role: 'assistant', content: acc, ts: new Date().toISOString(), provider, model: model ? `${model}${fb ? ' (Ersatzanbieter)' : ''}` : undefined, error: errMsg,
      actions: pending ? toActions((pending as { proposals: ProposalLike[] }).proposals, (pending as { rejected: { type: string; reason: string }[] }).rejected) : undefined })
    // Ohne KI-Antwort (Offline/Backend aus/Fehler): lokaler Berater antwortet, damit die Unterhaltung nicht ins Leere läuft
    if (!hadText && errMsg && errMsg !== 'Abgebrochen.') answerLocally(text, 'Die KI war nicht verfügbar – hier die Antwort des lokalen Beraters:')
    } finally { sendLock.current = false }
  }, [busy, mode, localFirst, aiMode, ctx, analysis, target, cloud, commit, handleRules, answerLocally, toActions, refreshStatus, tryLocalModelChat])

  const stop = useCallback(() => abort.current?.abort(), [])
  const newConversation = useCallback(() => { pendingNlu.current = null; return update(s => ({ ...s, ai: { ...s.ai, chat: [] } })) }, [update])
  const clearAll = newConversation

  const setActionState = (msgId: string, actionId: string, status: ChatAction['status'], note?: string) => (s: typeof state) => ({
    ...s, ai: { ...s.ai, chat: s.ai.chat.map(m => (m.id === msgId ? { ...m, actions: m.actions?.map(a => (a.id === actionId ? { ...a, status, note } : a)) } : m)) },
  })
  const applyAction = useCallback((msgId: string, actionId: string) => { if (pendingMsg.current === msgId) pendingNlu.current = null; update(s => {
    const a = s.ai.chat.find(m => m.id === msgId)?.actions?.find(x => x.id === actionId)
    if (!a || a.status !== 'pending') return s
    if (a.proposal.type === 'batch') {
      const ap = a.proposal as { actions: unknown[]; choice?: boolean; group?: string; source?: 'user' | 'assistant' }
      const c = engineCommit(ap.actions, s, ap.source ?? 'user', todayISO())
      if (!c.ok) return setActionState(msgId, actionId, 'rejected', c.reason)(s)
      const bad = verifyApplied(ap.actions, c.state)
      if (bad) return setActionState(msgId, actionId, 'rejected', `Nicht übernommen – ${bad} Es wurde nichts geändert.`)(s)
      const next = setActionState(msgId, actionId, 'applied')(c.state)
      // Auswahl-Chips derselben Rückfrage sind nach der Wahl überholt
      return { ...next, ai: { ...next.ai, chat: next.ai.chat.map(m => (m.id !== msgId ? m : { ...m, actions: m.actions?.map(x => (x.id !== actionId && x.status === 'pending' && (((x.proposal as { choice?: boolean }).choice && ap.choice) || (ap.group && (x.proposal as { group?: string }).group === ap.group)) ? { ...x, status: 'dismissed' as const, note: 'andere Variante gewählt' } : x)) })) } }
    }
    const r = confirmProposal(a.proposal, s)          // Engine validiert erneut gegen den aktuellen Zustand
    if (!r.ok) return setActionState(msgId, actionId, 'rejected', r.reason)(s)
    { const bad = verifyApplied([a.proposal], r.state); if (bad) return setActionState(msgId, actionId, 'rejected', `Nicht übernommen – ${bad} Es wurde nichts geändert.`)(s) }
    // Weitere Alternativen für dieselbe Mahlzeit aus derselben Nachricht sind nach der Wahl überholt
    const mealId = (a.proposal as { meal_id?: string }).meal_id
    const next = setActionState(msgId, actionId, 'applied')(r.state)
    return !mealId ? next : { ...next, ai: { ...next.ai, chat: next.ai.chat.map(m => (m.id !== msgId ? m : { ...m, actions: m.actions?.map(x => (x.id !== actionId && x.status === 'pending' && (x.proposal as { meal_id?: string }).meal_id === mealId ? { ...x, status: 'dismissed' as const, note: 'andere Variante gewählt' } : x)) })) } }
  }) }, [update])
  const dismissAction = useCallback((msgId: string, actionId: string) => { if (pendingMsg.current === msgId) pendingNlu.current = null; update(setActionState(msgId, actionId, 'dismissed')) }, [update])

  const undoLabel = lastUndoable(state)?.label ?? null
  const undoChange = useCallback(() => update(s => engineUndo(s)?.state ?? s), [update])
  const api: AiApi = { undoLabel, undoChange, client: cl, direct: !!direct, localFirst, open, setOpen, status, statusError, refreshStatus, mode, modeReason, aiMode, busy, draft, send, stop, newConversation, clearAll, applyAction, dismissAction, previewContext, lastContext }
  return <Ctx.Provider value={api}>{children}</Ctx.Provider>
}
