// „Solo oder Band“: Spotify liefert das nicht, deshalb fragt die App MusicBrainz.
const MB = 'https://musicbrainz.org/ws/2/';
const KEY = 'hitsprung.artists';
const KINDS = { Person: 'solo', Character: 'solo', Group: 'band', Orchestra: 'band', Choir: 'band' };

let known = {};
try { known = JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { /* leer anfangen */ }

const norm = s => s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, '');
export const kindFromType = type => KINDS[type] ?? null;
// Alte Spielstände kennen nur die zusammengesetzte Interpretenzeile.
export const mainArtist = song => song.main ?? song.artist.split(', ')[0];
const keyOf = song => song.aid ?? norm(mainArtist(song));

export const kindOf = song => known[keyOf(song)] ?? null;
export function setKind(song, kind) {
  known[keyOf(song)] = kind;
  try { localStorage.setItem(KEY, JSON.stringify(known)); } catch { /* gilt dann nur bis zum Neuladen */ }
}

// Name aus der Suche nur übernehmen, wenn er wirklich passt und eindeutig ist.
export function kindFromSearch(artists, name) {
  const kinds = new Set((artists ?? [])
    .filter(a => norm(a.name) === norm(name) && a.score >= 90)
    .map(a => kindFromType(a.type)).filter(Boolean));
  return kinds.size === 1 ? [...kinds][0] : null;
}

// MusicBrainz erlaubt eine Anfrage pro Sekunde.
let queue = Promise.resolve(), last = 0;
function get(path) {
  const job = queue.then(async () => {
    for (let attempt = 0; ; attempt++) {
      const wait = last + (attempt ? 2000 : 1100) - Date.now();
      if (wait > 0) await new Promise(r => setTimeout(r, wait));
      last = Date.now();
      const r = await fetch(MB + path, { signal: AbortSignal.timeout(8000) });
      if (r.ok) return r.json();
      if (r.status === 404) return null;
      if (r.status !== 503 || attempt >= 2) throw new Error('musicbrainz ' + r.status); // 503 = gerade überlastet
    }
  });
  queue = job.catch(() => {});
  return job;
}

const running = new Map();
export function lookup(song) {
  const key = keyOf(song);
  if (known[key]) return Promise.resolve(known[key]);
  if (!running.has(key)) running.set(key, find(song).catch(() => null).then(kind => {
    running.delete(key);
    if (kind && !known[key]) setKind(song, kind);
    return known[key] ?? null;
  }));
  return running.get(key);
}

async function find(song) {
  if (song.aid) {
    const link = encodeURIComponent('https://open.spotify.com/artist/' + song.aid);
    const r = await get(`url?resource=${link}&inc=artist-rels&fmt=json`);
    const kinds = new Set((r?.relations ?? []).map(x => kindFromType(x.artist?.type)).filter(Boolean));
    if (kinds.size === 1) return [...kinds][0];
  }
  const name = mainArtist(song);
  const q = encodeURIComponent(`artist:"${name.replace(/["\\]/g, ' ')}"`);
  return kindFromSearch((await get(`artist?query=${q}&limit=10&fmt=json`))?.artists, name);
}
