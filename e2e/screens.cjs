// Screenshots aller Hauptbereiche (S23-Ultra-Größe 412×915, 2×). Aufruf: node e2e/screens.cjs http://localhost:4173 <Ausgabeordner>
const { chromium } = require('playwright'), fs = require('fs')
const BASE = process.argv[2] || 'http://localhost:4173', OUT = process.argv[3] || '/tmp/screens'
fs.mkdirSync(OUT, { recursive: true })
;(async () => {
  const b = await chromium.launch()
  const c = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message))
  await p.goto(BASE + '/'); for (let i = 0; i < 2; i++) await p.getByRole('button', { name: /Weiter/ }).click()
  await p.getByRole('button', { name: /Fertig/ }).click(); await p.getByRole('button', { name: /Plan erstellen/ }).click(); await p.waitForSelector('[data-testid=day-kcal]')
  const shot = async (name, full = false) => { await p.waitForTimeout(500); await p.screenshot({ path: `${OUT}/${name}.png`, fullPage: full }) }
  for (const [name, hash] of [['uebersicht', '#/uebersicht'], ['plan', '#/plan'], ['rezepte', '#/rezepte'], ['einkauf', '#/einkauf'], ['mehr', '#/mehr'], ['fortschritt', '#/fortschritt'], ['kuehlschrank', '#/kuehlschrank'], ['lebensmittel', '#/lebensmittel'], ['einst-profil', '#/einstellungen/profil'], ['einst-ernaehrung', '#/einstellungen/ernaehrung'], ['einst-server', '#/einstellungen/server'], ['einst-daten', '#/einstellungen/daten']]) {
    await p.goto(BASE + '/' + hash); await p.waitForTimeout(300); await shot(name)
  }
  await p.goto(BASE + '/#/rezepte'); await p.waitForTimeout(300)
  await p.locator('main li, main [role=button], main button').filter({ hasText: /Lachs|Haferflocken|Bowl/ }).first().click().catch(() => {}); await shot('rezept-detail')
  await p.goto(BASE + '/#/uebersicht'); await p.getByRole('button', { name: 'Ernährungsberater öffnen' }).click(); await p.waitForTimeout(600); await shot('berater')
  // Rezepte mit Unverträglichkeit: inkompatible Rezepte dezent gekennzeichnet
  await p.evaluate(() => { const k = 'ernaehrungsplan-state-v1', st = JSON.parse(localStorage.getItem(k)); st.prefs.restrictions = ['laktose', 'gluten'].map(a => ({ allergen: a, severity: 'intolerance' })); localStorage.setItem(k, JSON.stringify(st)) })
  await p.goto(BASE + '/#/rezepte'); await p.reload(); await p.waitForTimeout(500); await shot('rezepte-unvertraeglichkeit')
  await p.goto(BASE + '/#/mehr'); await p.waitForTimeout(300)
  fs.writeFileSync(`${OUT}/errors.json`, JSON.stringify(errs)); console.log('Fehler:', errs.length); await b.close()
})()
