import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import type { Category } from '../domain/types'
import { Icon, type IconName } from './Icon'

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ')

const CAT_ICON: Record<Category, IconName> = {
  gemuese: 'leaf', obst: 'heart', fleisch: 'food', fisch: 'fish', milch: 'cup', getreide: 'grain', nuesse: 'grain', oele: 'drop', gewuerze: 'leaf', getraenke: 'cup', sonstige: 'pot',
}
/** Linien-Icon je Lebensmittelkategorie (statt Emojis, einheitliche Icon-Sprache). */
export function CatIcon({ category, size = 18 }: { category: Category; size?: number }) {
  return <Icon name={CAT_ICON[category]} size={size} className="shrink-0" />
}

export function Card({ children, className, onClick }: { children: ReactNode; className?: string; onClick?: () => void }) {
  return <div onClick={onClick} className={cx('rounded-[1.5rem] bg-paper border border-line shadow-(--shadow-card) p-4 sm:p-5 min-w-0', onClick && 'cursor-pointer hover:shadow-(--shadow-lift) active:scale-[.995] transition', className)}>{children}</div>
}

export function Btn({ variant = 'primary', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'soft' | 'danger' }) {
  const v = {
    primary: 'bg-white text-black hover:bg-white/85 active:translate-y-px',
    soft: 'bg-moss text-forest-dark hover:bg-sand',
    ghost: 'bg-paper text-forest hover:bg-moss/60 border border-sand',
    danger: 'bg-danger text-[#1a0805] hover:opacity-90',
  }[variant]
  return <button {...p} className={cx('inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 font-semibold transition disabled:opacity-40 disabled:cursor-not-allowed min-h-11', v, className)} />
}

export function Chip({ active, onClick, children, tone = 'default', title }: { active?: boolean; onClick?: () => void; children: ReactNode; tone?: 'default' | 'danger' | 'warn'; title?: string }) {
  const t = active
    ? tone === 'danger' ? 'bg-danger/10 border-danger text-danger' : 'bg-moss border-forest text-forest-dark'
    : 'bg-paper border-sand text-ink/80 hover:border-olive'
  const Tag = onClick ? 'button' : 'span'
  return <Tag type={onClick ? 'button' : undefined} title={title} onClick={onClick} aria-pressed={onClick ? !!active : undefined}
    className={cx('inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm transition min-h-11 whitespace-nowrap', t)}>{children}</Tag>
}

export function Field({ label, hint, children, error }: { label: string; hint?: string; children: ReactNode; error?: string }) {
  return (
    <label className="block">
      <span className="block text-sm font-medium mb-1">{label}</span>
      {children}
      {hint && !error && <span className="block text-xs text-muted mt-1">{hint}</span>}
      {error && <span className="block text-xs text-danger mt-1" role="alert">{error}</span>}
    </label>
  )
}
export const inputCls = 'w-full rounded-2xl border border-sand bg-field px-3.5 py-2.5 min-h-11 focus:border-forest outline-none'

export function NumInput({ value, onChange, min, max, step = 1, ...rest }: { value: number | undefined; onChange: (n: number | undefined) => void; min?: number; max?: number; step?: number } & Record<string, unknown>) {
  return <input {...rest} type="number" inputMode="decimal" className={inputCls} value={value ?? ''} min={min} max={max} step={step}
    onChange={e => { const v = e.target.value; onChange(v === '' ? undefined : Number(v)) }} />
}

export function Sheet({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    const focusable = () => [...(box.current?.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])') ?? [])].filter(e => e.offsetParent !== null)
    box.current?.focus({ preventScroll: true })
    const h = (e: KeyboardEvent) => {
      if ([...document.querySelectorAll('[role=dialog]')].at(-1) !== box.current?.parentElement) return   // darüber liegt ein weiteres Blatt
      if (e.key === 'Escape') return onClose()
      if (e.key !== 'Tab') return
      const f = focusable(); if (!f.length) return e.preventDefault()
      const first = f[0], last = f[f.length - 1], cur = document.activeElement
      if (e.shiftKey && (cur === first || cur === box.current)) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && cur === last) { e.preventDefault(); first.focus() }
    }
    window.addEventListener('keydown', h)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', h); document.body.style.overflow = prev; opener?.isConnected && opener.focus({ preventScroll: true }) }
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-ink/40 backdrop-blur-[2px]" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div ref={box} tabIndex={-1} onClick={e => e.stopPropagation()} className={cx('outline-none sheet bg-cream w-full max-h-[92vh] overflow-y-auto rounded-t-[2rem] sm:rounded-[2rem] p-5 sm:p-6 safe-b', wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-2xl">{title}</h2>
          <button onClick={onClose} aria-label="Schließen" className="h-10 w-10 rounded-full bg-moss text-forest-dark grid place-items-center"><Icon name="close" size={20} /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function Ring({ value, max, label, sub, className = 'w-40 h-40' }: { value: number; max: number; label: string; sub: string; className?: string }) {
  const r = 52, c = 2 * Math.PI * r, p = Math.min(1, max ? value / max : 0)
  return (
    <svg viewBox="0 0 130 130" className={`${className} shrink-0`} role="img" aria-label={`${label} ${sub}`}>
      <circle cx="65" cy="65" r={r} fill="none" stroke="#2a2d31" strokeWidth="11" />
      <circle cx="65" cy="65" r={r} fill="none" stroke="#35e07a" strokeWidth="11" strokeLinecap="round" strokeDasharray={`${c * p} ${c}`} transform="rotate(-90 65 65)" style={{ transition: 'stroke-dasharray .6s ease' }} />
      <text x="65" y="63" textAnchor="middle" fontSize="22" fontWeight="700" fill="#f4f4f1">{label}</text>
      <text x="65" y="82" textAnchor="middle" fontSize="10" fill="#a1a6ab">{sub}</text>
    </svg>
  )
}

export function Bar({ label, value, max, color, unit = 'g' }: { label: string; value: number; max: number; color: string; unit?: string }) {
  const p = max ? Math.min(100, (value / max) * 100) : 0
  return (
    <div>
      <div className="flex justify-between text-sm"><span className="font-medium">{label}</span><span className="text-muted">{Math.round(value)} {unit} / {Math.round(max)} {unit}</span></div>
      <div className="h-2.5 rounded-full bg-sand/60 mt-1 overflow-hidden"><div className="h-full rounded-full transition-all duration-500" style={{ width: `${p}%`, background: color }} /></div>
    </div>
  )
}

export function PageTitle({ title, sub, right }: { title: string; sub?: string; right?: ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-3 mb-5">
      <div className="min-w-0"><h1 className="text-[1.9rem] leading-tight sm:text-4xl text-forest-dark">{title}</h1>{sub && <p className="text-muted mt-1 text-[15px]">{sub}</p>}</div>
      {right}
    </div>
  )
}

export function Notice({ level, children }: { level: 'error' | 'warn' | 'info'; children: ReactNode }) {
  const t = { error: 'bg-danger/10 border-danger/40 text-danger', warn: 'bg-warn/15 border-warn/40 text-warn', info: 'bg-moss/60 border-olive/40 text-forest-dark' }[level]
  return <div role={level === 'error' ? 'alert' : undefined} className={cx('rounded-2xl border px-4 py-3 text-sm break-words', t)}>{children}</div>
}

export const fmt = (n: number, d = 0) => n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d })
export const todayISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10) }
export const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']
export const WEEKDAYS_LONG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag']
export const parseISO = (iso: string) => new Date(iso + 'T00:00:00')
export const dateLabel = (iso: string) => parseISO(iso).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })


/** Segmentierte Auswahl (z. B. Tag/Woche/Monat). */
export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { id: T; label: string }[]; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-full bg-moss/70 p-1 gap-1">
      {options.map(o => (
        <button key={o.id} type="button" aria-pressed={value === o.id} onClick={() => onChange(o.id)}
          className={cx('rounded-full px-3.5 min-h-11 text-sm font-semibold whitespace-nowrap transition', value === o.id ? 'bg-forest text-[#04210f] shadow-sm' : 'text-forest-dark')}>{o.label}</button>
      ))}
    </div>
  )
}

/** Kachel mit Symbol (Schnellaktionen, Menüeinträge). */
export function Tile({ icon, label, sub, onClick, tone = 'default' }: { icon: IconName; label: string; sub?: string; onClick: () => void; tone?: 'default' | 'accent' }) {
  return (
    <button onClick={onClick} className={cx('flex items-center gap-2.5 rounded-2xl border px-3 py-1.5 text-left min-h-12 min-w-0 transition active:scale-[.98]', tone === 'accent' ? 'bg-forest text-[#04210f] border-forest shadow-(--shadow-lift)' : 'bg-paper border-line shadow-(--shadow-card)')}>
      <span className={cx('h-8 w-8 shrink-0 rounded-xl grid place-items-center', tone === 'accent' ? 'bg-white/[.06]' : 'bg-moss text-forest')}><Icon name={icon} size={18} /></span>
      <span className="min-w-0"><span className="block font-semibold text-[0.95rem] leading-tight truncate">{label}</span>
        {sub && <span className={cx('block text-[11.5px] leading-tight truncate', tone === 'accent' ? 'text-white/80' : 'text-muted')}>{sub}</span>}</span>
    </button>
  )
}

/** Listenzeile für Menüs (Mehr). */
export function MenuRow({ icon, label, sub, onClick }: { icon: IconName; label: string; sub?: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="w-full flex items-center gap-3.5 px-4 min-h-16 text-left active:bg-moss/50">
      <span className="h-10 w-10 rounded-2xl bg-moss text-forest grid place-items-center shrink-0"><Icon name={icon} size={21} /></span>
      <span className="flex-1 min-w-0"><span className="block font-semibold">{label}</span>{sub && <span className="block text-sm text-muted leading-snug line-clamp-2">{sub}</span>}</span>
      <Icon name="chevronRight" size={20} className="text-muted shrink-0" />
    </button>
  )
}

export function SectionHead({ title, action }: { title: string; action?: { label: string; onClick: () => void } }) {
  return (
    <div className="flex items-baseline justify-between mb-2.5 mt-1">
      <h2 className="text-xl">{title}</h2>
      {action && <button onClick={action.onClick} className="text-sm font-semibold text-forest inline-flex items-center justify-end gap-0.5 min-h-11 min-w-12">{action.label}<Icon name="chevronRight" size={16} /></button>}
    </div>
  )
}

export function EmptyState({ icon, title, text, action }: { icon: IconName; title: string; text: string; action?: ReactNode }) {
  return (
    <div className="text-center rounded-[1.5rem] border border-dashed border-sand bg-paper/60 px-6 py-10">
      <span className="mx-auto h-14 w-14 rounded-full bg-moss text-forest grid place-items-center mb-3"><Icon name={icon} size={28} /></span>
      <h3 className="text-xl mb-1">{title}</h3>
      <p className="text-muted max-w-sm mx-auto mb-4">{text}</p>
      {action}
    </div>
  )
}

/** Kleines Info-Symbol: zeigt die Erklärung nur bei Bedarf (statt dauerhaftem Hilfetext). */
export function InfoTip({ label = 'Info', children, className }: { label?: string; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <span className={cx('inline-flex flex-col', className)}>
      <button type="button" aria-expanded={open} aria-label={label} onClick={() => setOpen(o => !o)} data-info
        className={cx('h-11 w-11 -m-2.5 grid place-items-center rounded-full text-muted hover:text-forest', open && 'text-forest')}><Icon name="info" size={18} /></button>
      {open && <span role="note" className="block mt-2 text-xs leading-snug text-muted font-normal">{children}</span>}
    </span>
  )
}
