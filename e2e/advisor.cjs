// Browser-Test: Gespräch ohne Modell, Planänderung mit Mengen, verifizierte Übernahme, tatsächlicher Plan im Speicher, Undo.
// Aufruf: node e2e/advisor.cjs <Basis-URL> <Screenshot-Ordner>   (kein Backend nötig)
const { chromium } = require('playwright')
const BASE = process.argv[2] || 'http://localhost:4173', OUT = process.argv[3] || '/tmp'
const results = []; const check = (n, ok, x = '') => { results.push(!!ok); console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')) }
;(async () => {
  const b = await chromium.launch(); const errors = []
  const ctx = await b.newContext({ viewport: { width: 412, height: 860 } }); const p = await ctx.newPage()
  p.on('pageerror', e => errors.push('pageerror ' + e.message)); p.on('dialog', d => d.accept())
  const state = () => p.evaluate(() => JSON.parse(localStorage.getItem('ernaehrungsplan-state-v1')))
  await p.goto(BASE + '/')
  await p.getByRole('button', { name: /Weiter/ }).click(); await p.getByRole('button', { name: /Weiter/ }).click(); await p.getByRole('button', { name: /Fertig/ }).click()
  await p.getByRole('button', { name: /Plan erstellen/ }).click(); await p.waitForSelector('[data-testid=day-kcal]')
  await p.getByRole('button', { name: 'Ernährungsberater öffnen' }).click(); await p.getByRole('heading', { name: 'Ernährungsberater' }).waitFor()
  const say = async t => { await p.getByRole('textbox', { name: 'Nachricht an den Berater' }).fill(t); await p.getByRole('button', { name: 'Senden' }).click() }
  // Gespräch ohne Netz und ohne Modell; jede Antwort als dieselbe Person, nichts am Plan geändert
  await ctx.setOffline(true); const planT0 = JSON.stringify((await state()).plan), talk = []
  for (const t of ['Guten Morgen', 'Guten Abend', 'Wer bist du?', 'Was kannst du für mich tun?', 'Hilfe', 'Vielen Dank!', 'Hallo, wie geht es dir?', 'Danke für deine Hilfe', 'Bist du eine KI?', 'Schönen Abend noch', 'Tschüss']) {
    const n = (await state()).ai.chat.length; await say(t); await p.waitForFunction(k => { const c = JSON.parse(localStorage.getItem('ernaehrungsplan-state-v1')).ai.chat; return c.length >= k + 2 && c[c.length - 1].role === 'assistant' }, n, { timeout: 5000 }).catch(() => {})
    const c = (await state()).ai.chat; talk.push([t, c.length > n && c[c.length - 1].role === 'assistant' ? c[c.length - 1].content : ''])
  }
  await ctx.setOffline(false)
  check('Gespräch ohne Netz: alle Eingaben natürlich beantwortet', talk.every(([, a]) => a.length > 15 && !/Cloud-KI|keine passende Antwort|nur in der Android-App|Fehler/.test(a)), talk.filter(([, a]) => !(a.length > 15 && !/Cloud-KI|keine passende Antwort|nur in der Android-App|Fehler/.test(a))).map(x => x.join(' → ').slice(0, 160)).join(' | '))
  check('Gespräch ohne Netz: stellt sich als Ernährungsberater von James Nutrition vor, Plan unverändert', /persönlicher digitaler Ernährungsberater von James Nutrition/.test(talk[2][1]) && JSON.stringify((await state()).plan) === planT0)
  await say('Hallo'); await p.getByText(/persönlicher digitaler Ernährungsberater/).first().waitFor()
  check('Begrüßung offline, natürlich, ohne Cloud-Hinweis', !(await p.getByText(/Cloud-KI/).filter({ hasText: /brauchen/ }).count()))
  await say('Danke'); await p.getByText(/Sehr gern/).nth(1).waitFor(); check('Dank beantwortet', true)
  await say('Was gibt es zum Frühstück'); await p.getByText(/Heute steht auf deinem Plan/).waitFor(); await say('Was gibt es noch'); await p.getByText(/Heute steht außerdem auf deinem Plan/).waitFor(); check('Rückfrage „Was gibt es noch“ nennt die übrigen Mahlzeiten', true)
  await say('Was kannst du für mich planen?'); await p.getByText(/Plan für 1–31 Tage/).waitFor(); check('„Was kannst du planen?“ beantwortet', true)
  await say('Wie läuft mein Fortschritt?'); await p.getByText(/Dein Fortschritt:|zu wenig Daten für deinen Fortschritt/).waitFor(); await say('Was fehlt im Plan?'); await p.getByText(/Orientierungs/).first().waitFor()
  check('Vorschlagsfragen beantwortet, ohne technischen Vorspann', !(await p.getByText(/läuft nur in der Android-App/).count()))
  // Folgefrage, Zustimmung zu einer Rückfrage und zu einer Vorschau
  const lastText = async t => { const n = (await state()).ai.chat.length; await say(t); await p.waitForFunction(k => { const c = JSON.parse(localStorage.getItem('ernaehrungsplan-state-v1')).ai.chat; return c.length >= k + 2 && c[c.length - 1].role === 'assistant' }, n, { timeout: 5000 }).catch(() => {}); const c = (await state()).ai.chat; return c[c.length - 1] }
  await lastText('Was gibt es heute?'); check('„Und morgen?“ nennt den Plan von morgen', /^Morgen/.test((await lastText('Und morgen?')).content))
  await lastText('Füge das Lebensmittel Testriegel hinzu mit 380 Kalorien 30 g Eiweiß 35 g Kohlenhydrate 12 g Fett')
  const yes = await lastText('Ja danke'); check('„Ja danke“ beantwortet die offene Rückfrage mit einer Vorschau', yes.actions?.some(a => a.status === 'pending'), yes.content.slice(0, 80))
  const again = await lastText('Ja, passt'); check('Zustimmung im Text bei offener Vorschau: „Noch ist nichts geändert“, nichts gespeichert', /Noch ist nichts geändert/.test(again.content) && !(await state()).foods.some(f => f.name === 'Testriegel'), again.content.slice(0, 80))
  const twice = await lastText('Ja'); check('zweites „Ja“ bei offener Vorschau wirkt nicht wie eine Übernahme', /Noch ist nichts geändert/.test(twice.content), twice.content.slice(0, 80))
  const s0 = await state(); const before = JSON.stringify(s0.plan)
  await say('Ich möchte In meinem Plan zum Frühstück immer 2 Eier und 200 G Hackfleisch essen. Bitte anpassen für jeden Tag')
  await p.getByText(/Für welchen Zeitraum/).waitFor()
  await p.screenshot({ path: OUT + '/advisor-01-zeitraum.png' })
  check('vor Bestätigung ist nichts gespeichert', JSON.stringify((await state()).plan) === before)
  await p.getByRole('button', { name: /Bestätigen/ }).last().click()
  await p.getByText(/Übernommen und im Plan gespeichert/).first().waitFor({ timeout: 5000 }).catch(() => {})
  const s1 = await state(); const today = new Date().toISOString().slice(0, 10)
  const rec = s1.recipes.find(r => r.id.startsWith('custom-slot-fruehstueck'))
  check('Rezept mit 200 g Hackfleisch und 2 Eiern angelegt', rec && rec.ingredients.some(i => i.grams === 200) && rec.ingredients.length === 2, rec ? rec.name : 'kein Rezept')
  const days = s1.plan.days.filter(d => d.date >= s0.plan.days[0].date)
  check('JEDER Plan-Tag hat das Frühstück im gespeicherten Plan', rec && days.every(d => d.meals.some(m => m.slot === 'fruehstueck' && m.recipeId === rec.id)), `${days.length} Tage`)
  check('„Übernommen“ erst nach Speicherung sichtbar', await p.getByText(/Übernommen und im Plan gespeichert/).count() > 0)
  await p.screenshot({ path: OUT + '/advisor-02-uebernommen.png' })
  await p.evaluate(() => { location.hash = '#/plan' }); await p.waitForTimeout(600)
  check('Planansicht zeigt die neue Mahlzeit (Text im DOM)', await p.locator('main').getByText(/2× Hühnerei 110 g/).count() > 0)
  await p.screenshot({ path: OUT + '/advisor-03-plan.png' })
  // Anzeige gegen eine eigene Rechnung aus dem gespeicherten Stand (Gramm × Nährwert je 100 g × Portion)
  const shown = () => p.evaluate(() => { const num = t => Number(t.replace(/[^\d]/g, '')); const el = document.querySelector('[data-testid=day-kcal]'); const g = l => { const row = [...document.querySelectorAll('div')].find(d => d.children.length === 2 && d.children[0].textContent === l && / g/.test(d.children[1].textContent)); return row ? num(row.children[1].textContent.split(' g')[0]) : NaN }; return [num(el.textContent), g('Eiweiß'), g('Kohlenhydrate'), g('Fett')] })
  const own = async () => {
    const st = await state(), oilLine = await p.locator('p', { hasText: /^Öle:/ }).first().innerText(), oil = k => st.foods.find(f => f.name === (oilLine.match(new RegExp(k + ': ([^;]+)')) || [])[1]?.trim())
    const day = st.plan.days.find(d => d.date === new Date().toISOString().slice(0, 10)), sum = [0, 0, 0, 0]
    for (const m of day.meals) for (const i of st.recipes.find(r => r.id === m.recipeId).ingredients) {
      const f = i.foodId === 'oil:warm' ? oil('warm') : i.foodId === 'oil:cold' ? oil('kalt') : st.foods.find(x => x.id === i.foodId); if (!f) continue
      ;['kcal', 'protein', 'carbs', 'fat'].forEach((k, j) => { sum[j] += f[k] * i.grams / 100 * m.factor })
    }
    return sum
  }
  const v1 = await shown(), o1 = await own(), same = (a, b) => a.every((x, i) => Math.abs(x - b[i]) <= 1)
  check('Planansicht: kcal, Eiweiß, Kohlenhydrate, Fett stimmen mit eigener Rechnung überein', same(v1, o1), `${v1.join('/')} gegen ${o1.map(x => Math.round(x)).join('/')}`)
  await p.getByRole('button', { name: 'Ernährungsberater öffnen' }).click().catch(() => {})
  await p.getByRole('button', { name: 'Rückgängig' }).click()
  check('Rückgängig stellt den Plan wieder her', JSON.stringify((await state()).plan) === before)
  await p.evaluate(() => { location.hash = '#/plan' }); await p.waitForTimeout(500)
  const v0 = await shown(), o0 = await own()
  check('Planansicht nach Rückgängig: alte Mahlzeit und alte Nährwerte', same(v0, o0) && v0.join() !== v1.join() && !(await p.locator('main').getByText(/2× Hühnerei 110 g/).count()), `${v0.join('/')} gegen ${o0.map(x => Math.round(x)).join('/')}`)
  await say('Setze Milch auf die Einkaufsliste'); await p.getByText(/✓ Erledigt/).first().waitFor(); check('eigene Nachricht bleibt bei Direktbefehlen im Chat', (await state()).ai.chat.some(m => m.role === 'user' && m.content === 'Setze Milch auf die Einkaufsliste'))
  await say('Rückgängig'); await p.getByText(/Rückgängig gemacht:/).first().waitFor()
  // Speichern scheitert: „Übernommen“/„✓ Erledigt“ darf in keinem Moment erscheinen (jede DOM-Änderung wird beobachtet)
  for (const [name, brk] of [['Speicher voll', () => { Storage.prototype.setItem = () => { throw new Error('Quota') } }], ['Speicher verwirft still', () => { Storage.prototype.setItem = () => undefined }], ['Speicher gesperrt', () => { Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new Error('blocked') } }) }]]) {
    await p.reload(); await p.waitForTimeout(500)
    if (!(await p.getByRole('textbox', { name: 'Nachricht an den Berater' }).count())) await p.getByRole('button', { name: 'Ernährungsberater öffnen' }).click()
    await say('Ich möchte jeden Tag zum Frühstück zwei Eier und 200 g Hackfleisch essen. Bitte passe meinen Plan entsprechend an.')
    const ok = p.getByRole('button', { name: /Bestätigen/ }).last(); await ok.waitFor()
    await p.evaluate(() => { const cnt = () => document.body.innerText.split('Übernommen und im Plan').length + document.body.innerText.split('✓ Erledigt').length; window.__n = cnt(); window.__seen = false; new MutationObserver(() => { if (cnt() > window.__n) window.__seen = true }).observe(document.body, { childList: true, subtree: true, characterData: true }) })
    await p.evaluate(brk); await ok.click(); await p.waitForTimeout(400)
    const warned = await p.getByText(/konnte aber nicht dauerhaft gespeichert werden/).count() > 0
    await say('Setze Milch auf die Einkaufsliste'); await p.getByText(/Nicht dauerhaft gespeichert/).first().waitFor({ timeout: 4000 }).catch(() => {})
    check(`${name}: Warnung statt Erfolgsmeldung, zu keinem Zeitpunkt „Übernommen“`, warned && await p.getByText(/⚠ Nicht dauerhaft gespeichert/).count() > 0 && !(await p.evaluate(() => window.__seen)))
  }
  // Simuliertes natives Plugin: „Ja“ auf eine Rückfrage von Gemma muss mit Verlauf beim Modell ankommen
  const g = await b.newContext({ viewport: { width: 412, height: 860 } })
  await g.addInitScript(() => {
    window.__gen = []; const st = () => ({ supported: true, state: 'ready', loaded: true, modelPresent: true, modelBytes: 6e8, partialBytes: 0, freeDiskBytes: 1e10, availRamBytes: 6e9, totalRamBytes: 12e9, lowMemory: false })
    const names = ['status', 'load', 'unload', 'generate', 'cancelGenerate', 'download', 'cancelDownload', 'deleteModel']
    window.androidBridge = { postMessage() {} }
    window.Capacitor = { PluginHeaders: [{ name: 'LocalLlm', methods: [...names.map(name => ({ name, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'callback' }] }, { name: 'App', methods: [{ name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'callback' }, { name: 'exitApp', rtype: 'promise' }] }], nativeCallback: () => 'cb',
      nativePromise: async (pl, method, o) => { if (pl !== 'LocalLlm') throw new Error('fehlt'); if (method !== 'generate') return st(); window.__gen.push(o.messages); return { text: /persönliche digitale Ernährungsberater/.test(JSON.stringify(o.messages)) ? 'Möchtest du eine Idee für ein schnelles Curry?' : '{"type":"none"}', ms: 5 } } }
    const k = 'james-local-model'; localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k) || '{}'), enabled: true }))
  })
  const saved = s0; const q = await g.newPage(); q.on('pageerror', e => errors.push('gemma ' + e.message))
  await q.goto(BASE + '/'); await q.evaluate(s => localStorage.setItem('ernaehrungsplan-state-v1', JSON.stringify({ ...s, ai: { ...s.ai, chat: [] } })), saved); await q.reload()
  await q.getByRole('button', { name: 'Ernährungsberater öffnen' }).click()
  const ask = async t => { const n = await q.evaluate(() => window.__gen.length); await q.getByRole('textbox', { name: 'Nachricht an den Berater' }).fill(t); await q.getByRole('button', { name: 'Senden' }).click(); await q.waitForTimeout(1500); return q.evaluate(k => window.__gen.slice(k), n) }
  const first = await ask('Ist Kaffee gesund?'); check('Gemma (simuliert) beantwortet eine freie Frage', first.length > 0 && await q.getByText(/schnelles Curry/).count() > 0, `${first.length} Aufrufe`)
  for (const t of ['Ja', 'Ja danke', 'Nein']) { const c = await ask(t); check(`„${t}“ auf die Rückfrage von Gemma: genau ein Aufruf, mit Verlauf`, c.length === 1 && c[0].some(x => /Curry/.test(x.content)) && c[0][c[0].length - 1].content === t, `${c.length} Aufrufe`) }
  // Eine ältere Karte zu bestätigen oder zu verwerfen lässt eine andere offene Rückfrage bestehen
  for (const btn of ['Bestätigen', 'Verwerfen']) {
    await ask('Plane 7 Tage'); await ask('Ändere mein Kalorienziel'); await q.getByRole('button', { name: new RegExp(btn) }).first().click(); await q.waitForTimeout(400)
    await ask('2000'); const l = await q.evaluate(() => { const c = JSON.parse(localStorage.getItem('ernaehrungsplan-state-v1')).ai.chat; return c[c.length - 1] })
    check(`andere Karte: ${btn} – die Kalorien-Rückfrage bleibt offen, „2000“ ergibt eine Vorschau`, l.actions?.some(a => a.status === 'pending' && /2\.?000/.test(JSON.stringify(a))), l.content.slice(0, 90))
    await q.getByRole('button', { name: /Verwerfen/ }).last().click(); await q.waitForTimeout(300)
  }
  await g.close()
  check('keine Seitenfehler', errors.length === 0, errors.join(' | ').slice(0, 300))
  await b.close(); process.exit(results.every(Boolean) ? 0 : 1)
})()
