#!/usr/bin/env bash
# Objektiver QA-Nachweis in einem Lauf (ersetzt keine Geräteabnahme). Ausgabe: Git-Lage + Ergebnis je Prüfung.
# Aufruf: npm run qa:gate        (Backend-Tests nur, wenn backend/.venv vorhanden ist)
set -u
cd "$(dirname "$0")/.."
fail=0
step() { local name="$1"; shift; if out=$("$@" 2>&1); then echo "PASS  $name  $(echo "$out" | grep -E 'Tests |passed' | tail -1 | sed 's/^ *//')"; else echo "FAIL  $name"; echo "$out" | tail -15; fail=1; fi; }
echo "Branch: $(git rev-parse --abbrev-ref HEAD)  HEAD: $(git rev-parse --short HEAD)  Upstream: $(git rev-parse --abbrev-ref '@{u}' 2>/dev/null || echo '-')"
echo "Arbeitsbaum: $(git status --porcelain | wc -l) geänderte/ungetrackte Dateien; unveröffentlichte Commits: $(git rev-list --count '@{u}..HEAD' 2>/dev/null || echo '?')"
step "Typprüfung (tsc)" npx tsc --noEmit
step "Vitest" npx vitest run
if [ -x backend/.venv/bin/pytest ]; then step "pytest (Backend)" backend/.venv/bin/pytest backend/tests -q; else echo "SKIP  pytest (backend/.venv fehlt)"; fi
echo "Nicht abgedeckt: Test auf realem Android-Gerät (docs/ABNAHMETEST_S23.md), E2E (npm run e2e:*, braucht Server)."
exit $fail
