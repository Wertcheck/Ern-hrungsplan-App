import { useState, type ReactNode } from 'react'
import { RECIPE_IMAGES, type RecipeImage } from '../data/recipeImages'

/** Lizenziertes Foto zum Rezept (falls vorhanden und ladbar), sonst `fallback` (Zutaten-Symbole). Lazy Loading, feste Größe gegen Layoutsprünge. */
export function RecipePhoto({ id, kind, className = '', fallback, width, height }: { id: string; kind: 'thumb' | 'hero'; className?: string; fallback: ReactNode; width?: number; height?: number }) {
  const [failed, setFailed] = useState(false)
  const img: RecipeImage | undefined = RECIPE_IMAGES[id]
  if (!img || failed) return <>{fallback}</>
  const t = kind === 'thumb'
  return (
    <img src={`${import.meta.env.BASE_URL}img/recipes/${id}${t ? '-t' : ''}.webp`} alt={t ? '' : img.alt} loading="lazy" decoding="async"
      width={width ?? (t ? 192 : 720)} height={height ?? (t ? 192 : 450)} onError={() => setFailed(true)} className={`object-cover ${className}`} />
  )
}

/** Namensnennung (bei CC BY / CC BY-SA erforderlich) – unter dem Foto im Rezept. */
export function PhotoCredit({ id, className = '' }: { id: string; className?: string }) {
  const img = RECIPE_IMAGES[id]
  if (!img) return null
  return (
    <p className={`text-[11px] text-muted leading-snug ${className}`}>
      Foto{img.match === 'ähnlich' ? ' (ähnliches Gericht)' : ''}: {img.author} · <a href={img.licenseUrl} target="_blank" rel="noopener noreferrer" className="underline">{img.license}</a> · <a href={img.page} target="_blank" rel="noopener noreferrer" className="underline">Quelle</a>
    </p>
  )
}
