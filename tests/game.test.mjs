import test from 'node:test';
import assert from 'node:assert/strict';
import * as g from '../js/game.js';
import * as a from '../js/artist.js';

const song = (n, year) => ({ key: 's' + n, uri: 'u' + n, title: 'T' + n, artist: 'A', year, ms: 200000 });

test('Einordnen, auch bei gleichem Jahr', () => {
  assert.ok(g.fits([1980, 1990], 0, 1970));
  assert.ok(g.fits([1980, 1990], 1, 1985));
  assert.ok(g.fits([1980, 1990], 0, 1980));
  assert.ok(g.fits([1980, 1990], 1, 1980));
  assert.ok(g.fits([1980, 1990], 2, 2000));
  assert.ok(!g.fits([1980, 1990], 2, 1985));
  assert.ok(!g.fits([1980, 1990], 0, 1985));
});

test('Fassungen desselben Songs sind ein Song, die älteste zählt', () => {
  assert.equal(g.songKey('Heroes - 2017 Remaster', 'David Bowie'), g.songKey('Heroes', 'David Bowie'));
  assert.equal(g.songKey('Song (feat. X)', 'Y'), g.songKey('Song', 'Y'));
  assert.notEqual(g.songKey('One', 'U2'), g.songKey('One', 'Metallica'));
  assert.notEqual(g.songKey('99 Luftballons', 'Nena'), g.songKey('Luftballons', 'Nena'));
  const pool = g.buildPool([{ ...song(1, 2017) }, { ...song(1, 1977) }, song(2, null)], {});
  assert.deepEqual(pool.map(s => s.year), [1977]);
});

test('Playlist-Einträge: neues und altes Feld, Unbrauchbares fliegt raus', () => {
  const t = { uri: 'x', name: 'N', type: 'track', artists: [{ name: 'A' }], album: { release_date: '1999-01', images: [] }, duration_ms: 1 };
  assert.equal(g.toSong({ item: t }).year, 1999);
  assert.equal(g.toSong({ track: t }).year, 1999);
  for (const e of [null, { item: null }, { item: { ...t, type: 'episode' } }, { item: { ...t, is_local: true } }, { item: { ...t, is_playable: false } }]) assert.equal(g.toSong(e), null);
});

test('Zufällige Startstelle liegt im Song', () => {
  assert.equal(g.randomStart(200000, () => 0), 0);
  assert.ok(g.randomStart(200000, () => 0.999) <= 155000);
  assert.ok(g.randomStart(20000, () => 0.999) < 10000);
});

test('Partie: kein Song doppelt, Sieg bei 10 Karten', () => {
  const deck = g.shuffle(Array.from({ length: 60 }, (_, i) => song(i, 1950 + i)));
  const game = g.newGame(['A', 'B'], deck, 'P');
  const seen = new Set([0, 1]);
  while (game.phase !== 'end') {
    assert.ok(!seen.has(game.pos)); seen.add(game.pos);
    const y = g.sorted(game.players[game.turn].cards, {}).map(c => c.year);
    // A ordnet immer richtig ein, B immer falsch
    const gaps = y.map((_, i) => i).concat(y.length);
    game.gap = gaps.find(i => g.fits(y, i, deck[game.pos].year) === (game.turn === 0));
    g.finishTurn(game, deck, {});
  }
  assert.deepEqual(g.winners(game).map(p => p.name), ['A']);
  assert.equal(game.players[0].cards.length, 10);
  assert.equal(game.players[1].cards.length, 1);
  const heard = new Set(deck.slice(2, game.pos).map(s => s.key));
  const { deck: again, size } = g.freshDeck(deck, heard);
  assert.equal(new Set(again.map(s => s.key)).size, 60);
  assert.equal(size, 60 - heard.size);
  assert.ok(!again.slice(0, size).some(s => heard.has(s.key)));
  const next = Object.assign(g.newBingo(again, 'P'), { size });
  for (let i = 0; i < size; i++) { assert.equal(next.phase, 'guess'); g.skipSong(next, again); }
  assert.equal(next.phase, 'end'); // gespielte Songs kommen nicht dran
});

test('Korrektur ändert das Ergebnis, leerer Stapel beendet das Spiel', () => {
  const deck = [song(1, 1980), song(2, 1990), song(3, 2011)];
  const game = g.newGame(['A', 'B'], deck, 'P');
  game.gap = 0;
  assert.ok(!g.isCorrect(game, deck, {}));
  assert.ok(g.isCorrect(game, deck, { s3: 1971 }));
  g.finishTurn(game, deck, { s3: 1971 });
  assert.equal(game.phase, 'end');
  assert.equal(game.players[0].cards.length, 2);
});

test('Bingo: Angaben zum Jahr und jeder Song nur einmal', () => {
  assert.deepEqual(g.yearFacts(2014), { decade: '2010er', millennium: 'Nach 2000', near2: '2012 bis 2016', near4: '2010 bis 2018' });
  assert.equal(g.yearFacts(1999).millennium, 'Vor 2000');
  assert.equal(g.yearFacts(2000).millennium, 'Genau 2000');
  const deck = [song(1, 1980), song(2, 1990)], game = g.newBingo(deck, 'P');
  g.skipSong(game, deck); assert.equal(game.pos, 1);
  g.skipSong(game, deck); assert.equal(game.phase, 'end');
});

test('Bingofelder: faire Felder, Ankreuzen und Gewinnen', () => {
  for (let n = 0; n < 200; n++) {
    const b = g.newBoard();
    for (let c = 0; c < 5; c++) {
      assert.equal(b.filter(x => x === c).length, 5);
      for (const l of g.LINES) assert.ok(l.filter(i => b[i] === c).length <= 3);
    }
  }
  assert.equal(g.LINES.length, 12);
  const deck = Array.from({ length: 200 }, (_, i) => song(i, 1980)), game = g.newQuiz(['A', 'B', 'C'], deck, 'P', 'fields');
  const seen = [];
  while (game.phase !== 'end') {
    seen.push(game.cat);
    game.phase = 'reveal'; game.hits = [1, 0]; // C liegt immer daneben
    g.award(game, deck);
    while (game.phase === 'pick') {
      const p = game.players[game.queue[0]], n = p.marks.length;
      game.cell = p.board.findIndex(c => c !== game.cat); g.markCell(game, deck); assert.equal(p.marks.length, n); // falsche Farbe
      game.cell = g.openCells(p, game.cat)[0]; g.markCell(game, deck); assert.equal(p.marks.length, n + 1);
    }
  }
  for (let c = 0; seen.length >= 10 && c < 5; c++) assert.equal(seen.slice(0, 10).filter(x => x === c).length, 2);
  assert.ok(g.winners(game).every(g.hasWon)); assert.equal(game.players[2].marks.length, 0);
});

test('Farben sammeln: Sterne ersetzen fehlende Farben, Überspringen behält die Kategorie', () => {
  const deck = Array.from({ length: 30 }, (_, i) => song(i, 1980)), game = g.newQuiz(['A', 'B'], deck, 'P', 'colors');
  const cat = game.cat; g.skipSong(game, deck); assert.equal(game.cat, cat);
  const win = c => { game.cat = c; game.hits = [0]; g.award(game, deck); };
  [0, 1, 2, 3].forEach(win); win(0); assert.equal(game.phase, 'guess'); assert.equal(game.players[0].stars, 1);
  win(0); assert.equal(game.phase, 'end'); assert.deepEqual(g.winners(game).map(p => p.name), ['A']);
  const short = g.newQuiz(['A', 'B'], deck.slice(0, 5), 'P', 'colors');
  for (let i = 0; i < 5; i++) g.award(short, deck.slice(0, 5));
  assert.equal(short.phase, 'end'); assert.equal(g.winners(short).length, 2);
});

test('Solo oder Band: nur eindeutige, passende Treffer zählen', () => {
  const hit = (name, type, score = 100) => ({ name, type, score });
  assert.equal(a.kindFromSearch([hit('Avicii', 'Person')], 'Avicii'), 'solo');
  assert.equal(a.kindFromSearch([hit('Die Ärzte', 'Group')], 'die ärzte'), 'band');
  assert.equal(a.kindFromSearch([hit('Nena', 'Group'), hit('Nena', 'Person', 95)], 'Nena'), null);
  assert.equal(a.kindFromSearch([hit('Anders', 'Person')], 'Avicii'), null);
  assert.equal(a.kindFromSearch(undefined, 'X'), null);
});

test('Zwei Playlists: halb und halb, ohne Doppelte, auch in der nächsten Runde', () => {
  const A = Array.from({ length: 50 }, (_, i) => song(i, 1960 + i)), B = Array.from({ length: 20 }, (_, i) => song(40 + i, 1950 + i));
  const pool = g.combine([A, B], {});
  assert.equal(pool.length, 60);
  assert.equal(new Set(pool.map(s => s.key)).size, 60);
  assert.equal(pool.filter(s => s.src === 1).length, 20); // gemeinsame Songs zählen zur kleineren
  assert.equal(pool.find(s => s.key === 's40').year, 1950); // älteste Fassung
  const deck = g.deal(pool);
  for (let i = 0; i < 40; i += 2) assert.equal(deck[i].src + deck[i + 1].src, 1);
  assert.equal(g.combine([A], {}).length, 50);
  const again = g.freshDeck(deck, new Set(deck.slice(0, 20).map(s => s.key))).deck;
  for (let i = 0; i < 20; i += 2) assert.equal(again[i].src + again[i + 1].src, 1);
});

test('Jahre: Bereich, Suchplan und halb und halb', () => {
  const songs = Array.from({ length: 87 }, (_, i) => song(i, 1940 + i));
  assert.equal(g.inYears(songs, {}, { from: 1980, to: 1999 }).length, 20);
  assert.equal(g.inYears(songs, {}, { from: 1950, to: 2026 }).length, 87);
  assert.equal(g.inYears(songs, { s0: 1985 }, { from: 1980, to: 1999 }).length, 21);
  const plan = g.searchPlan({ from: 1980, to: 2026, half: true });
  assert.equal(plan.length, 30);
  assert.equal(plan.filter(p => p.to < 2000).length, 15);
  assert.equal(plan.filter(p => p.from >= 2000).length, 15);
  for (const r of [{ from: 1980, to: 2026 }, { from: 1950, to: 2026, half: true }, { from: 2010, to: 2019 }, { from: 1999, to: 2000, half: true }, { from: 1990, to: 1990 }]) {
    const p = g.searchPlan(r), covered = new Set(p.flatMap(x => Array.from({ length: x.to - x.from + 1 }, (_, i) => x.from + i)));
    assert.equal(p.length, 30);
    assert.equal(covered.size, r.to - r.from + 1);
    assert.ok(covered.has(r.from) && covered.has(r.to));
    assert.equal(new Set(p.map(x => JSON.stringify(x))).size, 30); // keine Anfrage doppelt
  }
  const deck = g.deal(g.splitAt2000(songs, {}));
  for (let i = 0; i < 50; i += 2) assert.equal((deck[i].year < 2000) + (deck[i + 1].year < 2000), 1);
});

test('Songs starten ungefähr in der Mitte', () => {
  assert.equal(g.middleStart(200000, () => 0), 80000);
  assert.ok(g.middleStart(200000, () => 0.999) < 120000);
  for (let i = 0; i < 50; i++) { const { startMs } = g.newBingo([song(1, 1990)], 'P'); assert.ok(startMs >= 80000 && startMs <= 120000); }
});

test('Suchplan verteilt mehrere Musikrichtungen gleichmäßig', () => {
  for (const r of [{ from: 1980, to: 2026, half: true }, { from: 2010, to: 2019 }, { from: 1990, to: 1990 }]) {
    const plan = g.searchPlan({ ...r, genres: ['rock', 'schlager'] });
    const rock = plan.filter(p => p.genre === 'rock').length;
    assert.ok(rock >= 14 && rock <= 16, String(rock));
    assert.equal(plan.filter(p => p.genre === 'schlager').length, 30 - rock);
  }
  assert.ok(g.searchPlan({ from: 1980, to: 2026 }).every(p => p.genre === null));
});
