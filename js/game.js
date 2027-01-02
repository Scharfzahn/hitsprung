// Reine Spiellogik ohne DOM und ohne Netzwerk.
export const GOAL = 10;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 10;

export function shuffle(list, rnd = Math.random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const EXTRA = /\b(remaster(ed)?|feat\.?|ft\.?|featuring|single version|album version|radio edit|radio version|original version|mono|stereo|deluxe)\b/i;

// Gleicher Song auf verschiedenen Alben (z. B. „– Remastered 2011“) bekommt denselben Schlüssel.
export function songKey(title, artist) {
  const t = title
    .replace(/[([]([^)\]]*)[)\]]/g, (m, inner) => (EXTRA.test(inner) ? ' ' : m))
    .replace(/\s[-–]\s([^-–]*)$/, (m, inner) => (EXTRA.test(inner) ? '' : m));
  return `${t}|${artist}`.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}|]+/gu, ' ').replace(/ ?\| ?/, '|').trim();
}

export function parseYear(date) {
  const y = Number(String(date ?? '').slice(0, 4));
  return Number.isInteger(y) && y >= 1000 ? y : null;
}

// Eintrag aus /playlists/{id}/items. Seit Februar 2026 heißt das Feld „item“, früher „track“.
export function toSong(entry) {
  const t = entry?.item ?? entry?.track;
  if (!t || typeof t !== 'object' || !t.uri || !t.name) return null;
  if ((t.type && t.type !== 'track') || t.is_local || entry.is_local || t.is_playable === false) return null;
  const artists = (t.artists ?? []).map(a => a.name).filter(Boolean);
  const images = t.album?.images ?? [];
  return {
    key: songKey(t.name, artists[0] ?? ''),
    uri: t.uri,
    title: t.name,
    artist: artists.join(', '),
    main: artists[0] ?? '',
    aid: t.artists?.[0]?.id ?? null,
    guests: artists.length > 1,
    album: t.album?.name ?? '',
    year: parseYear(t.album?.release_date),
    ms: t.duration_ms || 180000,
    cover: (images.find(i => i.width && i.width <= 320) ?? images[0])?.url ?? '',
  };
}

export const yearOf = (song, fixes) => fixes[song.key] ?? song.year;

// Jeder Song nur einmal; bei mehreren Fassungen zählt die älteste.
export function buildPool(songs, fixes) {
  const map = new Map();
  for (const s of songs) {
    if (!s || yearOf(s, fixes) == null) continue;
    const old = map.get(s.key);
    if (!old || (s.year ?? 9999) < (old.year ?? 9999)) map.set(s.key, s);
  }
  return [...map.values()];
}

// Zwei Playlists zu einem Vorrat. src merkt sich die Herkunft; was in beiden steckt, zählt zur kleineren.
export function combine(lists, fixes) {
  const pools = lists.map(l => buildPool(l, fixes));
  const best = new Map(buildPool(pools.flat(), fixes).map(s => [s.key, s]));
  const order = pools.map((p, src) => ({ p, src })).sort((a, b) => a.p.length - b.p.length);
  const out = [];
  for (const { p, src } of order) for (const s of p) {
    if (best.has(s.key)) out.push({ ...best.get(s.key), src });
    best.delete(s.key);
  }
  return out;
}

// Mischt die Gruppen (src) gleichmäßig: Reihum kommt ein Song aus jeder, die Reihenfolge ist zufällig.
// Ist eine Gruppe leer, geht es mit den anderen weiter.
export function deal(songs, rnd = Math.random) {
  const groups = [...new Set(songs.map(s => s.src ?? 0))].map(id => shuffle(songs.filter(s => (s.src ?? 0) === id), rnd));
  const out = [];
  for (let i = 0; groups.some(l => i < l.length); i++) out.push(...shuffle(groups.filter(l => i < l.length).map(l => l[i]), rnd));
  return out;
}

export const OLDEST = 1950; // als Anfang gewählt heißt das: auch alles davor

export function inYears(songs, fixes, { from, to }) {
  return songs.filter(s => { const y = yearOf(s, fixes); return (from <= OLDEST || y >= from) && y <= to; });
}

// Teilt jede Gruppe noch einmal in „vor 2000“ und „ab 2000“, damit deal() beide gleich oft bringt.
export const splitAt2000 = (songs, fixes) => songs.map(s => ({ ...s, src: (s.src ?? 0) + (yearOf(s, fixes) < 2000 ? 0 : 2) }));
export const spans2000 = ({ from, to }) => from < 2000 && to >= 2000;

// Anzeige und die Bezeichnung, unter der Spotify die Musikrichtung führt.
export const GENRES = [
  ['pop', 'Pop'], ['rock', 'Rock'], ['hip hop', 'Hip-Hop'], ['german hip hop', 'Deutschrap'], ['schlager', 'Schlager'], ['german pop', 'Deutschpop'],
  ['neue deutsche welle', 'Neue Deutsche Welle'], ['dance', 'Dance'], ['house', 'House'], ['techno', 'Techno'], ['disco', 'Disco'], ['r&b', 'R&B'], ['soul', 'Soul'],
  ['metal', 'Metal'], ['punk', 'Punk'], ['indie', 'Indie'], ['latin', 'Latin'], ['reggae', 'Reggae'], ['country', 'Country'],
];

// Spotify liefert je Suche nur 10 Songs. Der Plan verteilt die Anfragen gleichmäßig über die Jahre.
export function searchPlan({ from, to, half, genres = [] }, requests = 30, rnd = Math.random) {
  const spans = half && spans2000({ from, to }) ? [[from, 1999], [2000, to]] : [[from, to]];
  const plan = spans.flatMap(([a, b]) => {
    const n = requests / spans.length, years = b - a + 1, parts = Math.min(n, years);
    const pages = shuffle(Array.from({ length: Math.max(8, Math.ceil(n / parts)) }, (_, i) => i), rnd);
    return Array.from({ length: n }, (_, i) => {
      const k = i % parts;
      return {
        from: a + Math.floor(k * years / parts), to: a + Math.floor((k + 1) * years / parts) - 1,
        genre: genres.length ? genres[(k + Math.floor(i / parts)) % genres.length] : null,
        offset: 10 * pages[(Math.floor(i / parts) + k) % pages.length],
      };
    });
  });
  return shuffle(plan, rnd);
}

export const sorted = (cards, fixes) => [...cards].sort((a, b) => yearOf(a, fixes) - yearOf(b, fixes));

// gap = Anzahl der Karten links von der gewählten Stelle. Gleiches Jahr gilt auf beiden Seiten.
export function fits(years, gap, year) {
  return (gap === 0 || years[gap - 1] <= year) && (gap === years.length || year <= years[gap]);
}

// Jeder Song beginnt ungefähr in der Mitte, zufällig zwischen 40 und 60 Prozent.
export const middleStart = (ms, rnd = Math.random) => Math.floor(ms * (0.4 + rnd() * 0.2));

// Für „Andere Stelle“: irgendwo im Song.
export function randomStart(ms, rnd = Math.random) {
  const latest = ms > 90000 ? ms - 45000 : ms / 2;
  return Math.floor(rnd() * latest);
}

// Startkarten kommen vom Anfang des Stapels, der erste Song liegt direkt dahinter.
export function newGame(names, deck, playlist, first = 0) {
  return {
    v: 1, playlist, turn: first, first, phase: 'guess', gap: null,
    pos: names.length, startMs: middleStart(deck[names.length].ms),
    players: names.map((name, i) => ({ name, cards: [deck[i]] })),
  };
}

// Bingo: keine Spieler und keine Zeitleisten, die App ist nur der DJ.
export const newBingo = (deck, playlist) => ({
  v: 1, mode: 'bingo', playlist, players: [], phase: 'guess', gap: null, pos: 0, startMs: middleStart(deck[0].ms),
});

/* ---------- Bingo ohne gekaufte Karten: Die App lost die Kategorie aus ---------- */
export const CATEGORIES = [
  { id: 'who', name: 'Solo oder Band', short: 'S/B', ask: 'Ist das ein Solokünstler oder eine Band?' },
  { id: 'decade', name: 'Jahrzehnt', short: '10er', ask: 'Aus welchem Jahrzehnt ist der Song?' },
  { id: 'millennium', name: 'Vor oder nach 2000', short: '2000', ask: 'Kam der Song vor oder nach 2000 raus?' },
  { id: 'near2', name: 'Jahr ±2', short: '±2', ask: 'In welchem Jahr kam der Song raus? Ihr dürft 2 Jahre danebenliegen.' },
  { id: 'near4', name: 'Jahr ±4', short: '±4', ask: 'In welchem Jahr kam der Song raus? Ihr dürft 4 Jahre danebenliegen.' },
];
export const SIZE = 5;
export const STARS_PER_COLOR = 2; // so viele Sterne ersetzen beim Farbensammeln eine fehlende Farbe

const five = [0, 1, 2, 3, 4];
export const LINES = [
  ...five.map(r => five.map(c => r * SIZE + c)), ...five.map(c => five.map(r => r * SIZE + c)),
  five.map(i => i * SIZE + i), five.map(i => i * SIZE + SIZE - 1 - i),
];

// Jede Kategorie fünfmal, aber höchstens dreimal in einer Reihe. So hat niemand ein deutlich leichteres Feld.
export function newBoard(rnd = Math.random) {
  for (;;) {
    const board = shuffle(Array.from({ length: SIZE * SIZE }, (_, i) => i % SIZE), rnd);
    if (LINES.every(l => five.every(c => l.filter(i => board[i] === c).length <= 3))) return board;
  }
}

// Zufällig, aber in zehn Songs kommt jede Kategorie genau zweimal.
function drawCategory(game, rnd = Math.random) {
  if (!game.bag.length) game.bag = shuffle([...five, ...five], rnd);
  game.cat = game.bag.pop();
}

// play: 'fields' = Bingofelder auf dem Handy, 'colors' = Farben sammeln ohne Felder.
export function newQuiz(names, deck, playlist, play) {
  const game = {
    ...newBingo(deck, playlist), play, bag: [], hits: [], queue: [], cell: null,
    players: names.map(name => play === 'fields' ? { name, board: newBoard(), marks: [] } : { name, colors: [], stars: 0 }),
  };
  drawCategory(game);
  return game;
}

export const bingoLine = p => LINES.find(l => l.every(i => p.marks.includes(i))) ?? null;
export const openCells = (p, cat) => p.board.flatMap((c, i) => c === cat && !p.marks.includes(i) ? [i] : []);
export const hasWon = p => p.board ? !!bingoLine(p) : p.stars >= (SIZE - p.colors.length) * STARS_PER_COLOR;

function endRound(game, deck) {
  game.hits = []; game.queue = []; game.cell = null;
  if (game.players.some(hasWon)) { game.pos++; game.phase = 'end'; return; }
  nextSong(game, deck);
  if (game.phase === 'guess') drawCategory(game);
}

// Nach dem Aufdecken: game.hits sind die Teams mit richtiger Antwort.
// Alle werten dieselbe Runde zu Ende, deshalb können auch mehrere gleichzeitig gewinnen.
export function award(game, deck) {
  const hits = [...game.hits].sort((a, b) => a - b);
  if (game.play === 'fields') {
    game.queue = hits.filter(i => openCells(game.players[i], game.cat).length);
    if (game.queue.length) { game.phase = 'pick'; game.cell = null; return; }
  } else for (const i of hits) {
    const p = game.players[i];
    if (p.colors.includes(game.cat)) p.stars++; else p.colors.push(game.cat);
  }
  endRound(game, deck);
}

export function markCell(game, deck) {
  const p = game.players[game.queue[0]];
  if (!openCells(p, game.cat).includes(game.cell)) return;
  p.marks.push(game.cell);
  game.queue.shift();
  game.cell = null;
  if (!game.queue.length) endRound(game, deck);
}

// Für die Rangliste: Wer gewonnen hat, steht immer vorn.
export const points = p => p.cards ? p.cards.length : (hasWon(p) ? 1000 : p.board ? p.marks.length : p.colors.length + p.stars / STARS_PER_COLOR);

export function yearFacts(year) {
  return {
    decade: `${Math.floor(year / 10) * 10}er`,
    millennium: year < 2000 ? 'Vor 2000' : year > 2000 ? 'Nach 2000' : 'Genau 2000',
    near2: `${year - 2} bis ${year + 2}`,
    near4: `${year - 4} bis ${year + 4}`,
  };
}

export function isCorrect(game, deck, fixes) {
  const song = deck[game.pos];
  const years = sorted(game.players[game.turn].cards, fixes).map(c => yearOf(c, fixes));
  return fits(years, game.gap, yearOf(song, fixes));
}

function nextSong(game, deck) {
  game.pos++;
  game.gap = null;
  game.phase = game.pos < (game.size ?? deck.length) ? 'guess' : 'end';
  if (game.phase === 'guess') game.startMs = middleStart(deck[game.pos].ms);
}

export function finishTurn(game, deck, fixes) {
  const p = game.players[game.turn];
  if (isCorrect(game, deck, fixes)) p.cards.push(deck[game.pos]);
  if (p.cards.length >= GOAL) {
    game.pos++;
    game.phase = 'end';
    return;
  }
  game.turn = (game.turn + 1) % game.players.length;
  nextSong(game, deck);
}

export const skipSong = nextSong;

export function winners(game) {
  const best = Math.max(...game.players.map(points));
  return game.players.filter(p => points(p) === best);
}

// Stapel für eine neue Partie: Schon gespielte Songs liegen hinter „size“ und kommen nicht dran.
// Sie bleiben im Stapel, damit man sie später wieder zulassen kann.
export function freshDeck(songs, played, max = Infinity) {
  const fresh = deal(songs.filter(s => !played.has(s.key))).slice(0, max);
  return { deck: [...fresh, ...songs.filter(s => played.has(s.key))].slice(0, max), size: fresh.length };
}
