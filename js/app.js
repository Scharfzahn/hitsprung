import * as sp from './spotify.js';
import * as g from './game.js';
import * as artist from './artist.js';
import * as fx from './effects.js';

const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const toastBox = document.querySelector('#toast');
const MAX_DECK = 4000; // passt sicher in den Browser-Speicher

/* ---------- Speicher ---------- */
const load = (k, d) => { try { return JSON.parse(localStorage.getItem('hitsprung.' + k)) ?? d; } catch { return d; } };
const save = (k, v) => {
  try {
    if (v == null) localStorage.removeItem('hitsprung.' + k);
    else localStorage.setItem('hitsprung.' + k, JSON.stringify(v));
  } catch { toast('Der Browser-Speicher ist voll. Dein Spielstand wird gerade nicht gesichert.'); }
};
let game = load('game', null);
let deck = load('deck', []);
let fixes = load('years', {});
let mode = load('mode', 'timeline');
let variant = load('variant', 'fields'); // Bingo: 'fields', 'colors' oder 'cards' (eigene Karten)
let source = load('source', 'playlists');
const thisYear = new Date().getFullYear();
let years = load('range', { from: g.OLDEST, to: null, half: false }); // to: null = bis heute
let genres = load('genres', []).filter(x => g.GENRES.some(([id]) => id === x)); // leer = alle
let names = load('names', ['Team 1', 'Team 2']);
if (!game || game.v !== 1 || !deck.length) game = null;

// Schlüssel aller Songs, die auf diesem Gerät liefen oder aufgedeckt wurden.
// Beim ersten Mal zählen die bisherigen Songs der laufenden Partie mit.
const played = new Set(load('played', game ? deck.slice(game.players.length, game.pos).map(s => s.key) : []));
function markPlayed(song) {
  if (played.has(song.key)) return;
  played.add(song.key);
  save('played', [...played]);
}

let playlists = null, listError = '', chosen = [], search = '', loading = null;
let started = false; // Song seit dem Laden der Seite gestartet?
let busy = false, screen = 'start';
let flip = false, scored = null, spin = false; // einmalige Animationen für den nächsten Bildschirm
const saveGame = () => save('game', game);
const isQuiz = () => !!game?.play; // Bingo, bei dem die App Kategorie und Punkte verwaltet

/* ---------- DOM-Helfer: Texte landen nie als HTML in der Seite ---------- */
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter(c => c != null && c !== false));
  return el;
}
const btn = (label, onclick, cls = 'btn wide', props = {}) => h('button', { type: 'button', class: cls, onclick, ...props }, label);

function show(name, ...kids) {
  const key = document.activeElement?.dataset?.key;
  const y = scrollY;
  const changed = screen !== name;
  screen = name;
  app.classList.toggle('fresh', changed);
  app.classList.toggle('playing', started && sp.isPlaying());
  if (changed) fx.stopConfetti();
  app.replaceChildren(...kids.flat().filter(Boolean));
  if (changed) scrollTo(0, 0);
  else {
    scrollTo(0, y);
    if (key) app.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  }
}

let toastTimer;
function toast(text) {
  toastBox.textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastBox.textContent = ''; }, 6000);
}

function openDialog(title, ...kids) {
  dialog.replaceChildren(h('div', { class: 'stack' }, h('h2', { id: 'dialog-title' }, title), ...kids));
  if (!dialog.open) dialog.showModal();
}
const closeDialog = () => dialog.close();

function ask(title, text, yes, action) {
  openDialog(title, h('p', {}, text),
    btn(yes, () => { closeDialog(); action(); }),
    btn('Abbrechen', closeDialog, 'btn wide second'));
}

/* ---------- Bildschirme ---------- */
function render() {
  fx.setTheme(fx.colorOf(!game ? 0 : game.phase === 'pick' ? game.queue[0] : isQuiz() && game.phase !== 'end' ? game.cat : game.mode === 'bingo' && !isQuiz() ? game.pos : game.phase === 'end' ? game.players.indexOf(g.winners(game)[0]) : game.turn));
  if (loading) return renderLoading();
  if (game?.phase === 'guess') return renderGuess();
  if (game?.phase === 'reveal') return renderReveal();
  if (game?.phase === 'pick') return renderPick();
  if (game?.phase === 'end') return renderEnd();
  if (sp.isLoggedIn()) return renderSetup();
  renderStart();
}

const top = (label, action) => h('header', { class: 'top' },
  h('span', { class: 'brand' }, 'Hitsprung'),
  h('div', {}, label && btn(label, action, 'link'), ' ', btn('Einstellungen', settings, 'link')));

// Schallplatte: verrät nichts, dreht sich aber, solange der Song läuft.
const disc = big => h('div', { class: big ? 'disc big' : 'disc', 'aria-hidden': 'true' }, h('i', { style: fx.inPhase(2400) }), h('b', {}, '?'));
const equalizer = () => h('div', { class: 'eq', 'aria-hidden': 'true' }, Array.from({ length: 32 }, (_, i) => h('i', { style: `--c:${fx.BRIGHT[i % 5]};${fx.inPhase(900 + i * 37 % 500, i * 211)};animation-duration:${900 + i * 37 % 500}ms` })));

function heroArt(steady) {
  const t = document.createElement('template');
  const ticks = Array.from({ length: 41 }, (_, i) => `<path d="M${i * 9} 102v${i % 5 ? 7 : 15}"/>`).join('');
  const rings = fx.BRIGHT.map((c, i) => { const r = 120 - i * 17; return `<path class="ring" pathLength="1" style="--i:${i}" d="M${166 - r} 130A${r} ${r} 0 0 1 ${166 + r} 130" fill="none" stroke="${c}" stroke-width="17"/>`; }).join('');
  t.innerHTML = `<svg class="hero-svg${steady ? '' : ' draw'}" viewBox="0 -46 360 200" aria-hidden="true">${rings}<path d="M0 129h360v25H0z" fill="#ffc936"/><g stroke="#13264a" stroke-width="2" transform="translate(0 27)">${ticks}</g><circle class="lander" r="11" fill="#fff"/></svg>`;
  if (steady) t.content.querySelector('.lander').style = fx.inPhase(3600);
  return t.content.firstChild;
}

function renderStart() {
  show('start', top(),
    h('div', { class: 'hero' },
      h('h1', { class: 'logo', 'aria-label': 'Hitsprung' }, [...'Hitsprung'].map((c, i) => h('span', { 'aria-hidden': 'true', style: `--i:${i}` }, c))), heroArt(),
      h('p', {}, 'Song hören, Jahr schätzen, in die Zeitleiste einordnen. Wer zuerst zehn Karten hat, gewinnt.')),
    h('div', { class: 'foot' },
      btn('Mit Spotify anmelden', () => sp.login().catch(fail)),
      h('p', { class: 'muted' }, 'Du brauchst Spotify Premium.')));
}

async function loadPlaylists() {
  listError = ''; playlists = null;
  render();
  try { playlists = await sp.myPlaylists(); }
  catch (e) { listError = e.message; }
  if (!game && !loading) render();
}

function renderSetup() {
  if (!playlists && !listError && screen !== 'setup') { screen = 'setup'; loadPlaylists(); return; }
  const setName = (i, v) => { names[i] = v; save('names', names); };
  const hits = (playlists ?? []).filter(p => p.name.toLowerCase().includes(search.toLowerCase()));
  show('setup', top(),
    h('section', {}, h('h2', {}, 'Was spielt ihr?'),
      h('div', { class: 'modes' }, [['timeline', 'Zeitleiste', 'Songs nach Jahr einordnen'], ['bingo', 'Bingo', 'Kategorie erraten, auch ohne Karten']].map(([id, t, sub], i) =>
        h('button', { type: 'button', class: 'pick', style: `--c:${fx.colorOf(i + 1)}`, 'data-key': id, 'aria-pressed': String(mode === id), onclick: () => { mode = id; save('mode', mode); render(); } },
          h('span', {}, t, h('small', {}, sub)))))),
    mode === 'bingo' && variantSection(),
    (mode !== 'bingo' || variant !== 'cards') && h('section', { class: 'stack' }, h('h2', {}, 'Wer spielt mit?'),
      names.map((n, i) => h('div', { class: 'player' }, h('b', { style: `--c:${fx.colorOf(i)}` }, String(i + 1)),
        h('input', { class: 'field', value: n, maxlength: 24, onfocus: e => { if (/^Team \d+$/.test(e.target.value)) e.target.select(); }, 'aria-label': `Name von Spieler oder Team ${i + 1}`, autocomplete: 'off', oninput: e => setName(i, e.target.value) }),
        names.length > g.MIN_PLAYERS && btn('Entfernen', () => { names.splice(i, 1); save('names', names); render(); }, 'link', { 'aria-label': `${n || `Team ${i + 1}`} entfernen` }))),
      names.length < g.MAX_PLAYERS && btn('Spieler oder Team hinzufügen', () => {
        names.push(`Team ${names.length + 1}`); save('names', names); render();
      }, 'btn wide second')),
    h('section', {}, h('h2', {}, 'Woher kommen die Songs?'),
      h('div', { class: 'modes' }, [['playlists', 'Meine Playlists', 'Eine oder zwei auswählen'], ['search', 'Spotify-Suche', 'Nach Jahr und Musikrichtung, ohne Playlist']].map(([id, t, sub], i) =>
        h('button', { type: 'button', class: 'pick', style: `--c:${fx.colorOf(i + 3)}`, 'data-key': id, 'aria-pressed': String(source === id), onclick: () => { source = id; save('source', source); render(); } },
          h('span', {}, t, h('small', {}, sub)))))),
    yearSection(),
    source === 'search' && genreSection(),
    source === 'playlists' && h('section', {}, h('h2', {}, 'Welche Playlist?'),
      h('p', { class: 'muted lead' }, 'Wähl eine oder zwei. Bei zweien kommt die Hälfte der Songs aus jeder.'),
      listError ? h('div', { class: 'stack' }, h('p', {}, listError), btn('Noch mal laden', loadPlaylists, 'btn wide second'))
        : !playlists ? h('p', { class: 'muted' }, 'Deine Playlists werden geladen …')
        : !playlists.length ? h('div', { class: 'stack' }, h('p', {}, 'Du hast noch keine eigene Playlist. Leg in Spotify eine an und lade die Liste neu.'), btn('Liste neu laden', loadPlaylists, 'btn wide second'))
        : h('div', { class: 'stack' },
          playlists.length > 1 && btn('Playlist auslosen', drawPlaylists, 'btn wide second', { 'data-key': 'draw' }),
          playlists.length > 8 && h('input', { class: 'field', type: 'search', placeholder: 'Playlist suchen', 'aria-label': 'Playlist suchen', value: search, 'data-key': 'search', oninput: e => {
            search = e.target.value; const at = e.target.selectionStart; render();
            app.querySelector('[data-key=search]')?.setSelectionRange(at, at);
          } }),
          hits.length ? h('ul', { class: 'list' }, hits.map((p, i) => h('li', { style: `--i:${i};--c:${fx.colorOf(i + 1)}` }, h('button', {
            type: 'button', class: 'pick', 'data-key': p.id, 'aria-pressed': String(chosen.some(c => c.id === p.id)), onclick: () => togglePlaylist(p),
          }, p.cover ? h('img', { src: p.cover, alt: '', loading: 'lazy' }) : h('i'), h('span', {}, p.name), p.count != null && h('small', {}, `${p.count} Songs`)))))
            : h('p', { class: 'muted' }, 'Keine Playlist mit diesem Namen.'))),
    h('div', { class: 'foot' }, btn(source === 'search' ? 'Spiel starten' : !chosen.length ? 'Wähl eine Playlist' : chosen.length > 1 ? 'Mit beiden Playlists starten' : 'Spiel starten', startGame, 'btn wide', { disabled: source !== 'search' && !chosen.length })));
}

const VARIANTS = [
  ['fields', 'Bingofelder', 'Jedes Team hat ein Feld auf dem Handy', 'Zu jedem Song lost die App eine Kategorie aus. Wer richtig liegt, kreuzt ein Feld in dieser Farbe an. Fünf in einer Reihe gewinnen, auch schräg.'],
  ['colors', 'Farben sammeln', 'Schneller, ganz ohne Felder', `Zu jedem Song lost die App eine Kategorie aus. Wer richtig liegt, bekommt ihre Farbe. Habt ihr die Farbe schon, gibt es einen Stern. ${g.STARS_PER_COLOR} Sterne ersetzen eine fehlende Farbe. Wer zuerst alle fünf hat, gewinnt.`],
  ['cards', 'Eigene Karten', 'Ihr habt die Hitster-Bingo-Karten da', 'Die App spielt die Songs ab und zeigt die Lösungen. Die Kategorie bestimmt ihr selbst.'],
];
function variantSection() {
  return h('section', {}, h('h2', {}, 'Wie spielt ihr Bingo?'),
    h('div', { class: 'modes' }, VARIANTS.map(([id, t, sub], i) =>
      h('button', { type: 'button', class: 'pick', style: `--c:${fx.colorOf(i + 5)}`, 'data-key': 'variant-' + id, 'aria-pressed': String(variant === id), onclick: () => { variant = id; save('variant', variant); render(); } },
        h('span', {}, t, h('small', {}, sub))))),
    h('p', { class: 'muted explain' }, VARIANTS.find(([id]) => id === variant)[3]));
}

const range = () => ({ ...years, to: years.to ?? thisYear });

const genreName = id => g.GENRES.find(([x]) => x === id)[1];

function genreSection() {
  const set = list => { genres = list; save('genres', genres); render(); };
  const chip = (id, label, on, click, i) => h('button', { type: 'button', class: 'chip', style: `--c:${i ? fx.colorOf(i) : 'var(--track-deep)'}`, 'data-key': 'genre-' + id, 'aria-pressed': String(on), onclick: click }, label);
  return h('section', {}, h('h2', {}, 'Welche Musikrichtung?'),
    h('p', { class: 'muted lead' }, 'Du kannst mehrere auswählen.'),
    h('div', { class: 'chips' }, chip('all', 'Alle', !genres.length, () => set([]), 0),
      g.GENRES.map(([id, label], i) => chip(id, label, genres.includes(id),
        () => set(genres.includes(id) ? genres.filter(x => x !== id) : [...genres, id]), i + 1))));
}

function yearSection() {
  const now = range();
  const set = change => {
    const y = { ...now, ...change };
    if (y.from > y.to) { if ('from' in change) y.to = y.from; else y.from = y.to; }
    years = { ...y, to: y.to >= thisYear ? null : y.to };
    save('range', years); render();
  };
  const list = Array.from({ length: thisYear - g.OLDEST + 1 }, (_, i) => g.OLDEST + i);
  const pick = (key, label) => h('label', {}, label, h('select', { class: 'field', 'data-key': key, onchange: e => set({ [key]: Number(e.target.value) }) },
    list.map(y => h('option', { value: String(y), selected: y === now[key] }, key === 'from' && y === g.OLDEST && source === 'playlists' ? `${y} und früher` : String(y)))));
  return h('section', {}, h('h2', {}, 'Welche Jahre?'),
    h('div', { class: 'years' }, pick('from', 'Von'), pick('to', 'Bis')),
    g.spans2000(now) && h('label', { class: 'check' }, h('input', { type: 'checkbox', 'data-key': 'half', checked: now.half, onchange: e => set({ half: e.target.checked }) }),
      h('span', {}, 'Halb und halb: gleich viele Songs von vor 2000 und ab 2000')));
}

// Lost so viele Playlists aus, wie gerade gewählt sind (mindestens eine), möglichst andere als bisher.
function drawPlaylists() {
  const usable = playlists.filter(p => p.count !== 0);
  const fresh = usable.filter(p => !chosen.some(c => c.id === p.id));
  const old = usable.filter(p => !fresh.includes(p));
  chosen = [...g.shuffle(fresh), ...g.shuffle(old)].slice(0, Math.max(1, chosen.length));
  render();
  if (chosen.length) toast(`Ausgelost: ${chosen.map(c => c.name).join(' und ')}`);
}

function togglePlaylist(p) {
  if (chosen.some(c => c.id === p.id)) chosen = chosen.filter(c => c.id !== p.id);
  else if (chosen.length < 2) chosen = [...chosen, p];
  else return toast('Zwei Playlists sind schon gewählt. Tipp eine davon an, um sie abzuwählen.');
  render();
}

function renderLoading() {
  show('loading', top(), h('div', { class: 'hero' }, heroArt(true),
    h('h2', {}, loading.text ?? `„${loading.name}“ wird geladen`),
    h('progress', { max: loading.total || 1, value: loading.done, 'aria-label': 'Songs geladen' }),
    h('p', { class: 'muted' }, loading.total ? loading.text ? `${loading.done} von ${loading.total} Suchen fertig` : `${loading.done} von ${loading.total} Songs` : 'Einen Moment …')));
}

async function startGame() {
  const searching = source === 'search';
  if (loading || (!searching && !chosen.length)) return;
  const span = range();
  const title = searching ? [...genres.map(genreName), `${span.from} bis ${span.to}`].join(', ') : chosen.map(c => c.name).join(' + ');
  const progress = (done, total) => { Object.assign(loading, { done, total }); render(); };
  let error, ready, missing = [];
  try {
    const lists = [];
    if (searching) {
      loading = { text: `${genres.length ? genres.map(genreName).join(', ') : 'Songs'} von ${span.from} bis ${span.to} ${genres.length === 1 ? 'wird' : 'werden'} gesucht`, done: 0, total: 0 };
      render();
      const result = await sp.searchSongs(g.searchPlan({ ...span, genres }), progress);
      missing = result.missing;
      if (genres.length && !result.items.length) throw new Error('Spotify findet zu dieser Musikrichtung in diesen Jahren nichts. Nimm mehr Jahre oder eine andere Richtung dazu.');
      lists.push(result.items.map(g.toSong));
    } else for (const c of chosen) {
      loading = { name: c.name, done: 0, total: 0 };
      render();
      lists.push((await sp.playlistItems(c.id, progress)).map(g.toSong));
    }
    let pool = g.inYears(g.combine(lists, fixes), fixes, span);
    if (lists.length > 1) {
      const empty = [0, 1].find(i => !pool.some(s => s.src === i));
      if (empty != null) throw new Error(`„${chosen[empty].name}“ hat in diesen Jahren keine eigenen spielbaren Songs. Songs, die in beiden Playlists stecken, zählen nur einmal.`);
    }
    if (span.half && g.spans2000(span)) {
      const old = pool.filter(s => g.yearOf(s, fixes) < 2000).length;
      if (!old || old === pool.length) throw new Error(`Halb und halb geht nicht: Deine Auswahl hat keine Songs ${old ? 'ab' : 'von vor'} 2000.`);
      pool = g.splitAt2000(pool, fixes);
    }
    const list = names.map((n, i) => n.trim() || `Team ${i + 1}`);
    ready = { songs: pool, setup: { mode, play: mode === 'bingo' && variant !== 'cards' ? variant : null, names: list, title, first: 0 } };
  } catch (e) { error = e; }
  loading = null;
  if (error) { render(); fail(error); } else {
    begin(ready.songs, ready.setup);
    if (game && missing.length) toast(`In diesen Jahren hat Spotify nichts gefunden zu: ${missing.map(genreName).join(', ')}.`);
  }
}

// Startet eine Partie nur mit Songs, die auf diesem Gerät noch nicht gespielt wurden.
function begin(songs, setup) {
  const bingo = setup.mode === 'bingo';
  const need = setup.play ? g.SIZE : bingo ? 1 : setup.names.length * 2;
  if (songs.length < need) {
    render();
    return fail(new Error(setup.play ? `Deine Auswahl hat nur ${songs.length} spielbare Songs. Für Bingo brauchst du mindestens ${need}.`
      : bingo ? 'Deine Auswahl hat keine spielbaren Songs.'
      : `Deine Auswahl hat nur ${songs.length} spielbare Songs. Für ${setup.names.length} Spieler brauchst du mindestens ${need}.`));
  }
  const next = g.freshDeck(songs, played, MAX_DECK);
  if (next.size < need) {
    render();
    return openDialog('Fast alles schon gespielt',
      h('p', {}, `Von diesen ${songs.length} Songs ${next.size === 1 ? 'ist nur noch einer' : `sind nur noch ${next.size}`} neu. Das reicht nicht für eine Partie.`),
      btn('Gespielte wieder zulassen', () => {
        closeDialog();
        for (const s of songs) played.delete(s.key);
        save('played', [...played]);
        begin(songs, setup);
      }),
      btn('Andere Songs wählen', () => { closeDialog(); if (game) endGame(); }, 'btn wide second'));
  }
  deck = next.deck;
  game = setup.play ? g.newQuiz(setup.names, deck, setup.title, setup.play) : bingo ? g.newBingo(deck, setup.title) : g.newGame(setup.names, deck, setup.title, setup.first);
  game.size = next.size;
  started = false; spin = isQuiz();
  save('deck', deck); saveGame(); render();
  callTeam();
  const groups = list => new Set(list.map(s => s.src ?? 0)).size;
  if (groups(deck.slice(0, next.size)) < groups(songs)) toast('Aus einem Teil deiner Auswahl sind alle Songs schon gespielt. Halb und halb klappt deshalb nicht mehr.');
  else if (setup.play && next.size < 25) toast(`Es sind nur noch ${next.size} neue Songs da. Vielleicht schafft es niemand bis zum Ende, dann gewinnt, wer am weitesten ist.`);
  else if (!bingo && next.size < setup.names.length * 10) toast(`Es sind noch ${next.size} neue Songs da. Vielleicht erreicht niemand zehn Karten, dann gewinnen die meisten.`);
}

const bibs = () => h('ul', { class: 'bibs', 'aria-label': 'Kartenstand' }, game.players.map((p, i) =>
  h('li', { class: i === scored ? 'bib up' : 'bib', style: `--c:${fx.colorOf(i)}`, 'aria-current': i === game.turn && 'true' }, h('b', {}, String(p.cards.length)), h('span', {}, p.name))));

const gapLabel = (years, i) => !i ? `Vor ${years[0]}` : i === years.length ? `Nach ${years[i - 1]}`
  : years[i - 1] === years[i] ? `Auch ${years[i]}` : `Zwischen ${years[i - 1]} und ${years[i]}`;

const playLabel = () => busy ? 'Einen Moment …' : !started ? 'Song abspielen' : sp.isPlaying() ? 'Pause' : 'Weiterhören';

const songControls = () => h('div', { class: 'row' },
  btn(playLabel(), togglePlay, 'btn second', { id: 'play', 'data-key': 'play', disabled: busy }),
  btn('Andere Stelle', otherSpot, 'btn second', { 'data-key': 'spot', disabled: busy || !started }));

function renderBingo() {
  show('guess' + game.pos, top('Beenden', quit),
    h('div', { class: 'hero bingo' }, disc(true), h('p', { class: 'muted' }, `Song ${game.pos + 1} von ${game.size ?? deck.length}`),
      h('h1', {}, 'Hört gut zu!'),
      h('p', {}, 'Schreibt eure Antwort auf die Bingo-Karte. Wenn alle fertig sind, deckt ihr auf.')),
    h('div', { class: 'foot' }, equalizer(), songControls(),
      btn('Aufdecken', reveal, 'btn wide', { disabled: busy || !started }),
      btn('Song überspringen', skip, 'link', { disabled: busy })));
}

/* ---------- Bingo ohne eigene Karten ---------- */
const catTiles = () => h('ul', { class: 'cats', 'aria-hidden': 'true' }, g.CATEGORIES.map((c, i) =>
  h('li', { class: i === game.cat && 'on', style: `--c:${fx.colorOf(i)}` }, c.short)));

// Kleines Feld für die Übersicht
const miniBoard = p => {
  const line = g.bingoLine(p) ?? [];
  return h('div', { class: 'mini', 'aria-hidden': 'true' }, p.board.map((c, i) =>
    h('i', { class: p.marks.includes(i) && (line.includes(i) ? 'x win' : 'x'), style: `--c:${fx.colorOf(c)}` })));
};
const amount = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const scoreText = p => p.cards ? `${p.cards.length} Karten`
  : p.board ? g.hasWon(p) ? 'Bingo!' : amount(p.marks.length, 'Kreuz', 'Kreuze')
  : [amount(p.colors.length, 'Farbe', 'Farben'), p.stars && amount(p.stars, 'Stern', 'Sterne')].filter(Boolean).join(', ');

const standing = () => h('ul', { class: game.play === 'fields' ? 'boards' : 'colors', 'aria-label': 'Spielstand' }, game.players.map(p =>
  h('li', {}, h('div', {}, h('strong', {}, p.name), h('small', {}, scoreText(p))),
    p.board ? miniBoard(p) : h('div', { class: 'dots', 'aria-hidden': 'true' },
      g.CATEGORIES.map((c, i) => h('i', { class: p.colors.includes(i) && 'x', style: `--c:${fx.colorOf(i)}` }, c.short))))));

function renderQuiz() {
  const cat = g.CATEGORIES[game.cat], spinning = spin && !fx.calm();
  spin = false;
  const tiles = catTiles();
  const box = h('div', { class: spinning ? 'asked spinning' : 'asked', 'aria-live': 'polite' }, h('h1', {}, cat.name), h('p', {}, cat.ask));
  show('guess' + game.pos, top('Beenden', quit),
    h('p', { class: 'muted' }, `Song ${game.pos + 1} von ${game.size ?? deck.length}`),
    tiles, h('div', { class: 'turn' }, box, disc()),
    h('p', { class: 'muted quiet' }, 'Jedes Team schreibt seine Antwort verdeckt auf. Wenn alle fertig sind, deckt ihr auf.'),
    standing(),
    h('div', { class: 'foot' }, equalizer(), songControls(),
      btn('Aufdecken', reveal, 'btn wide', { disabled: busy || !started }),
      btn('Song überspringen', skip, 'link', { disabled: busy })));
  if (!spinning) return;
  fx.setTheme(fx.colorOf(7)); // neutral, bis die Kategorie feststeht
  fx.spinTo([...tiles.children], game.cat, () => { box.classList.remove('spinning'); fx.setTheme(fx.colorOf(game.cat)); });
}

function renderQuizReveal() {
  const song = deck[game.pos], cat = g.CATEGORIES[game.cat];
  const toggle = i => { game.hits = game.hits.includes(i) ? game.hits.filter(x => x !== i) : [...game.hits, i]; saveGame(); render(); };
  show('reveal' + game.pos, top('Beenden', quit), h('h1', { class: 'solved' }, cat.name), songCard(song, 'song plain', cat.id),
    h('section', {}, h('h2', {}, 'Wer hat es gewusst?'),
      h('p', { class: 'muted lead' }, cat.id === 'millennium' && g.yearOf(song, fixes) === 2000 ? 'Genau 2000: Beide Antworten zählen. Tipp alle an, die richtig liegen.' : 'Tipp alle an, die richtig liegen.'),
      h('ul', { class: 'list' }, game.players.map((p, i) => h('li', {}, h('button', {
        type: 'button', class: 'pick', style: `--c:${fx.colorOf(i)}`, 'data-key': 'hit' + i, 'aria-pressed': String(game.hits.includes(i)), onclick: () => toggle(i),
      }, h('i', { class: 'tick' }, game.hits.includes(i) ? '✓' : ''), h('span', {}, p.name), h('small', {}, scoreText(p))))))),
    h('div', { class: 'foot' }, h('div', { class: 'row' },
      started && btn(playLabel(), togglePlay, 'btn second', { id: 'play', 'data-key': 'play', disabled: busy }),
      btn(game.hits.length ? 'Weiter' : 'Niemand richtig', next, 'btn', { disabled: busy }))));
}

function renderPick() {
  const who = game.queue[0], p = game.players[who], cat = g.CATEGORIES[game.cat], open = g.openCells(p, game.cat);
  show(`pick${game.pos}-${who}`, top('Beenden', quit),
    h('div', { class: 'turn' }, h('div', {}, h('h1', {}, p.name), h('p', { class: 'muted' }, `Kreuzt ein Feld „${cat.name}“ an.`))),
    h('div', { class: 'board' }, p.board.map((c, i) => {
      const marked = p.marks.includes(i), can = open.includes(i);
      return h('button', {
        type: 'button', class: marked ? 'cell x' : can ? 'cell can' : 'cell', style: `--c:${fx.colorOf(c)}`, 'data-key': 'cell' + i, disabled: !can,
        'aria-pressed': can && String(game.cell === i),
        'aria-label': `Reihe ${Math.floor(i / g.SIZE) + 1}, Spalte ${i % g.SIZE + 1}: ${g.CATEGORIES[c].name}${marked ? ', angekreuzt' : ''}`,
        onclick: () => { game.cell = i; saveGame(); render(); },
      }, g.CATEGORIES[c].short);
    })),
    h('div', { class: 'foot' }, btn(game.cell == null ? 'Wähl ein Feld' : 'Ankreuzen', () => {
      const line = g.bingoLine(p);
      g.markCell(game, deck);
      spin = game.phase === 'guess';
      saveGame(); render();
      if (!line && g.hasWon(p)) fx.confetti();
      if (game.phase === 'end') celebrate();
    }, game.cell == null ? 'btn wide' : 'btn wide go', { disabled: game.cell == null })));
}

const celebrate = () => fx.confetti({ count: 200, ms: 4200, y: 0.45 });

function renderGuess() {
  artist.lookup(deck[game.pos]); // schon beim Hören nachschlagen, zeigt noch nichts an
  if (isQuiz()) return renderQuiz();
  if (game.mode === 'bingo') return renderBingo();
  const p = game.players[game.turn];
  const cards = g.sorted(p.cards, fixes);
  const years = cards.map(c => g.yearOf(c, fixes));
  const gap = i => h('li', {}, h('button', {
    type: 'button', class: 'gap', 'data-key': 'gap' + i, 'aria-pressed': String(game.gap === i),
    onclick: () => { game.gap = i; saveGame(); render(); },
  }, gapLabel(years, i)));
  show('guess' + game.pos, top('Beenden', quit), bibs(),
    h('div', { class: 'turn' }, h('div', {}, h('h1', {}, p.name), h('p', { class: 'muted' }, 'Wo gehört der Song in deine Zeitleiste?')), disc()),
    h('ol', { class: 'tape' }, gap(0), cards.map((c, i) => [
      h('li', { style: `--i:${i};--c:${fx.decadeColor(years[i])}` }, h('button', { type: 'button', class: 'card', 'aria-label': `${years[i]}, ${c.title} von ${c.artist}. Jahr korrigieren`, onclick: () => editCard(c) },
        h('b', {}, String(years[i])), h('span', {}, h('strong', {}, c.title), h('small', {}, c.artist)))),
      gap(i + 1)])),
    h('div', { class: 'foot' }, equalizer(),
      songControls(),
      btn(game.gap == null ? 'Wähl eine Stelle' : 'Aufdecken', reveal, game.gap == null ? 'btn wide' : 'btn wide go', { disabled: game.gap == null }),
      btn('Song überspringen', skip, 'link', { disabled: busy })));
}

function reveal() {
  game.phase = 'reveal';
  markPlayed(deck[game.pos]);
  flip = !fx.calm();
  saveGame(); render();
  if (!flip) return;
  flip = false;
  const shown = screen;
  fx.rollYear(app.querySelector('.year .big'), g.yearOf(deck[game.pos], fixes), 500, 900);
  if (game.mode !== 'bingo' && g.isCorrect(game, deck, fixes)) setTimeout(() => {
    if (screen === shown && g.isCorrect(game, deck, fixes)) fx.confetti();
  }, 1450);
}

function yearInput(song, onSet, cls = 'year') {
  const input = h('input', { type: 'text', inputmode: 'numeric', maxlength: 4, 'aria-label': 'Erscheinungsjahr', value: String(g.yearOf(song, fixes)) });
  const set = v => {
    const y = Number(v);
    if (/^\d{4}$/.test(v) && y >= 1000 && y <= new Date().getFullYear() + 1) {
      if (y === song.year) delete fixes[song.key]; else fixes[song.key] = y;
      save('years', fixes);
      input.value = y;
      shown.textContent = y;
      onSet();
    } else input.value = g.yearOf(song, fixes);
  };
  // Safari schneidet große Ziffern in Eingabefeldern ab: das Feld erscheint erst beim Antippen.
  const shown = btn(String(g.yearOf(song, fixes)), () => { shown.replaceWith(input); input.focus(); input.select(); }, 'big', { 'data-key': 'year', 'aria-label': `Jahr ${g.yearOf(song, fixes)}, antippen zum Eingeben` });
  input.addEventListener('blur', () => { set(input.value.trim()); if (input.isConnected) input.replaceWith(shown); });
  input.addEventListener('keydown', e => { if (e.key === 'Enter') input.blur(); });
  const step = d => set(String(g.yearOf(song, fixes) + d));
  return h('div', { class: cls },
    btn('−', () => step(-1), '', { 'aria-label': 'Ein Jahr früher', 'data-key': 'minus' }), shown,
    btn('+', () => step(1), '', { 'aria-label': 'Ein Jahr später', 'data-key': 'plus' }));
}

function whoFact(song) {
  const kind = artist.kindOf(song);
  const box = h('dd', { 'aria-live': 'polite' });
  const choose = k => { artist.setKind(song, k); box.replaceWith(whoFact(song)); };
  const other = kind === 'solo' ? 'band' : 'solo';
  const label = { solo: 'Solo', band: 'Band' };
  if (kind) {
    box.append(h('span', {}, label[kind], song.guests && h('small', {}, `${artist.mainArtist(song)}, mit weiteren Interpreten`)),
      btn('Ändern', () => choose(other), 'link', { 'aria-label': `In ${label[other]} ändern` }));
  } else {
    box.append('Wird gesucht …');
    artist.lookup(song).then(found => {
      if (!box.isConnected) return;
      if (found) return box.replaceWith(whoFact(song));
      box.replaceChildren(h('span', {}, 'Unbekannt'), h('span', { class: 'who' }, btn('Solo', () => choose('solo'), 'link'), btn('Band', () => choose('band'), 'link')));
    });
  }
  return box;
}

function songCard(song, cls, asked) {
  const f = g.yearFacts(g.yearOf(song, fixes));
  const fact = (name, value, id) => h('div', { class: id && id === asked && 'hit' }, h('dt', {}, name), value instanceof Node ? value : h('dd', {}, value));
  return h('article', { class: flip ? `${cls} flip` : cls },
    flip && h('div', { class: 'back', 'aria-hidden': 'true' }, '?'),
    h('header', {}, song.cover && h('img', { src: song.cover, alt: `Cover von ${song.album}` }),
      h('div', {}, h('h2', {}, song.title), h('p', {}, song.artist))),
    yearInput(song, render),
    h('p', { class: 'hint' }, fixes[song.key] != null ? `Korrigiert und gespeichert. Spotify sagt ${song.year}.` : 'Jahr falsch, etwa wegen einer Neuauflage? Tipp es an.'),
    h('dl', {}, fact('Solo oder Band', whoFact(song), 'who'), fact('Jahrzehnt', f.decade, 'decade'), fact('Vor oder nach 2000', f.millennium, 'millennium'),
      fact('Jahr ±2', f.near2, 'near2'), fact('Jahr ±4', f.near4, 'near4'), song.album && fact('Album', song.album)));
}

function renderReveal() {
  if (isQuiz()) return renderQuizReveal();
  if (game.mode === 'bingo') {
    return show('reveal' + game.pos, top('Beenden', quit), h('h1', { class: 'solved' }, 'Aufgedeckt'), songCard(deck[game.pos], 'song plain'),
      h('div', { class: 'foot' }, h('div', { class: 'row' },
        started && btn(playLabel(), togglePlay, 'btn second', { id: 'play', 'data-key': 'play', disabled: busy }),
        btn('Nächster Song', next, 'btn', { disabled: busy }))));
  }
  const p = game.players[game.turn];
  const song = deck[game.pos];
  const ok = g.isCorrect(game, deck, fixes);
  const years = g.sorted(p.cards, fixes).map(c => g.yearOf(c, fixes));
  const wins = ok && p.cards.length + 1 >= g.GOAL;
  const place = gapLabel(years, game.gap);
  show('reveal' + game.pos, top('Beenden', quit), bibs(),
    h('h1', { class: `verdict ${ok ? 'yes' : 'no'}${flip ? ' late' : ''}` }, ok ? 'Richtig!' : 'Daneben!'),
    h('p', {}, `${p.name} sagt: ${place[0].toLowerCase()}${place.slice(1)}. ${ok ? 'Die Karte bleibt.' : 'Die Karte ist weg.'}`),
    songCard(song, ok ? 'song ok' : 'song'),
    h('div', { class: 'foot' }, h('div', { class: 'row' },
      started && btn(playLabel(), togglePlay, 'btn second', { id: 'play', 'data-key': 'play', disabled: busy }),
      btn(wins ? 'Zum Ergebnis' : 'Weiter', next, 'btn', { disabled: busy }))));
}

function editCard(song) {
  openDialog('Jahr korrigieren', h('p', {}, `${song.title} von ${song.artist}`),
    yearInput(song, () => { game.gap = null; saveGame(); render(); }, 'year bigger'),
    btn('Fertig', closeDialog));
}

function callTeam() {
  if (game.phase === 'guess' && game.mode !== 'bingo') fx.wipe(game.players[game.turn].name, fx.colorOf(game.turn));
}

function next() {
  sp.pause().catch(() => {});
  const who = game.turn;
  scored = game.mode !== 'bingo' && g.isCorrect(game, deck, fixes) ? who : null;
  if (isQuiz()) { g.award(game, deck); spin = game.phase === 'guess'; } else if (game.mode === 'bingo') g.skipSong(game, deck); else g.finishTurn(game, deck, fixes);
  started = false;
  saveGame(); render();
  scored = null;
  callTeam();
  if (game.phase === 'end' && (game.mode !== 'bingo' || isQuiz())) celebrate();
}

function skip() {
  ask('Song überspringen?', 'Der Song kommt in diesem Spiel nicht mehr dran. ', 'Überspringen', () => {
    sp.pause().catch(() => {});
    g.skipSong(game, deck);
    started = false;
    saveGame(); render();
  });
}

function restart() {
  begin(deck, {
    mode: game.mode, play: game.play, title: game.playlist, names: game.players.map(p => p.name),
    first: game.mode === 'bingo' ? 0 : (game.first + 1) % game.players.length,
  });
}

function podium(rank) {
  const place = p => 1 + rank.filter(o => g.points(o) > g.points(p)).length;
  const top3 = rank.slice(0, 3);
  return h('ol', { class: 'podium' }, [top3[1], top3[0], top3[2]].filter(Boolean).map(p =>
    h('li', { class: `place${place(p)}`, style: `--c:${fx.colorOf(game.players.indexOf(p))}`, 'aria-label': `Platz ${place(p)}: ${p.name}, ${scoreText(p)}` },
      h('span', {}, p.name), h('div', {}, h('b', {}, String(place(p))), h('small', {}, scoreText(p))))));
}

function renderEnd() {
  const buttons = h('div', { class: 'foot' }, btn('Noch eine Runde', restart), btn('Andere Playlist oder Spielart', endGame, 'btn wide second'));
  if (game.mode === 'bingo' && !isQuiz()) {
    return show('end', top(), h('div', { class: 'hero' }, h('h1', {}, 'Alle Songs gespielt'), heroArt(), h('p', {}, 'Mischt neu oder nehmt eine andere Playlist.')), buttons);
  }
  const best = g.winners(game);
  const rank = [...game.players].sort((a, b) => g.points(b) - g.points(a));
  const won = isQuiz() ? g.hasWon(rank[0]) : rank[0].cards.length >= g.GOAL;
  show('end', top(),
    h('div', { class: 'hero' },
      h('h1', { style: 'font-size:clamp(48px,15vw,84px)' }, best.length === 1 ? `${best[0].name} gewinnt!` : 'Unentschieden!'),
      podium(rank),
      !won && h('p', {}, isQuiz() ? 'Alle neuen Songs sind gespielt. Es gewinnt, wer am weitesten ist.' : 'Alle neuen Songs sind gespielt. Es zählen die meisten Karten.'),
      rank.length > 3 && h('ol', { class: 'rank', start: 4 }, rank.slice(3).map(p => h('li', { class: best.includes(p) && 'first' }, h('span', {}, p.name), h('b', {}, scoreText(p)))))),
    isQuiz() && standing(),
    buttons);
}

function endGame() {
  sp.pause().catch(() => {});
  game = null; deck = []; started = false;
  save('game', null); save('deck', null);
  render();
}
const quit = () => ask('Spiel beenden?', 'Der Spielstand geht verloren. Deine Jahreskorrekturen bleiben.', 'Spiel beenden', endGame);

/* ---------- Wiedergabe ---------- */
let wake = null;
async function keepAwake() {
  if (!game || document.visibilityState !== 'visible' || (wake && !wake.released)) return;
  try { wake = await navigator.wakeLock?.request('screen'); } catch { /* nicht verfügbar */ }
}
document.addEventListener('visibilitychange', keepAwake);

async function sound(action) {
  if (busy) return;
  sp.unlockAudio();
  keepAwake();
  busy = true; render();
  try { await action(); }
  catch (e) { fail(e); }
  finally { busy = false; render(); }
}

const startSong = () => sound(async () => {
  const song = deck[game.pos];
  const switched = await sp.play(song, game.startMs);
  started = true;
  markPlayed(song);
  if (switched) toast('Im Browser klappt die Wiedergabe nicht. Der Song läuft jetzt über die Spotify-App.');
});
const togglePlay = () => !started ? startSong() : sound(() => sp.isPlaying() ? sp.pause() : sp.resume());
function otherSpot() {
  game.startMs = g.randomStart(deck[game.pos].ms);
  saveGame();
  startSong();
}

function fail(e) {
  if (e.kind === 'device') return pickDevice(e.message);
  if (e.kind === 'auth') {
    render();
    return openDialog('Anmeldung nötig', h('p', {}, e.message), btn('Mit Spotify anmelden', () => sp.login().catch(fail)), btn('Schließen', closeDialog, 'btn wide second'));
  }
  openDialog('Das hat nicht geklappt',
    h('p', {}, e instanceof sp.SpotifyError || e.constructor === Error ? e.message : 'Unerwarteter Fehler. Lade die Seite neu, dein Spielstand bleibt erhalten.'),
    e.kind === 'sdk' && btn('Spotify-App benutzen', () => { closeDialog(); sp.setMode('remote'); startSong(); }),
    btn('Schließen', closeDialog, e.kind === 'sdk' ? 'btn wide second' : 'btn wide'));
}

async function pickDevice(message) {
  openDialog('Spotify-App verbinden', h('p', {}, 'Geräte werden gesucht …'));
  let list = [], error = '';
  try { list = await sp.devices(); } catch (e) { error = e.message; }
  if (!dialog.open) return;
  openDialog('Spotify-App verbinden',
    error ? h('p', {}, error) : list.length ? h('p', {}, message)
      : h('p', {}, 'Gerade ist kein Gerät erreichbar. Öffne Spotify, spiel kurz irgendeinen Song ab und komm hierher zurück.'),
    list.length > 0 && h('ul', { class: 'list' }, list.map(d => h('li', {}, btn(h('span', {}, d.name), () => {
      sp.chooseDevice(d.id); closeDialog(); startSong();
    }, 'pick')))),
    h('p', { class: 'hint' }, 'Tipp: Läuft Spotify auf diesem Handy, können Sperrbildschirm und Mitteilungen den Titel verraten. Mit einem Lautsprecher, Computer oder zweiten Handy bleibt er geheim.'),
    !list.length && h('a', { href: 'https://open.spotify.com/', target: '_blank', rel: 'noopener' }, 'Spotify öffnen'),
    btn('Neu suchen', () => pickDevice(message), 'btn wide second'),
    btn('Schließen', closeDialog, 'btn wide second'));
}

sp.onPlayback(() => {
  app.classList.toggle('playing', started && sp.isPlaying());
  const b = document.querySelector('#play'); if (b && !busy) b.textContent = playLabel(); });

/* ---------- Einstellungen ---------- */
function settings() {
  const id = h('input', { class: 'field', value: sp.getClientId(), autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
  const mode = h('select', { class: 'field' },
    [['auto', 'Automatisch'], ['browser', 'Nur im Browser'], ['remote', 'Spotify-App fernsteuern']].map(([v, t]) => h('option', { value: v, selected: v === sp.getMode() }, t)));
  const problem = h('p', { role: 'alert' });
  const count = Object.keys(fixes).length;
  openDialog('Einstellungen',
    h('label', {}, 'Wiedergabe', mode),
    h('label', {}, 'Spotify Client-ID', id),
    h('p', { class: 'hint' }, 'Bei einer eigenen Client-ID trägst du im Spotify-Dashboard diese Redirect-URI ein: ', h('code', {}, sp.REDIRECT_URI)),
    sp.getClientId() !== sp.DEFAULT_CLIENT_ID && btn('Voreingestellte Client-ID einsetzen', () => { id.value = sp.DEFAULT_CLIENT_ID; }, 'link'),
    problem,
    btn('Speichern', () => {
      const v = id.value.trim() || sp.DEFAULT_CLIENT_ID;
      if (!/^[0-9a-f]{32}$/i.test(v)) { problem.textContent = 'Eine Client-ID hat 32 Zeichen aus Ziffern und den Buchstaben a bis f.'; return; }
      const was = sp.isLoggedIn();
      if (mode.value !== sp.getMode()) { sp.pause().catch(() => {}); started = false; sp.setMode(mode.value); }
      sp.setClientId(v);
      closeDialog();
      if (was && !sp.isLoggedIn()) { signedOut(); toast('Client-ID gespeichert. Melde dich jetzt neu an.'); }
      render();
    }),
    h('p', { class: 'hint' }, played.size ? `${played.size} ${played.size === 1 ? 'Song wurde' : 'Songs wurden'} auf diesem Gerät schon gespielt und ${played.size === 1 ? 'kommt' : 'kommen'} in neuen Partien nicht mehr dran.` : 'Gespielte Songs merkt sich dieses Gerät. In neuen Partien kommen sie nicht mehr dran.'),
    played.size > 0 && btn('Alle gespielten Songs wieder zulassen', () =>
      ask('Wieder zulassen?', 'Alle bisher gespielten Songs können in neuen Partien wieder drankommen.', 'Wieder zulassen', () => { played.clear(); save('played', null); }), 'btn wide second'),
    count > 0 && btn(`${count} ${count === 1 ? 'Jahreskorrektur' : 'Jahreskorrekturen'} löschen`, () =>
      ask('Korrekturen löschen?', 'Danach gelten wieder die Jahre von Spotify.', 'Löschen', () => { fixes = {}; save('years', fixes); if (game) { if (game.phase === 'guess') game.gap = null; saveGame(); } render(); }), 'btn wide second'),
    sp.isLoggedIn() && btn('Von Spotify abmelden', () => { sp.pause().catch(() => {}); sp.logout(); signedOut(); closeDialog(); render(); }, 'btn wide second'),
    btn('Schließen', closeDialog, 'btn wide second'));
}
function signedOut() { playlists = null; chosen = []; listError = ''; started = false; }

/* ---------- Start ---------- */
let startError = null;
try { await sp.handleRedirect(); } catch (e) { startError = e; }
sp.preparePlayer();
render();
if (startError) fail(startError);
