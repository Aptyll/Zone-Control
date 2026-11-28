// Zone Control concept scene: turns a simulated world into neon draw calls,
// an overlay layer (floating text, health bars) and a mock HUD.
'use strict';

(function () {
  const { UNITS, NUKE, C } = window.ZCSim;
  const { S, COL } = window.ZCRender;

  const h1 = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
  const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  const WHITE = [1, 1, 1];

  // Builds every instance for one frame. Order is draw order (back to front).
  function build(R, W, cam) {
    const t = W.t;
    const P = R.push;
    const close = cam.ppu >= 14;
    const far = cam.ppu < 8;
    const ev = W.events;

    // ---- ground light pools (cheap stand-in for dynamic lights)
    for (const b of W.bunkers) P(b.x, b.y, 11, 11, 0, S.SOFT, 0, COL.team[b.team], 0.10);
    for (const c of W.crystals) P(c.x, c.y, 4.5, 4.5, 0, S.SOFT, 0, COL.crystal[c.kind], 0.22);
    P(C, C, 9, 9, 0, S.SOFT, 0, [1, 0.85, 0.6], 0.07);
    for (const e of ev) {
      const a = t - e.t;
      if (e.k === 'muzzle' && a < 0.08) P(e.x, e.y, 2.0, 2.0, 0, S.SOFT, 0, COL.team[e.team], 0.3 * (1 - a / 0.08));
      else if (e.k === 'death' && a < 0.5 && !e.nuke) P(e.x, e.y, 3.5, 3.5, 0, S.SOFT, 0, COL.team[e.team], 0.4 * (1 - a / 0.5));
      else if (e.k === 'impact' && a < 0.6) P(e.x, e.y, 4.5, 4.5, 0, S.SOFT, 0, [1, 0.6, 0.25], 0.7 * (1 - a / 0.6));
    }

    // ---- decals: spawn pulses, shell telegraphs, nuke markers, selection
    for (const b of W.bunkers) {
      const ph = ((t * 0.45 + b.phase) % 1);
      P(b.x, b.y, 8.5, 8.5, 0, S.RING, 0.6, COL.team[b.team], 0.9 * (1 - ph) * (1 - ph), 3.1 + ph * 4.5, 0.12, 0);
    }
    for (const e of ev) {
      if (e.k === 'spawn' && t - e.t < 0.6) {
        const a = (t - e.t) / 0.6;
        P(e.x, e.y, 6.5, 6.5, 0, S.RING, 1, COL.team[e.team], 1.6 * (1 - a), 3 + a * 2.5, 0.2, 0);
      }
    }
    for (const p of W.projs) {
      if (p.k !== 'shell') continue;
      const f = (t - p.t0) / p.dur;
      P(p.x1, p.y1, 2.6, 2.6, t * 2, S.RING, 0.3, COL.team[p.team], 0.5 + f * 0.9, 1.75, 0.09, 10);
    }
    for (const n of W.nukes) {
      if (t >= n.tL && t < n.tD) {
        P(n.x, n.y, NUKE.radius + 3, NUKE.radius + 3, 0, S.NUKE, 0, COL.danger, 1, NUKE.radius, (n.tD - t) / NUKE.warning);
      }
    }
    if (cam.selectBlue && close) {
      for (const u of W.units) if (u.team === 0) {
        const r = UNITS[u.type].radius + 0.3;
        P(u.x, u.y, r + 0.5, r + 0.5, 0, S.RING, 0, [0.5, 1.0, 0.8], 0.3, r, 0.05, 0);
      }
    }

    // ---- light trails (the "light cycle" streaks behind moving units)
    for (const u of W.units) {
      const hst = u.hist;
      const m = hst.length / 2;
      if (m < 2) continue;
      const fast = u.type === 1;
      const segs = fast ? m - 1 : Math.min(m - 1, 6);
      const col = COL.team[u.team];
      for (let i = 0; i < segs; i++) {
        const j = m - 1 - i;
        const x1 = i === 0 ? u.x : hst[j * 2], y1 = i === 0 ? u.y : hst[j * 2 + 1];
        const x0 = hst[(j - 1) * 2], y0 = hst[(j - 1) * 2 + 1];
        const dx = x1 - x0, dy = y1 - y0;
        const L = Math.hypot(dx, dy);
        if (L < 0.05) break;
        const k = 1 - i / segs;
        const w = (fast ? 0.2 : 0.13) * (0.4 + 0.6 * k);
        P((x0 + x1) / 2, (y0 + y1) / 2, L / 2 + w + 0.3, w + 0.35, Math.atan2(dy, dx), S.STREAK, 0.25, col, (fast ? 0.55 : 0.28) * k, L / 2, w, 0.6);
      }
    }

    // ---- structures
    for (const c of W.crystals) P(c.x, c.y, 2.2, 2.2, 0, S.CRYSTAL, 0.9, COL.crystal[c.kind], 1, c.kind, h1(c.x + c.y * 7));
    for (const b of W.bunkers) P(b.x, b.y, 3.9, 3.9, 0, S.BUNKER, 0.8, COL.team[b.team], 1, b.type);
    P(C, C, 13, 13, 0, S.TOWER, 0, COL.team[0], 1, 0.62, t * 1.6);

    // bunker health bars (always shown, per the style guide)
    for (const b of W.bunkers) {
      const w = 3.0, y = b.y - 4.1;
      P(b.x, y, w + 0.2, 0.45, 0, S.BOX, 0, [0, 0, 0], 0.75, w + 0.08, 0.26);
      P(b.x - w * (1 - b.hp), y, w * b.hp + 0.1, 0.4, 0, S.BOX, 0, mul(COL.team[b.team], 1.3), 1, w * b.hp, 0.17);
    }

    // ---- units: big pieces first so small ones sit on top
    const order = W.units.slice().sort((a, b) => (b.type === 4) - (a.type === 4));
    for (const u of order) {
      const s = UNITS[u.type];
      const hit = Math.max(0, 1 - (t - u.hitT) / 0.07);
      const slow = t - u.slowT < 1.5 ? 1 : 0;
      P(u.x, u.y, s.quad, s.quad, u.ang, S.UNIT + u.type, far ? 0.45 : 0.85, COL.team[u.team], 1, u.tur - u.ang, hit, slow);
    }
    // unit health bars (only when damaged, only when zoomed in)
    if (close) {
      for (const u of W.units) {
        if (u.hp >= u.maxHp * 0.98) continue;
        const r = UNITS[u.type].radius;
        const w = Math.max(0.5, r * 0.95), y = u.y - r - 0.55;
        const f = Math.max(0, u.hp / u.maxHp);
        P(u.x, y, w + 0.12, 0.2, 0, S.BOX, 0, [0, 0, 0], 0.7, w + 0.05, 0.1);
        P(u.x - w * (1 - f), y, w * f + 0.05, 0.16, 0, S.BOX, 0, mul(COL.team[u.team], 1.6), 1, w * f, 0.055);
      }
    }

    // ---- projectiles
    for (const p of W.projs) {
      const col = COL.team[p.team];
      const ang = Math.atan2(p.dy, p.dx);
      if (p.k === 'bolt') P(p.x - p.dx * 0.45, p.y - p.dy * 0.45, 1.0, 0.45, ang, S.STREAK, 1, mix(col, WHITE, 0.25), 2.2, 0.5, 0.1, 1.5);
      else if (p.k === 'twin') P(p.x - p.dx * 0.35, p.y - p.dy * 0.35, 0.8, 0.4, ang, S.STREAK, 1, mix(col, WHITE, 0.3), 2.2, 0.38, 0.08, 1.5);
      else if (p.k === 'slug') {
        P(p.x - p.dx * 0.8, p.y - p.dy * 0.8, 1.3, 0.6, ang, S.STREAK, 1, mix(col, COL.slow, 0.35), 1.8, 0.8, 0.2, 1.2);
        P(p.x, p.y, 0.8, 0.8, 0, S.DISC, 1, mix(col, COL.slow, 0.4), 1.8, 0.2);
      } else if (p.k === 'shell') {
        const f = Math.min(1, (t - p.t0) / p.dur);
        const gx = p.x0 + (p.x1 - p.x0) * f, gy = p.y0 + (p.y1 - p.y0) * f;
        const hgt = 5.5 * Math.sin(Math.PI * f);
        // arc trail
        let px = null, py = null;
        for (let i = 6; i >= 0; i--) {
          const ff = Math.max(0, f - i * 0.035);
          const x = p.x0 + (p.x1 - p.x0) * ff, y = p.y0 + (p.y1 - p.y0) * ff - 5.5 * Math.sin(Math.PI * ff);
          if (px !== null) {
            const dx = x - px, dy = y - py, L = Math.hypot(dx, dy);
            if (L > 0.01) P((x + px) / 2, (y + py) / 2, L / 2 + 0.5, 0.6, Math.atan2(dy, dx), S.STREAK, 0.6, mix(col, [1, 0.6, 0.3], 0.5), 1.2 * (1 - i / 7), L / 2, 0.16, 0.4);
          }
          px = x; py = y;
        }
        P(gx, gy - hgt, 1.2, 1.2, 0, S.DISC, 1.2, mix(col, [1, 0.7, 0.4], 0.4), 2.5, 0.3);
      }
    }
    for (const e of ev) {
      const a = t - e.t;
      if (e.k === 'tracer' && a < 0.22) {
        const dx = e.x1 - e.x, dy = e.y1 - e.y, L = Math.hypot(dx, dy);
        const k = 1 - a / 0.22;
        P((e.x + e.x1) / 2, (e.y + e.y1) / 2, L / 2 + 0.6, 0.6, Math.atan2(dy, dx), S.STREAK, 1, mix(COL.team[e.team], WHITE, 0.35), 2.2 * k * k, L / 2, 0.05, 0.35);
      }
    }

    // ---- effects: muzzle flares, hits, kill bursts, shell impacts
    for (const e of ev) {
      const a = t - e.t;
      if (e.k === 'muzzle' && a < 0.06) {
        const s = e.type === 4 ? 1.2 : e.type === 3 ? 0.8 : 0.5;
        P(e.x, e.y, s, s, e.ang, S.FLARE, 0, mix(COL.team[e.team], WHITE, 0.4), 1.5 * (1 - a / 0.06));
      } else if (e.k === 'hit' && a < 0.12) {
        const k = 1 - a / 0.12;
        P(e.x, e.y, 0.9, 0.9, 0, S.RING, 0.3, mix(COL.team[e.team], WHITE, 0.4), 1.3 * k, 0.15 + a * 4, 0.05, 0);
        if (e.big) P(e.x, e.y, 2, 2, 0, S.RING, 0.4, COL.slow, 1.8 * k, 0.4 + a * 9, 0.1, 0);
      } else if (e.k === 'death' && a < 1.0) {
        burst(P, e, a, COL.team[e.team], e.nuke ? 0.6 : 1);
      } else if (e.k === 'impact' && a < 0.8) {
        const k = 1 - a / 0.8;
        P(e.x, e.y, 4.5, 4.5, 0, S.RING, 0.6, [1, 0.62, 0.3], 1.8 * k * k, 0.6 + 2.6 * (1 - Math.exp(-a * 7)), 0.2 * k + 0.05, 0);
        if (a < 0.1) P(e.x, e.y, 2.6, 2.6, 0.4, S.FLARE, 0, [1, 0.85, 0.6], 3 * (1 - a / 0.1));
        for (let i = 0; i < 10; i++) {
          const an = h1(e.t * 13 + i) * 6.283, sp = 8 + 10 * h1(e.t * 7 + i * 3);
          const d = sp * (1 - Math.exp(-a * 5)) / 5, v = sp * Math.exp(-a * 5);
          const L = Math.min(1.0, v * 0.05 + 0.1);
          P(e.x + Math.cos(an) * d, e.y + Math.sin(an) * d, L + 0.2, 0.3, an, S.STREAK, 0.3, [1, 0.6, 0.3], 2 * k, L, 0.06, 1);
        }
      }
    }

    // ---- nuke blast
    for (const n of W.nukes) {
      const a = t - n.tD;
      if (a < 0 || a > 6) continue;
      const R0 = NUKE.radius;
      const shock = 42 * (1 - Math.exp(-a * 1.8));
      const k = Math.exp(-a * 1.1);
      P(n.x, n.y, 46, 46, 0, S.SOFT, 0, COL.nukeFire, 0.32 * k);
      P(n.x, n.y, 16, 16, 0, S.SOFT, 0, COL.nukeCore, 2.0 * Math.exp(-a * 2.6));
      P(n.x, n.y, R0 * 1.2, R0 * 1.2, 0, S.DISC, 1.2, mix(COL.nukeFire, COL.nukeCore, Math.exp(-a * 3)), 0.9 * Math.exp(-a * 1.6), R0 * 0.5 * (1 - Math.exp(-a * 7)));
      P(n.x, n.y, shock + 7, shock + 7, 0, S.RING, 1.4, COL.nukeCore, 2.6 * k, shock, 0.7 * k + 0.2, 0);
      P(n.x, n.y, shock * 0.8 + 6, shock * 0.8 + 6, 0, S.RING, 1.0, COL.nukeFire, 1.4 * k, shock * 0.78, 0.5, 0);
      // glowing rim where the blast edge burned the ground
      P(n.x, n.y, R0 + 2, R0 + 2, 0, S.RING, 1.2, COL.nukeFire, 1.2 * Math.exp(-a * 0.45), R0, 0.35, 0);
      P(n.x, n.y, R0 + 2.5, R0 + 2.5, t * 0.2, S.RING, 0.5, COL.danger, 1.0 * Math.exp(-a * 0.6), R0 + 1.3, 0.12, 36);
      if (a < 0.25) P(n.x, n.y, 26, 26, 0.3, S.FLARE, 0, COL.nukeCore, 4 * (1 - a / 0.25));
      for (let i = 0; i < 220; i++) {
        const an = h1(i * 3.1 + 1) * 6.283;
        const sp = 10 + 38 * h1(i * 5.7 + 2);
        const life = 1.2 + 2.4 * h1(i * 1.3 + 4);
        if (a > life) continue;
        const d = sp * (1 - Math.exp(-a * 2)) / 2, v = sp * Math.exp(-a * 2);
        const L = Math.min(2.2, v * 0.06 + 0.15);
        const lk = 1 - a / life;
        P(n.x + Math.cos(an) * d, n.y + Math.sin(an) * d, L + 0.3, 0.4, an, S.STREAK, 0.4, mix(COL.nukeFire, COL.nukeCore, lk * lk), 2.6 * lk, L, 0.09 + 0.06 * h1(i), 1);
      }
    }
  }

  function burst(P, e, a, col, scale) {
    const N = 16;
    const k = 1 - a;
    if (a < 0.1) P(e.x, e.y, 1.5, 1.5, h1(e.id), S.FLARE, 0, mix(col, WHITE, 0.5), 2.2 * (1 - a / 0.1));
    if (a < 0.45) {
      const r = 0.3 + 2.0 * (1 - Math.exp(-a * 8));
      P(e.x, e.y, r + 1.2, r + 1.2, 0, S.RING, 0.5, mix(col, WHITE, 0.2), 1.5 * (1 - a / 0.45) * scale, r, 0.09, 0);
    }
    for (let i = 0; i < N; i++) {
      const life = 0.45 + 0.5 * h1(e.id * 1.7 + i * 9.1);
      if (a > life) continue;
      const an = h1(e.id * 3.3 + i * 1.9) * 6.283;
      const sp = (5 + 10 * h1(e.id * 0.7 + i * 4.3)) * scale;
      const d = sp * (1 - Math.exp(-a * 4.5)) / 4.5, v = sp * Math.exp(-a * 4.5);
      const L = Math.min(0.9, v * 0.045 + 0.08);
      const lk = 1 - a / life;
      P(e.x + Math.cos(an) * d + e.vx * a * 0.5, e.y + Math.sin(an) * d + e.vy * a * 0.5, L + 0.25, 0.3, an, S.STREAK, 0.4, mix(col, WHITE, lk * lk * 0.5), 2.0 * lk, L, 0.055 + 0.03 * h1(i + e.id), 1);
    }
    // a few slow, larger shards that tumble: the unit's shape breaking apart
    for (let i = 0; i < 4; i++) {
      const an = h1(e.id * 9.7 + i) * 6.283;
      const sp = 3 + 3 * h1(e.id + i * 7.7);
      const d = sp * (1 - Math.exp(-a * 3)) / 3;
      const L = 0.25 + 0.15 * h1(i * 3 + e.id);
      P(e.x + Math.cos(an) * d, e.y + Math.sin(an) * d, L + 0.25, 0.3, an + a * 9 * (i % 2 ? 1 : -1), S.STREAK, 0.3, col, 1.6 * k * scale, L, 0.06, 0.01);
    }
    void k;
  }

  function groundUniforms(W) {
    const t = W.t;
    const scorch = [];
    for (let i = W.events.length - 1; i >= 0 && scorch.length < 60; i--) {
      const e = W.events[i];
      if (e.k === 'death' && !e.nuke) scorch.push([e.x, e.y, 1.6, 0.6 * Math.max(0, 1 - (t - e.t) / 14)]);
      else if (e.k === 'impact') scorch.push([e.x, e.y, 2.6, 0.7 * Math.max(0, 1 - (t - e.t) / 14)]);
    }
    let nuke = null;
    for (const n of W.nukes) {
      const a = t - n.tD;
      if (a >= 0) {
        scorch.unshift([n.x, n.y, NUKE.radius + 1, Math.min(1, a * 3) * 0.85]);
        if (a < 4) nuke = [n.x, n.y, 42 * (1 - Math.exp(-a * 1.8)), Math.exp(-a * 1.3)];
      }
    }
    return { bunkers: W.bunkers, scorch, nuke };
  }

  function post(W, cam) {
    let flash = 0;
    for (const n of W.nukes) {
      const a = W.t - n.tD;
      if (a >= 0 && a < 0.5) flash = Math.max(flash, 0.55 * Math.pow(1 - a / 0.5, 2));
    }
    return { threshold: 1.0, scatter: 0.62, bloom: cam.bloom || 0.6, exposure: cam.exposure || 0.95, flash, flashCol: [1, 0.9, 0.75] };
  }

  // -------------------------------------------------------------- overlay 2D
  function overlay(ctx, W, cam, cssW, cssH) {
    ctx.clearRect(0, 0, cssW, cssH);
    const sx = (x) => (x - cam.x) * cam.ppu + cssW / 2;
    const sy = (y) => (y - cam.y) * cam.ppu + cssH / 2;
    const t = W.t;
    // Gold "+N" bounty pops for kills made by the human (blue).
    if (cam.ppu >= 9) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const merged = [];
      for (const e of W.events) {
        if (e.k !== 'death' || e.by !== 0 || t - e.t > 0.9 || e.nuke) continue;
        const m = merged.find((q) => Math.hypot(q.x - e.x, q.y - e.y) < 2.5 && Math.abs(q.t - e.t) < 0.15);
        if (m) m.v += e.bounty; else merged.push({ x: e.x, y: e.y, t: e.t, v: e.bounty });
      }
      for (const m of merged) {
        const a = (t - m.t) / 0.9;
        const size = Math.round(Math.max(12, cam.ppu * 0.75) * (1 + Math.min(m.v, 20) / 25));
        ctx.font = `800 ${size}px "Inter", sans-serif`;
        ctx.globalAlpha = a < 0.7 ? 1 : 1 - (a - 0.7) / 0.3;
        const x = sx(m.x), y = sy(m.y - 1 - a * 1.5);
        ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(10, 6, 0, 0.85)'; ctx.lineJoin = 'round';
        ctx.strokeText('+' + m.v, x, y);
        ctx.shadowColor = 'rgba(255, 200, 60, 0.9)';
        ctx.shadowBlur = 10;
        ctx.fillStyle = '#FFD54A';
        ctx.fillText('+' + m.v, x, y);
        ctx.shadowBlur = 0;
      }
      ctx.globalAlpha = 1;
    }
    // Nuke countdown number in the marker center.
    for (const n of W.nukes) {
      if (t < n.tL || t >= n.tD) continue;
      const left = n.tD - t;
      const x = sx(n.x), y = sy(n.y);
      const size = Math.max(26, NUKE.radius * cam.ppu * 0.3);
      ctx.font = `900 ${size}px "Inter Display", "Inter", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = 'rgba(255, 50, 50, 1)';
      ctx.shadowBlur = 24;
      ctx.fillStyle = '#FFE9E9';
      ctx.fillText(Math.ceil(left).toString(), x, y);
      ctx.shadowBlur = 0;
    }
  }

  window.ZCScene = { build, groundUniforms, post, overlay };
})();
