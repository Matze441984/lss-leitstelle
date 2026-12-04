# LSS Leitstellenansicht

Userscript und Android-App für [Leitstellenspiel.de](https://www.leitstellenspiel.de): Das Spiel wird zur Leitstelle.

- **PC:** zwei Fenster (`#dispo` + `#karte`), ein Bildschirm (`#einzel`) oder Gebäudeübersicht (`#gebaeude`)
- **Handy:** eine Spalte mit Reitern unten (`#handy`): Einsätze, Karte, Funk, Wachen, Gebäude
- Einsatzhelfer mit automatischer Fahrzeugauswahl (auch Nachforderungen und Wasser), Engpass-Warnung, Anfahrt-Anzeige
- Sprechwünsche gesammelt abarbeiten (Krankenhaus / Gefangene / Anhänger)
- Besatzungs-Check, Lehrgangs- und Ausbau-Erinnerungen, Fahrzeug-Benennung

## Installation Userscript (PC und Android-Browser)

1. Tampermonkey oder Violentmonkey installieren (Android: Firefox → Erweiterungen → Violentmonkey).
2. Diesen Link öffnen und „Installieren“ wählen:
   <https://raw.githubusercontent.com/Matze441984/lss-leitstelle/main/lss-leitstelle.user.js>
3. Updates holt sich das Skript automatisch aus diesem Repo.

Auf dem Handy öffnet sich automatisch die Handy-Ansicht. Doppeltipp auf den Titel bzw. das Spiel-Logo schaltet zur normalen Spielansicht.

## Android-App

Die App zeigt Leitstellenspiel.de im Vollbild und bringt das Skript gleich mit.

1. Unter **Releases** die neueste `LSS-Leitstelle-….apk` herunterladen.
2. Öffnen und die Installation aus dieser Quelle einmalig erlauben.
3. In der App mit Spielername und Passwort anmelden.

- Das Skript wird bei jedem App-Start frisch aus diesem Repo geladen – Skript-Updates brauchen keine neue APK.
- Zurück-Taste: schließt zuerst das offene Einsatzfenster.
- Der Bildschirm bleibt an, solange die App offen ist.

### APK bauen

Die APK baut GitHub Actions bei jeder Änderung unter `android/` und veröffentlicht sie als Release.
Der Signierschlüssel liegt verschlüsselt in `android/signing/release.jks.enc`.
Zum Entschlüsseln braucht das Repo **ein** Secret: `SIGNING_PASSWORD` (Settings → Secrets and variables → Actions).

Immer denselben Schlüssel verwenden, sonst lassen sich Updates nicht über die installierte App installieren.

Lokal: `cd android && gradle assembleRelease` (Android SDK, JDK 17, Gradle ≥ 9.6).
