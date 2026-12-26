# Hitsprung

Musik-Zeitleisten-Spiel für 2 bis 10 Spieler oder Teams an einem Handy. Statische Webseite ohne Server und ohne Build-Schritt.

**Spielen:** https://scharfzahn.github.io/hitsprung/

## So geht's
1. Mit Spotify anmelden (Premium nötig), Namen eintragen, eigene Playlist wählen.
2. Jeder startet mit einer aufgedeckten Karte. Song anhören, Stelle in der eigenen Zeitleiste wählen, aufdecken.
3. Richtig: Die Karte bleibt. Wer zuerst 10 Karten hat (Startkarte zählt mit), gewinnt.

Falsche Jahre lassen sich beim Aufdecken oder per Tippen auf eine Karte ändern. Korrekturen bleiben im Browser gespeichert.

## Einrichten
- **GitHub Pages:** Settings → Pages → „Deploy from a branch“ → Branch wählen, Ordner `/ (root)`.
- **Spotify-Dashboard:** Redirect-URI `https://scharfzahn.github.io/hitsprung/` eintragen, „Web API“ und „Web Playback SDK“ aktivieren. Andere Mitspieler-Konten unter „User Management“ hinzufügen (höchstens fünf).

## Tests
- `npm test` prüft die Spielregeln.
- `node tests/e2e.cjs` spielt eine Partie im Browser mit nachgebautem Spotify (braucht Playwright).

Schrift: Barlow (SIL Open Font License, siehe `fonts/LICENSE.txt`).
