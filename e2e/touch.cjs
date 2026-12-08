// Touch-Ziel-Audit (S23-Viewport 412x915): alle sichtbaren interaktiven Elemente >= 44 px (Ausnahmen: Inline-Links im Fließtext).
const { chromium } = require('playwright')
const BASE = process.argv[2] || 'http://localhost:4173'
;(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, hasTouch: true })).newPage()
  await p.goto(BASE + '/'); for (const n of [/Weiter/, /Weiter/, /Fertig/]) await p.getByRole('button', { name: n }).click()
  await p.getByRole('button', { name: /Plan erstellen/ }).click(); await p.waitForSelector('[data-testid=day-kcal]')
  let bad = 0
  for (const r of ['uebersicht', 'plan', 'rezepte', 'einkauf', 'mehr', 'fortschritt', 'kuehlschrank', 'lebensmittel', 'einstellungen/profil', 'einstellungen/ernaehrung', 'einstellungen/server', 'einstellungen/daten']) {
    await p.goto(BASE + '/#/' + r); await p.waitForTimeout(350)
    const small = await p.evaluate(() => [...document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button]')].filter(e => { const s = getComputedStyle(e); const q = e.getBoundingClientRect(); if (s.visibility === 'hidden' || s.display === 'none' || q.width === 0) return false; if (e.closest('p, li > span') && e.tagName === 'A') return false; let t = q; if (e.type === 'checkbox' || e.type === 'radio') { const l = e.closest('label'); if (l) t = l.getBoundingClientRect() }; return t.width < 44 || t.height < 44 }).map(e => { const q = e.getBoundingClientRect(); return `${e.tagName}${e.type ? '[' + e.type + ']' : ''} "${(e.getAttribute('aria-label') || e.innerText || '').trim().slice(0, 24)}" ${Math.round(q.width)}x${Math.round(q.height)}` }))
    bad += small.length; console.log((small.length ? 'FAIL ' : 'PASS ') + r + (small.length ? '  ' + small.join(' | ') : ''))
  }
  await b.close(); process.exit(bad ? 1 : 0)
})()
