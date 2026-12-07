import { useState } from 'react'
import { useStore } from '../store'
import { ALL_RECIPE_IMAGES as RECIPE_IMAGES } from '../data/photos'
import { photoTitle } from '../ui/RecipePhoto'
import { Card, MenuRow, PageTitle, fmt } from '../ui/kit'
import { Icon, Logo } from '../ui/Icon'
import { STYLE_LABEL } from '../domain/types'

/** „Mehr“: Profil, Ernährungseinstellungen, Lebensmittel, Datenschutz und Einstellungen. */
export function MorePage({ go }: { go: (p: string) => void }) {
  const { state, target } = useStore()
  const [credits, setCredits] = useState(false)
  const imgs = Object.entries(RECIPE_IMAGES)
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
      {imgs.length > 0 && (
        <section>
          <Card className="!p-0 overflow-hidden">
            <button onClick={() => setCredits(o => !o)} aria-expanded={credits} aria-controls="photo-credits" className="w-full flex items-center gap-3 px-4 min-h-14 text-left active:bg-moss/50">
              <span className="flex-1 min-w-0"><span className="block font-semibold">Bildnachweise</span><span className="block text-sm text-muted">{imgs.length} Rezeptfotos · {[...new Set(imgs.map(([, v]) => (v.license === 'Pexels License' ? 'Pexels' : 'Wikimedia Commons')))].join(' · ')}</span></span>
              <Icon name="chevronRight" size={20} className={`text-muted shrink-0 transition-transform ${credits ? 'rotate-90' : ''}`} />
            </button>
            {credits && (
              <ul id="photo-credits" className="divide-y divide-line border-t border-line text-sm">
                {imgs.map(([id, v]) => (
                  <li key={id} className="px-4 py-2.5">
                    <div className="font-medium">{state.recipes.find(r => r.id === id)?.name ?? id}{v.match === 'ähnlich' ? ' (ähnliches Gericht)' : ''}</div>
                    <div className="text-muted">„{photoTitle(v)}“ von {v.author} · <a className="underline" href={v.licenseUrl} target="_blank" rel="noopener noreferrer">{v.license}</a> · <a className="underline" href={v.page} target="_blank" rel="noopener noreferrer">Quelle</a> · zugeschnitten und verkleinert</div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </section>
      )}
      <p className="text-xs text-muted text-center pb-2">Version 0.9.7-test · Informations- und Planungshilfe, keine medizinische Beratung.</p>
    </div>
  )
}
