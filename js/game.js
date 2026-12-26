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

export const sorted = (cards, fixes) => [...cards].sort((a, b) => yearOf(a, fixes) - yearOf(b, fixes));

// gap = Anzahl der Karten links von der gewählten Stelle. Gleiches Jahr gilt auf beiden Seiten.
export function fits(years, gap, year) {
  return (gap === 0 || years[gap - 1] <= year) && (gap === years.length || year <= years[gap]);
}

export function randomStart(ms, rnd = Math.random) {
  const latest = ms > 90000 ? ms - 45000 : ms / 2;
  return Math.floor(rnd() * latest);
}

// Startkarten kommen vom Anfang des Stapels, der erste Song liegt direkt dahinter.
export function newGame(names, deck, playlist, first = 0) {
  return {
    v: 1, playlist, turn: first, first, phase: 'guess', gap: null,
    pos: names.length, startMs: randomStart(deck[names.length].ms),
    players: names.map((name, i) => ({ name, cards: [deck[i]] })),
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
  game.phase = game.pos < deck.length ? 'guess' : 'end';
  if (game.phase === 'guess') game.startMs = randomStart(deck[game.pos].ms);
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
  const best = Math.max(...game.players.map(p => p.cards.length));
  return game.players.filter(p => p.cards.length === best);
}

// Revanche: ungespielte Songs zuerst, bereits gespielte ans Ende.
export const redeal = (game, deck) => [...shuffle(deck.slice(game.pos)), ...shuffle(deck.slice(0, game.pos))];
