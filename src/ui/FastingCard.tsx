import { useEffect, useState } from 'react'
import type { Fasting } from '../domain/types'
import { durationText, fastingNow, fastingRatio } from '../domain/fasting'
import { Card, Ring } from './kit'

/** Laufender Stand des Intervallfastens (Übersicht). Rechnet nur aus Uhrzeit und Einstellung, speichert nichts. */
export function FastingCard({ fasting, onEdit }: { fasting: Fasting; onEdit: () => void }) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const tick = () => setNow(new Date()), iv = window.setInterval(tick, 15_000)
    document.addEventListener('visibilitychange', tick)
    return () => { window.clearInterval(iv); document.removeEventListener('visibilitychange', tick) }
  }, [])
  const n = fastingNow(fasting, now)
  return (
    <Card className="!p-4">
      <div className="flex justify-between items-center mb-2"><h2 className="text-lg">Intervallfasten {fastingRatio(fasting)}</h2><button onClick={onEdit} className="text-sm text-forest min-h-11 px-2 -mr-2">Ändern</button></div>
      <div className="flex gap-4 items-center" data-testid="fasting-card">
        <Ring value={n.elapsed} max={n.total} label={`${Math.floor((n.elapsed / n.total) * 100)} %`} sub={n.eating ? 'Essensfenster' : 'gefastet'} className="w-28 h-28" />
        <div className="min-w-0">
          <div className="font-semibold">{n.eating ? 'Essensfenster offen, noch' : 'Du fastest, noch'}</div>
          <div className="text-xl font-semibold tnum whitespace-nowrap">{durationText(n.left)}</div>
          <div className="text-sm text-muted">{n.eating ? `Fasten ab ${n.until} Uhr` : `Essen ab ${n.until} Uhr`}</div>
        </div>
      </div>
    </Card>
  )
}
