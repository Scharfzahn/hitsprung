import * as sp from './spotify.js';
import * as g from './game.js';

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
let names = load('names', ['Team 1', 'Team 2']);
if (!game || game.v !== 1 || !deck.length) game = null;

let playlists = null, listError = '', chosen = null, search = '', loading = null;
let started = false; // Song seit dem Laden der Seite gestartet?
let busy = false, screen = 'start';
const saveGame = () => save('game', game);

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
  if (loading) return renderLoading();
  if (game?.phase === 'guess') return renderGuess();
  if (game?.phase === 'reveal') return renderReveal();
  if (game?.phase === 'end') return renderEnd();
  if (sp.isLoggedIn()) return renderSetup();
  renderStart();
}

const top = (label, action) => h('header', { class: 'top' },
  h('span', { class: 'brand' }, 'Hitsprung'),
  h('div', {}, label && btn(label, action, 'link'), ' ', btn('Einstellungen', settings, 'link')));

function heroArt() {
  const t = document.createElement('template');
  const ticks = Array.from({ length: 41 }, (_, i) => `<path d="M${i * 9} 102v${i % 5 ? 7 : 15}"/>`).join('');
  t.innerHTML = `<svg viewBox="0 0 360 126" aria-hidden="true"><path class="hop" d="M30 92C100 -24 220 -24 300 88" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/><path d="M0 102h360v24H0z" fill="#ffc936"/><g stroke="#13264a" stroke-width="2">${ticks}</g><circle class="lander" r="10" fill="#fff"/></svg>`;
  return t.content.firstChild;
}

function renderStart() {
  show('start', top(),
    h('div', { class: 'hero' },
      h('h1', {}, 'Hitsprung'), heroArt(),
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
    h('section', { class: 'stack' }, h('h2', {}, 'Wer spielt mit?'),
      names.map((n, i) => h('div', { class: 'player' }, h('b', {}, String(i + 1)),
        h('input', { class: 'field', value: n, maxlength: 24, 'aria-label': `Name von Spieler oder Team ${i + 1}`, autocomplete: 'off', oninput: e => setName(i, e.target.value) }),
        names.length > g.MIN_PLAYERS && btn('Entfernen', () => { names.splice(i, 1); save('names', names); render(); }, 'link', { 'aria-label': `${n || `Team ${i + 1}`} entfernen` }))),
      names.length < g.MAX_PLAYERS && btn('Spieler oder Team hinzufügen', () => {
        names.push(`Team ${names.length + 1}`); save('names', names); render();
      }, 'btn wide second')),
    h('section', {}, h('h2', {}, 'Welche Playlist?'),
      listError ? h('div', { class: 'stack' }, h('p', {}, listError), btn('Noch mal laden', loadPlaylists, 'btn wide second'))
        : !playlists ? h('p', { class: 'muted' }, 'Deine Playlists werden geladen …')
        : !playlists.length ? h('div', { class: 'stack' }, h('p', {}, 'Du hast noch keine eigene Playlist. Leg in Spotify eine an und lade die Liste neu.'), btn('Liste neu laden', loadPlaylists, 'btn wide second'))
        : h('div', { class: 'stack' },
          playlists.length > 8 && h('input', { class: 'field', type: 'search', placeholder: 'Playlist suchen', 'aria-label': 'Playlist suchen', value: search, 'data-key': 'search', oninput: e => {
            search = e.target.value; const at = e.target.selectionStart; render();
            app.querySelector('[data-key=search]')?.setSelectionRange(at, at);
          } }),
          hits.length ? h('ul', { class: 'list' }, hits.map(p => h('li', {}, h('button', {
            type: 'button', class: 'pick', 'data-key': p.id, 'aria-pressed': String(chosen?.id === p.id), onclick: () => { chosen = p; render(); },
          }, p.cover ? h('img', { src: p.cover, alt: '', loading: 'lazy' }) : h('i'), h('span', {}, p.name), p.count != null && h('small', {}, `${p.count} Songs`)))))
            : h('p', { class: 'muted' }, 'Keine Playlist mit diesem Namen.'))),
    h('div', { class: 'foot' }, btn(chosen ? 'Spiel starten' : 'Wähl eine Playlist', startGame, 'btn wide', { disabled: !chosen })));
}

function renderLoading() {
  show('loading', top(), h('div', { class: 'hero' },
    h('h2', {}, `„${loading.name}“ wird geladen`),
    h('progress', { max: loading.total || 1, value: loading.done, 'aria-label': 'Songs geladen' }),
    h('p', { class: 'muted' }, loading.total ? `${loading.done} von ${loading.total} Songs` : 'Einen Moment …')));
}

async function startGame() {
  if (loading || !chosen) return;
  loading = { name: chosen.name, done: 0, total: 0 };
  render();
  let error;
  try {
    const items = await sp.playlistItems(chosen.id, (done, total) => { Object.assign(loading, { done, total }); render(); });
    const pool = g.buildPool(items.map(g.toSong), fixes);
    const list = names.map((n, i) => n.trim() || `Team ${i + 1}`);
    if (pool.length < list.length * 2) {
      error = new Error(`Diese Playlist hat nur ${pool.length} spielbare Songs. Für ${list.length} Spieler brauchst du mindestens ${list.length * 2}.`);
    } else {
      deck = g.shuffle(pool).slice(0, MAX_DECK);
      game = g.newGame(list, deck, chosen.name);
      started = false;
      save('deck', deck); saveGame();
      if (pool.length < list.length * 10) toast(`Die Playlist hat ${pool.length} verschiedene Songs. Vielleicht erreicht niemand zehn Karten, dann gewinnen die meisten.`);
    }
  } catch (e) { error = e; }
  loading = null;
  render();
  if (error) fail(error);
}

const bibs = () => h('ul', { class: 'bibs', 'aria-label': 'Kartenstand' }, game.players.map((p, i) =>
  h('li', { class: 'bib', 'aria-current': i === game.turn && 'true' }, h('b', {}, String(p.cards.length)), h('span', {}, p.name))));

const gapLabel = (years, i) => !i ? `Vor ${years[0]}` : i === years.length ? `Nach ${years[i - 1]}`
  : years[i - 1] === years[i] ? `Auch ${years[i]}` : `Zwischen ${years[i - 1]} und ${years[i]}`;

const playLabel = () => busy ? 'Einen Moment …' : !started ? 'Song abspielen' : sp.isPlaying() ? 'Pause' : 'Weiterhören';

function renderGuess() {
  const p = game.players[game.turn];
  const cards = g.sorted(p.cards, fixes);
  const years = cards.map(c => g.yearOf(c, fixes));
  const gap = i => h('li', {}, h('button', {
    type: 'button', class: 'gap', 'data-key': 'gap' + i, 'aria-pressed': String(game.gap === i),
    onclick: () => { game.gap = i; saveGame(); render(); },
  }, gapLabel(years, i)));
  show('guess' + game.pos, top('Beenden', quit), bibs(),
    h('div', { class: 'turn' }, h('h1', {}, p.name), h('p', { class: 'muted' }, 'Wo gehört der Song in deine Zeitleiste?')),
    h('ol', { class: 'tape' }, gap(0), cards.map((c, i) => [
      h('li', {}, h('button', { type: 'button', class: 'card', 'aria-label': `${years[i]}, ${c.title} von ${c.artist}. Jahr korrigieren`, onclick: () => editCard(c) },
        h('b', {}, String(years[i])), h('span', {}, h('strong', {}, c.title), h('small', {}, c.artist)))),
      gap(i + 1)])),
    h('div', { class: 'foot' },
      h('div', { class: 'row' },
        btn(playLabel(), togglePlay, 'btn second', { id: 'play', 'data-key': 'play', disabled: busy }),
        btn('Andere Stelle', otherSpot, 'btn second', { 'data-key': 'spot', disabled: busy || !started })),
      btn(game.gap == null ? 'Wähl eine Stelle' : 'Aufdecken', reveal, 'btn wide', { disabled: game.gap == null }),
      btn('Song überspringen', skip, 'link', { disabled: busy })));
}

function reveal() {
  game.phase = 'reveal';
  saveGame(); render();
}

function yearInput(song, onSet, cls = 'year') {
  const input = h('input', { type: 'text', inputmode: 'numeric', maxlength: 4, 'data-key': 'year', 'aria-label': 'Erscheinungsjahr', value: String(g.yearOf(song, fixes)) });
  const set = v => {
    const y = Number(v);
    if (/^\d{4}$/.test(v) && y >= 1000 && y <= new Date().getFullYear() + 1) {
      if (y === song.year) delete fixes[song.key]; else fixes[song.key] = y;
      save('years', fixes);
      input.value = y;
      onSet();
    } else input.value = g.yearOf(song, fixes);
  };
  input.addEventListener('change', () => set(input.value.trim()));
  input.addEventListener('keydown', e => { if (e.key === 'Enter') input.blur(); });
  const step = d => set(String(g.yearOf(song, fixes) + d));
  return h('div', { class: cls },
    btn('−', () => step(-1), '', { 'aria-label': 'Ein Jahr früher', 'data-key': 'minus' }), input,
    btn('+', () => step(1), '', { 'aria-label': 'Ein Jahr später', 'data-key': 'plus' }));
}

function renderReveal() {
  const p = game.players[game.turn];
  const song = deck[game.pos];
  const ok = g.isCorrect(game, deck, fixes);
  const years = g.sorted(p.cards, fixes).map(c => g.yearOf(c, fixes));
  const wins = ok && p.cards.length + 1 >= g.GOAL;
  const place = gapLabel(years, game.gap);
  show('reveal' + game.pos, top('Beenden', quit), bibs(),
    h('h1', { class: 'verdict' }, ok ? 'Richtig!' : 'Daneben!'),
    h('p', {}, `${p.name} sagt: ${place[0].toLowerCase()}${place.slice(1)}. ${ok ? 'Die Karte bleibt.' : 'Die Karte ist weg.'}`),
    h('article', { class: ok ? 'song ok' : 'song' },
      song.cover && h('img', { src: song.cover, alt: `Cover von ${song.album}` }),
      h('div', {}, h('h2', {}, song.title), h('p', {}, song.artist),
        yearInput(song, render),
        h('p', { class: 'hint' }, fixes[song.key] != null ? `Korrigiert und gespeichert. Spotify sagt ${song.year}.` : 'Jahr falsch, zum Beispiel wegen einer Neuauflage? Hier kannst du es ändern.'))),
    h('div', { class: 'foot' }, h('div', { class: 'row' },
      started && btn(playLabel(), togglePlay, 'btn second', { id: 'play', 'data-key': 'play', disabled: busy }),
      btn(wins ? 'Zum Ergebnis' : 'Weiter', next, 'btn', { disabled: busy }))));
}

function editCard(song) {
  openDialog('Jahr korrigieren', h('p', {}, `${song.title} von ${song.artist}`),
    yearInput(song, () => { game.gap = null; saveGame(); render(); }, 'year bigger'),
    btn('Fertig', closeDialog));
}

function next() {
  sp.pause().catch(() => {});
  g.finishTurn(game, deck, fixes);
  started = false;
  saveGame(); render();
}

function skip() {
  ask('Song überspringen?', 'Der Song kommt in diesem Spiel nicht mehr dran. Du bleibst an der Reihe.', 'Überspringen', () => {
    sp.pause().catch(() => {});
    g.skipSong(game, deck);
    started = false;
    saveGame(); render();
  });
}

function renderEnd() {
  const best = g.winners(game);
  const rank = [...game.players].sort((a, b) => b.cards.length - a.cards.length);
  const won = rank[0].cards.length >= g.GOAL;
  show('end', top(),
    h('div', { class: 'hero' },
      h('h1', { style: 'font-size:clamp(48px,15vw,84px)' }, best.length === 1 ? `${best[0].name} gewinnt!` : 'Unentschieden!'),
      heroArt(),
      !won && h('p', {}, 'Alle Songs sind gespielt. Es zählen die meisten Karten.'),
      h('ol', { class: 'rank' }, rank.map(p => h('li', { class: best.includes(p) && 'first' }, h('span', {}, p.name), h('b', {}, `${p.cards.length} Karten`))))),
    h('div', { class: 'foot' }, btn('Noch eine Runde', () => {
      deck = g.redeal(game, deck);
      game = g.newGame(game.players.map(p => p.name), deck, game.playlist, (game.first + 1) % game.players.length);
      started = false;
      save('deck', deck); saveGame(); render();
    }), btn('Andere Playlist oder Spieler', endGame, 'btn wide second')));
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
  const switched = await sp.play(deck[game.pos], game.startMs);
  started = true;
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

sp.onPlayback(() => { const b = document.querySelector('#play'); if (b && !busy) b.textContent = playLabel(); });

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
    count > 0 && btn(`${count} ${count === 1 ? 'Jahreskorrektur' : 'Jahreskorrekturen'} löschen`, () =>
      ask('Korrekturen löschen?', 'Danach gelten wieder die Jahre von Spotify.', 'Löschen', () => { fixes = {}; save('years', fixes); if (game) { if (game.phase === 'guess') game.gap = null; saveGame(); } render(); }), 'btn wide second'),
    sp.isLoggedIn() && btn('Von Spotify abmelden', () => { sp.pause().catch(() => {}); sp.logout(); signedOut(); closeDialog(); render(); }, 'btn wide second'),
    btn('Schließen', closeDialog, 'btn wide second'));
}
function signedOut() { playlists = null; chosen = null; listError = ''; started = false; }

/* ---------- Start ---------- */
let startError = null;
try { await sp.handleRedirect(); } catch (e) { startError = e; }
sp.preparePlayer();
render();
if (startError) fail(startError);
