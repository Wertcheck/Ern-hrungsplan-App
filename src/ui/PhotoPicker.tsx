import { useRef, useState } from 'react'
import { addPhoto } from '../recipePhotos'
import { hasBuiltinPhoto } from './RecipePhoto'
import { Btn, Notice } from './kit'
import { Icon } from './Icon'

/** Eigenes Rezeptfoto aufnehmen, wählen, austauschen oder entfernen (dann erscheint wieder das mitgelieferte Bild, falls vorhanden). */
export function PhotoPicker({ recipeId, photo, onChange }: { recipeId: string; photo?: string; onChange: (photo: string | null) => void }) {
  const cam = useRef<HTMLInputElement>(null), gal = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const builtin = hasBuiltinPhoto(recipeId)
  const pick = async (el: HTMLInputElement) => {
    const f = el.files?.[0]; el.value = ''; if (!f) return
    setBusy(true); setErr('')
    try { onChange(await addPhoto(f)) } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <div data-testid="photo-picker">
      <p className="text-sm font-medium mb-1.5">{photo || builtin ? 'Foto austauschen' : 'Foto hinzufügen'}</p>
      <div className="flex flex-wrap gap-2">
        <Btn variant="soft" disabled={busy} onClick={() => cam.current?.click()}><Icon name="camera" size={18} />Kamera</Btn>
        <Btn variant="soft" disabled={busy} onClick={() => gal.current?.click()}>Galerie</Btn>
        {photo && <Btn variant="ghost" disabled={busy} onClick={() => { setErr(''); onChange(null) }}>{builtin ? 'Originalbild' : 'Foto entfernen'}</Btn>}
      </div>
      {busy && <p role="status" className="text-sm text-muted mt-2">Foto wird vorbereitet …</p>}
      {err && <div className="mt-2"><Notice level="error">{err}</Notice></div>}
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden aria-label="Foto aufnehmen" onChange={e => void pick(e.currentTarget)} />
      <input ref={gal} type="file" accept="image/*" hidden aria-label="Foto aus der Galerie" onChange={e => void pick(e.currentTarget)} />
    </div>
  )
}
