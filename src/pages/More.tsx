import { useStore } from '../store'
import { Card, MenuRow, PageTitle, fmt } from '../ui/kit'
import { Logo } from '../ui/Icon'
import { STYLE_LABEL } from '../domain/types'

/** „Mehr“: Profil, Ernährungseinstellungen, Lebensmittel, Datenschutz und Einstellungen. */
export function MorePage({ go }: { go: (p: string) => void }) {
  const { state, target } = useStore()
  const styles = state.prefs.styles.map(x => STYLE_LABEL[x] ?? x).join(', ')
  const restr = state.prefs.restrictions.length
  return (
    <div className="space-y-5">
      <PageTitle title="Mehr" />
      <Card className="flex items-center gap-4 !p-5 bg-gradient-to-br from-paper to-moss/60">
        <Logo size={52} />
        <div className="min-w-0"><div className="font-serif font-bold text-xl text-forest-dark leading-tight">James Nutrition</div>
          <div className="text-sm text-muted">{fmt(target)} kcal pro Tag · {state.profile.weightKg} kg · {state.profile.persons} Person(en)</div></div>
      </Card>
      <section>
        <h2 className="text-lg text-muted mb-2 px-1">Planen &amp; Kochen</h2>
        <Card className="!p-0 divide-y divide-line overflow-hidden">
          <MenuRow icon="fridge" label="Kühlschrank" sub={`${(state.pantry ?? []).length} Lebensmittel · Rezepte aus Vorhandenem`} onClick={() => go('kuehlschrank')} />
          <MenuRow icon="chart" label="Fortschritt" sub="Gewicht, Kalorien, Makros, Verlauf" onClick={() => go('fortschritt')} />
          <MenuRow icon="food" label="Meine Lebensmittel" sub="Datenbank, eigene Einträge, BLS-Suche" onClick={() => go('lebensmittel')} />
        </Card>
      </section>
      <section>
        <h2 className="text-lg text-muted mb-2 px-1">Profil &amp; Ernährung</h2>
        <Card className="!p-0 divide-y divide-line overflow-hidden">
          <MenuRow icon="user" label="Profil & Ziele" sub="Alter, Gewicht, Aktivität, Kalorien- und Makroziele" onClick={() => go('einstellungen/profil')} />
          <MenuRow icon="leaf" label="Ernährungseinstellungen" sub={`${styles}${restr ? ` · ${restr} Allergie(n)/Unverträglichkeit(en)` : ''}`} onClick={() => go('einstellungen/ernaehrung')} />
        </Card>
      </section>
      <section>
        <h2 className="text-lg text-muted mb-2 px-1">App</h2>
        <Card className="!p-0 divide-y divide-line overflow-hidden">
          <MenuRow icon="spark" label="KI, Server & Geräteabgleich" sub="Anbieter, Verbindung, Sprache, Abgleich" onClick={() => go('einstellungen/server')} />
          <MenuRow icon="shield" label="Daten & Datenschutz" sub="Export, Import, alle Daten löschen" onClick={() => go('einstellungen/daten')} />
          <MenuRow icon="settings" label="Alle Einstellungen" onClick={() => go('einstellungen/profil')} />
        </Card>
      </section>
      <p className="text-xs text-muted text-center pb-2">Version 0.9.3-test · Informations- und Planungshilfe, keine medizinische Beratung.</p>
    </div>
  )
}
