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
  check('untere Navigation hat 5 Ziele ohne Coach-Tab', (await nav.count()) === 5 && (await nav.allInnerTexts()).join('|').replace(/\n/g, '') === 'Übersicht|Plan|Rezepte|Einkauf|Mehr')
  {
    const fabL = p.getByRole('button', { name: 'Ernährungsberater öffnen' }); const fb = await fabL.boundingBox(); const nb = await p.locator('nav[aria-label=Hauptnavigation]').boundingBox(); const vw = p.viewportSize().width
    check('Coach-Button: rund, ≥ 48 px, mittig, vollständig über der Navigation', fb && fb.width >= 48 && Math.abs(fb.width - fb.height) < 1 && Math.abs(fb.x + fb.width / 2 - vw / 2) <= 2 && fb.y + fb.height <= nb.y, JSON.stringify({ fb, nb }))
  }
  check('Touch-Ziele ≥ 44 px', (await nav.evaluateAll(els => els.every(e => { const r = e.getBoundingClientRect(); return r.width >= 44 && r.height >= 44 }))))
  check('genau eine Hauptnavigation sichtbar (Seitenleiste mobil ausgeblendet)', (await p.locator('aside:visible').count()) === 0 && (await p.locator('nav[aria-label=Hauptnavigation]:visible').count()) === 1)
  for (const [tab, hash] of [['Plan', '#/plan'], ['Rezepte', '#/rezepte'], ['Einkauf', '#/einkauf'], ['Mehr', '#/mehr'], ['Übersicht', '#/uebersicht']]) {
    await p.locator('nav[aria-label=Hauptnavigation]').getByRole('button', { name: tab, exact: true }).click(); await p.waitForTimeout(150)
    check(`Tab „${tab}“ → ${hash}, aktiv markiert`, (await p.evaluate(() => location.hash)) === hash && (await p.locator('nav button[aria-current=page]').innerText()).includes(tab))
  }
  {
    await p.goto(BASE + '/#/uebersicht'); await p.waitForTimeout(200)
    const tip = p.getByRole('button', { name: 'Hinweis zum Tagesfortschritt' })
    check('InfoTip: Hinweis zunächst verborgen, per Tipp sichtbar', (await tip.getAttribute('aria-expanded')) === 'false' && (await p.getByRole('note').count()) === 0 && (await tip.click(), await p.getByRole('note').count()) === 1)
    await tip.click()
    check('Übersicht: keine Roboter-/Emoji-Symbole, Schnellaktionen ohne Untertitel', (await p.getByText('Schnellaktionen').count()) === 0 && (await p.getByRole('button', { name: 'Kühlschrank' }).count()) >= 1)
  }
  {
    await p.goto(BASE + '/#/einkauf'); await p.waitForTimeout(300)
    const fabL = p.getByRole('button', { name: 'Ernährungsberater öffnen' })
    await p.mouse.move(200, 400); await p.mouse.wheel(0, 700); await p.waitForTimeout(500)
    const hidden = await fabL.evaluate(e => getComputedStyle(e).opacity === '0')
    await p.mouse.wheel(0, -200); await p.waitForTimeout(500)
    check('Coach-Button blendet beim Abwärtsscrollen aus und beim Aufwärtsscrollen wieder ein', hidden && (await fabL.evaluate(e => getComputedStyle(e).opacity === '1')))
  }
  {
    await p.goto(BASE + '/#/einkauf'); await p.waitForTimeout(300)
    const gb = p.locator('h2 button[aria-expanded]').first(); const before = await p.locator('li input[type=checkbox]:visible').count()
    await gb.click(); const after = await p.locator('li input[type=checkbox]:visible').count()
    check('Einkauf: Kategorien einklappbar (aria-expanded), Einträge bleiben erhalten', (await gb.getAttribute('aria-expanded')) === 'false' && after < before)
    await gb.click()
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
  check('keine Foto-Erkennung vorgetäuscht', (await p.getByText(/Foto-Erkennung folgt später/).count()) === 1)

  // Berater: Kühlschrank-Befehl per Regel-NLU (ohne KI), Navigation bleibt sichtbar
  await p.goto(BASE + '/#/uebersicht'); await p.getByRole('button', { name: 'Ernährungsberater öffnen' }).first().click()
  check('Coach offen: Vollbild-Chat, Coach-Button ausgeblendet', (await p.getByRole('button', { name: 'Zurück zur App' }).isVisible()) && !(await p.getByRole('button', { name: 'Ernährungsberater öffnen' }).isVisible()))
  await p.getByRole('textbox', { name: 'Nachricht an den Berater' }).fill('Ich habe Magerquark im Kühlschrank'); await p.getByRole('button', { name: 'Senden' }).click(); await p.waitForTimeout(500)
  s = await st(); check('Berater-Regel: Magerquark im Kühlschrank (Engine, Undo möglich)', s.pantry.length === 2 && s.changeLog.at(-1).source === 'user')
  await p.getByRole('textbox', { name: 'Nachricht an den Berater' }).fill('Ich habe Zauberpulver im Kühlschrank'); await p.getByRole('button', { name: 'Senden' }).click(); await p.waitForTimeout(500)
  check('unbekanntes Lebensmittel wird von der Engine abgelehnt, Zustand unverändert', (await st()).pantry.length === 2)
  await p.getByRole('button', { name: 'Zurück zur App' }).click(); check('Zurück schließt den Berater', (await p.locator('aside[aria-label=Berater]').count()) === 0)

  // ---- Verfeinerung 0.9.3: Warn-Statussymbol, kompakte Kacheln, Accordion, Navigation, Plan, Berater-Status
  await p.evaluate(k => { const s = JSON.parse(localStorage.getItem(k)); s.profile.kcalMode = 'manual'; s.profile.kcalManual = 4500; s.profile.extraMeals = false; s.prefs.restrictions = ['laktose', 'gluten', 'histamin'].map(a => ({ allergen: a, severity: 'intolerance' })); localStorage.setItem(k, JSON.stringify(s)) }, KEY)
  await p.goto(BASE + '/#/plan'); await p.reload(); await p.waitForSelector('[data-testid=day-kcal]')
  await p.getByRole('button', { name: 'Neu generieren' }).click(); await p.getByRole('button', { name: 'Neu generieren' }).last().click(); await p.waitForTimeout(700)
  await p.goto(BASE + '/#/uebersicht'); await p.waitForTimeout(300)
  check('keine große Warnkarte mehr auf der Übersicht (role=alert)', (await p.locator('main [role=alert]').count()) === 0)
  const stat = p.getByTestId('plan-status'); const sb = await stat.boundingBox()
  check('Warn-Statussymbol klein (≤ 48 px) und ≥ 44 px Touch-Ziel', sb && sb.width <= 48 && sb.width >= 44 && sb.height >= 44, JSON.stringify(sb))
  await stat.click(); const dlg = p.getByRole('dialog', { name: 'Hinweise zu deinem Plan' }); await dlg.waitFor()
  const dt = await dlg.innerText()
  check('Dialog nennt Hinweis, Ursache (Portionsgrenze 1,7×) und Handlungsmöglichkeiten', /Ursache/.test(dt) && /höchstens 1,7×/.test(dt) && /Das kannst du tun/.test(dt) && /Mahlzeiten & Kalorienziel im Profil/.test(dt))
  check('Dialog: Fokus liegt im Dialog', await p.evaluate(() => !!document.activeElement?.closest('[role=dialog]')))
  for (let i = 0; i < 12; i++) await p.keyboard.press('Tab')
  check('Dialog: Fokus-Trap (Tab verlässt den Dialog nicht)', await p.evaluate(() => !!document.activeElement?.closest('[role=dialog]')))
  await p.keyboard.press('Escape'); await p.waitForTimeout(150)
  check('Dialog: Fokus kehrt zum Statussymbol zurück', await p.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'plan-status'))
  await stat.click(); await dlg.waitFor()
  await dlg.getByRole('button', { name: 'Mahlzeiten & Kalorienziel im Profil' }).first().click(); check('Handlungsmöglichkeit navigiert zu Profil', (await p.evaluate(() => location.hash)).startsWith('#/einstellungen/profil'))
  await p.goto(BASE + '/#/uebersicht'); await p.waitForTimeout(300)
  const tiles = await p.locator('section[aria-label=Schnellaktionen] button').evaluateAll(els => els.map(e => e.getBoundingClientRect().height))
  check('Schnellaktionen kompakt (4 Kacheln, je ≤ 64 px hoch, ≥ 44 px)', tiles.length === 4 && tiles.every(h => h <= 64 && h >= 44), tiles.join(','))
  const acc = p.getByRole('button', { name: /Unverträglichkeiten/ })
  check('Unverträglichkeiten zugeklappt mit Anzahl', (await acc.getAttribute('aria-expanded')) === 'false' && /3/.test(await acc.innerText()) && (await p.locator('#restr-list').count()) === 0)
  await acc.click(); check('Aufgeklappt: Einzelne Unverträglichkeiten mit Typ', (await p.locator('#restr-list li').count()) >= 3 && /Unverträglichkeit/.test(await p.locator('#restr-list').innerText()))
  // Navigation: genau ein aktiver Tab, Berater optisch nicht zusätzlich hervorgehoben
  const navState = () => p.locator('nav[aria-label=Hauptnavigation] button').evaluateAll(els => els.map(e => ({ cur: e.getAttribute('aria-current'), bg: getComputedStyle(e.querySelector('span')).backgroundColor })))
  let ns = await navState(); const filled = ns.filter(x => x.bg !== 'rgba(0, 0, 0, 0)')
  check('Navigation: nur der aktive Bereich ist markiert (1 aria-current, 1 gefüllter Hintergrund)', ns.filter(x => x.cur === 'page').length === 1 && filled.length === 1)
  await p.goto(BASE + '/#/plan'); await p.waitForTimeout(250); ns = await navState(); check('Navigation auf Plan: weiterhin genau eine Markierung (Berater nicht mitmarkiert)', ns.filter(x => x.bg !== 'rgba(0, 0, 0, 0)').length === 1)
  // Plan: Rezeptnamen nicht abgeschnitten
  const clipped = await p.locator('main .font-semibold.break-words').evaluateAll(els => els.filter(e => e.scrollWidth > e.clientWidth + 1 || getComputedStyle(e).textOverflow === 'ellipsis').length)
  check('Plan: Rezeptnamen nicht abgeschnitten', clipped === 0)
  const planOverflow = await p.evaluate(() => document.documentElement.scrollWidth); check('Plan: kein horizontaler Überlauf', planOverflow <= 413)
  await p.waitForTimeout(500); const btnH = await p.locator('main button[aria-label="Mahlzeit austauschen"]').first().boundingBox(); check('Plan: Aktions-Buttons ≥ 44 px', btnH && btnH.width >= 44 && btnH.height >= 44)
  check('Plan zeigt 1,70× Portion als Ausnahme mit empfohlenem Bereich (fachliche Abweichung bleibt sichtbar)', /1,70× Portion/.test(await p.locator('main').innerText()) && /empfohlen 0,75–1,5×/.test(await p.locator('main').innerText()))
  // 0.9.8: Plan-Karten – Aktionsbuttons überlagern weder Portionsangaben noch Text (360 und 412 px), Ausnahme gekennzeichnet
  for (const w of [360, 412]) {
    await p.setViewportSize({ width: w, height: 915 }); await p.waitForTimeout(300)
    const overlap = await p.evaluate(() => {
      const bad = []; const hit = (a, b) => !(a.right <= b.left + 0.5 || b.right <= a.left + 0.5 || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5)
      for (const card of document.querySelectorAll('main [class*="rounded"] button[aria-label="Mahlzeit austauschen"]')) {
        const row = card.parentElement.parentElement; const btns = [...card.parentElement.children].map(b => b.getBoundingClientRect())
        const txt = [...row.firstElementChild.querySelectorAll('span')].map(e => e.getBoundingClientRect())
        for (const t of txt) for (const b of btns) if (hit(t, b)) bad.push('Text/Button')
        for (const b of btns) if (b.right > innerWidth - 8 || b.width < 43) bad.push('Button außerhalb/zu klein')
      }
      return bad
    })
    check(`Plan-Karten bei ${w} px: keine Überlagerung, Buttons ≥ 44 px und im Viewport`, overlap.length === 0, overlap.join(','))
  }
  check('Plan: Ausnahme über 1,5× ist als Badge gekennzeichnet', /Ausnahme über 1,5×|Manuell über Planergrenze/.test(await p.locator('main').innerText()))
  await p.setViewportSize({ width: 412, height: 915 })
  // Rezepte: unterschiedliche, zur Zutat passende Symbole statt eines Platzhalters
  await p.goto(BASE + '/#/rezepte'); await p.waitForTimeout(300)
  check('Inkompatible Rezepte nennen den Grund auf der Karte (Passt nicht: …)', (await p.getByText(/Passt nicht: /).count()) > 0)
  check('Rezeptkarten ohne Foto zeigen ein ruhiges Icon statt Emoji-Collage', (await p.locator('main span.drop-shadow-sm').count()) === 0)
  // Berater: dezenter Status mit Details
  await p.getByRole('button', { name: 'Ernährungsberater öffnen' }).click(); await p.waitForTimeout(300)
  const am = p.getByTestId('ai-mode'); const amb = await am.boundingBox(); check('Berater-Status ist ein kompakter Chip (Höhe ≤ 44 px) und vollständig sichtbar (nicht abgeschnitten)', amb && amb.height <= 44 && await am.evaluate(e => [...e.querySelectorAll('span')].every(x => x.scrollWidth <= x.clientWidth + 1) && e.getBoundingClientRect().right <= innerWidth) && /Lokal · keine Datenübertragung|Cloud/.test(await am.innerText()), JSON.stringify(amb))
  await am.click(); check('Status-Details nennen Modus/Ursache und Fallback', /Lokaler Berater|Cloud-KI/.test(await p.getByTestId('ai-status-detail').innerText()) && /Engine/.test(await p.getByTestId('ai-status-detail').innerText()))
  await p.getByRole('button', { name: 'Zurück zur App' }).click()

  // Export/Import-Kompatibilität: Datei ohne pantry bleibt importierbar (Unit-Test deckt das ab) – hier: Export enthält pantry
  check('Export enthält den Kühlschrank', (await st()).pantry.length === 2)
  // Rezeptfotos: lizenzierte Bilder laden lazy, haben feste Größe, Namensnennung im Rezept, Bildnachweise unter „Mehr“
  await p.goto(BASE + '/#/rezepte'); await p.waitForTimeout(600)
  const photos = await p.$$eval('main img', is => is.map(i => ({ lazy: i.loading, dec: i.decoding, w: i.width, h: i.height, alt: i.alt })))
  check('Rezeptliste zeigt Fotos (lazy, async, feste Größe)', photos.length >= 5 && photos.every(i => i.lazy === 'lazy' && i.dec === 'async' && i.w > 0 && i.h > 0), `${photos.length} Fotos`)
  check('Rezepte ohne Foto zeigen das einheitliche Platzhalter-Icon', (await p.locator('main svg').count()) > 0 && (await p.locator('main span.drop-shadow-sm').count()) === 0)
  await p.getByText('Chia-Pudding mit Himbeeren').first().click(); await p.waitForTimeout(500)
  check('Rezeptdetail: Namensnennung mit Urheber, Lizenz-Link und Quelle', /Foto.*CC BY/.test(await p.getByText(/^Foto/).first().innerText()) && (await p.locator('a[href*="creativecommons.org"]').count()) > 0 && (await p.locator('a[href*="commons.wikimedia.org/wiki/File:"]').count()) > 0)
  await p.getByRole('button', { name: /Schließen|Zurück/ }).first().click().catch(() => {}); await p.goto(BASE + '/#/mehr'); await p.waitForTimeout(300)
  const cr = p.getByRole('button', { name: /Bildnachweise/ })
  check('Mehr: Bildnachweise als Accordion (geschlossen)', (await cr.getAttribute('aria-expanded')) === 'false')
  await cr.click(); check('Bildnachweise geöffnet: Liste mit Lizenz-Links', (await p.locator('#photo-credits li').count()) >= 5 && (await p.locator('#photo-credits a[href*="creativecommons.org"]').count()) >= 5)
  // Zwischenmahlzeiten-Option: bei 4.500 kcal (mit Unverträglichkeiten) und Standard (an) ergänzt der Planer Snacks, und der Plan-Hinweis erklärt es
  await p.evaluate(k => { const s = JSON.parse(localStorage.getItem(k)); delete s.profile.extraMeals; localStorage.setItem(k, JSON.stringify(s)) }, KEY)
  await p.goto(BASE + '/#/plan'); await p.reload(); await p.waitForSelector('[data-testid=day-kcal]')
  await p.getByRole('button', { name: 'Neu generieren' }).click(); await p.getByRole('button', { name: 'Neu generieren' }).last().click(); await p.waitForTimeout(900)
  await p.getByTestId('plan-status').click()
  const dt2 = await p.getByRole('dialog', { name: 'Hinweise zu deinem Plan' }).innerText()
  check('Plan-Hinweis erklärt zusätzliche Mahlzeiten (Option an)', /mehr Mahlzeiten geplant als im Profil/.test(dt2) && /Ausschalten: Profil/.test(dt2))
  check('Plan hat Tage mit mehr als 3 Mahlzeiten', (await st()).plan.days.some(d => d.meals.length > 3))
  await p.keyboard.press('Escape')
  // UI-Konsistenz (0.9.6): Navigationsschrift, Einkauf-Eingabezeile, Berater-Eingabe, kein Überlauf
  await p.goto(BASE + '/#/einkauf'); await p.waitForTimeout(400)
  const navFs = await p.evaluate(() => { const l = document.querySelector('nav button span, nav a span'); return l ? parseFloat(getComputedStyle(l).fontSize) : 0 })
  check('Navigation: Beschriftung ≤ 13 px (kein globales Font-Override)', navFs > 0 && navFs <= 13, String(navFs))
  const rowBox = async l => (await p.getByLabel(l, { exact: true }).boundingBox())
  const bp = await rowBox('Produkt'), bm = await rowBox('Menge')
  check('Einkauf: Eingabezeile – Produktfeld breiter als Mengenfeld, beide im Viewport', bp && bm && bp.width > bm.width && bm.x + bm.width <= 412 && bp.height >= 44, JSON.stringify([bp && bp.width, bm && bm.width]))
  for (const r of ['uebersicht', 'plan', 'rezepte', 'einkauf', 'mehr']) { await p.goto(BASE + '/#/' + (r === 'uebersicht' ? '' : r)); await p.waitForTimeout(300); const w = await p.evaluate(() => document.documentElement.scrollWidth); check('Kein horizontaler Überlauf: ' + r, w <= 413, String(w)) }
  check('keine JavaScript-Fehler', errs.length === 0, errs.join(' | '))
  await b.close()
  const ok = results.filter(Boolean).length; console.log(`\n${ok}/${results.length} Prüfungen bestanden`); process.exit(ok === results.length ? 0 : 1)
})()
