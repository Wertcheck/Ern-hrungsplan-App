import { useEffect, useState } from 'react'

/** Hinweis bei fehlender Verbindung. Die App bleibt vollständig nutzbar; nur Cloud-Funktionen (KI, Sprache, Abgleich) warten. */
export function OfflineBanner() {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine))
  const [justBack, setJustBack] = useState(false)
  useEffect(() => {
    const off = () => { setOnline(false); setJustBack(false) }
    const on = () => { setOnline(true); setJustBack(true); setTimeout(() => setJustBack(false), 4000) }
    window.addEventListener('offline', off); window.addEventListener('online', on)
    return () => { window.removeEventListener('offline', off); window.removeEventListener('online', on) }
  }, [])
  if (online && !justBack) return null
  return (
    <div role="status" aria-live="polite" data-testid="offline-banner" className={online ? 'mb-3 rounded-2xl bg-moss text-forest-dark text-sm px-4 py-2' : 'mb-3 rounded-2xl bg-warn/15 text-ink text-sm px-4 py-2'}>
      {online ? 'Wieder online – KI, Sprache und Abgleich sind wieder verfügbar.' : 'Keine Verbindung. Planung, Rezepte, Einkaufsliste und Regel-Befehle funktionieren weiter; KI, Sprache und Abgleich warten auf die Verbindung.'}
    </div>
  )
}
