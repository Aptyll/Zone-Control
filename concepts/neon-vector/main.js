// Zone Control concept scene: shot presets, HUD mock, minimap, and the capture API.
// Open index.html directly for a live loop, or add ?shot=overview|battle|nuke|stress.
'use strict';

(function () {
  const Sim = window.ZCSim;
  const { Renderer, HEX } = window.ZCRender;
  const Scene = window.ZCScene;
  const { UNITS, C, NUKE } = Sim;

  const qs = new URLSearchParams(location.search);
  const cssW = window.innerWidth, cssH = window.innerHeight;
  const dpr = window.devicePixelRatio || 1;
  const R = Renderer(document.getElementById('gl'), cssW, cssH, dpr);
  const ov = document.getElementById('ov');
  ov.width = Math.round(cssW * dpr); ov.height = Math.round(cssH * dpr);
  const octx = ov.getContext('2d');
  octx.scale(dpr, dpr);

  // ------------------------------------------------------------------ HUD
  const ICON = {
    0: '<circle r="0.42"/><rect x="0.1" y="-0.09" width="0.64" height="0.18" rx="0.08"/>',
    1: '<polygon points="0.66,0 -0.5,0.48 -0.5,0.223 -0.12,0 -0.5,-0.223 -0.5,-0.48"/>',
    2: '<polygon points="0.66,0.32 0.32,0.66 -0.32,0.66 -0.66,0.32 -0.66,-0.32 -0.32,-0.66 0.32,-0.66 0.66,-0.32"/><rect x="-0.27" y="-0.27" width="0.54" height="0.54" fill="none" stroke-width="0.07"/>',
    3: '<polygon points="0.66,0 0,0.38 -0.66,0 0,-0.38"/><rect x="0.3" y="-0.05" width="1.15" height="0.1"/>',
    4: '<polygon points="0.95,0 0.475,0.82 -0.475,0.82 -0.95,0 -0.475,-0.82 0.475,-0.82"/><circle r="0.46"/><rect x="0.2" y="-0.14" width="1.4" height="0.28"/>',
  };
  function icon(type, color) {
    return `<svg viewBox="-1.25 -1.25 2.5 2.5"><g transform="rotate(-90)" fill="${color}33" stroke="${color}" stroke-width="0.09" stroke-linejoin="round">${ICON[type]}</g></svg>`;
  }
  const extraIcon = {
    nuke: '<svg viewBox="-1 -1 2 2"><circle r="0.62" fill="none" stroke="#FF3B3B" stroke-width="0.1"/><circle r="0.12" fill="#FF3B3B"/><path d="M0 -0.95V-0.45M0 0.45V0.95M-0.95 0H-0.45M0.45 0H0.95" stroke="#FF3B3B" stroke-width="0.1"/></svg>',
    weapons: '<svg viewBox="-1 -1 2 2"><path d="M-0.7 0.7L0.5 -0.5M0.2 -0.75L0.75 -0.2" stroke="#4DB3FF" stroke-width="0.14" fill="none" stroke-linecap="round"/><path d="M0.35 -0.9L0.9 -0.35L0.7 -0.15L0.15 -0.7Z" fill="#4DB3FF"/></svg>',
    armor: '<svg viewBox="-1 -1 2 2"><path d="M0 -0.85L0.7 -0.55V0.05C0.7 0.45 0.35 0.75 0 0.9C-0.35 0.75 -0.7 0.45 -0.7 0.05V-0.55Z" fill="#4DB3FF33" stroke="#4DB3FF" stroke-width="0.1"/></svg>',
    bunker: '<svg viewBox="-1 -1 2 2"><polygon points="0.35,-0.85 0.85,-0.35 0.85,0.35 0.35,0.85 -0.35,0.85 -0.85,0.35 -0.85,-0.35 -0.35,-0.85" fill="#4DB3FF22" stroke="#4DB3FF" stroke-width="0.1"/></svg>',
    stim: '<svg viewBox="-1 -1 2 2"><path d="M0.15 -0.9L-0.45 0.1H0L-0.15 0.9L0.45 -0.1H0Z" fill="#4DB3FF" /></svg>',
  };

  function fillHud(W, opts) {
    const hud = document.getElementById('hud');
    if (qs.get('hud') === '0' || opts.hud === false) { hud.classList.add('off'); return; }
    hud.classList.remove('off');
    const names = ['You', 'Orange', 'Pink', 'Yellow'];
    const counts = [0, 0, 0, 0];
    for (const u of W.units) counts[u.team]++;
    const st = document.getElementById('stand');
    st.innerHTML = names.map((n, i) => {
      const b = W.bunkers.filter((x) => x.team === i).length;
      return `<div class="row"><span class="sw" style="background:${HEX.team[i]};box-shadow:0 0 8px ${HEX.team[i]}"></span><span class="nm">${n}</span><span class="bk">${('<i style="background:' + HEX.team[i] + '"></i>').repeat(b)}</span><span class="kills mono">${counts[i]} units</span></div>`;
    }).join('');
    const clock = 11 * 60 + 30 + Math.floor(W.t);
    document.getElementById('clock').textContent = `${Math.floor(clock / 60)}:${String(clock % 60).padStart(2, '0')}`;
    const minerals = 1180 + W.kills[0] * 4;
    document.getElementById('min').textContent = minerals.toLocaleString('en-US');
    const supply = W.units.filter((u) => u.team === 0).reduce((s, u) => s + (u.type === 4 ? 4 : 1), 0) + 40;
    document.getElementById('supply').textContent = Math.min(200, supply);
    const nukeLive = W.nukes.some((n) => W.t >= n.tL && W.t < n.tD);
    document.getElementById('banner').style.display = nukeLive ? 'flex' : 'none';

    // selection: the human's army
    const sel = W.units.filter((u) => u.team === 0);
    document.getElementById('selN').textContent = sel.length;
    const groups = document.getElementById('groups');
    groups.innerHTML = [0, 1, 2, 3, 4].map((ty) => {
      const g = sel.filter((u) => u.type === ty);
      if (!g.length) return '';
      const hp = g.reduce((s, u) => s + u.hp / u.maxHp, 0) / g.length;
      return `<div class="grp"><div class="hb"><i style="width:${Math.round(hp * 100)}%"></i></div>${icon(ty, HEX.team[0])}<span class="lbl">${UNITS[ty].name.toUpperCase()}</span><span class="n mono">${g.length}</span></div>`;
    }).join('');

    const nukeReady = 0.35;
    const cmd = [
      { key: 'Q', svg: icon(0, HEX.team[0]), cost: 125, lv: 'L2' },
      { key: 'W', svg: icon(1, HEX.team[0]), cost: 150, lv: 'L1' },
      { key: 'E', svg: icon(2, HEX.team[0]), cost: 175, lv: 'L1' },
      { key: 'R', svg: icon(3, HEX.team[0]), cost: 200, lv: '' },
      { key: 'A', svg: extraIcon.armor, cost: 150, lv: 'L3' },
      { key: 'S', svg: extraIcon.stim, cost: 250, lv: '' },
      { key: 'B', svg: extraIcon.bunker, cost: 300, lv: '', dim: true },
      { key: 'N', svg: extraIcon.nuke, cost: 0, nuke: true },
    ];
    document.getElementById('cmd').innerHTML = cmd.map((c) => `<div class="btn${c.dim ? ' dim' : ''}${c.nuke ? ' nuke' : ''}">${c.nuke && nukeLive ? `<span class="cd" style="--p:${Math.round(nukeReady * 100)}%"></span>` : ''}${c.svg}<span class="key">${c.key}</span>${c.cost ? `<span class="cost mono">${c.cost}</span>` : ''}${c.lv ? `<span class="lv">${c.lv}</span>` : ''}</div>`).join('');
  }

  function minimap(W, cam) {
    const c = document.getElementById('mmc');
    const g = c.getContext('2d');
    const s = c.width / 200;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#05070C'; g.fillRect(0, 0, c.width, c.height);
    const ringFill = ['#0A1220', '#08171A', '#110F24', '#1C1020'];
    const ringLine = ['#3A6EA8', '#2FD3C4', '#9A7BFF', '#FFB347'];
    const halves = [100, 70, 45, 20];
    halves.forEach((h, i) => { g.fillStyle = ringFill[i]; g.fillRect((C - h) * s, (C - h) * s, 2 * h * s, 2 * h * s); });
    g.lineWidth = 1.5;
    halves.forEach((h, i) => { g.strokeStyle = ringLine[i]; g.globalAlpha = 0.7; g.strokeRect((C - h) * s + 0.75, (C - h) * s + 0.75, 2 * h * s - 1.5, 2 * h * s - 1.5); });
    g.globalAlpha = 1;
    for (const k of W.crystals) { g.fillStyle = HEX.crystal[k.kind]; g.fillRect(k.x * s - 1.5, k.y * s - 1.5, 3, 3); }
    for (const b of W.bunkers) {
      g.fillStyle = HEX.team[b.team]; g.shadowColor = HEX.team[b.team]; g.shadowBlur = 8;
      g.fillRect(b.x * s - 6, b.y * s - 6, 12, 12); g.shadowBlur = 0;
      g.fillStyle = '#05070C'; g.fillRect(b.x * s - 3, b.y * s - 3, 6, 6);
    }
    for (const u of W.units) { g.fillStyle = HEX.team[u.team]; const r = u.type === 4 ? 3 : 2; g.fillRect(u.x * s - r / 2, u.y * s - r / 2, r, r); }
    for (const n of W.nukes) {
      if (W.t >= n.tL && W.t < n.tD + 1) {
        g.strokeStyle = '#FF3B3B'; g.lineWidth = 3; g.shadowColor = '#FF3B3B'; g.shadowBlur = 12;
        g.beginPath(); g.arc(n.x * s, n.y * s, NUKE.radius * s, 0, Math.PI * 2); g.stroke(); g.shadowBlur = 0;
      }
    }
    g.fillStyle = '#FFFFFF'; g.beginPath(); g.arc(C * s, C * s, 4, 0, 7); g.fill();
    // camera rectangle
    const vw = cssW / cam.ppu, vh = cssH / cam.ppu;
    g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 2;
    g.strokeRect((cam.x - vw / 2) * s, (cam.y - vh / 2) * s, vw * s, vh * s);
  }

  // --------------------------------------------------------------- shots
  function clashCenter(W) {
    let x = 0, y = 0, n = 0;
    for (const u of W.units) if (Math.hypot(u.x - C, u.y - C) < 22) { x += u.x; y += u.y; n++; }
    return n ? [x / n, y / n] : [C, C];
  }

  const SHOTS = {
    overview: { scen: 'clash', t: 8.6, cam: () => ({ x: C, y: C + 4, ppu: cssH / 214 }) },
    battle: { scen: 'clash', t: 9.2, noNuke: true, cam: (W) => {
      // frame the blue and orange front line, with the nuke marker entering from the right
      let x = 0, y = 0, n = 0;
      for (const u of W.units) if ((u.team === 0 || u.team === 1) && Math.hypot(u.x - C, u.y - C) < 18) { x += u.x; y += u.y; n++; }
      return { x: x / n + 2, y: y / n - 1, ppu: 24 };
    } },
    nuke: { scen: 'clash', t: 10.55, cam: (W) => { const n = W.nukes[0]; return { x: n.x + 6, y: n.y + 3, ppu: 11 }; } },
    stress: { scen: 'stress', t: 7.6, cam: () => ({ x: C, y: C, ppu: cssH / 118 }) },
  };

  let W = null, cam = null, shot = null;

  function draw() {
    cam.time = W.t;
    Scene.build(R, W, cam);
    const n = R.frame(cam, Scene.groundUniforms(W), Scene.post(W, cam));
    Scene.overlay(octx, W, cam, cssW, cssH);
    fillHud(W, { hud: shot.hud });
    minimap(W, cam);
    return n;
  }

  function setShot(name) {
    shot = SHOTS[name];
    W = Sim.scenario(shot.scen);
    if (shot.noNuke) W.opts.nukeAt = 0;
    Sim.advance(W, shot.t);
    cam = shot.cam(W);
    cam.selectBlue = !!shot.select;
    const n = draw();
    return { units: W.units.length, instances: n, t: W.t };
  }

  // Video: one continuous take of the clash with a slow camera move and the nuke.
  let nukePos = null;
  function videoStart(t0) {
    const probe = Sim.scenario('clash');
    Sim.advance(probe, 7.2);
    nukePos = probe.nukes[0] ? [probe.nukes[0].x, probe.nukes[0].y] : [C, C];
    shot = { hud: true };
    W = Sim.scenario('clash');
    Sim.advance(W, t0);
    return videoFrame(0);
  }
  function videoCam(t) {
    const ease = (x) => x * x * (3 - 2 * x);
    const c = clashCenter(W);
    const k = ease(Math.min(1, Math.max(0, (t - 5.5) / 3.5)));
    return {
      x: c[0] + (nukePos[0] * 0.6 + c[0] * 0.4 - c[0]) * k,
      y: c[1] + (nukePos[1] * 0.6 + c[1] * 0.4 - c[1]) * k,
      ppu: 22 - 9.5 * k,
    };
  }
  function shakeAt(t) {
    // eased decaying offset after the nuke lands (style guide: out-cubic, not random jitter)
    let a = 0;
    for (const n of W.nukes) if (t >= n.tD) a = Math.max(a, Math.pow(Math.max(0, 1 - (t - n.tD) / 0.9), 3));
    return [Math.sin(t * 63) * a * 0.9, Math.cos(t * 51) * a * 0.7];
  }
  let smoothCam = null;
  function videoFrame(dt) {
    if (dt) Sim.advance(W, dt);
    const target = videoCam(W.t);
    if (!smoothCam) smoothCam = { ...target };
    const k = dt ? 1 - Math.exp(-dt * 2.5) : 1;
    smoothCam.x += (target.x - smoothCam.x) * k;
    smoothCam.y += (target.y - smoothCam.y) * k;
    smoothCam.ppu = target.ppu;
    const sh = shakeAt(W.t);
    cam = { x: smoothCam.x + sh[0], y: smoothCam.y + sh[1], ppu: smoothCam.ppu, selectBlue: true };
    draw();
    return W.t;
  }

  window.ZC = { setShot, videoStart, videoFrame, ready: true };

  const name = qs.get('shot');
  if (name && SHOTS[name]) setShot(name);
  else if (!qs.has('capture')) {
    // Live loop for people opening the page in a browser.
    videoStart(2.5);
    let last = performance.now();
    const loop = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      videoFrame(dt);
      if (W.t > 16) { smoothCam = null; videoStart(2.5); }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
})();
