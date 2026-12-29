// Browser-Test: eigene Rezeptfotos (neu, Standardrezept, austauschen, entfernen, rückgängig, Neuladen, Sicherung, Löschen).
// Aufruf: node e2e/photos.cjs <Basis-URL> <Screenshot-Ordner>   (kein Backend nötig)
const { chromium } = require('playwright')
const fs = require('fs'), path = require('path')
const BASE = process.argv[2] || 'http://localhost:4173', OUT = process.argv[3] || '/tmp'; fs.mkdirSync(OUT, { recursive: true })
const results = []; const check = (n, ok, x = '') => { results.push(!!ok); console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')) }
const IMG = n => path.join(__dirname, '../public/img/recipes', n)
;(async () => {
  const b = await chromium.launch(), errors = []
  const ctx = await b.newContext({ viewport: { width: 412, height: 860 }, serviceWorkers: 'block', deviceScaleFactor: 2, acceptDownloads: true }), p = await ctx.newPage()
  p.setDefaultTimeout(8000); p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => d.accept())
  const state = () => p.evaluate(() => JSON.parse(localStorage.getItem('ernaehrungsplan-state-v1')))
  const count = () => p.evaluate(() => new Promise((res, rej) => { const r = indexedDB.open('james-photos', 1); r.onupgradeneeded = () => r.result.createObjectStore('photos', { keyPath: 'id' }); r.onsuccess = () => { const q = r.result.transaction('photos').objectStore('photos').getAll(); q.onsuccess = () => { r.result.close(); res(q.result.map(x => ({ id: x.id, size: x.blob.size, type: x.blob.type }))) } }; r.onerror = () => rej(r.error) }))
  const go = async h => { await p.goto(BASE + '/#/' + h); await p.reload() }
  const dlg = p.getByRole('dialog'), own = dlg.locator('img[data-own-photo]'), gallery = () => dlg.getByLabel('Foto aus der Galerie')
  const srcOf = async () => { await own.waitFor(); await p.waitForFunction(() => { const i = document.querySelector('[role=dialog] img[data-own-photo]'); return i && i.complete && i.naturalWidth > 0 }); return own.getAttribute('src') }
  const change = async () => { await dlg.getByRole('button', { name: /^Foto (ändern|hinzufügen)$/ }).click(); await dlg.getByTestId('photo-picker').waitFor() }
  const onboard = async () => { await p.getByRole('button', { name: /Weiter/ }).click(); await p.getByRole('button', { name: /Weiter/ }).click(); await p.getByRole('button', { name: /Fertig/ }).click() }
  const px = f => p.evaluate(async sel => { const i = document.querySelector(sel), c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; return [c.width, c.height] }, f)
  await p.goto(BASE + '/')
  await onboard()

  // Großes Testfoto mit EXIF-Drehung und Aufnahmeort-Marke erzeugen (4000 × 3000, Orientation 6)
  const jpg = Buffer.from(await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 4000; c.height = 3000; const g = c.getContext('2d'); g.fillStyle = '#c33'; g.fillRect(0, 0, 4000, 3000); g.fillStyle = '#fc3'; g.fillRect(0, 0, 2000, 3000); return c.toDataURL('image/jpeg', 0.9).split(',')[1] }), 'base64')
  const tiff = Buffer.from('49492a0008000000010012010300010000000600000000000000', 'hex'), body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff, Buffer.from('GEHEIMER-ORT')]), len = Buffer.alloc(2); len.writeUInt16BE(body.length + 2)
  const big = path.join(OUT, 'gross.jpg'); fs.writeFileSync(big, Buffer.concat([jpg.subarray(0, 2), Buffer.from([0xff, 0xe1]), len, body, jpg.subarray(2)]))
  const bad = path.join(OUT, 'kaputt.jpg'); fs.writeFileSync(bad, 'kein Bild')

  // 1) Standardrezept
  await go('rezepte'); const std = (await state()).recipes.find(r => r.id === 'r-avobrot')
  const openRecipe = async name => { await p.getByLabel('Rezepte suchen').fill(name); await p.locator('button', { hasText: name }).first().click(); await dlg.waitFor() }
  await openRecipe(std.name)
  await change(); await p.waitForTimeout(400); await p.screenshot({ path: OUT + '/photos-01-standard.png' })
  check('Kamera und Galerie angeboten', await dlg.getByRole('button', { name: 'Kamera' }).count() === 1 && await dlg.getByLabel('Foto aufnehmen').getAttribute('capture') === 'environment' && await dlg.getByRole('button', { name: 'Galerie' }).count() === 1)
  await gallery().setInputFiles(big); const u1 = await srcOf(), size = await px('[role=dialog] img[data-own-photo]')
  check('großes Foto verkleinert und richtig gedreht', size[0] === 960 && size[1] === 1280, size.join('×'))
  const raw = await p.evaluate(async u => new TextDecoder('latin1').decode(await (await fetch(u)).arrayBuffer()), u1); check('Metadaten (Aufnahmeort) entfernt', !raw.includes('GEHEIMER-ORT') && !raw.includes('Exif'))
  check('Bildnachweis zeigt „Eigenes Foto“', await dlg.getByText('Eigenes Foto', { exact: true }).count() === 1)
  await dlg.locator('img').first().scrollIntoViewIfNeeded(); await p.screenshot({ path: OUT + '/photos-02-eigenes.png' })
  const id1 = (await state()).recipes.find(r => r.id === std.id).photo
  await change(); await gallery().setInputFiles(IMG('r-apfelmandel.webp')); await p.waitForFunction(o => document.querySelector('[role=dialog] img[data-own-photo]')?.src !== o, u1); await srcOf()
  const id2 = (await state()).recipes.find(r => r.id === std.id).photo; check('Foto ausgetauscht', id1 && id2 && id1 !== id2)
  await change(); await gallery().setInputFiles(bad); await dlg.getByText(/Bildformat kann die App nicht lesen/).waitFor(); check('unlesbares Bild: Meldung, bisheriges Foto bleibt', (await state()).recipes.find(r => r.id === std.id).photo === id2)
  await go('rezepte'); await openRecipe(std.name); await srcOf(); check('Foto nach Neuladen da', true)
  await change(); await dlg.getByRole('button', { name: 'Originalbild' }).click(); await own.waitFor({ state: 'detached' }); check('Originalbild samt Nachweis wieder da', await dlg.locator('img[src*="r-avobrot"]').count() === 1 && JSON.stringify((await state()).recipes.find(r => r.id === std.id)) === JSON.stringify(std))
  await change(); await gallery().setInputFiles(IMG('r-apfelmandel.webp')); await srcOf()

  // 2) Neues Rezept
  await go('rezepte'); await p.getByRole('button', { name: /Neu/ }).first().click(); await dlg.getByLabel('Name').fill('Foto-Testgericht')
  await gallery().setInputFiles(big); await srcOf(); await p.screenshot({ path: OUT + '/photos-03-neu.png' })
  await dlg.getByPlaceholder(/Zutat suchen/).fill('Haferflocken'); await dlg.getByRole('button', { name: /^\+ Haferflocken/ }).first().click(); await dlg.getByRole('button', { name: 'Speichern' }).click(); await dlg.waitFor({ state: 'detached' })
  const neu = (await state()).recipes.find(r => r.name === 'Foto-Testgericht'); check('neues Rezept mit Foto gespeichert', /^p-/.test(neu?.photo ?? ''))
  await p.getByLabel('Rezepte suchen').fill('Foto-Test'); await p.locator('main img[data-own-photo]').first().waitFor(); await p.waitForTimeout(300); await p.screenshot({ path: OUT + '/photos-04-liste.png' }); check('Foto in der Rezeptliste', true)
  await openRecipe('Foto-Testgericht'); await dlg.getByRole('button', { name: 'Bearbeiten' }).click(); await dlg.getByRole('heading', { name: 'Rezept bearbeiten' }).waitFor(); await srcOf(); await dlg.getByLabel('Name').fill('Foto-Testgericht 2'); await dlg.getByRole('button', { name: 'Speichern' }).click(); await dlg.waitFor({ state: 'detached' })
  check('Bearbeiten behält das Foto', (await state()).recipes.find(r => r.name === 'Foto-Testgericht 2')?.photo === neu.photo)
  const rows = await count(); check('Bilddaten klein und nicht im App-Zustand', rows.length >= 3 && rows.every(r => r.type === 'image/jpeg' && r.size < 600_000) && !JSON.stringify(await state()).includes('base64'), rows.map(r => Math.round(r.size / 1024) + ' KB').join(', '))

  // 3) Sicherung, Löschen, Wiederherstellen
  await go('einstellungen/daten'); const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: /Daten exportieren/ }).click()]); const file = path.join(OUT, 'sicherung.json'); await dl.saveAs(file)
  const j = JSON.parse(fs.readFileSync(file)); check('Sicherung enthält die Fotos', !!j.photos?.[neu.photo])
  await p.getByRole('button', { name: 'Alle Daten löschen' }).click(); await p.getByRole('button', { name: /Weiter/ }).waitFor(); await p.waitForTimeout(400); check('„Alle Daten löschen“ entfernt auch die Fotos', (await count()).length === 0)
  await onboard(); await go('einstellungen/daten'); await p.locator('input[type=file][accept="application/json"]').setInputFiles(file); await p.getByText('Sicherung importiert.').waitFor()
  await go('rezepte'); await openRecipe('Foto-Testgericht 2'); await srcOf(); check('Fotos aus der Sicherung wieder da', true)
  await change(); await dlg.getByRole('button', { name: 'Foto entfernen' }).click(); await own.waitFor({ state: 'detached' }); check('eigenes Rezept: Foto entfernt', !(await state()).recipes.find(r => r.name === 'Foto-Testgericht 2').photo)
  check('keine Seitenfehler', errors.length === 0, errors.join(' | ')); await b.close()
  console.log(`${results.filter(Boolean).length}/${results.length} bestanden`); process.exit(results.every(Boolean) ? 0 : 1)
})().catch(e => { console.error(e); process.exit(1) })
