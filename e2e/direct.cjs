// Browser-Test: Cloud-KI mit eigenem API-Schlüssel (Anbieter simuliert) und Mahlzeit als Aussage (S23-Befund).
// Aufruf: node e2e/direct.cjs <Basis-URL> <Screenshot-Ordner>   (kein Backend nötig, keine echte Anfrage an Anthropic)
const { chromium } = require('playwright')
const fs = require('fs')
const BASE = process.argv[2] || 'http://localhost:4173', OUT = process.argv[3] || '/tmp'; fs.mkdirSync(OUT, { recursive: true })
const results = []; const check = (n, ok, x = '') => { results.push(!!ok); console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')) }
const KEY = 'sk-ant-api03-E2ETESTE2ETESTE2ETEST', cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
const sse = (text, tool) => {
  const ev = [{ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 900, output_tokens: 1 } } }]
  const add = (cb, d) => { const index = ev.filter(e => e.type === 'content_block_start').length; ev.push({ type: 'content_block_start', index, content_block: cb }, { type: 'content_block_delta', index, delta: d }, { type: 'content_block_stop', index }) }
  if (text) add({ type: 'text', text: '' }, { type: 'text_delta', text })
  if (tool) add({ type: 'tool_use', id: 't', name: 'propose_actions', input: {} }, { type: 'input_json_delta', partial_json: JSON.stringify(tool) })
  ev.push({ type: 'message_delta', delta: { stop_reason: tool ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 50 } }, { type: 'message_stop' })
  return ev.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('')
}
;(async () => {
  const b = await chromium.launch(), errors = [], logs = []
  const ctx = await b.newContext({ viewport: { width: 412, height: 860 }, serviceWorkers: 'block', deviceScaleFactor: 2 }), p = await ctx.newPage()
  p.on('pageerror', e => errors.push(e.message)); p.on('console', m => logs.push(m.text())); p.on('dialog', d => d.accept())
  let reply = () => ({ status: 200, body: sse('ok') }); const calls = []
  const err = (status, message) => ({ status, body: JSON.stringify({ type: 'error', error: { type: 'x', message } }), type: 'application/json' })
  await ctx.route('https://api.anthropic.com/**', r => {
    const q = r.request(); if (q.method() === 'OPTIONS') return r.fulfill({ status: 200, headers: cors })
    calls.push({ url: q.url(), body: q.postData() ? JSON.parse(q.postData()) : null })
    if (q.headers().authorization !== `Bearer ${KEY}`) return r.fulfill({ status: 401, headers: cors, contentType: 'application/json', body: err(401, 'invalid').body })
    if (q.url().includes('/v1/models')) return r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ type: 'model', id: 'claude-haiku-5-5', display_name: 'Haiku', created_at: '2026-01-01T00:00:00Z' }) })
    const x = reply(); return r.fulfill({ status: x.status, headers: { ...cors, 'x-should-retry': 'false' }, contentType: x.type || 'text/event-stream', body: x.body })
  })
  const state = () => p.evaluate(() => JSON.parse(localStorage.getItem('ernaehrungsplan-state-v1')))
  const today = new Date().toISOString().slice(0, 10), snack = async () => { const s = await state(), m = s.plan.days.find(d => d.date === today).meals.find(x => x.slot === 'snack'); return s.recipes.find(r => r.id === m?.recipeId) }
  await p.goto(BASE + '/')
  await p.getByRole('button', { name: /Weiter/ }).click(); await p.getByRole('button', { name: /Weiter/ }).click(); await p.getByRole('button', { name: /Fertig/ }).click()
  await p.getByRole('button', { name: /Plan erstellen/ }).click(); await p.waitForSelector('[data-testid=day-kcal]')
  const openChat = async () => { await p.goto(BASE + '/#/uebersicht'); await p.reload(); await p.getByRole('button', { name: 'Ernährungsberater öffnen' }).click(); await p.getByRole('heading', { name: 'Ernährungsberater' }).waitFor() }
  const say = async t => {
    const n = (await state()).ai.chat.length; await p.getByRole('textbox', { name: 'Nachricht an den Berater' }).fill(t); await p.getByRole('button', { name: 'Senden' }).click()
    await p.waitForFunction(k => { const c = JSON.parse(localStorage.getItem('ernaehrungsplan-state-v1')).ai.chat; return c.length >= k + 2 && c[c.length - 1].role === 'assistant' }, n, { timeout: 8000 }); await p.getByRole('button', { name: 'Senden' }).waitFor()
    return (await state()).ai.chat.slice(n + 1)
  }
  const confirmLast = async () => { await p.getByRole('button', { name: /Bestätigen/ }).last().click(); await p.waitForTimeout(400) }

  // 1) Originalsätze vom S23 – ganz ohne KI
  await openChat()
  const a1 = (await say('Als Snack nehme ich hundert Gramm Maiscorn Flex und fünfzig Gramm Wildheiden Mit Circa hundert fünfzig Milliliter Mandelmilch'))[0]
  check('Snack-Satz sofort verstanden, Vorschau statt Rückfrage', a1.actions?.some(a => a.status === 'pending') && /Verstanden als/.test(a1.content), a1.content.slice(0, 120))
  await p.waitForTimeout(300); await p.screenshot({ path: OUT + '/direct-01-snack.png' }); await confirmLast()
  const r1 = await snack(); check('Snack steht im gespeicherten Plan', r1 && ['cornflakes', 'blaubeeren', 'mandeldrink'].every(f => r1.ingredients.some(i => i.foodId === f)), r1?.name)
  const a2 = (await say('Mein heutiger Snack sind Mais Cornflakes mit Wildheidelbeeren und Mandelmilch'))[0]
  check('ohne Mengen: gezielte Rückfrage', /Wie viel davon/.test(a2.content), a2.content.slice(0, 100))
  await say('80 g, 60 g und 200 ml'); await confirmLast()
  const r2 = await snack(); check('Antwort „80 g, 60 g und 200 ml“ landet im Plan', r2?.ingredients.some(i => i.foodId === 'cornflakes' && i.grams === 80), r2?.name)
  check('bis hier keine Anfrage an den Anbieter', calls.length === 0)

  // 2) Schlüssel eintragen
  const card = p.getByTestId('direct-ai'), settings = async () => { await p.goto(BASE + '/#/einstellungen/server'); await p.reload(); await card.waitFor() }; await settings()
  await card.getByLabel(/Claude-API-Schlüssel/).fill('sk-proj-falsch'); await card.getByRole('button', { name: /Speichern/ }).click(); check('fremder Schlüssel wird abgewiesen', await card.getByText(/kein Claude-API-Schlüssel/).count() === 1 && calls.length === 0)
  await card.getByLabel(/Claude-API-Schlüssel/).fill(KEY); await card.getByRole('button', { name: /Speichern/ }).click(); await card.getByText('Verbindung zu Claude steht.').waitFor()
  check('Schlüssel gespeichert, Feld geleert, Wert nirgends sichtbar', !(await p.content()).includes(KEY) && await card.getByLabel(/Claude-API-Schlüssel/).inputValue() === '')
  await card.scrollIntoViewIfNeeded(); await p.screenshot({ path: OUT + '/direct-02-einstellungen.png' })
  await openChat(); const before = calls.length; await say('Erzähl mir etwas über Fermentation'); check('ohne Einwilligung geht nichts an den Anbieter', calls.length === before)
  await settings(); await card.getByRole('button', { name: /Einverstanden/ }).click(); await p.waitForTimeout(300)
  await card.scrollIntoViewIfNeeded(); await p.screenshot({ path: OUT + '/direct-03-aktiv.png' })

  // 3) Antwort und Vorschlag über die Cloud
  await openChat(); reply = () => ({ status: 200, body: sse('Fermentation macht Lebensmittel haltbar.') })
  const c1 = (await say('Erzähl mir etwas über Fermentation'))[0]; check('Cloud antwortet nach Einwilligung (Schlüssel überlebt Neuladen)', /haltbar/.test(c1.content) && c1.provider === 'anthropic', c1.content)
  check('Schlüssel nicht im Anfragetext', !JSON.stringify(calls.map(c => c.body)).includes(KEY))
  reply = () => ({ status: 200, body: sse('Ich habe Heidelbeeren verstanden.', { proposals: [{ type: 'set_slot_foods', slot: 'snack', items: [{ food_name: 'Blaubeeren', grams: 120 }], dates: [today] }, { type: 'set_restriction', allergen: 'milch', severity: null }] }) })
  const c2 = (await say('Gleich gönne ich mir hundertzwanzig Gramm von diesen blauen Beeren zwischendurch'))[0]
  check('Vorschlag als Vorschau, unerlaubte Aktion abgelehnt', c2.actions?.filter(a => a.status === 'pending').length === 1 && c2.actions.some(a => a.status === 'rejected'), JSON.stringify(c2.actions?.map(a => a.status)))
  check('Lebensmittelliste ging als Kontext mit', /food_catalog/.test(calls.at(-1).body.system) )
  await p.waitForTimeout(300); await p.screenshot({ path: OUT + '/direct-04-vorschlag.png' }); await confirmLast()
  const r3 = await snack(); check('bestätigter Cloud-Vorschlag steht im Plan', r3?.ingredients.length === 1 && r3.ingredients[0].grams === 120, r3?.name)
  reply = () => err(400, 'Your credit balance is too low ' + KEY)
  const c3 = await say('Erzähl mir etwas über Umami'); await p.waitForTimeout(500); const all = (await state()).ai.chat.slice(-2)
  check('Fehler verständlich, lokaler Berater springt ein', /Guthaben/.test(JSON.stringify(all)) && all.at(-1).provider === 'local', JSON.stringify(c3.map(x => x.error)))

  // Katalogfrage (S23-Originalsatz): Antwort aus dem Katalog, keine Anfrage an den Anbieter
  await settings(); const pre = calls.length; await openChat(); const c4 = (await say('Befinden sich Dinkelspaghetti im Lebensmittelkatalog'))[0]
  check('Katalogfrage wird aus dem Katalog beantwortet, ohne Cloud', /^Ja, „Dinkelspaghetti \(roh\)“/.test(c4.content) && c4.provider === 'local' && calls.slice(pre).every(c => !c.body), c4.content)
  await p.waitForTimeout(300); await p.screenshot({ path: OUT + '/direct-05-katalog.png' })

  // 4) Schlüssel bleibt privat und lässt sich löschen
  check('Schlüssel nicht im App-Zustand und nicht in der Konsole', !JSON.stringify(await state()).includes('sk-ant') && !logs.join().includes('sk-ant'))
  await settings(); await card.getByRole('button', { name: 'Schlüssel löschen' }).click(); await card.getByText('Schlüssel gelöscht.').waitFor()
  check('Löschen entfernt den Schlüssel vollständig', !(await p.evaluate(() => JSON.stringify(localStorage))).includes('sk-ant'))
  check('keine Seitenfehler', errors.length === 0, errors.join(' | ')); await b.close()
  console.log(`${results.filter(Boolean).length}/${results.length} bestanden`); process.exit(results.every(Boolean) ? 0 : 1)
})().catch(e => { console.error(e); process.exit(1) })
