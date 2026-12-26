// Plays a whole match in a real browser, then watches it again: from the results, from the history, and after a reload.
// Usage: NODE_PATH=$(npm root -g) node tools/replay-e2e.cjs [url] [screenshotDir]   W=1366 H=768 for another window, THREE=1 for the real look (slow without a GPU)
const { chromium } = require('playwright');
const gameUrl = require('./game-url.cjs');
(async () => {
  const url = new URL(gameUrl(process.argv[2]));
  url.searchParams.set('seed', '11');
  if (process.env.THREE) url.searchParams.set('renderer', 'three');
  const dir = process.argv[3];
  const { W = 1440, H = 900 } = process.env;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: +W, height: +H } });
  page.setDefaultTimeout(120000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  let failed = 0;
  const check = (name, ok, s) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ' ' + JSON.stringify(s)}`); };
  const shot = async (n) => { if (dir) await page.screenshot({ path: `${dir}/${n}.png` }); };
  const still = () => page.evaluate(() => { const r = window.game.replay; return r && { tick: r.tick, end: r.tape.end, playing: r.playing, seeking: r.seeking, speed: r.speed, eye: r.eye }; });
  const arrived = () => page.waitForFunction(() => window.game.replay && window.game.replay.seeking === null);

  await page.goto(url.href);
  await page.click('#skip-btn');
  await page.click('#start-btn');
  await page.waitForFunction(() => window.game.playing && !window.game.waiting);
  await page.keyboard.press('Escape');
  // the whole match without drawing it, with somebody at the keyboard who attacks now and then
  await page.evaluate(() => {
    const g = window.game;
    g.stop();
    g.intro.stop();
    window.sums = {};
    window.simMs = 0;
  });
  for (let over = false; !over;) {
    over = await page.evaluate(() => {
      const g = window.game;
      const w = g.world;
      const from = performance.now();
      while (w.winner < 0 && performance.now() - from < 4000) {
        if (w.tick % 200 === 0 && w.players[0].alive) {
          for (const id of ['weapons', 'regen', 'armor']) g.act({ t: 'upgrade', player: 0, id });
          const foe = w.structures.find((s) => s.alive && s.type === 0 && !w.allied(s.owner, 0));
          const units = w.units.filter((u) => u.alive && u.owner === 0 && u.type < 4).map((u) => u.id);
          if (foe && units.length > 25) g.act({ t: 'move', player: 0, units, x: foe.x, y: foe.y, attack: true });
        }
        for (const ai of g.ais) ai.update(w);
        w.step();
        g.afterStep();
        if (w.tick % 1200 === 0) window.sums[w.tick] = w.checksum();
      }
      window.simMs += performance.now() - from;
      return w.winner >= 0;
    });
  }
  const real = await page.evaluate(() => ({ ticks: window.game.world.tick, ms: window.simMs, sums: window.sums, winner: window.game.world.winner }));
  console.log(`a match of ${Math.round(real.ticks / 1200)} game minutes, ${(real.ms / real.ticks).toFixed(2)} ms a step`);
  await page.evaluate(() => window.game.start());
  await page.waitForSelector('.end-card');
  await page.waitForTimeout(1500);
  await shot('1-results');
  check('the results offer the replay', await page.isVisible('#replay-btn'));
  await page.click('#replay-btn');
  await page.waitForTimeout(1500);
  let s = await still();
  check('it plays from the start, seen by everybody', s && s.playing && s.tick > 0 && s.tick < 400 && s.eye === -1 && s.end === real.ticks, s);
  check('with its controls and the table, and without orders', await page.isVisible('#replay-bar') && await page.isVisible('#replay-table') && !(await page.isVisible('#cmdcard')) && !(await page.isVisible('#tabs')) && !(await page.isVisible('#resources')));
  check('nobody can give orders', await page.evaluate(() => !window.game.act({ t: 'upgrade', player: 0, id: 'armor' })));
  await page.keyboard.press(' ');
  s = await still();
  await page.waitForTimeout(400);
  check('Space stops it', !s.playing && (await still()).tick === s.tick, s);
  for (let i = 0; i < 3; i++) await page.click('[data-do="faster"]');
  check('eight times is the fastest', await page.textContent('.replay-speed') === '8×' && await page.isDisabled('[data-do="faster"]'));
  await page.keyboard.press(' ');
  await page.waitForTimeout(700);
  check('and eight times as fast goes on from there', (await still()).speed === 8 && (await still()).tick > s.tick);
  await page.keyboard.press(' ');

  const line = await page.locator('.replay-line').boundingBox();
  const jump = async (share) => {
    const t = Date.now();
    await page.mouse.click(line.x + line.width * share, line.y + line.height / 2);
    await arrived();
    return Date.now() - t;
  };
  const waited = Date.now();
  await page.waitForFunction(() => { const r = window.game.replay; const k = r.kept.at(-1).tick; return k + r.every > r.tape.end; });
  const cost = await page.evaluate(() => {
    const r = window.game.replay;
    return { copies: r.kept.length, minutes: r.every / 1200, heap: Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1e6) };
  });
  console.log(`the rest of the match was worked out after ${Date.now() - waited} ms of standing still`, JSON.stringify(cost));
  console.log(`jump to 90%: ${await jump(0.9)} ms, back to 40%: ${await jump(0.4)} ms`);
  s = await still();
  // a big moment on the line starts a little earlier and plays on
  check('a click on the line goes there', Math.abs(s.tick / s.end - 0.4) < 0.02, s);
  await page.evaluate(() => { window.game.replay.playing = false; });
  const x = (share) => line.x + line.width * share;
  const low = line.y + line.height - 8; // below the marks
  await page.mouse.move(x(0.1), low);
  await page.mouse.down();
  await page.mouse.move(x(0.25), low, { steps: 4 });
  await page.waitForSelector('#tooltip:not(.hidden)');
  const told = await page.textContent('#tooltip');
  const before = await still();
  const clock = (tick) => `${String(Math.floor(tick / 1200)).padStart(2, '0')}:${String(Math.floor(tick / 20) % 60).padStart(2, '0')}`;
  check('dragging says where it would go, and waits', told === clock(0.25 * s.end) && before.tick === s.tick, [told, clock(0.25 * s.end), before.tick, s.tick]);
  await page.mouse.up();
  await arrived();
  check('letting go goes there', Math.abs((await still()).tick / s.end - 0.25) < 0.02, await still());
  const tall = await page.evaluate(() => { const c = document.querySelector('.replay-line canvas'); const g = c.getContext('2d'); return new Set([...Array(40).keys()].map((i) => { const d = g.getImageData(Math.floor((c.width * (i + 0.5)) / 40 / 4) * 4 + 1, 0, 1, c.height).data; return d.filter((v, k) => k % 4 === 3 && v > 0).length; })).size; });
  check('the line shows where the fighting was', tall > 4, tall);
  // compared at five whole minutes, the copies it goes back to, all over the match and back and forth, however long it was
  const same = await page.evaluate(async () => {
    const r = window.game.replay;
    const out = [];
    const minutes = Object.keys(window.sums).map(Number);
    for (const tick of new Set([0.9, 0.1, 0.7, 0.3, 0.5].map((part) => minutes[Math.floor(part * minutes.length)]))) {
      window.game.seekReplay(tick);
      while (r.seeking !== null) await new Promise((f) => setTimeout(f, 30));
      out.push(r.world.checksum() === window.sums[tick]);
    }
    return out;
  });
  check('it is the very same match everywhere', same.length > 2 && same.every(Boolean), same);

  await page.click('[data-do="next"]');
  await arrived();
  await page.waitForTimeout(600);
  s = await still();
  check('the next big moment', s.playing, s);
  for (let i = 0; i < 3; i++) await page.click('[data-do="slower"]');
  await jump(0.62);
  await page.evaluate(() => { window.game.replay.playing = true; });
  await page.waitForTimeout(5000);
  await shot('2-everything');
  await page.click('#replay-table [data-eye="5"]');
  await page.waitForTimeout(900);
  check('a player\'s eyes: with their fog', await page.evaluate(() => !window.game.revealAll && window.game.human === 5));
  await shot('3-one-player');
  await page.click('#replay-table [data-eye="-1"]');
  await page.keyboard.press('Escape');
  check('Esc opens its own menu', /Replay/.test(await page.textContent('#match-menu')) && !(/Start over/.test(await page.textContent('#match-menu'))));
  await shot('4-menu');
  await page.click('#match-menu [data-do="leave"]');
  await page.waitForSelector('.match-page .head-replay');
  check('leaving leads to the match in the history, and everything of the replay is gone', !(await page.isVisible('#replay-bar')) && await page.evaluate(() => !document.getElementById('hud').classList.contains('replaying')));
  await page.waitForTimeout(500);
  await shot('5-history');
  const count = () => page.evaluate(() => JSON.parse(localStorage.getItem('zc-matches')).length);
  const saved = await count();

  await page.reload();
  await page.waitForSelector('#skip-btn', { timeout: 5000 }).then((b) => b.click()).catch(() => {});
  await page.waitForSelector('.last-match');
  await page.click('.last-match');
  await page.click('.head-replay');
  await page.waitForFunction(() => window.game.replay?.tick > 5);
  check('the replay is still there after a reload, and a replay is no match of its own', (await count()) === saved, [saved, await count()]);
  const tape = await page.evaluate(() => JSON.stringify(window.game.replay.tape));
  if (dir) require('fs').writeFileSync(`${dir}/tape.json`, tape);
  console.log(`the replay takes ${Math.round(tape.length / 1000)} KB`);
  await page.evaluate(() => { window.game.seekReplay(1e9); });
  await arrived();
  await page.waitForTimeout(1500);
  s = await still();
  check('at the end it stands still, without a second result', s.tick === real.ticks && !s.playing && !(await page.isVisible('.end-card')) && await page.evaluate((w) => window.game.world.winner === w, real.winner), s);
  await page.keyboard.press(' ');
  await page.waitForTimeout(400);
  check('and Space starts over', (await still()).tick < 300 && (await still()).playing);
  await page.evaluate(() => window.game.hud.leaveReplay());
  await page.evaluate(() => window.game.restart({ seed: 3 }));
  await page.waitForFunction(() => window.game.playing);
  check('the next match is a normal one', await page.evaluate(() => window.game.replay === null && window.game.mine(0)));
  console.log(errors.length ? errors.join('\n') : 'no console errors');
  await browser.close();
  process.exit(failed || errors.length ? 1 : 0);
})();
