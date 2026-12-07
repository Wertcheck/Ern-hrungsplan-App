// Browser-Test der Android-relevanten Funktionen (Mobil-Emulation S23-Ultra-Größe): Server-Verbindung mit Token, Push-to-talk (Fake-Mikrofon,
// Mock-Transkription), Einwilligung, editierbares Transkript, Geräteabgleich zwischen zwei „Geräten“, Offline-Hinweis.
// Voraussetzung: Backend mit NUTRI_ENABLE_MOCK_PROVIDER=1 und NUTRI_AUTH_TOKENS=tester:<TOKEN>, Vorschau auf Port 4173 (leitet /api weiter).
// Aufruf: TOKEN=... node e2e/android.cjs http://localhost:4173 /tmp/e2e/android
const { chromium } = require('playwright')
const BASE = process.argv[2] || 'http://localhost:4173', OUT = process.argv[3] || '/tmp', TOKEN = process.env.TOKEN
const results = []; const check = (n, ok, x = '') => { results.push(!!ok); console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')) }
if (!TOKEN) { console.error('TOKEN fehlt'); process.exit(2) }
const KEY = 'ernaehrungsplan-state-v1'
;(async () => {
  const b = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })
  const mk = async () => { const c = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 3.5, isMobile: true, hasTouch: true, permissions: ['microphone'] }); const p = await c.newPage(); return { c, p, errors: [] } }
  const A = await mk(), B = await mk(); const errs = []
  for (const d of [A, B]) { d.p.on('pageerror', e => errs.push(e.message)); d.p.on('dialog', x => x.accept()) }
  const st = p => p.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY)
  const setup = async p => { await p.goto(BASE + '/'); await p.getByRole('button', { name: /Weiter/ }).click(); await p.getByRole('button', { name: /Weiter/ }).click(); await p.getByRole('button', { name: /Fertig/ }).click(); await p.getByRole('button', { name: /Plan erstellen/ }).click(); await p.waitForSelector('[data-testid=day-kcal]') }

  // ---- Gerät A: Einrichtung, Server-Verbindung
  await setup(A.p); await A.p.goto(BASE + '/#/einstellungen/server'); await A.p.getByRole('heading', { name: 'Server-Verbindung' }).waitFor()
  await A.p.getByLabel('Zugangs-Token').fill('falsches-token-0123456789abcdef'); await A.p.getByRole('button', { name: 'Speichern & testen' }).click()
  await A.p.getByText(/verlangt aber ein gültiges Token/).waitFor({ timeout: 15000 }); check('falsches Token wird verständlich abgewiesen', true)
  await A.p.getByLabel('Zugangs-Token').fill(TOKEN); await A.p.getByRole('button', { name: 'Speichern & testen' }).click()
  await A.p.getByText(/Verbunden und angemeldet als „tester“/).waitFor({ timeout: 15000 }); check('gültiges Token: Verbunden und angemeldet', true)
  check('Token steht nicht im App-Zustand/Export', !JSON.stringify(await st(A.p)).includes(TOKEN))

  // KI im Backend aktivieren (Test-Anbieter), wie ein Nutzer es in den Einstellungen täte
  await A.p.getByRole('button', { name: /Test-Anbieter/ }).click(); await A.p.getByLabel('KI aktivieren').check(); await A.p.getByLabel(/einverstanden/).first().check()
  await A.p.waitForFunction(() => document.body.innerText.includes('Status: aktiv'), null, { timeout: 15000 })

  // ---- Sprache: Einwilligung, Push-to-talk, Transkript
  await A.p.goto(BASE + '/#/'); await A.p.getByRole('button', { name: 'Ernährungsberater öffnen' }).click(); await A.p.getByRole('heading', { name: 'Ernährungsberater' }).waitFor()
  await A.p.getByTestId('voice-btn').waitFor({ timeout: 10000 }); check('Mikrofon-Taste sichtbar (Aufnahme möglich, Server eingerichtet)', true)
  const vb = A.p.getByTestId('voice-btn'); let box = await vb.boundingBox()
  const hold = async ms => { box = await vb.boundingBox(); await A.p.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await A.p.mouse.down(); await A.p.waitForTimeout(ms); }
  await hold(300); await A.p.mouse.up()
  await A.p.getByRole('dialog', { name: 'Sprachsteuerung aktivieren?' }).waitFor({ timeout: 5000 })
  check('ohne Einwilligung: nur Einwilligungsdialog, es wird nicht aufgenommen', (await st(A.p)).ai.voiceConsent !== true && (await A.p.getByTestId('voice-status').count()) === 0)
  await A.p.screenshot({ path: OUT + '/and-01-consent.png' })
  await A.p.getByRole('dialog', { name: 'Sprachsteuerung aktivieren?' }).getByRole('button', { name: 'Einverstanden' }).click(); check('Einwilligung wird getrennt gespeichert', (await st(A.p)).ai.voiceConsent === true)
  await hold(1500); check('während des Haltens: „Aufnahme läuft“ sichtbar', (await A.p.getByTestId('voice-status').innerText()).includes('Aufnahme läuft'))
  await A.p.screenshot({ path: OUT + '/and-02-recording.png' }); await A.p.mouse.up()
  await A.p.getByRole('dialog', { name: 'Erkannter Text' }).waitFor({ timeout: 20000 })
  const txt = await A.p.getByTestId('transcript-text').inputValue(); check('Mock-Transkript erscheint editierbar im Dialog', /Tausche das Fruehstueck/.test(txt), txt)
  check('vor „Senden“ wurde nichts verarbeitet', (await st(A.p)).ai.chat.length === 0)
  await A.p.getByTestId('transcript-text').fill('Setze Milch auf die Einkaufsliste'); await A.p.screenshot({ path: OUT + '/and-03-transcript.png' })
  await A.p.getByRole('dialog', { name: 'Erkannter Text' }).getByRole('button', { name: 'Senden' }).click(); await A.p.getByText(/Erledigt/).first().waitFor({ timeout: 15000 })
  check('bearbeiteter Text läuft durch dieselbe Engine (Klasse A: Einkaufsliste direkt)', JSON.stringify((await st(A.p)).shopping).includes('Milch'))
  await hold(150); await A.p.mouse.up(); await A.p.waitForTimeout(500)
  check('zu kurzer Tastendruck: keine Übertragung, verständlicher Hinweis', (await A.p.getByTestId('voice-error').count()) === 1 && (await A.p.getByRole('dialog', { name: 'Erkannter Text' }).count()) === 0)

  // ---- Offline-Hinweis
  await A.p.getByRole('button', { name: 'Zurück zur App' }).click(); await A.p.goto(BASE + '/#/plan'); await A.p.waitForSelector('[data-testid=day-kcal]')
  await A.c.setOffline(true); await A.p.getByTestId('offline-banner').waitFor({ timeout: 5000 }); check('Offline: Hinweis, Plan bleibt nutzbar', (await A.p.getByTestId('day-kcal').count()) === 1)
  await A.c.setOffline(false); await A.p.getByText(/Wieder online/).waitFor({ timeout: 5000 }); check('Wiederverbindung wird gemeldet', true)

  // ---- Geräteabgleich A → B
  await A.p.goto(BASE + '/#/einstellungen/server'); await A.p.getByRole('heading', { name: 'Geräteabgleich' }).waitFor(); await A.p.getByTestId('sync-now').click()
  await A.p.getByText(/auf den Server übertragen/).waitFor({ timeout: 15000 }); check('Gerät A: Stand auf den Server übertragen', true)
  await B.p.goto(BASE + '/'); await B.p.evaluate(() => 0)
  await B.p.goto(BASE + '/#/einstellungen/server')
  // Gerät B ist neu (Onboarding) → Server-Verbindung über die Einstellungen ist erst nach Onboarding erreichbar: Token direkt hinterlegen
  await B.p.evaluate(t => localStorage.setItem('james-secret-backend-token', t), TOKEN); await B.p.reload()
  await B.p.getByRole('button', { name: /Weiter/ }).click(); await B.p.getByRole('button', { name: /Weiter/ }).click(); await B.p.getByRole('button', { name: /Fertig/ }).click()
  await B.p.goto(BASE + '/#/einstellungen/server'); await B.p.getByRole('heading', { name: 'Geräteabgleich' }).waitFor()
  await B.p.getByTestId('sync-now').click(); await B.p.getByText(/Konflikt|unterschiedlich|übernommen|übertragen/).first().waitFor({ timeout: 15000 })
  const bs = await st(B.p)
  if (await B.p.getByTestId('sync-use-server').count()) { await B.p.getByTestId('sync-use-server').click(); await B.p.waitForTimeout(800) }
  const b2 = await st(B.p); check('Gerät B erhält den Stand von A (Einkaufsliste mit Milch, Plan vorhanden)', JSON.stringify(b2.shopping).includes('Milch') && !!b2.plan, `vorher onboarded=${bs.onboarded}`)
  check('Chat/Einwilligungen werden NICHT übertragen', b2.ai.chat.length === 0 && b2.ai.voiceConsent !== true)
  await B.p.screenshot({ path: OUT + '/and-04-sync-b.png' })
  check('keine JavaScript-Fehler', errs.length === 0, errs.join(' | ').slice(0, 200))
  await b.close(); process.exit(results.every(Boolean) ? 0 : 1)
})().catch(e => { console.error(e); process.exit(2) })
