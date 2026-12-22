// Contact sheets from the model viewer. Usage: node tools/forge-view.cjs <url> <out.png> <cols> <cell px> '<json list of viewer states>' [dpr]
const { chromium } = require('playwright');
const [url, out, cols, cell, list, dpr = '1'] = process.argv.slice(2);
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: +cell, height: +cell }, deviceScaleFactor: +dpr });
  p.on('pageerror', (e) => console.log('pageerror', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.log(m.text().slice(0, 800)); });
  await p.goto(`${url}/art/forge/units/viewer.html?t=0`);
  await p.waitForFunction(() => window.viewer, null, { timeout: 60000 });
  const data = await p.evaluate(({ states, cols, cell, dpr }) => {
    const c = document.createElement('canvas');
    const s = cell * dpr;
    c.width = cols * s; c.height = Math.ceil(states.length / cols) * s;
    const x = c.getContext('2d');
    states.forEach((st, i) => {
      Object.assign(window.viewer.st, { unit: 0, clip: 'idle', t: 0, az: 40, el: 20, w: 2.6, lod: 0, team: 0, ortho: false }, st);
      window.viewer.render();
      x.drawImage(document.querySelector('canvas'), (i % cols) * s, Math.floor(i / cols) * s);
    });
    return c.toDataURL('image/png');
  }, { states: JSON.parse(list), cols: +cols, cell: +cell, dpr: +dpr });
  require('fs').writeFileSync(out, Buffer.from(data.split(',')[1], 'base64'));
  await b.close();
})();
