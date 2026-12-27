// Anmeldung (Authorization Code + PKCE), Web API und Wiedergabe.
export const DEFAULT_CLIENT_ID = 'af128000193d425ea3f8d5e05ba5df3b';
const LIVE = 'https://scharfzahn.github.io/hitsprung/';
export const REDIRECT_URI = location.hostname === 'scharfzahn.github.io' ? LIVE : location.origin + location.pathname;
const SCOPES = 'streaming user-read-email user-read-private user-read-playback-state user-modify-playback-state playlist-read-private playlist-read-collaborative';
const API = 'https://api.spotify.com/v1';
const TOKEN_URL = 'https://accounts.spotify.com/api/token';
const K = { auth: 'hitsprung.auth', pkce: 'hitsprung.pkce', client: 'hitsprung.clientId', mode: 'hitsprung.playback' };

const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const write = (k, v) => (v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)));
const sleep = ms => new Promise(r => setTimeout(r, ms));

export class SpotifyError extends Error {
  constructor(kind, message) { super(message); this.kind = kind; }
}

async function request(url, init) {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(15000) });
  } catch {
    throw new SpotifyError('net', 'Keine Verbindung zu Spotify. Prüf dein Internet und versuch es noch mal.');
  }
}

/* ---------- Anmeldung ---------- */

export const getClientId = () => read(K.client) || DEFAULT_CLIENT_ID;
export function setClientId(id) {
  const before = getClientId();
  write(K.client, id && id !== DEFAULT_CLIENT_ID ? id : null);
  if (getClientId() !== before) logout();
}
export const isLoggedIn = () => !!read(K.auth);
export function logout() {
  write(K.auth, null);
  closePlayer();
}

const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const randomString = n => b64url(crypto.getRandomValues(new Uint8Array(n)));

export async function login() {
  const verifier = randomString(48);
  const state = randomString(16);
  const clientId = getClientId();
  write(K.pkce, { verifier, state, clientId });
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  location.assign('https://accounts.spotify.com/authorize?' + new URLSearchParams({
    client_id: clientId, response_type: 'code', redirect_uri: REDIRECT_URI, scope: SCOPES, state,
    code_challenge_method: 'S256', code_challenge: b64url(new Uint8Array(hash)),
  }));
}

function saveToken(t, clientId, oldRefresh) {
  write(K.auth, {
    access: t.access_token, refresh: t.refresh_token || oldRefresh, clientId,
    expires: Date.now() + (t.expires_in - 60) * 1000,
  });
}

// Verarbeitet die Rückkehr von Spotify. Liefert true, wenn gerade angemeldet wurde.
export async function handleRedirect() {
  const q = new URLSearchParams(location.search);
  if (!q.has('code') && !q.has('error')) return false;
  history.replaceState(null, '', location.pathname);
  const saved = read(K.pkce);
  write(K.pkce, null);
  if (q.get('error') === 'access_denied') throw new SpotifyError('auth', 'Du hast die Anmeldung abgebrochen.');
  if (q.has('error') || !saved || saved.state !== q.get('state')) {
    throw new SpotifyError('auth', 'Die Anmeldung hat nicht geklappt. Bitte versuch es noch mal.');
  }
  const r = await request(TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'authorization_code', code: q.get('code'), redirect_uri: REDIRECT_URI,
      client_id: saved.clientId, code_verifier: saved.verifier,
    }),
  });
  if (!r.ok) throw new SpotifyError('auth', 'Spotify hat die Anmeldung abgelehnt. Stimmt die Client-ID in den Einstellungen?');
  saveToken(await r.json(), saved.clientId);
  return true;
}

let refreshing = null;
async function token(force = false) {
  const a = read(K.auth);
  if (!a) throw new SpotifyError('auth', 'Bitte melde dich bei Spotify an.');
  if (!force && Date.now() < a.expires) return a.access;
  refreshing ??= (async () => {
    const r = await request(TOKEN_URL, {
      method: 'POST',
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: a.refresh, client_id: a.clientId }),
    });
    if (r.status === 400 || r.status === 401) {
      logout();
      throw new SpotifyError('auth', 'Deine Anmeldung ist abgelaufen. Melde dich neu an, dein Spielstand bleibt erhalten.');
    }
    if (!r.ok) throw new SpotifyError('net', 'Spotify antwortet gerade nicht. Versuch es gleich noch mal.');
    saveToken(await r.json(), a.clientId, a.refresh);
    return read(K.auth).access;
  })().finally(() => { refreshing = null; });
  return refreshing;
}

/* ---------- Web API ---------- */

async function api(path, { method = 'GET', body } = {}) {
  let renewed = false;
  for (let attempt = 0; ; attempt++) {
    const r = await request(API + path, {
      method,
      headers: { Authorization: `Bearer ${await token()}`, ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
    });
    if (r.ok) {
      const text = await r.text();
      try { return JSON.parse(text); } catch { return null; }
    }
    if (r.status === 401 && !renewed) { renewed = true; await token(true); continue; }
    if (r.status === 429) {
      const wait = Number(r.headers.get('Retry-After')) || 2;
      if (attempt < 3 && wait <= 10) { await sleep(wait * 1000); continue; }
      throw new SpotifyError('limit', 'Spotify bremst gerade, weil zu viele Anfragen kamen. Warte etwas und versuch es dann noch mal.');
    }
    if (r.status >= 500 && attempt < 2) { await sleep(700); continue; }
    if (r.status === 401) throw new SpotifyError('auth', 'Bitte melde dich neu bei Spotify an.');
    if (r.status === 403) throw new SpotifyError('forbidden', 'Spotify erlaubt das nicht. Du brauchst Premium, und dein Konto muss im Spotify-Dashboard der App unter „User Management“ eingetragen sein.');
    if (r.status === 404) throw new SpotifyError('missing', 'Spotify hat das nicht gefunden.');
    throw new SpotifyError('api', `Spotify meldet einen Fehler (${r.status}). Versuch es noch mal.`);
  }
}

async function pages(path, onProgress) {
  const all = [];
  for (let offset = 0; ; offset += 50) {
    const p = await api(`${path}?limit=50&offset=${offset}`);
    all.push(...(p?.items ?? []));
    onProgress?.(Math.min(offset + 50, p?.total ?? 0), p?.total ?? 0);
    if (!p?.items?.length || offset + 50 >= p.total) return all;
  }
}

export async function myPlaylists() {
  const me = await api('/me');
  return (await pages('/me/playlists'))
    .filter(p => p && (p.owner?.id === me.id || p.collaborative))
    .map(p => ({ id: p.id, name: p.name || 'Ohne Namen', count: (p.items ?? p.tracks)?.total ?? null, cover: p.images?.at(-1)?.url ?? '' }));
}

export const playlistItems = (id, onProgress) => pages(`/playlists/${encodeURIComponent(id)}/items`, onProgress);

const FAKES = /karaoke|tribute|made famous|originally performed/i;

// Sucht Songs nach Jahren und Musikrichtung. Bremst Spotify mittendrin, reicht das, was schon da ist.
// missing: gewählte Musikrichtungen, zu denen gar nichts kam.
export async function searchSongs(plan, onProgress) {
  const found = [], asked = new Set(), hits = new Set();
  const ask = async ({ from, to, genre }, offset) => {
    const text = `${genre ? `genre:"${genre}" ` : ''}year:${from === to ? from : `${from}-${to}`}`;
    if (asked.has(text + offset)) return [];
    asked.add(text + offset);
    const r = await api('/search?' + new URLSearchParams({ q: text, type: 'track', limit: 10, offset }));
    return (r?.tracks?.items ?? []).filter(Boolean);
  };
  let done = 0;
  for (const step of plan) {
    try {
      let songs = await ask(step, step.offset);
      if (!songs.length && step.offset) songs = await ask(step, 0); // so viele Treffer gibt es hier nicht
      if (songs.length) hits.add(step.genre);
      found.push(...songs);
    } catch (e) {
      if (e.kind === 'auth' || found.length < 100) throw e;
      break;
    }
    onProgress?.(++done, plan.length);
  }
  return {
    items: found.filter(t => !FAKES.test(`${t.name} ${t.album?.name} ${t.artists?.map(a => a.name)}`)).map(item => ({ item })),
    missing: done < plan.length ? [] : [...new Set(plan.map(p => p.genre))].filter(x => x && !hits.has(x)),
  };
}

/* ---------- Wiedergabe ---------- */
// mode: auto = Browser, sonst Spotify-App | browser | remote

export const getMode = () => read(K.mode) || 'auto';
export function setMode(m) {
  write(K.mode, m);
  browserFailed = false;
  if (m === 'remote') closePlayer(); else preparePlayer();
}

let player = null, sdkId = null, sdkProblem = null, browserFailed = false;
let remoteId = null, using = null, playing = false, onChange = () => {};

export const onPlayback = fn => { onChange = fn; };
export const isPlaying = () => playing;
export const playbackVia = () => using;
const setPlaying = p => { if (p !== playing) { playing = p; onChange(); } };

function closePlayer() {
  player?.disconnect();
  player = null; sdkId = null; sdkProblem = null;
  if (using === 'browser') { using = null; setPlaying(false); }
}

let sdkLoading = null;
const loadSdk = () => sdkLoading ??= new Promise((ok, fail) => {
  window.onSpotifyWebPlaybackSDKReady = ok;
  const s = document.createElement('script');
  s.src = 'https://sdk.scdn.co/spotify-player.js';
  s.onerror = () => { sdkLoading = null; s.remove(); fail(new Error('sdk')); };
  document.head.append(s);
});

// Muss vor dem ersten Tippen auf „Abspielen“ laufen, damit der Browser den Ton freigibt.
export async function preparePlayer() {
  if (player || !isLoggedIn() || getMode() === 'remote' || browserFailed) return;
  try { await loadSdk(); } catch { sdkProblem = new SpotifyError('sdk', 'Der Spotify-Player konnte nicht geladen werden.'); return; }
  if (player || !isLoggedIn() || getMode() === 'remote') return;
  sdkProblem = null;
  const p = player = new window.Spotify.Player({
    name: 'Hitsprung', volume: 0.9,
    getOAuthToken: cb => token().then(cb, () => {}),
  });
  const problem = (kind, text, fatal = true) => () => {
    if (p === player) sdkProblem = Object.assign(new SpotifyError(kind, text), { fatal });
  };
  p.addListener('ready', ({ device_id }) => { if (p === player) sdkId = device_id; });
  p.addListener('not_ready', () => { if (p === player) sdkId = null; });
  p.addListener('initialization_error', problem('sdk', 'Dieser Browser kann Spotify nicht direkt abspielen.'));
  p.addListener('authentication_error', problem('sdk', 'Der Spotify-Player konnte sich nicht anmelden.'));
  p.addListener('account_error', problem('premium', 'Zum Abspielen brauchst du Spotify Premium.'));
  p.addListener('playback_error', problem('sdk', 'Der Song lässt sich im Browser nicht abspielen.', false));
  p.addListener('autoplay_failed', problem('sdk', 'Der Browser hat den Ton blockiert.', false));
  p.addListener('player_state_changed', s => {
    if (p === player && using === 'browser') setPlaying(!!s && !s.paused);
  });
  p.connect();
}

async function waitFor(test, ms, message) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (sdkProblem) throw sdkProblem;
    const v = await test();
    if (v) return v;
    await sleep(250);
  }
  throw new SpotifyError('sdk', message);
}

const startBody = (song, ms) => ({ method: 'PUT', body: { uris: [song.uri], position_ms: ms } });

async function playInBrowser(song, ms) {
  if (!sdkProblem?.fatal) sdkProblem = null;
  await preparePlayer();
  const id = await waitFor(() => sdkId, 10000, 'Der Spotify-Player im Browser startet nicht.');
  for (let i = 0; ; i++) {
    try { await api(`/me/player/play?device_id=${id}`, startBody(song, ms)); break; }
    catch (e) {
      if (e.kind !== 'missing') throw e;
      if (i >= 3) throw new SpotifyError('sdk', 'Der Spotify-Player im Browser antwortet nicht.');
      await sleep(800); // neues Gerät ist bei Spotify noch nicht bekannt
    }
  }
  let last = null;
  await waitFor(async () => {
    const s = await player?.getCurrentState();
    if (!s || s.paused) return false;
    const moved = last != null && s.position > last;
    last = s.position;
    return moved;
  }, 8000, 'Im Browser kommt kein Ton an.');
  using = 'browser';
}

export async function devices() {
  const r = await api('/me/player/devices');
  return (r?.devices ?? []).filter(d => d.id && d.id !== sdkId && d.name !== 'Hitsprung' && !d.is_restricted);
}
export const chooseDevice = id => { remoteId = id; };

async function playRemote(song, ms) {
  const list = await devices();
  if (!list.some(d => d.id === remoteId)) remoteId = null;
  remoteId ??= list.find(d => d.is_active)?.id ?? (list.length === 1 ? list[0].id : null);
  if (!remoteId) throw new SpotifyError('device', 'Wähl ein Gerät, auf dem Spotify läuft.');
  try {
    await api(`/me/player/play?device_id=${remoteId}`, startBody(song, ms));
  } catch (e) {
    if (e.kind !== 'missing') throw e;
    remoteId = null;
    throw new SpotifyError('device', 'Das Gerät ist nicht mehr erreichbar.');
  }
  using = 'remote';
}

// Direkt im Klick aufrufen: gibt den Ton im mobilen Browser frei.
export function unlockAudio() {
  try { player?.activateElement()?.catch?.(() => {}); } catch { /* ältere Browser */ }
}

// Liefert true, wenn vom Browser auf die Spotify-App gewechselt wurde.
export async function play(song, ms) {
  let switched = false;
  const mode = getMode();
  if (mode === 'remote' || (mode === 'auto' && browserFailed)) {
    await playRemote(song, ms);
  } else {
    try {
      await playInBrowser(song, ms);
    } catch (e) {
      if (e.fatal) closePlayer(); // nächster Versuch beginnt mit einem frischen Player
      if (mode !== 'auto' || e.kind !== 'sdk') throw e;
      browserFailed = switched = true;
      closePlayer();
      await playRemote(song, ms);
    }
  }
  setPlaying(true);
  return switched;
}

export async function pause() {
  if (!playing) return;
  try {
    if (using === 'browser') await player?.pause();
    else await api('/me/player/pause', { method: 'PUT' });
  } catch (e) {
    if (e.kind !== 'forbidden' && e.kind !== 'missing') throw e; // war schon pausiert
  }
  setPlaying(false);
}

export async function resume() {
  if (using === 'browser') await player.resume();
  else await api(`/me/player/play${remoteId ? `?device_id=${remoteId}` : ''}`, { method: 'PUT' });
  setPlaying(true);
}
