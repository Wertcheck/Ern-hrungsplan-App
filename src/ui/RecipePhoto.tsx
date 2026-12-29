import { useState, type ReactNode } from 'react'
import { ALL_RECIPE_IMAGES as RECIPE_IMAGES, isOwnImage } from '../data/photos'
import type { RecipeImage } from '../data/recipeImages'
import { usePhotoUrl } from '../recipePhotos'

export const hasBuiltinPhoto = (id: string): boolean => !!RECIPE_IMAGES[id]

/** Eigenes Foto des Nutzers, sonst lizenziertes Foto zum Rezept (falls vorhanden und ladbar), sonst `fallback` (Zutaten-Symbole). Lazy Loading, feste Größe gegen Layoutsprünge. */
export function RecipePhoto({ id, photo, kind, className = '', fallback, width, height }: { id: string; photo?: string; kind: 'thumb' | 'hero'; className?: string; fallback: ReactNode; width?: number; height?: number }) {
  const [failedId, setFailedId] = useState<string | null>(null)
  const failed = failedId === id, own = usePhotoUrl(photo), [badOwn, setBadOwn] = useState<string | null>(null)
  const img: RecipeImage | undefined = RECIPE_IMAGES[id]
  const t = kind === 'thumb'
  if (photo && own === undefined) return <div aria-hidden className={`bg-moss/50 ${className}`} style={width ? { width, height } : undefined} />
  if (photo && own && badOwn !== photo) return <img src={own} data-own-photo alt={t ? '' : 'Eigenes Foto des Rezepts'} loading="lazy" decoding="async" width={width} height={height} onError={() => setBadOwn(photo)} style={width ? { width, height } : undefined} className={`object-cover ${className}`} />
  if (!img || failed) return <>{fallback}</>
  return (
    <img src={`${import.meta.env.BASE_URL}img/recipes/${id}${t ? '-t' : ''}.webp`} alt={t ? '' : img.alt} loading="lazy" decoding="async"
      width={width ?? (t ? 192 : 720)} height={height ?? (t ? 192 : 450)} onError={() => setFailedId(id)} className={`object-cover ${className}`} />
  )
}

/** Titel der Quelldatei (Commons: ohne „File:“ und Endung) – für die Namensnennung. */
export const photoTitle = (img: RecipeImage) => img.title.replace(/^File:/, '').replace(/\.(jpe?g|png|webp|tiff?)$/i, '').replace(/_/g, ' ')

/** Namensnennung (bei CC BY / CC BY-SA erforderlich): Titel, Urheber, Lizenz, Quelle und Änderungshinweis – unter dem Foto im Rezept. */
export function PhotoCredit({ id, photo, className = '' }: { id: string; photo?: string; className?: string }) {
  const img = RECIPE_IMAGES[id], own = usePhotoUrl(photo)
  if (photo && own !== null) return <p className={`text-xs text-muted leading-snug ${className}`}>Eigenes Foto</p>
  if (!img) return null
  if (isOwnImage(img)) return <p className={`text-xs text-muted leading-snug ${className}`}>Eigenes 3D-Bild, kein Foto</p>
  return (
    <p className={`text-xs text-muted leading-snug ${className}`}>
      Foto{img.match === 'ähnlich' ? ' (ähnliches Gericht)' : ''}: „{photoTitle(img)}“ von {img.author} · <a href={img.licenseUrl} target="_blank" rel="noopener noreferrer" className="underline">{img.license}</a> · <a href={img.page} target="_blank" rel="noopener noreferrer" className="underline">Quelle</a> · zugeschnitten, verkleinert, Farben angepasst
    </p>
  )
}
