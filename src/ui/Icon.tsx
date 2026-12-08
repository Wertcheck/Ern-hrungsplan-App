import type { SVGProps } from 'react'

/** Einheitlicher Linien-Symbolsatz (24×24, 1.8 px Strich, currentColor). Eigene Pfade, keine externe Bibliothek. */
const P: Record<string, string> = {
  home: 'M4 11.5 12 5l8 6.5M6 10v9h12v-9M10 19v-5h4v5',
  calendar: 'M5 6h14v13H5zM5 10h14M9 4v4M15 4v4M9 14h2M13 14h2',
  chat: 'M5 5h14v10H11l-4 4v-4H5zM9 9h6M9 12h4',
  // Coach: Sprechblase mit Sparkle (eigene Pfade)
  coach: 'M6.5 4.5h11A2.5 2.5 0 0 1 20 7v7a2.5 2.5 0 0 1-2.5 2.5H12L8 20v-3.500H6.500A2.500 2.500 0 0 1 4 14V7a2.500 2.500 0 0 1 2.500-2.500zM12 7.500l.9 2.100 2.100.9-2.100.9L12 13.500l-.9-2.100L9 10.500l2.100-.9z',
  pot: 'M5 10h14v6a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3zM3.5 10h17M9 7c0-1.2 1-1.4 1-2.5M14 7c0-1.2 1-1.4 1-2.5',
  cart: 'M3.5 5H6l2 9h9l2-7H7M9.5 19h.01M16.5 19h.01',
  chart: 'M5 19V11M10 19V6M15 19v-6M20 19V9',
  menu: 'M5 7h14M5 12h14M5 17h14',
  fridge: 'M7 3h10v18H7zM7 10h10M10 6v2M10 13v3',
  leaf: 'M5 19c0-8 5-14 14-14 0 9-6 14-14 14zM5 19l7-7',
  user: 'M12 12a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM5 20c.8-3.5 3.6-5 7-5s6.2 1.5 7 5',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l1.8-1-1.5-2.6-2 .5-1.4-1.2-.3-2.1h-3l-.3 2.1-1.4 1.2-2-.5L5.2 11 7 12l-.1 1.8-1.7 1.2 1.5 2.6 2-.6 1.4 1.2.3 2h3l.3-2 1.4-1.2 2 .6 1.5-2.6-1.7-1.2z',
  shield: 'M12 4l7 3v5c0 4-3 7-7 8-4-1-7-4-7-8V7zM9 12l2 2 4-4',
  food: 'M7 4v7a2 2 0 0 0 2 2v7M11 4v7a2 2 0 0 1-2 2M9 4v5M16 20V4c-2 1.5-3 4-3 7h3',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  chevronRight: 'M9 6l6 6-6 6',
  chevronLeft: 'M15 6l-6 6 6 6',
  chevronDown: 'M6 9l6 6 6-6',
  close: 'M6 6l12 12M18 6L6 18',
  undo: 'M9 7L5 11l4 4M5 11h8a5 5 0 0 1 0 10h-2',
  send: 'M4 12l16-7-6 15-3-6z',
  mic: 'M12 4a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V7a3 3 0 0 1 3-3zM6 11a6 6 0 0 0 12 0M12 17v3',
  spark: 'M12 4l1.8 4.7L18.5 10l-4.7 1.8L12 16.5l-1.8-4.7L5.5 10l4.7-1.3zM18 16l.7 1.8 1.8.7-1.8.7L18 21l-.7-1.8-1.8-.7 1.8-.7z',
  refresh: 'M19 6v5h-5M5 18v-5h5M18.2 11A6.5 6.5 0 0 0 6.5 8M5.8 13a6.5 6.5 0 0 0 11.7 3',
  heart: 'M12 19s-7-4.3-7-9.2A3.8 3.8 0 0 1 12 8a3.8 3.8 0 0 1 7 1.8C19 14.7 12 19 12 19z',
  star: 'M12 4.5l2.2 4.6 5 .7-3.6 3.5.9 5L12 15.9l-4.5 2.4.9-5L4.8 9.800l5-.7z',
  clock: 'M12 7v5l3 2M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16z',
  trash: 'M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12M10 11v5M14 11v5',
  search: 'M11 17a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM20 20l-4-4',
  share: 'M12 15V4M8 8l4-4 4 4M5 13v6h14v-6',
  flame: 'M12 20c-3.5 0-6-2.3-6-5.5 0-3 2.5-4.5 3-8 2.5 1.5 3 3 3 4 1-.8 1.5-2 1.5-3.5 2 1.5 3.5 4 3.5 7.5 0 3.2-2.5 5.5-5 5.500z',
  scale: 'M5 5h14v14H5zM8.5 9.500a4.5 4.5 0 0 1 7 0M12 14l1.5-3',
  database: 'M5 6c0-1.1 3-2 7-2s7 .9 7 2-3 2-7 2-7-.9-7-2zM5 6v6c0 1.1 3 2 7 2s7-.9 7-2V6M5 12v6c0 1.1 3 2 7 2s7-.9 7-2v-6',
  sync: 'M5 12a7 7 0 0 1 12-4.900L19 9M19 12a7 7 0 0 1-12 4.900L5 15M19 5v4h-4M5 19v-4h4',
  alert: 'M12 4.5l9 15.500H3zM12 10v4M12 17h.01',
  info: 'M12 11v5M12 8h.01M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16z',
  drop: 'M12 4c3 4 5 6.5 5 9a5 5 0 0 1-10 0c0-2.500 2-5 5-9z',
  fish: 'M4 12c3-4 7-5 11-3l5-3v12l-5-3c-4 2-8 1-11-3zM8.500 11h.01',
  grain: 'M12 20V8M12 8c-2-.5-3-2-3-4 2 .5 3 2 3 4zM12 8c2-.5 3-2 3-4-2 .5-3 2-3 4zM12 13c-2-.5-3-2-3-4M12 13c2-.5 3-2 3-4',
  cup: 'M7 5h10l-1 14H8zM7.500 10h9',
  camera: 'M4 8h3l1.5-2h7L17 8h3v11H4zM12 16.500a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
}

export type IconName = keyof typeof P

export function Icon({ name, size = 22, className, ...rest }: { name: IconName; size?: number } & Omit<SVGProps<SVGSVGElement>, 'name'>) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className} {...rest}>
      <path d={P[name]} />
    </svg>
  )
}

/** Markenzeichen: zwei Blätter (wie im App-Icon). */
export function Logo({ size = 40 }: { size?: number }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true">
      <path d="M31 54C21 49 13 38 12 20c11 2 18 9 19 22z" fill="#2f5d2a" />
      <path d="M33 54c1-20 9-34 22-40-1 20-9 33-22 40z" fill="#3f7a34" />
    </svg>
  )
}
