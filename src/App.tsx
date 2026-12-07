import { useEffect, useState } from 'react'
import { useStore } from './store'
import { cx } from './ui/kit'
import { Onboarding } from './pages/Onboarding'
import { OverviewPage } from './pages/Overview'
import { FoodsPage } from './pages/Foods'
import { PlanPage } from './pages/Plan'
import { RecipesPage } from './pages/Recipes'
import { ShoppingPage } from './pages/Shopping'
import { ProgressPage } from './pages/Progress'
import { SettingsPage } from './pages/Settings'
import { useAi } from './ai/AiProvider'
import { OfflineBanner } from './ui/OfflineBanner'
import { ChatPanel } from './ai/ChatPanel'
import { MorePage } from './pages/More'
import { FridgePage } from './pages/Fridge'
import { Icon, Logo, type IconName } from './ui/Icon'

const NAV: { id: string; label: string; icon: IconName }[] = [
  { id: 'uebersicht', label: 'Übersicht', icon: 'home' },
  { id: 'plan', label: 'Ernährungsplan', icon: 'calendar' },
  { id: 'rezepte', label: 'Rezepte', icon: 'pot' },
  { id: 'einkauf', label: 'Einkaufsliste', icon: 'cart' },
  { id: 'kuehlschrank', label: 'Kühlschrank', icon: 'fridge' },
  { id: 'fortschritt', label: 'Fortschritt', icon: 'chart' },
  { id: 'lebensmittel', label: 'Meine Lebensmittel', icon: 'food' },
  { id: 'einstellungen', label: 'Einstellungen', icon: 'settings' },
]
/** Untere Hauptnavigation (mobil): sechs Ziele, der Berater ist das zentrale Ziel. Alles Weitere liegt unter „Mehr“. */
const TABS: { id: string; label: string; icon: IconName }[] = [
  { id: 'uebersicht', label: 'Übersicht', icon: 'home' },
  { id: 'plan', label: 'Plan', icon: 'calendar' },
  { id: 'berater', label: 'Berater', icon: 'bot' },
  { id: 'rezepte', label: 'Rezepte', icon: 'pot' },
  { id: 'einkauf', label: 'Einkauf', icon: 'cart' },
  { id: 'mehr', label: 'Mehr', icon: 'menu' },
]
const TAB_IDS = new Set(['uebersicht', 'plan', 'rezepte', 'einkauf'])

const readHash = () => (location.hash.replace('#/', '') || 'uebersicht')
const split = (h: string): [string, string] => { const [a, b] = h.split('/'); return [a || 'uebersicht', b ?? ''] }

export default function App() {
  const { state, warnings, dismissWarnings } = useStore()
  const ai = useAi()
  const [hash, setPage] = useState(readHash())
  const [page, sub] = split(hash)
  useEffect(() => { const h = () => { setPage(readHash()); window.scrollTo(0, 0) }; window.addEventListener('hashchange', h); return () => window.removeEventListener('hashchange', h) }, [])
  const go = (p: string) => { if (!window.matchMedia('(min-width: 1024px)').matches) ai.setOpen(false); location.hash = `#/${p}` }
  if (!state.onboarded) return <Onboarding onDone={() => go('plan')} />
  const body = {
    uebersicht: <OverviewPage go={go} />, lebensmittel: <FoodsPage />, plan: <PlanPage />, rezepte: <RecipesPage />,
    einkauf: <ShoppingPage />, fortschritt: <ProgressPage />, einstellungen: <SettingsPage section={sub} go={go} />, kuehlschrank: <FridgePage />,
    mehr: <MorePage go={go} />,
  }[page] ?? <OverviewPage go={go} />
  const activeTab = ai.open ? 'berater' : TAB_IDS.has(page) ? page : 'mehr'
  return (
    <div className="min-h-screen lg:flex">
      <aside className="hidden lg:flex flex-col w-64 shrink-0 p-5 gap-1 sticky top-0 h-screen border-r border-line bg-paper/70">
        <div className="flex items-center gap-2.5 mb-6"><Logo size={36} /><span className="font-serif font-bold text-xl text-forest-dark leading-tight">James Nutrition</span></div>
        {NAV.map(n => (
          <button key={n.id} onClick={() => go(n.id)} aria-current={page === n.id && !ai.open ? 'page' : undefined}
            className={cx('flex items-center gap-3 text-left rounded-2xl px-4 py-2.5 transition', page === n.id && !ai.open ? 'bg-forest text-white' : 'hover:bg-moss/60')}><Icon name={n.icon} size={20} />{n.label}</button>
        ))}
      </aside>
      <main className="flex-1 min-w-0 overflow-x-clip px-4 sm:px-8 pt-5 pb-28 lg:pb-10 max-w-5xl mx-auto w-full">
        <OfflineBanner />
        {warnings.length > 0 && (
          <div role="alert" className="mb-4 rounded-2xl border border-warn/40 bg-[#fbeedd] text-warn px-4 py-3 text-sm flex gap-3 justify-between">
            <div>{warnings.map(w => <p key={w}>{w}</p>)}</div>
            <button className="underline shrink-0" onClick={dismissWarnings}>OK</button>
          </div>
        )}
        {body}
      </main>
      {ai.open && (
        <aside aria-label="Berater" className="fixed inset-x-0 top-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-50 pt-[env(safe-area-inset-top)] lg:z-auto lg:pt-0 lg:bottom-auto lg:sticky lg:inset-auto lg:top-0 lg:h-screen lg:w-[420px] lg:shrink-0 border-l border-line bg-cream"><ChatPanel /></aside>
      )}
      {!ai.open && (
        <button onClick={() => ai.setOpen(true)} aria-label="Ernährungsberater öffnen"
          className="hidden lg:grid fixed z-40 right-6 bottom-6 h-14 w-14 rounded-full bg-forest text-white shadow-(--shadow-lift) place-items-center hover:bg-forest-dark"><Icon name="bot" size={26} /></button>
      )}
      <nav aria-label="Hauptnavigation" className="bottom-nav lg:hidden fixed bottom-0 inset-x-0 z-40 bg-paper/95 backdrop-blur border-t border-line safe-b pb-[env(safe-area-inset-bottom)]">
        <ul className="grid grid-cols-6 px-1">
          {TABS.map(t => {
            const active = activeTab === t.id
            const click = () => (t.id === 'berater' ? ai.setOpen(true) : go(t.id))
            return (
              <li key={t.id}>
                <button onClick={click} aria-current={active ? 'page' : undefined} aria-label={t.id === 'berater' ? 'Ernährungsberater öffnen' : undefined}
                  className={cx('w-full min-h-[4.25rem] pt-2 pb-1.5 flex flex-col items-center gap-0.5 text-[10.5px] leading-tight tracking-tight', active ? 'text-forest font-semibold' : 'text-muted')}>
                  <span className={cx('h-8 w-12 grid place-items-center rounded-full transition', t.id === 'berater' ? (active ? 'bg-forest text-white shadow-(--shadow-lift)' : 'bg-moss text-forest') : active ? 'bg-moss/80' : '')}><Icon name={t.icon} size={22} /></span>
                  {t.label}
                </button>
              </li>
            )
          })}
        </ul>
      </nav>
    </div>
  )
}
