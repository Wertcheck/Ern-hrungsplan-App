/**
 * Eigene Rezeptfotos. Im App-Zustand steht nur die Foto-ID (`Recipe.photo`), die Bilddaten liegen in IndexedDB:
 * localStorage wäre mit wenigen Fotos voll. Ein Foto wird nie überschrieben – Austauschen erzeugt eine neue ID, deshalb
 * funktioniert „Rückgängig“ auch hier. Nicht mehr benutzte Fotos räumt der Start auf (`cleanupPhotos`).
 * Die Fotos bleiben auf dem Gerät: kein Abgleich mit dem Server, keine Übergabe an eine KI; in der Sicherung sind sie enthalten.
 */
import { useEffect, useState } from 'react'

export const PHOTO_ID = /^p-[a-z0-9]{8,40}$/
const DB = 'james-photos', STORE = 'photos', MAX_EDGE = 1280, MAX_FILE = 60 * 1024 * 1024, MAX_IMPORT = 3 * 1024 * 1024, DAY = 86_400_000
interface Row { id: string; blob: Blob; at: number }

const newId = () => `p-${Date.now().toString(36)}${[...crypto.getRandomValues(new Uint8Array(6))].map(b => b.toString(36).padStart(2, '0')).join('')}`

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { keyPath: 'id' }) }
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); r.onblocked = () => rej(new Error('blockiert'))
  })
}
async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open()
  try {
    return await new Promise((res, rej) => {
      const t = db.transaction(STORE, mode), q = run(t.objectStore(STORE))
      t.oncomplete = () => res(q ? q.result : undefined); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error)
    })
  } finally { db.close() }
}

/** Foto verkleinern und neu kodieren; dabei entfallen alle Metadaten (auch der Aufnahmeort). `<img>` statt createImageBitmap: schont bei sehr großen Kamerafotos den Speicher. */
async function shrink(file: Blob): Promise<Blob> {
  const url = URL.createObjectURL(file), img = new Image()
  try {
    await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('Dieses Bildformat kann die App nicht lesen. Bitte ein JPEG-, PNG- oder WebP-Bild wählen.')); img.src = url })
    const w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, MAX_EDGE / Math.max(w, h))
    if (!w || !h) throw new Error('Das Bild ist leer oder beschädigt.')
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k))
    const g = c.getContext('2d'); if (!g) throw new Error('Das Bild konnte nicht verarbeitet werden.')
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height)
    const out = await new Promise<Blob | null>(res => c.toBlob(res, 'image/jpeg', 0.85))
    if (!out) throw new Error('Das Bild konnte nicht verarbeitet werden.')
    return out
  } finally { URL.revokeObjectURL(url) }
}

/** Nimmt ein Foto auf und liefert seine ID; Fehler haben eine Meldung für den Nutzer. */
export async function addPhoto(file: File): Promise<string> {
  if (file.type && !file.type.startsWith('image/')) throw new Error('Bitte ein Bild wählen.')
  if (file.size > MAX_FILE) throw new Error('Das Bild ist zu groß (max. 60 MB).')
  const blob = await shrink(file), id = newId()
  try { await tx('readwrite', s => s.put({ id, blob, at: Date.now() } satisfies Row)) } catch { throw new Error('Das Foto konnte nicht gespeichert werden. Ist noch Speicherplatz frei?') }
  void navigator.storage?.persist?.().catch(() => undefined)
  urls.set(id, URL.createObjectURL(blob))
  return id
}

// ---- Anzeige
const urls = new Map<string, string>()
const load = async (id: string): Promise<string | null> => {
  const hit = urls.get(id); if (hit) return hit
  const row = await tx<Row | undefined>('readonly', s => s.get(id)).catch(() => undefined)
  if (!row) return null
  if (!urls.has(id)) urls.set(id, URL.createObjectURL(row.blob))
  return urls.get(id)!
}
/** Bildadresse; `undefined` = wird geladen, `null` = kein eigenes Foto (oder auf diesem Gerät nicht vorhanden). */
export function usePhotoUrl(id: string | undefined): string | null | undefined {
  const [got, setGot] = useState<{ id: string; url: string | null } | null>(null)
  useEffect(() => { let on = true; if (id && !urls.has(id)) void load(id).then(url => { if (on) setGot({ id, url }) }); return () => { on = false } }, [id])
  return !id ? null : urls.get(id) ?? (got?.id === id ? got.url : undefined)
}

// ---- Aufräumen, Löschen
/** Alle Foto-IDs im Zustand, einschließlich der Vorher-Werte im Änderungsprotokoll (für „Rückgängig“). */
export const photoRefs = (state: unknown): Set<string> => new Set([...JSON.stringify(state).matchAll(/"photo":"(p-[a-z0-9]+)"/g)].map(m => m[1]))
/** Löscht Fotos ohne Bezug, die älter als ein Tag sind (jüngere können zu einem noch nicht gespeicherten Rezept gehören). */
export async function cleanupPhotos(state: unknown): Promise<void> {
  const keep = photoRefs(state), rows = (await tx<Row[]>('readonly', s => s.getAll())) ?? []
  const old = rows.filter(r => !keep.has(r.id) && Date.now() - r.at > DAY)
  if (old.length) await tx('readwrite', s => { for (const r of old) s.delete(r.id) })
}
export async function clearPhotos(): Promise<void> { for (const u of urls.values()) URL.revokeObjectURL(u); urls.clear(); await tx('readwrite', s => { s.clear() }) }

// ---- Sicherung
export type PhotoBackup = Record<string, string>
const DATA = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/
export async function toDataUrl(b: Blob): Promise<string> {
  const a = new Uint8Array(await b.arrayBuffer()); let s = ''
  for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000))
  return `data:image/jpeg;base64,${btoa(s)}`
}
/** Trennt die Fotos von den übrigen Daten einer Sicherung; ungültige Einträge werden gezählt und übergangen. */
export function splitBackup(raw: unknown): { state: unknown; photos: { id: string; blob: Blob }[]; bad: number } {
  if (!raw || typeof raw !== 'object' || !('photos' in raw)) return { state: raw, photos: [], bad: 0 }
  const { photos: p, ...state } = raw as Record<string, unknown>, photos: { id: string; blob: Blob }[] = []; let bad = 0
  for (const [id, v] of Object.entries(p && typeof p === 'object' ? p : {})) {
    const m = typeof v === 'string' && v.length < MAX_IMPORT && PHOTO_ID.test(id) ? v.match(DATA) : null
    try { if (!m) throw new Error(); photos.push({ id, blob: new Blob([Uint8Array.from(atob(m[1]), c => c.charCodeAt(0))], { type: 'image/jpeg' }) }) } catch { bad++ }
  }
  return { state, photos, bad }
}
export async function backupPhotos(state: unknown): Promise<PhotoBackup> {
  const out: PhotoBackup = {}, refs = photoRefs(state); if (!refs.size) return out
  for (const r of (await tx<Row[]>('readonly', s => s.getAll())) ?? []) if (refs.has(r.id)) out[r.id] = await toDataUrl(r.blob)
  return out
}
export async function restorePhotos(photos: { id: string; blob: Blob }[]): Promise<void> {
  if (photos.length) await tx('readwrite', s => { for (const p of photos) s.put({ ...p, at: Date.now() } satisfies Row) })
}
