# Installation auf dem Samsung Galaxy S23 Ultra (Testversion 0.9.0-test)

**Wichtig:** Diese APK wurde **nicht auf einem echten Gerät getestet** (in der Entwicklungsumgebung gibt es keinen Emulator: kein `/dev/kvm`). Der Praxistest auf deinem S23 Ultra ist der erste Gerätetest; dafür gibt es `docs/ABNAHMETEST_S23.md`.

## 1. Datei
`Lexono-Nutrition-0.9.0-test.apk` (≈ 3,8 MB), Paketname `de.lexono.nutrition`, Version 0.9.0-test (Code 2), Ziel-SDK 36, mindestens Android 7 (SDK 24).
Prüfsumme der Signatur (Zertifikat, SHA-256): `a23dc192da4b59498bd98c567e1677c96e377c864bd52ed43a38fbcf2e4a3348`. Die APK ist mit einem **Test-Schlüssel** signiert (nicht für den Play Store).

## 2. Installieren (Sideloading)
1. APK auf das Handy bringen: per USB-Kabel in den Ordner „Download“, per Cloud-Link oder als Anhang. Dann in „Eigene Dateien“ antippen.
2. Android fragt, ob dieser Quelle („Eigene Dateien“ bzw. dein Browser) die Installation unbekannter Apps erlaubt sein soll → **Einstellungen öffnen → „Aus dieser Quelle zulassen“** aktivieren, zurück, **Installieren**.
3. **Play Protect** kann warnen („App nicht überprüft“): Das ist bei selbst signierten Test-APKs normal → „Trotzdem installieren“. (Danach die Berechtigung für die Quelle wieder entziehen.)
4. App öffnen („Lexono Nutrition“).
5. **Update:** neue APK mit gleichem Schlüssel einfach über die vorhandene Installation installieren – die Daten bleiben erhalten. **Deinstallieren** löscht alle lokalen Daten (und das gespeicherte Token).

## 3. Erster Start
- Die App arbeitet **ohne Server vollständig lokal**: Ersteinrichtung, Planung, Rezepte, Einkaufsliste, Fortschritt, Regel-Befehle im Berater („Ich möchte heute 4.000 kcal essen“).
- Für **Cloud-KI, Sprache und Geräteabgleich** brauchst du dein Backend über **HTTPS** (Anleitung: `docs/BACKEND_MOBIL_BETRIEB.md`). Einstellungen → **Server-Verbindung**: Adresse (`https://…`) und Token eintragen → „Speichern & testen“.
- **Mikrofon:** Android fragt erst bei der ersten Aufnahme nach der Berechtigung (und die App vorher nach deiner Einwilligung zur Übertragung). Nur gedrückt halten = Aufnahme.

## 4. Bekannte Einschränkungen dieser Testversion
- Nicht auf Gerät getestet (siehe oben); Layout-Feinheiten (Statusleiste, Tastatur, Gesten-Navigation) sind der Hauptpunkt des Abnahmetests.
- Spracherkennung und Cloud-KI wurden nur gegen das **Mock-Backend** getestet, nie gegen den echten OpenAI-/Anthropic-Dienst (Schlüssel liegen bei dir).
- Kein Play-Store-Eintrag, keine automatischen App-Updates (manuelles Installieren).
- Geräteabgleich ist nur mit eingerichtetem Server möglich.

## 5. Eigenen Build erzeugen (Entwickler)
Voraussetzungen: Node ≥ 22, JDK 21, Android SDK (Plattform 36, Build-Tools 36.0.0), `ANDROID_HOME` gesetzt.
```bash
npm ci
npm run android:release     # baut Web-App, synchronisiert Capacitor, assembleRelease → dist-android/Lexono-Nutrition-0.9.0-test.apk
npm run android:lint        # Android-Lint
```
**Signatur:** `android/app/lexono-test.jks` ist ein **öffentlich im Repository liegender Test-Schlüssel** (Passwort in `android/app/build.gradle`), damit Updates über bestehende Test-Installationen funktionieren. Wer Zugriff auf das Repository hat, kann damit APKs signieren, die sich über deine Test-Installation installieren lassen. Für eine echte Verteilung **muss** ein eigener, geheimer Schlüssel (`keytool -genkeypair …`, Passwort nicht ins Repository) verwendet und die Test-Installation deinstalliert werden.
