# Hitsprung

Musik-Zeitleisten-Spiel für 2 bis 10 Spieler oder Teams an einem Handy. Statische Webseite ohne Server und ohne Build-Schritt.

**Spielen:** https://scharfzahn.github.io/hitsprung/

## So geht's
1. Mit Spotify anmelden (Premium nötig), Namen eintragen, eine oder zwei eigene Playlists wählen (bei zweien halb und halb gemischt).
2. Jeder startet mit einer aufgedeckten Karte. Song anhören, Stelle in der eigenen Zeitleiste wählen, aufdecken.
3. Richtig: Die Karte bleibt. Wer zuerst 10 Karten hat (Startkarte zählt mit), gewinnt.

Falsche Jahre lassen sich beim Aufdecken oder per Tippen auf eine Karte ändern. Korrekturen bleiben im Browser gespeichert.

**Bingo ohne Karten:** Die App lost zu jedem Song eine von fünf Kategorien aus: Solo oder Band, Jahrzehnt, vor oder nach 2000, Jahr ±2, Jahr ±4. Alle Teams schreiben ihre Antwort verdeckt auf, nach dem Aufdecken tippt ihr an, wer richtig lag.
- **Bingofelder:** Jedes Team hat ein 5×5-Feld auf dem Handy und kreuzt ein Feld in der Farbe der Kategorie an. Fünf in einer Reihe gewinnen, auch schräg.
- **Farben sammeln:** Ohne Felder. Wer richtig liegt, bekommt die Farbe der Kategorie. Doppelte Farben geben einen Stern, zwei Sterne ersetzen eine fehlende Farbe. Wer zuerst alle fünf hat, gewinnt.

**Bingo mit eigenen Karten:** Die App spielt nur die Songs ab und zeigt beim Aufdecken alles für die Hitster-Bingo-Karten: Solo oder Band, Jahrzehnt, vor oder nach 2000, Jahr ±2 und ±4. „Solo oder Band“ kommt von [MusicBrainz](https://musicbrainz.org) (die App schickt dafür nur die Spotify-ID oder den Namen des Interpreten) und lässt sich ändern.

**Songs nach Jahren:** Statt einer Playlist geht auch die Spotify-Suche, zum Beispiel 1980 bis 2026, auf Wunsch halb vor und halb ab 2000 und nach Musikrichtung (auch mehrere). Der Jahresbereich gilt auch für Playlists.

**Schon gespielt:** Songs, die liefen oder aufgedeckt wurden, merkt sich das Gerät. Sie kommen in neuen Partien nicht mehr dran, bis man sie wieder zulässt (Einstellungen).

## Einrichten
- **GitHub Pages:** Settings → Pages → „Deploy from a branch“ → Branch wählen, Ordner `/ (root)`.
- **Spotify-Dashboard:** Redirect-URI `https://scharfzahn.github.io/hitsprung/` eintragen, „Web API“ und „Web Playback SDK“ aktivieren. Andere Mitspieler-Konten unter „User Management“ hinzufügen (höchstens fünf).

## Tests
- `npm test` prüft die Spielregeln.
- `node tests/e2e.cjs` spielt eine Partie im Browser mit nachgebautem Spotify (braucht Playwright).

Schrift: Barlow (SIL Open Font License, siehe `fonts/LICENSE.txt`).
