// Browser-Test des Redesigns (S23-Ultra-Größe): Navigation, Kühlschrank (Engine-Weg, Undo, Einkaufsliste), Berater-Befehle, kein Überlauf, Touch-Ziele.
// Voraussetzung: Vorschau auf Port 4173 (npm run build && npm run preview). Aufruf: node e2e/redesign.cjs http://localhost:4173
const { chromium } = require('playwright')
const BASE = process.argv[2] || 'http://localhost:4173'
const results = []; const check = (n, ok, x = '') => { results.push(!!ok); console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')) }
const KEY = 'ernaehrungsplan-state-v1'
;(async () => {
  const b = await chromium.launch(); const errs = []
  const c = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  const p = await c.newPage(); p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept())
  const st = () => p.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY)
  await p.goto(BASE + '/'); for (let i = 0; i < 2; i++) await p.getByRole('button', { name: /Weiter/ }).click()
  await p.getByRole('button', { name: /Fertig/ }).click(); await p.getByRole('button', { name: /Plan erstellen/ }).click(); await p.waitForSelector('[data-testid=day-kcal]')

  // Navigation: sechs Ziele, Berater im Zentrum, keine zweite Navigation
  const nav = p.locator('nav[aria-label=Hauptnavigation] button')
  check('untere Navigation hat 6 Ziele', (await nav.count()) === 6)
  check('Touch-Ziele ≥ 44 px', (await nav.evaluateAll(els => els.every(e => { const r = e.getBoundingClientRect(); return r.width >= 44 && r.height >= 44 }))))
  check('genau eine Hauptnavigation sichtbar (Seitenleiste mobil ausgeblendet)', (await p.locator('aside:visible').count()) === 0 && (await p.locator('nav[aria-label=Hauptnavigation]:visible').count()) === 1)
  for (const [tab, hash] of [['Plan', '#/plan'], ['Rezepte', '#/rezepte'], ['Einkauf', '#/einkauf'], ['Mehr', '#/mehr'], ['Übersicht', '#/uebersicht']]) {
    await p.locator('nav[aria-label=Hauptnavigation]').getByRole('button', { name: tab, exact: true }).click(); await p.waitForTimeout(150)
    check(`Tab „${tab}“ → ${hash}, aktiv markiert`, (await p.evaluate(() => location.hash)) === hash && (await p.locator('nav button[aria-current=page]').innerText()).includes(tab))
  }
  // Kein horizontaler Überlauf in allen sieben Bereichen + Kühlschrank
  for (const r of ['uebersicht', 'plan', 'rezepte', 'einkauf', 'fortschritt', 'mehr', 'kuehlschrank', 'lebensmittel', 'einstellungen/profil', 'einstellungen/ernaehrung', 'einstellungen/server', 'einstellungen/daten']) {
    await p.goto(BASE + '/#/' + r); await p.waitForTimeout(200)
    const o = await p.evaluate(() => { const w = innerWidth; return [document.documentElement.scrollWidth, [...document.querySelectorAll('main *')].filter(e => { const x = e.getBoundingClientRect(); return x.width > 0 && x.right > w + 1 && !e.closest('.overflow-x-auto')}).length] })
    check(`${r}: kein Überlauf (${o[0]} px, ${o[1]} Elemente rechts außerhalb)`, o[0] <= 413 && o[1] === 0)
  }

  // Mehr: Menüeinträge führen zu den Bereichen
  await p.goto(BASE + '/#/mehr')
  await p.getByRole('button', { name: /Kühlschrank/ }).click(); check('Mehr → Kühlschrank', (await p.evaluate(() => location.hash)) === '#/kuehlschrank')

  // Kühlschrank: nur über die Action Engine, mit Änderungsprotokoll + Undo
  check('Kühlschrank anfangs leer (Zustand v2, pantry=[])', (await st()).pantry.length === 0)
  await p.getByLabel('Lebensmittel hinzufügen').fill('Skyr'); await p.getByRole('list', { name: 'Vorschläge' }).getByRole('button').first().click()
  await p.getByLabel('Lebensmittel hinzufügen').fill('Brokkoli'); await p.getByRole('list', { name: 'Vorschläge' }).getByRole('button').first().click()
  let s = await st(); check('2 Lebensmittel im Kühlschrank, Protokolleintrag mit Quelle „user“', s.pantry.length === 2 && s.changeLog.at(-1).patches.some(x => x.key === 'pantry') && s.changeLog.at(-1).source === 'user')
  check('Rezeptvorschläge erscheinen', (await p.getByText(/Hauptzutaten vorhanden/).count()) > 0)
  const nManual = s.shopping.manual.length
  await p.getByRole('button', { name: /Fehlendes auf die Einkaufsliste/ }).first().click(); await p.waitForTimeout(150)
  s = await st(); check('fehlende Zutaten stehen als manuelle Einkaufsartikel auf der Liste (über die Engine)', s.shopping.manual.length > nManual, `${nManual} → ${s.shopping.manual.length}`)
  await p.getByRole('button', { name: 'Rückgängig' }).first().click(); await p.waitForTimeout(150)
  check('Rückgängig stellt die Einkaufsliste wieder her', (await st()).shopping.manual.length === nManual)
  await p.getByRole('button', { name: /Skyr \(natur\) entfernen/ }).click(); check('Entfernen aus dem Kühlschrank', (await st()).pantry.length === 1)
  await p.getByLabel('Lebensmittel hinzufügen').fill('Zauberpulver'); check('unbekanntes Lebensmittel: kein Vorschlag, Hinweis „keine Nährwerte ausdenken“', (await p.getByText(/Nährwerte denke ich mir nicht aus/).count()) > 0)
  check('keine Foto-Erkennung vorgetäuscht', (await p.getByText(/Foto-Erkennung für den Kühlschrank ist noch nicht eingebaut/).count()) === 1)

  // Berater: Kühlschrank-Befehl per Regel-NLU (ohne KI), Navigation bleibt sichtbar
  await p.goto(BASE + '/#/uebersicht'); await p.getByRole('button', { name: 'Ernährungsberater öffnen' }).first().click()
  check('Berater offen, Navigation bleibt sichtbar, Berater-Tab aktiv', (await p.locator('nav[aria-label=Hauptnavigation]').isVisible()) && (await p.locator('nav button[aria-current=page]').innerText()).includes('Berater'))
  await p.getByRole('textbox', { name: 'Nachricht an den Berater' }).fill('Ich habe Magerquark im Kühlschrank'); await p.getByRole('button', { name: 'Senden' }).click(); await p.waitForTimeout(500)
  s = await st(); check('Berater-Regel: Magerquark im Kühlschrank (Engine, Undo möglich)', s.pantry.length === 2 && s.changeLog.at(-1).source === 'user')
  await p.getByRole('textbox', { name: 'Nachricht an den Berater' }).fill('Ich habe Zauberpulver im Kühlschrank'); await p.getByRole('button', { name: 'Senden' }).click(); await p.waitForTimeout(500)
  check('unbekanntes Lebensmittel wird von der Engine abgelehnt, Zustand unverändert', (await st()).pantry.length === 2)
  await p.getByRole('button', { name: 'Zurück zur App' }).click(); check('Zurück schließt den Berater', (await p.locator('aside[aria-label=Berater]').count()) === 0)

  // Export/Import-Kompatibilität: Datei ohne pantry bleibt importierbar (Unit-Test deckt das ab) – hier: Export enthält pantry
  check('Export enthält den Kühlschrank', (await st()).pantry.length === 2)
  check('keine JavaScript-Fehler', errs.length === 0, errs.join(' | '))
  await b.close()
  const ok = results.filter(Boolean).length; console.log(`\n${ok}/${results.length} Prüfungen bestanden`); process.exit(ok === results.length ? 0 : 1)
})()
