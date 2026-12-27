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
  const again = g.redeal(game, deck);
  assert.equal(new Set(again.map(s => s.key)).size, 60);
  assert.ok(!again.slice(0, 60 - game.pos).some(s => deck.indexOf(s) < game.pos));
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
  const again = g.redeal({ pos: 20 }, deck);
  for (let i = 0; i < 20; i += 2) assert.equal(again[i].src + again[i + 1].src, 1);
});
