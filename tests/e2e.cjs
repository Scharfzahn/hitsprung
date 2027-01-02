// Ablauf im Handy-Browser mit nachgebautem Spotify. Aufruf: node tests/e2e.cjs [Ordner für Bilder]
const { chromium, devices } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), assert = require('assert');
const root = path.join(__dirname, '..'), out = process.argv[2];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const server = http.createServer((q, r) => {
  const f = path.join(root, q.url.split('?')[0].replace(/\/$/, '/index.html'));
  if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'text/plain' }); r.end(fs.readFileSync(f));
});
const sdk = broken => `window.Spotify={Player:class{constructor(){this.l={};this.pos=0;this.paused=true;window.__p=this}
addListener(e,f){this.l[e]=f} connect(){setTimeout(()=>${broken ? "this.l.initialization_error({})" : "this.l.ready({device_id:'web'})"},50)}
disconnect(){} activateElement(){window.__act=1;return Promise.resolve()} async getCurrentState(){this.pos+=250;return{paused:this.paused,position:this.pos}}
async pause(){this.paused=true;this.l.player_state_changed({paused:true})} async resume(){this.paused=false;this.l.player_state_changed({paused:false})}}};onSpotifyWebPlaybackSDKReady()`;

async function run(browser, base, broken, bingo, find, quiz) {
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  ctx.setDefaultTimeout(6000);
  const page = await ctx.newPage(), errors = [], plays = [], offsets = [], searches = [];
  let mbBusy = true, challenge, remoteOn = false, limited = false;
  page.on('pageerror', e => { errors.push(e.message); console.error('Seitenfehler:', e.message); });
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  await ctx.route(/sdk\.scdn\.co/, r => r.fulfill({ contentType: 'text/javascript', body: sdk(broken) }));
  await ctx.route(/accounts\.spotify\.com\/authorize/, r => {
    const q = new URL(r.request().url()).searchParams;
    assert.equal(q.get('client_id'), 'af128000193d425ea3f8d5e05ba5df3b'); assert.equal(q.get('code_challenge_method'), 'S256');
    challenge = q.get('code_challenge');
    r.fulfill({ status: 302, headers: { location: `${q.get('redirect_uri')}?code=abc&state=${encodeURIComponent(q.get('state'))}` } });
  });
  await ctx.route(/accounts\.spotify\.com\/api\/token/, r => {
    const q = new URLSearchParams(r.request().postData());
    assert.equal(crypto.createHash('sha256').update(q.get('code_verifier')).digest('base64url'), challenge); assert.ok(!q.has('client_secret'));
    r.fulfill({ headers: cors, json: { access_token: 'T', refresh_token: 'R', expires_in: 3600 } });
  });
  const tracks = Array.from({ length: 120 }, (_, i) => ({ item: { type: 'track', uri: 'spotify:track:' + i, name: 'Geheimtitel ' + i, duration_ms: 200000, artists: [{ id: 'a' + i, name: 'Künstlerin ' + i }], album: { name: 'Album', release_date: String(1960 + i % 60), images: [] } } }));
  await ctx.route(/api\.spotify\.com/, r => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname.slice(3), json = j => r.fulfill({ headers: cors, json: j });
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (p === '/me') return json({ id: 'ich' });
    if (p === '/me/playlists') return json({ total: 3, items: [{ id: 'a', name: 'Partymix', owner: { id: 'ich' }, items: { total: 120 }, images: [] }, { id: 'b', name: 'Fremde Liste', owner: { id: 'x' }, images: null }, { id: 'c', name: 'Roadtrip Süden', owner: { id: 'ich' }, items: { total: 64 }, images: [] }] });
    if (p === '/playlists/a/items') {
      if (!limited) { limited = true; return r.fulfill({ status: 429, headers: { ...cors, 'retry-after': '1' } }); }
      const o = +u.searchParams.get('offset'); offsets.push(o); return json({ total: 120, items: tracks.slice(o, o + 50) });
    }
    if (p === '/playlists/c/items') return json({ total: 40, items: Array.from({ length: 40 }, (_, i) => ({ item: { ...tracks[i].item, uri: 'spotify:track:c' + i, name: 'Roadsong ' + i } })) });
    if (p === '/search') {
      const [, genre, a, b = a] = u.searchParams.get('q').match(/^(?:genre:"([^"]+)" )?year:(\d{4})(?:-(\d{4}))?$/); assert.equal(u.searchParams.get('limit'), '10');
      const o = +u.searchParams.get('offset'); searches.push([+a, +b, genre, o]);
      if (genre === 'techno' || (genre && o)) return json({ tracks: { items: [] } }); // wenig Treffer
      return json({ tracks: { items: Array.from({ length: 10 }, (_, i) => ({ ...tracks[i].item, uri: `spotify:track:s${a}-${o + i}`, name: `Hit ${a} Nr ${o + i}`, album: { name: i ? 'Album' : 'Karaoke Hits', release_date: i % 2 ? a : b, images: [] } })) } });
    }
    if (p === '/me/player/devices') return json({ devices: remoteOn ? [{ id: 'box', name: 'Küche', is_active: false }, { id: 'tv', name: 'Fernseher', is_active: false }] : [] });
    if (p === '/me/player/play' && q.postData()) { plays.push({ d: u.searchParams.get('device_id'), ...q.postDataJSON() }); page.evaluate(() => { if (window.__p) window.__p.paused = false; }); }
    return r.fulfill({ status: 204, headers: cors });
  });
  await ctx.route(/musicbrainz\.org/, r => {
    const u = new URL(r.request().url());
    if (mbBusy) { mbBusy = false; return r.fulfill({ status: 503, headers: cors, body: '{}' }); }
    if (bingo) return r.fulfill({ status: 404, headers: cors, body: '{}' });
    assert.ok(u.searchParams.get('resource').startsWith('https://open.spotify.com/artist/a'));
    r.fulfill({ headers: cors, json: { relations: [{ artist: { type: 'Person' } }] } });
  });
  const setYear = async y => { await page.getByRole('button', { name: /antippen zum Eingeben/ }).click(); await page.getByLabel('Erscheinungsjahr').fill(String(y)); await page.getByLabel('Erscheinungsjahr').press('Enter'); };
  const click = n => page.getByRole('button', { name: n, exact: true }).click();
  const shot = async n => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Seite läuft seitlich über: ' + n);
    if (out && !broken) await page.screenshot({ path: `${out}/${quiz ? 'q-' + quiz + '-' : find ? 's' : bingo ? 'b' : ''}${n}.png`, scale: 'css', fullPage: true });
  };

  await page.goto(base); await page.waitForTimeout(1100); await shot('1-start');
  await click('Mit Spotify anmelden');
  await page.getByText('Partymix').waitFor();
  assert.equal(page.url(), base); assert.equal(await page.getByText('Fremde Liste').count(), 0);
  if (bingo) await page.getByRole('button', { name: /^Bingo/ }).click();
  if (bingo) await page.getByRole('button', { name: /^Eigene Karten/ }).click();
  if (quiz) { await page.getByRole('button', { name: /^Bingo/ }).first().click(); await page.getByRole('button', { name: quiz === 'fields' ? /^Bingofelder/ : /^Farben sammeln/ }).click(); await click('Spieler oder Team hinzufügen'); }
  if (find) {
    await page.getByRole('button', { name: /^Spotify-Suche/ }).click(); assert.equal(await page.getByText('Partymix').count(), 0);
    await page.locator('[data-key=from]').selectOption('1980'); await page.getByLabel(/^Halb und halb/).check();
    await click('Rock'); await click('Schlager'); await click('Techno'); await shot('2-setup');
    await click('Spiel starten'); await click('Song abspielen'); await page.getByRole('button', { name: 'Pause', exact: true }).waitFor();
    assert.equal(new Set(searches.map(String)).size, searches.length); assert.deepEqual([...new Set(searches.map(x => x[2]))].sort(), ['rock', 'schlager', 'techno']);
    await page.getByText(/nichts gefunden zu: Techno/).waitFor(); assert.ok(searches.every(([a, b]) => a >= 1980 && b <= new Date().getFullYear()));
    const d = await page.evaluate(() => JSON.parse(localStorage['hitsprung.deck'])).then(x => x.slice(0, 100));
    assert.equal(d.filter(x => x.year < 2000).length, 50); assert.ok(d.every(x => x.album !== 'Karaoke Hits'));
    assert.deepEqual(errors, []); return ctx.close();
  }
  await click('Playlist auslosen'); assert.equal(await page.locator('.list .pick[aria-pressed=true]').count(), 1);
  await page.locator('.list .pick[aria-pressed=true]').click();
  await page.getByText('Partymix', { exact: true }).click(); if (bingo) await page.getByText('Roadtrip Süden', { exact: true }).click(); await shot('2-setup');
  await click(bingo ? 'Mit beiden Playlists starten' : 'Spiel starten'); await click('Song abspielen');
  if (quiz) {
    const state = () => page.evaluate(() => JSON.parse(localStorage['hitsprung.game']));
    await page.getByRole('button', { name: 'Pause', exact: true }).waitFor();
    for (let i = 0; ; i++) {
      assert.ok(i < 60, 'kein Ende');
      if (i) {
        if (i === 1) { await page.locator('.spinning').waitFor({ state: 'attached' }); await shot('3a-losen'); }
        await page.locator('.asked:not(.spinning)').waitFor(); if (i === 3) await shot('3b-stand'); await click('Song abspielen'); await page.getByRole('button', { name: 'Pause', exact: true }).waitFor();
      } else { await page.waitForTimeout(500); await shot('3-raten'); }
      await click('Aufdecken'); assert.equal(await page.locator('.song .hit').count(), 1);
      await page.getByRole('button', { name: /^(✓ ?)?Team 1/ }).click(); if (i % 2) await page.getByRole('button', { name: /^(✓ ?)?Team 3/ }).click();
      if (i === 1) { await page.waitForTimeout(1300); await page.reload(); await shot('4-aufgedeckt'); }
      await click('Weiter');
      while ((await state()).phase === 'pick') {
        const b = await state(); await page.locator('.cell.can').first().click(); if (i === 3) await shot('5-feld' + b.queue[0]);
        await click('Ankreuzen');
      }
      if ((await state()).phase === 'end') break;
    }
    await page.getByText(/gewinnt!|Unentschieden!/).waitFor(); await page.waitForTimeout(1200); await shot('7-ende');
    await click('Noch eine Runde'); const s = await state(); assert.equal(s.play, quiz); assert.equal(s.players.length, 3);
    assert.deepEqual(errors, []); return ctx.close();
  }
  if (broken) {
    await page.getByText('Gerade ist kein Gerät erreichbar').waitFor(); remoteOn = true;
    await click('Neu suchen'); await click('Küche'); await click('Pause'); await click('Weiterhören');
    assert.equal(plays[0].d, 'box'); await ctx.close(); assert.deepEqual(errors, []); return;
  }
  await page.getByRole('button', { name: 'Pause', exact: true }).waitFor();
  if (bingo) {
    await page.waitForTimeout(700); await shot('3-raten'); await click('Aufdecken');
    await page.getByText('Unbekannt').waitFor(); await click('Band');
    assert.equal(await page.locator('dd').first().locator('span').innerText(), 'Band');
    await setYear(2014); await page.getByText('2010 bis 2018').waitFor(); await page.getByText('Nach 2000', { exact: true }).waitFor(); await shot('4-aufgedeckt');
    await page.reload(); assert.equal(await page.locator('dd').first().locator('span').innerText(), 'Band');
    await click('Nächster Song'); await page.getByText('Song 2 von 160').waitFor();
    const d = await page.evaluate(() => JSON.parse(localStorage['hitsprung.deck'])); assert.equal(d.slice(0, 80).filter(x => x.title.startsWith('Roadsong')).length, 40);
    assert.deepEqual(errors, []); return ctx.close();
  }
  assert.deepEqual(offsets, [0, 50, 100]); assert.equal(plays[0].d, 'web'); assert.ok(await page.evaluate(() => window.__act));
  const st = () => page.evaluate(() => ({ g: JSON.parse(localStorage['hitsprung.game']), d: JSON.parse(localStorage['hitsprung.deck']), y: JSON.parse(localStorage['hitsprung.years'] || '{}') }));
  let s = await st(); const cur = s.d[s.g.pos];
  assert.equal(plays[0].uris[0], cur.uri); assert.equal(plays[0].position_ms, s.g.startMs); assert.ok(s.g.startMs >= 80000 && s.g.startMs <= 120000);
  const html = await page.content(); assert.ok(!html.includes(cur.title + '<') && !html.includes(cur.artist + '<'), 'Song verraten');
  await click('Andere Stelle'); await page.getByRole('button', { name: 'Pause', exact: true }).waitFor(); assert.notEqual(plays[1].position_ms, plays[0].position_ms);
  await page.locator('.gap').first().click(); await shot('3-raten');
  await page.reload(); assert.equal(await page.locator('.gap[aria-pressed=true]').count(), 1);
  await click('Aufdecken'); await page.getByText(cur.title, { exact: true }).waitFor();
  const own = s.g.players[0].cards[0].year;
  await setYear(own + 5);
  await page.getByText('Daneben!').waitFor(); await shot('4-daneben');
  assert.equal(await page.locator('dd').first().locator('span').innerText(), 'Solo'); await setYear(own - 5);
  await page.getByText('Richtig!').waitFor(); await page.reload(); await page.getByText('Richtig!').waitFor(); await shot('5-richtig');
  s = await st(); assert.equal(s.y[cur.key], own - 5);
  await click('Weiter'); s = await st(); await page.waitForTimeout(650); await shot('5a-wechsel'); await page.waitForTimeout(1300); await shot('5b-team2'); assert.equal(s.g.players[0].cards.length, 2); assert.equal(s.g.turn, 1);
  for (let i = 0; i < 80 && s.g.phase !== 'end'; i++) { // alle ordnen richtig ein
    const yr = x => s.y[x.key] ?? x.year, y = s.g.players[s.g.turn].cards.map(yr).sort((a, b) => a - b), t = yr(s.d[s.g.pos]);
    await page.locator('.gap').nth(y.filter(v => v < t).length).click();
    if (y.length === 6) await shot('6-lang');
    await click('Aufdecken'); await page.getByText('Richtig!').waitFor();
    if (i === 0) for (const t of [250, 700, 850]) { await page.waitForTimeout(t); await shot('6-flip' + t); }
    await page.getByRole('button', { name: /^(Weiter|Zum Ergebnis)$/ }).click(); s = await st();
  }
  await page.getByText('Team 1 gewinnt!').waitFor(); await page.waitForTimeout(1100); await shot('7-ende');
  const played = () => page.evaluate(() => JSON.parse(localStorage['hitsprung.played'] || '[]'));
  const heard = await played(); assert.equal(heard.length, s.g.pos - 2); // nur gespielte, nicht alle 120 geladenen
  await click('Noch eine Runde'); s = await st();
  assert.equal(s.g.size, 120 - heard.length); assert.ok(!s.d.slice(0, s.g.size).some(x => heard.includes(x.key)));
  // Neue Partie aus derselben Playlist, fast alles gespielt
  await page.evaluate(() => { const d = JSON.parse(localStorage['hitsprung.deck']); localStorage['hitsprung.played'] = JSON.stringify([...d.slice(3).map(x => x.key), 'anderer|song']); });
  await page.reload(); await click('Beenden'); await click('Spiel beenden');
  await page.getByText('Partymix', { exact: true }).click(); await click('Spiel starten');
  await page.getByText('sind nur noch 3 neu').waitFor(); await shot('9-gespielt');
  await click('Gespielte wieder zulassen'); await click('Song abspielen'); await page.getByRole('button', { name: 'Pause', exact: true }).waitFor();
  s = await st(); assert.equal(s.g.size, 120); assert.deepEqual(await played(), ['anderer|song', s.d[s.g.pos].key]);
  await click('Einstellungen'); await shot('8-einstellungen');
  assert.deepEqual(errors, []); await ctx.close();
}

server.listen(0, async () => {
  const base = `http://localhost:${server.address().port}/`, browser = await chromium.launch();
  let code = 0;
  try { await Promise.all([run(browser, base, false).then(() => console.log('Browser-Wiedergabe: ok')), run(browser, base, false, false, true).then(() => console.log('Suche nach Jahren: ok')), run(browser, base, false, true).then(() => console.log('Bingo: ok')), ...['fields', 'colors'].map(q => run(browser, base, false, false, false, q).then(() => console.log('Bingo ohne Karten, ' + q + ': ok'))), run(browser, base, true).then(() => console.log('Spotify-App als Ersatz: ok'))]); }
  catch (e) { console.error(e); code = 1; }
  await browser.close(); server.close(); process.exit(code);
});
