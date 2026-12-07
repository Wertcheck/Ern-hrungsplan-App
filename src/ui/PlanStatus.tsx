import { useState } from 'react'
import { useStore } from '../store'
import { useAi } from '../ai/AiProvider'
import { Btn, Sheet, cx } from './kit'
import { Icon } from './Icon'
import type { PlanIssue, PlanIssueCode } from '../domain/planner'

const LEVEL = { error: { label: 'Wichtig', cls: 'bg-danger/10 text-danger border-danger/30' }, warn: { label: 'Achtung', cls: 'bg-[#fbeedd] text-warn border-warn/30' }, info: { label: 'Hinweis', cls: 'bg-moss/60 text-forest-dark border-olive/30' } } as const

type Act = { label: string; to: string }
const ACTIONS: Record<PlanIssueCode, Act[]> = {
  'kcal-dev': [{ label: 'Mahlzeiten & Kalorienziel im Profil', to: 'einstellungen/profil' }, { label: 'Zum Plan (neu generieren)', to: 'plan' }],
  'portion-range': [{ label: 'Mahlzeiten im Profil ändern', to: 'einstellungen/profil' }, { label: 'Eigenes Rezept anlegen', to: 'rezepte' }],
  'slot-missing': [{ label: 'Ernährungseinstellungen', to: 'einstellungen/ernaehrung' }, { label: 'Rezepte ansehen', to: 'rezepte' }],
  rejected: [{ label: 'Zum Plan', to: 'plan' }, { label: 'Ernährungseinstellungen', to: 'einstellungen/ernaehrung' }],
  oil: [{ label: 'Öl-Einstellungen', to: 'einstellungen/ernaehrung' }],
  keto: [{ label: 'Ernährungseinstellungen', to: 'einstellungen/ernaehrung' }],
  repeat: [{ label: 'Eigenes Rezept anlegen', to: 'rezepte' }, { label: 'Ernährungseinstellungen', to: 'einstellungen/ernaehrung' }],
  'extra-meals': [{ label: 'Mahlzeiten im Profil', to: 'einstellungen/profil' }],
  'macro-dev': [{ label: 'Makroziele im Profil', to: 'einstellungen/profil' }, { label: 'Ernährungseinstellungen', to: 'einstellungen/ernaehrung' }],
  other: [],
}
const rank = (i: PlanIssue) => ({ error: 0, warn: 1, info: 2 })[i.level]

/** Kleines Statussymbol statt großer Warnkarte; Antippen öffnet den vollständigen Hinweis mit Ursache und Handlungsmöglichkeiten. */
export function PlanStatusButton({ go }: { go: (p: string) => void }) {
  const { analysis } = useStore()
  const ai = useAi()
  const [open, setOpen] = useState(false)
  const issues = [...(analysis?.issues ?? [])].sort((a, b) => rank(a) - rank(b))
  if (!issues.length) return null
  const top = issues[0].level
  const tone = top === 'error' ? 'bg-danger/10 text-danger border-danger/40' : top === 'warn' ? 'bg-[#fbeedd] text-warn border-warn/40' : 'bg-moss text-forest border-olive/40'
  return (
    <>
      <button onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label={`Hinweise zum Plan: ${issues.length}, ${LEVEL[top].label}`} data-testid="plan-status"
        className={cx('relative h-11 w-11 rounded-full border grid place-items-center shrink-0', tone)}>
        <Icon name={top === 'info' ? 'info' : 'alert'} size={22} />
        <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-forest-dark text-white text-[11px] font-semibold grid place-items-center tnum">{issues.length}</span>
      </button>
      {top === 'error' && <span className="sr-only" role="status">Der Plan hat wichtige Hinweise ({issues.length}).</span>}
      {open && (
        <Sheet title="Hinweise zu deinem Plan" onClose={() => setOpen(false)}>
          <ul className="space-y-3">
            {issues.map((i, k) => (
              <li key={k} className={cx('rounded-2xl border p-4 text-sm', LEVEL[i.level].cls)}>
                <div className="flex items-center gap-2 font-semibold mb-1"><Icon name={i.level === 'info' ? 'info' : 'alert'} size={18} />{LEVEL[i.level].label}</div>
                <p className="text-ink">{i.text}</p>
                {i.detail && <><p className="font-semibold mt-3 text-ink">Ursache</p><p className="text-ink/90">{i.detail}</p></>}
                {(ACTIONS[i.code ?? 'other'].length > 0 || i.code === 'kcal-dev' || i.code === 'portion-range') && (
                  <div className="mt-3"><p className="font-semibold text-ink mb-1.5">Das kannst du tun</p>
                    <div className="flex flex-wrap gap-2">
                      {ACTIONS[i.code ?? 'other'].map(a => <Btn key={a.label} variant="soft" className="!min-h-11 !px-4 text-sm" onClick={() => { setOpen(false); go(a.to) }}>{a.label}</Btn>)}
                      <Btn variant="ghost" className="!min-h-11 !px-4 text-sm" onClick={() => { setOpen(false); ai.setOpen(true) }}>Berater fragen</Btn>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Sheet>
      )}
    </>
  )
}
