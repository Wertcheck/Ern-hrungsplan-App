// Entfernt Entwicklungs-/Messwerkzeug-Seiten aus dem Web-Build, bevor er in die Android-App kopiert wird (nur die App selbst gehört ins Paket).
// Aufruf: node scripts/prepare-android-web.mjs   (nach `npm run build`, vor `cap sync android`)
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
const dist = 'dist'
if (!existsSync(join(dist, 'index.html'))) { console.error('dist/index.html fehlt – zuerst `npm run build`.'); process.exit(1) }
for (const f of ['probe.html', 'llm-proto.html', 'llm-bench.html', 'worker-probe.js']) rmSync(join(dist, f), { force: true })
for (const f of readdirSync(join(dist, 'assets'))) if (/^bench-.*\.js$/.test(f)) rmSync(join(dist, 'assets', f), { force: true })
console.log('Android-Web-Build bereinigt (Werkzeugseiten entfernt).')
