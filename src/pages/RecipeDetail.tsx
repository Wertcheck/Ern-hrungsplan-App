import { useState } from 'react'
import { PhotoCredit, RecipePhoto, hasBuiltinPhoto } from '../ui/RecipePhoto'
import { PhotoPicker } from '../ui/PhotoPicker'
import { useStore } from '../store'
import { Chip, fmt } from '../ui/kit'
import { recipeVisual } from '../ui/foodVisual'
import { Icon } from '../ui/Icon'
import { recipeMacros, resolveIngredients, macroShares } from '../domain/nutrition'
import { allergenStatus } from '../domain/rules'
import { ALLERGEN_LABEL, SLOT_LABEL, type Recipe } from '../domain/types'

/** Farbwelt je Hauptzutat für den Fallback (Zutaten-Symbole), wenn zu einem Rezept kein lizenziertes Foto vorliegt. */
const TINT: Record<string, string> = {
  gemuese: 'from-[#343d2f] to-[#2d3924]', obst: 'from-[#3a3b30] to-[#383223]', fleisch: 'from-[#393a30] to-[#363124]', fisch: 'from-[#333d38] to-[#293734]',
  milch: 'from-[#393f34] to-[#363a2c]', getreide: 'from-[#383c2f] to-[#343624]', nuesse: 'from-[#373a2f] to-[#313023]', sonstige: 'from-moss to-sand', oele: 'from-moss to-sand', gewuerze: 'from-moss to-sand', getraenke: 'from-[#343d38] to-[#2d3934]',
}
export function RecipeThumb({ r, size = 56 }: { r: Recipe; size?: number }) {
  const { ctx } = useStore()
  const v = recipeVisual(r, ctx.foods)
  const fallback = (
    <div aria-hidden className={`relative shrink-0 grid place-items-center rounded-2xl bg-gradient-to-br ${TINT[v.cat] ?? TINT.sonstige}`} style={{ width: size, height: size }}>
      <Icon name="pot" size={Math.round(size * 0.46)} className="text-forest/55" />
    </div>
  )
  return <RecipePhoto id={r.id} photo={r.photo} kind="thumb" width={size} height={size} className="shrink-0 rounded-2xl" fallback={fallback} />
}
export function RecipeHero({ r, className = '' }: { r: Recipe; className?: string }) {
  const { ctx } = useStore()
  const v = recipeVisual(r, ctx.foods)
  const fallback = (
    <div aria-hidden className={`flex flex-col items-center justify-end gap-0.5 pb-2.5 bg-gradient-to-br ${TINT[v.cat] ?? TINT.sonstige} ${className}`}>
      <Icon name="pot" size={34} className="text-forest/55" />
      <span className="text-[11px] font-medium text-forest-dark/80 px-3 text-center leading-tight line-clamp-1">{v.names.slice(0, 2).join(' · ')}</span>
    </div>
  )
  return <RecipePhoto id={r.id} photo={r.photo} kind="hero" className={`w-full ${className}`} fallback={fallback} />
}

export function RecipeDetail({ recipe, factor, onFactor, onPhoto }: { recipe: Recipe; factor: number; onFactor?: (f: number) => void; onPhoto?: (photo: string | null) => void }) {
  const [pick, setPick] = useState(false)
  const { ctx, state } = useStore()
  const persons = state.profile.persons
  const m = recipeMacros(recipe, ctx.foods, ctx.oils, factor)
  const sh = macroShares(m)
  const ings = resolveIngredients(recipe.ingredients, ctx.oils)
  const st = allergenStatus(ings, ctx.foods)
  const hasRestr = state.prefs.restrictions.length > 0
  const viol = ctx.rejected.get(recipe.id)
  return (
    <div className="space-y-4">
      <div>
        <div className="relative">
          <RecipeHero r={recipe} className="h-52 rounded-3xl" />
          {onPhoto && <button aria-expanded={pick} onClick={() => setPick(!pick)} className="absolute right-3 bottom-3 inline-flex items-center gap-1.5 rounded-full bg-paper/90 text-ink px-3.5 min-h-11 text-sm font-medium shadow-sm"><Icon name="camera" size={18} />{recipe.photo || hasBuiltinPhoto(recipe.id) ? 'Foto ändern' : 'Foto hinzufügen'}</button>}
        </div>
        <PhotoCredit id={recipe.id} photo={recipe.photo} className="mt-1 px-1" />
        {onPhoto && pick && <div className="mt-3"><PhotoPicker recipeId={recipe.id} photo={recipe.photo} onChange={x => { onPhoto(x); setPick(false) }} /></div>}
      </div>
      <div className="flex flex-wrap gap-2 items-center text-sm text-muted">
        {recipe.slots.map(s => <Chip key={s}>{SLOT_LABEL[s]}</Chip>)}<span className="inline-flex items-center gap-1"><Icon name="clock" size={15} />{recipe.minutes} Min.</span>
      </div>
      {viol && <div role="alert" className="rounded-2xl bg-danger/10 text-danger border border-danger/30 px-4 py-2 text-sm">Entspricht nicht deinen aktuellen Einstellungen: {viol}</div>}
      {onFactor && (
        <div className="flex items-center gap-3">
          <span className="text-sm font-medium">Portion</span>
          <button aria-label="Portion verkleinern" className="h-10 w-10 rounded-full bg-moss text-xl" onClick={() => onFactor(Math.max(0.5, Math.round((factor - 0.25) * 100) / 100))}>−</button>
          <span className="font-semibold w-16 text-center">{fmt(factor, 2)}×</span>
          <button aria-label="Portion vergrößern" className="h-10 w-10 rounded-full bg-moss text-xl" onClick={() => onFactor(Math.min(3, Math.round((factor + 0.25) * 100) / 100))}>+</button>
        </div>
      )}
      <div className="grid grid-cols-4 gap-2 text-center">
        {[['kcal', m.kcal, ''], ['Eiweiß', m.protein, 'g'], ['Kohlenh.', m.carbs, 'g'], ['Fett', m.fat, 'g']].map(([l, v, u]) => (
          <div key={l as string} className="rounded-2xl bg-white/[.06] border border-sand/70 py-2">
            <div className="font-serif text-xl text-forest-dark">{fmt(v as number)}<span className="text-xs">{u as string}</span></div><div className="text-xs text-muted">{l as string}</div>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted">Pro Person · Eiweiß {fmt(sh.protein)} % · Kohlenhydrate {fmt(sh.carbs)} % · Fett {fmt(sh.fat)} % · Ballaststoffe {fmt(m.fiber, 1)} g</p>
      <div>
        <h3 className="font-semibold mb-1">Zutaten {persons > 1 ? `(für ${persons} Personen)` : '(pro Person)'}</h3>
        <ul className="divide-y divide-sand/60 rounded-2xl bg-white/[.06] border border-sand/70">
          {ings.map((i, k) => {
            const f = ctx.foods.get(i.foodId)
            const g = i.grams * factor * persons
            return (
              <li key={k} className="flex justify-between px-3 py-2 text-sm">
                <span>{f?.name ?? i.foodId}{f?.category === 'oele' && <span className="text-xs text-muted"> (Öl)</span>}</span>
                <span className="text-muted">{fmt(g, g < 10 ? 1 : 0)} g{f?.unit && f.unit.label !== 'EL' ? ` ≈ ${fmt(g / f.unit.grams, 1)} ${f.unit.label}` : f?.unit ? ` ≈ ${fmt(g / f.unit.grams, 1)} EL` : ''}</span>
              </li>
            )
          })}
        </ul>
      </div>
      <div>
        <h3 className="font-semibold mb-1">Zubereitung</h3>
        <ol className="list-decimal pl-5 space-y-1 text-sm">{recipe.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
      </div>
      <div className="text-xs text-muted space-y-1">
        <p>Enthält (laut Lebensmitteldaten): {st.allergens.length ? st.allergens.map(a => ALLERGEN_LABEL[a]).join(', ') : 'keine erfassten Allergene'}.
          {st.unknown && ' ⚠ Mindestens eine Zutat hat keine verlässliche Allergeninformation – dieses Rezept gilt NICHT als allergenfrei.'}
          {hasRestr && !st.unknown && !viol && ' Mit deinen aktuellen Angaben verträglich (Richtwerte, Spuren nicht erfasst).'}</p>
        <p>Nährwerte sind Richtwerte aus den hinterlegten Lebensmitteldaten, nicht einzeln verifiziert.</p>
      </div>
    </div>
  )
}
