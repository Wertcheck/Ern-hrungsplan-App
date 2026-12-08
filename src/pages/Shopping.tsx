import { useMemo, useState } from 'react'
import { useStore } from '../store'
import { Btn, PageTitle, fmt, inputCls, cx } from '../ui/kit'
import { buildShoppingList } from '../domain/shopping'
import { nameViolation } from '../domain/rules'
import { CATEGORY_LABEL } from '../domain/types'
import { CatIcon } from '../ui/kit'
import { Icon } from '../ui/Icon'

const inputNoW = inputCls.replace('w-full ', '')

export function ShoppingPage() {
  const { state, update, ctx } = useStore()
  const [name, setName] = useState('')
  const [amount, setAmount] = useState('')
  const [closed, setClosed] = useState<string[]>([])
  const sh = state.shopping
  const list = useMemo(() => buildShoppingList(state.plan, ctx.recipes, ctx.foods, ctx.oils, state.plan?.persons ?? state.profile.persons, sh), [state.plan, ctx, state.profile.persons, sh])
  const toggle = (key: string, manual?: boolean) => update(s => manual
    ? { ...s, shopping: { ...s.shopping, manual: s.shopping.manual.map(m => (m.id === key ? { ...m, checked: !m.checked } : m)) } }
    : { ...s, shopping: { ...s.shopping, checked: s.shopping.checked.includes(key) ? s.shopping.checked.filter(x => x !== key) : [...s.shopping.checked, key] } })
  const remove = (key: string, manual?: boolean) => update(s => manual
    ? { ...s, shopping: { ...s.shopping, manual: s.shopping.manual.filter(m => m.id !== key) } }
    : { ...s, shopping: { ...s.shopping, removed: [...s.shopping.removed, key] } })
  const addManual = () => {
    const n = name.trim()
    if (!n) return
    const v = nameViolation(n, state.foods, state.prefs)
    if (v && !confirm(`Achtung: ${v}.\n\nTrotzdem auf die Liste setzen?`)) return
    update(s => ({ ...s, shopping: { ...s.shopping, manual: [...s.shopping.manual, { id: `man-${Date.now().toString(36)}`, name: n, amount: amount.trim(), checked: false }] } }))
    setName(''); setAmount('')
  }
  const [shared, setShared] = useState('')
  const shareList = async () => {
    const text = list.groups.map(g => `${CATEGORY_LABEL[g.category]}\n` + g.items.filter(i => !i.checked).map(i => `- ${i.name} ${i.manual ? i.amount : `${fmt(i.grams)} g`}`.trim()).join('\n')).filter(t => t.includes('- ')).join('\n\n')
    try {
      if (navigator.share) await navigator.share({ title: 'Einkaufsliste', text })
      else { await navigator.clipboard.writeText(text); setShared('Liste in die Zwischenablage kopiert.') }
    } catch { /* abgebrochen */ }
  }
  const done = list.groups.flatMap(g => g.items).filter(i => i.checked).length
  return (
    <div>
      <PageTitle title="Einkaufsliste" sub={state.plan ? `Für ${state.plan.days.length} Tage · ${state.plan.persons} Person(en) · ${done}/${list.total} erledigt` : 'Erstelle zuerst einen Ernährungsplan.'}
        right={sh.removed.length > 0 ? <Btn variant="ghost" onClick={() => update(s => ({ ...s, shopping: { ...s.shopping, removed: [] } }))}>Entfernte wiederherstellen</Btn> : undefined} />
      {list.total > 0 && <div className="h-2.5 rounded-full bg-sand/60 mb-4 overflow-hidden" role="img" aria-label={`${done} von ${list.total} erledigt`}><div className="h-full rounded-full bg-forest transition-all" style={{ width: `${(done / list.total) * 100}%` }} /></div>}
      <div className="flex gap-2 mb-4 items-center">
        <input className={cx(inputNoW, 'flex-1 min-w-0')} placeholder="Eigenes Produkt…" value={name} onChange={e => setName(e.target.value)} onKeyDown={e => e.key === 'Enter' && addManual()} aria-label="Produkt" />
        <input className={cx(inputNoW, 'w-24 shrink-0')} placeholder="Menge" value={amount} onChange={e => setAmount(e.target.value)} onKeyDown={e => e.key === 'Enter' && addManual()} aria-label="Menge" />
        <button onClick={addManual} aria-label="Produkt hinzufügen" className="h-11 w-11 shrink-0 rounded-full bg-forest text-white grid place-items-center shadow-(--shadow-card) active:bg-forest-dark"><Icon name="plus" size={22} /></button>
      </div>
      {list.groups.map(g => (
        <section key={g.category} className="mb-4 rise">
          <h2 className="text-xl mb-2"><button type="button" aria-expanded={!closed.includes(g.category)} onClick={() => setClosed(c => c.includes(g.category) ? c.filter(x => x !== g.category) : [...c, g.category])} className="flex w-full items-center gap-2 min-h-11 text-left"><span className="h-8 w-8 rounded-xl bg-moss grid place-items-center text-forest" aria-hidden><CatIcon category={g.category} /></span><span className="flex-1">{CATEGORY_LABEL[g.category]}</span><span className="text-sm font-sans text-muted tnum">{g.items.length}</span><Icon name="chevronRight" size={18} className={`text-muted transition-transform ${closed.includes(g.category) ? '' : 'rotate-90'}`} /></button></h2>
          <ul hidden={closed.includes(g.category)} className="rounded-[1.5rem] bg-paper border border-line shadow-(--shadow-card) divide-y divide-line overflow-hidden">
            {g.items.map(i => (
              <li key={i.key} className="flex items-center pl-4 pr-1">
                <label className="flex flex-1 min-w-0 items-center gap-3 min-h-12 cursor-pointer">
                <input type="checkbox" className="h-6 w-6 shrink-0 accent-[#2f5d2a]" checked={i.checked} onChange={() => toggle(i.key, i.manual)} aria-label={`${i.name} erledigt`} />
                <span className={cx('flex-1', i.checked && 'line-through text-muted')}>{i.name}{i.manual && <span className="text-xs text-muted"> (manuell)</span>}</span>
                <span className="text-sm text-muted">{i.manual ? i.amount : <>{fmt(i.grams)} g{i.hint ? ` (${i.hint})` : ''}</>}</span>
                </label>
                <button className="text-muted hover:text-danger h-11 w-11 shrink-0 text-lg" aria-label={`${i.name} entfernen`} onClick={() => remove(i.key, i.manual)}>×</button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {list.total === 0 && <p className="text-center text-muted py-10">Die Liste ist leer.</p>}
      {list.total > 0 && <Btn className="w-full mb-3" onClick={shareList}><Icon name="share" size={19} />Liste teilen</Btn>}
      {shared && <p className="text-sm text-forest-dark mb-2" role="status">{shared}</p>}
      <p className="text-xs text-muted">Rohgewichte laut Rezepten, automatisch aktuell.</p>
    </div>
  )
}
