import { useState, type ReactNode } from 'react'
import { ALL_RECIPE_IMAGES as RECIPE_IMAGES, isOwnImage } from '../data/photos'
import type { RecipeImage } from '../data/recipeImages'

/** Lizenziertes Foto zum Rezept (falls vorhanden und ladbar), sonst `fallback` (Zutaten-Symbole). Lazy Loading, feste Größe gegen Layoutsprünge. */
export function RecipePhoto({ id, kind, className = '', fallback, width, height }: { id: string; kind: 'thumb' | 'hero'; className?: string; fallback: ReactNode; width?: number; height?: number }) {
  const [failedId, setFailedId] = useState<string | null>(null)
  const failed = failedId === id
  const img: RecipeImage | undefined = RECIPE_IMAGES[id]
  if (!img || failed) return <>{fallback}</>
  const t = kind === 'thumb'
  return (
    <img src={`${import.meta.env.BASE_URL}img/recipes/${id}${t ? '-t' : ''}.webp`} alt={t ? '' : img.alt} loading="lazy" decoding="async"
      width={width ?? (t ? 192 : 720)} height={height ?? (t ? 192 : 450)} onError={() => setFailedId(id)} className={`object-cover ${className}`} />
  )
}

/** Titel der Quelldatei (Commons: ohne „File:“ und Endung) – für die Namensnennung. */
export const photoTitle = (img: RecipeImage) => img.title.replace(/^File:/, '').replace(/\.(jpe?g|png|webp|tiff?)$/i, '').replace(/_/g, ' ')

/** Namensnennung (bei CC BY / CC BY-SA erforderlich): Titel, Urheber, Lizenz, Quelle und Änderungshinweis – unter dem Foto im Rezept. */
export function PhotoCredit({ id, className = '' }: { id: string; className?: string }) {
  const img = RECIPE_IMAGES[id]
  if (!img) return null
  if (isOwnImage(img)) return <p className={`text-xs text-muted leading-snug ${className}`}>Eigenes 3D-Bild, kein Foto</p>
  return (
    <p className={`text-xs text-muted leading-snug ${className}`}>
      Foto{img.match === 'ähnlich' ? ' (ähnliches Gericht)' : ''}: „{photoTitle(img)}“ von {img.author} · <a href={img.licenseUrl} target="_blank" rel="noopener noreferrer" className="underline">{img.license}</a> · <a href={img.page} target="_blank" rel="noopener noreferrer" className="underline">Quelle</a> · zugeschnitten, verkleinert, Farben angepasst
    </p>
  )
}
