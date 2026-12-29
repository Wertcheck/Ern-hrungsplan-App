// Browser-Test: eigene Lebensmittel überall anlegen. Aufruf: node e2e/foods.cjs <Basis-URL> <Screenshot-Ordner>   (kein Backend nötig)
const { chromium } = require('playwright')
const BASE = process.argv[2] || 'http://localhost:4173', OUT = process.argv[3] || '/tmp'; require('fs').mkdirSync(OUT, { recursive: true })
const results = []; const check = (n, ok, x = '') => { results.push(!!ok); console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')) }
;(async () => {
  const b = await chromium.launch(), errors = [], ctx = await b.newContext({ viewport: { width: 412, height: 860 }, serviceWorkers: 'block', deviceScaleFactor: 2 }), p = await ctx.newPage()
  p.setDefaultTimeout(8000); p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => d.accept())
  const state = () => p.evaluate(() => JSON.parse(localStorage.getItem('ernaehrungsplan-state-v1'))), help = p.getByTestId('add-food-help'), ed = p.getByRole('dialog', { name: 'Lebensmittel anlegen' })
  const shot = async n => { await p.waitForTimeout(400); await p.screenshot({ path: `${OUT}/foods-${n}.png` }) }
  const fill = async (k, e, c, f) => { for (const [l, v] of [['Kalorien (kcal)', k], ['Eiweiß (g)', e], ['Kohlenhydrate, verfügbar (g)', c], ['Fett (g)', f]]) await ed.getByLabel(l).fill(String(v)) }
  await p.goto(BASE + '/'); for (const n of [/Weiter/, /Weiter/, /Fertig/]) await p.getByRole('button', { name: n }).click()
  await p.goto(BASE + '/#/lebensmittel'); const q = p.getByPlaceholder('Lebensmittel suchen…')
  await q.fill('Dinkelspaghetti'); check('Dinkelspaghetti im Katalog', await p.getByRole('button', { name: 'Dinkelspaghetti (roh)', exact: true }).count() === 1); await shot('01-dinkel')
  await q.fill('Maultaschen'); await help.getByText('Aus der amtlichen Datenbank').waitFor(); check('ohne Treffer: selbst anlegen und Datenbank-Vorschläge', await help.getByRole('button', { name: /selbst anlegen/ }).count() === 1); await shot('02-kein-treffer')
  await help.getByRole('button', { name: /selbst anlegen/ }).click(); check('Name übernommen, Speichern erst mit Nährwerten', await ed.getByLabel('Bezeichnung').inputValue() === 'Maultaschen' && await ed.getByRole('button', { name: 'Speichern' }).isDisabled()); await shot('03-formular')
  await ed.getByLabel('Kategorie').selectOption('fleisch'); check('Kategorie Fleisch setzt Herkunft Fleisch', await ed.getByLabel('Tierische Herkunft (für vegan/vegetarisch)').inputValue() === 'meat')
  await fill(210, 9, 24, 8); await ed.getByRole('button', { name: 'Speichern' }).click(); await ed.waitFor({ state: 'detached' }); check('gespeichert und angezeigt', await p.getByText(/„Maultaschen“ ist gespeichert/).count() === 1 && (await state()).foods.some(f => f.name === 'Maultaschen' && f.animal === 'meat' && f.group === 'fleisch'))
  await p.goto(BASE + '/#/kuehlschrank'); await p.locator('#fridge-q').fill('Haferjoghurt Natur'); await help.getByRole('button', { name: /selbst anlegen/ }).click(); await fill(80, 1.5, 9, 4); await ed.getByRole('button', { name: 'Speichern' }).click(); await ed.waitFor({ state: 'detached' })
  { const s = await state(), f = s.foods.find(x => x.name === 'Haferjoghurt Natur'); check('Kühlschrank: angelegt und gleich eingeräumt', f && s.pantry.includes(f.id)) }
  await p.goto(BASE + '/#/rezepte'); await p.getByRole('button', { name: 'Neu', exact: true }).click(); const rd = p.getByRole('dialog', { name: 'Rezept erstellen' }); await rd.getByLabel('Name').fill('Testpfanne'); await rd.getByPlaceholder(/Zutat suchen/).fill('Xyzgemüse'); await help.getByRole('button', { name: /selbst anlegen/ }).click()
  await p.keyboard.press('Escape'); await ed.waitFor({ state: 'detached' }); check('Zurück schließt nur das Lebensmittel-Blatt', await rd.getByLabel('Name').inputValue() === 'Testpfanne')
  await help.getByRole('button', { name: /selbst anlegen/ }).click(); await ed.getByLabel('Kategorie').selectOption('gemuese'); await fill(30, 2, 4, 0.3); await shot('04-aus-rezept'); await ed.getByRole('button', { name: 'Speichern' }).click(); await ed.waitFor({ state: 'detached' })
  check('Rezept: neue Zutat steht in der Liste', await rd.locator('li', { hasText: 'Xyzgemüse' }).count() === 1)
  await rd.getByPlaceholder(/Zutat suchen/).fill('Dinkelsp'); await rd.getByRole('button', { name: /^\+ Dinkelspaghetti/ }).click(); await rd.getByRole('button', { name: 'Speichern' }).click(); await rd.waitFor({ state: 'detached' })
  { const s = await state(), r = s.recipes.find(x => x.name === 'Testpfanne'); check('Rezept mit eigener Zutat und Dinkelspaghetti gespeichert', r && r.ingredients.length === 2 && r.ingredients.some(i => i.foodId === 'dinkelspaghetti')) }
  // Ausnahme bei Unverträglichkeit
  await p.goto(BASE + '/#/einstellungen/ernaehrung'); await p.getByText('Gluten', { exact: true }).first().locator('..').getByRole('button', { name: 'Unverträglich' }).click()
  await p.goto(BASE + '/#/lebensmittel'); await q.fill('Dinkel'); check('Gluten unverträglich: Dinkelnudeln gesperrt', await p.getByText('wird wegen Einstellungen nicht verwendet').count() === 2)
  await p.getByRole('button', { name: 'Vertrage ich' }).first().click(); await p.getByText('Ausnahme trotz Gluten').waitFor(); await shot('05-ausnahme')
  { const s = await state(); check('Ausnahme gilt nur für dieses eine Lebensmittel', s.prefs.tolerated.length === 1 && await p.getByText('wird wegen Einstellungen nicht verwendet').count() === 1, JSON.stringify(s.prefs.tolerated)) }
  await p.goto(BASE + '/#/einstellungen/ernaehrung'); const ex = p.getByRole('button', { name: /^Dinkel.*×$/ }); await ex.scrollIntoViewIfNeeded(); await shot('06-einstellungen'); await ex.click(); await ex.waitFor({ state: 'detached' }); check('Ausnahme in den Einstellungen entfernbar', (await state()).prefs.tolerated.length === 0)
  check('keine Seitenfehler', errors.length === 0, errors.join(' | ')); await b.close()
  console.log(`${results.filter(Boolean).length}/${results.length} bestanden`); process.exit(results.every(Boolean) ? 0 : 1)
})().catch(e => { console.error(e); process.exit(1) })
