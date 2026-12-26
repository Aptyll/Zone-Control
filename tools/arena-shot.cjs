// Stills of the real game in its normal look, on a stepped clock so they are repeatable.
// Usage: node tools/arena-shot.cjs <url> <outDir> [scene ...]   (env: W, H, DPR, HUD=1, RENDERER=2d, FRAMES=n for a numbered sequence, EVERY=k to draw only each k-th frame of it, MODE=teams for four pairs, WEAR=ivory,tiger,,onyx for a skin per player, and knights for the whole set of special skins)
// Start a server first: npx vite --port 5199
const { chromium } = require('playwright');
const gameUrl = require('./game-url.cjs');
const fs = require('fs');
const [url, out, ...pick] = process.argv.slice(2);
const { W = 1920, H = 1080, DPR = 1, HUD, RENDERER = 'three', FRAMES, EVERY = 1, MODE = 'ffa', WEAR, QUALITY } = process.env;

// Helpers a scene can use: bunker(owner, col, row), build(owner, type, x, y), army(owner, n, kinds, x, y, facing), go(owner, ids, x, y), look(x, y, zoom), nuke(owner, x, y), run(ticks)
const SCENES = {
  board: `[[[2,6],[3,7]],[[1,2],[2,3]],[[5,1],[3,0]],[[6,4],[4,4]]].forEach((l,p)=>l.forEach(([c,r])=>bunker(p,c,r)));
    go(0,army(0,34,[0,0,1,2],84,150,-1.2),96,112); go(1,army(1,30,[1,2,2,0],70,62,.75),92,88); go(2,army(2,26,[1,1,0,2,3],128,54,1.9),112,84); go(3,army(3,28,[2,0,1,3],146,136,3.5),114,114);
    run(75); look(100,100,5.75);`,
  bunkers: `bunker(0,2,6); bunker(0,2,5); bunker(0,3,4); run(200); look(75,141,15);`,
  door: `w.issue({ t: 'rally', player: 0, x: 70, y: 183 }); run(44); look(37.5,189,46);`,
  // new soldiers of a bunker follow a Brute that walks (t is how long, in ticks)
  follow: `const s=bunker(0,2,6); alone(); s.makesUnits=true; const [b]=army(0,1,[2],78,150,0); w.issue({t:'rally',player:0,x:78,y:150,unit:b,bunkers:[s.id]}); run(500); w.issue({t:'move',player:0,units:[b],x:98,y:142,attack:false}); run(+(t||70)); g.selStructs.add(s.id); look(80,153,22);`,
  buildings: `build(0,1,50,176); build(0,2,57,176); build(0,3,63,176); build(0,1,50,183).upgraded=true; build(0,4,57,184).aim=0.6; const g5=build(0,5,64,184); g5.built=false; g5.progress=+(t||60)/100; army(0,3,[3],70,184,0); run(20); look(56,181,28);`,
  elite: `bunker(0,2,6).elite=true; bunker(0,3,6).retired=true; for (let i=0;i<8;i++) w.spawnUnit(0,[1,0][i%2],62+i*3,176,i<4); run(60); look(75,163,20);`,
  center: `army(0,20,[3,2],100,100,0); run(60); look(100,100,12);`,
  battle: `bunker(1,2,3); const a=army(0,60,[2,0,1,0,3,1,0],58,108,0), b=army(1,60,[0,2,1,0,1,3,0],92,104,3.14); go(0,a,92,104); go(1,b,60,107); run(110); look(76,103,24);`,
  // bunkers: empty, manned, and shooting at enemies all around
  manned: `bunker(0,2,7); const b1=bunker(0,3,7), b2=bunker(0,4,7); run(4);
    man(0,b1,[0,0,0,0]); man(0,b2,[0,2,3,0]); run(150); w.structures.forEach(s=>s.spawnTimer=30);
    alone(); foes(b2, 9); run(+(t||40)); look(88,186,24);`,
  mannedclose: `const b1=bunker(0,3,7); run(4); man(0,b1,[0,3,2,0]); run(95); alone(); foes(b1, 9); run(+(t||40)); look(87.5,184.5,58);`,
  // FRAMES=330: soldiers walk in, enemies come from two sides, soldiers walk out
  garrison: `const b1=bunker(0,3,7); alone(); run(1); look(87.5,184,+(t||30)); let ids; const x=b1.x, y=b1.y;
    cue[8]=()=>{ ids=[0,0,3,2].map((k,i)=>{ const u=w.spawnUnit(0,k,79+i*2,197); u.facing=0; return u.id; }); };
    cue[20]=()=>w.issue({t:'garrison',player:0,bunker:b1.id,units:ids});
    const wave=(a,f)=>{ let foe; const dx=Math.cos(a), dy=-Math.sin(a); cue[f]=()=>{ foe=army(1,6,[0,1,2],x+dx*19,y+dy*19,Math.atan2(-dy,-dx)); foe.forEach(i=>w.units[i].hp*=2); w.issue({t:'move',player:1,units:foe,x:x+dx*9.5,y:y+dy*9.5,attack:false}); }; cue[f+42]=()=>go(1,foe,x+dx*9,y+dy*9); };
    wave(1.35,80); wave(3.0,170);
    cue[285]=()=>w.issue({t:'unload',player:0,bunkers:[b1.id]});`,
  mannedfront: `const b1=bunker(0,3,6); run(4); man(0,b1,[0,3,2,0]); run(150); alone(); const e=army(1,9,[0,2,1],87.5,175,-1.57); e.forEach(i=>w.units[i].hp=9999); run(+(t||40)); look(87.5,166,44);`,
  // an opponent's bunker with 4 soldiers inside, as the player sees it: quiet, then shooting
  enemybunker: `g.noFog=false; const b1=bunker(1,3,7); run(4); man(1,b1,[0,0,0,0]); run(150); alone(); army(0,3,[2],87.5,+(t||170),1.57).forEach(i=>w.units[i].hp=9999); run(60); look(87.5,181,30);`,
  entering: `const b1=bunker(0,3,7); alone(); run(2); man(0,b1,[0,2,0,3]); run(+(t||26)); look(87.5,189,44);`,
  empty: `bunker(0,3,7); alone(); run(2); look(87.5,186,+(t||44));`,
  // FRAMES=120: every infantry type runs, turns a corner and stops (t is the zoom)
  walk: `alone(); [0,1,2,3,5].forEach((k,i)=>{ const ids=[0,1,2].map(j=>{ const u=w.spawnUnit(0,k,64-j*3.2,92+i*3.4); u.facing=0; return u.id; }); w.issue({t:'move',player:0,units:ids,x:88,y:92+i*3.4,attack:false}); cue[85]??=[]; (cue[85].l??=[]).push(()=>w.issue({t:'move',player:0,units:ids,x:70,y:104+i*3,attack:false})); const l=cue[85].l; cue[85]=()=>l.forEach(f=>f()); cue[85].l=l; }); look(78,99,+(t||14));`,
  // FRAMES=90: two lines trade shots, then a nuke lands on the right one
  blast: `alone(); const a=army(0,20,[2,0,1,3],70,100,0), b=army(1,36,[0,2,1,3],86,100,3.14); go(0,a,86,100); go(1,b,70,100); run(20); cue[30]=()=>{ const c=b.map(i=>w.units[i]).filter(u=>u.alive); w.nukes.push({owner:0,x:c.reduce((s,u)=>s+u.x,0)/c.length+2,y:100,launchTick:w.tick,detonateTick:w.tick+1}); }; look(80,99,+(t||20));`,
  // each infantry type in its own block, one row per team, then a mixed group per team (t is the zoom)
  types: `alone(); for (let o=0;o<4;o++) { [0,1,2,3].forEach((k,i)=>{ for (let j=0;j<12;j++) { const u=w.spawnUnit(o,k,72+i*13+(j%4)*2.4,80+o*11+Math.floor(j/4)*2.4); u.facing=[-0.6,2.4,1.2,-2][o]; } }); for (let j=0;j<20;j++) { const u=w.spawnUnit(o,[0,1,2,3][(j*7+o)%4],124+(j%5)*2.4,79+o*11+Math.floor(j/5)*2.4); u.facing=[-0.6,2.4,1.2,-2][o]; } } for (const u of w.units) u.cooldown=9999; look(103,98,+(t||6)); g.frame(1e6+1);`,
  // with FRAMES=12: the first hit on a healthy bunker
  firsthit: `alone(); const b=bunker(0,3,4); run(1); look(b.x+16,b.y,+(t||20)); Object.assign(cue,{6:()=>{ b.hp*=0.7; }});`,
  // whose bar shows, from the left: a healthy bunker, a selected one, one under the mouse, a hurt one, and below one that is being built
  barrule: `alone(); bunker(0,2,4); const b=bunker(0,3,4), c=bunker(1,4,4); bunker(1,5,4).hp*=0.7; const d=bunker(2,3,5); d.built=false; d.progress=0.6; run(1); g.selStructs.add(b.id); g.looked=c; look(102,122,+(t||14));`,
  // the eight armies apart on the same kind of tile, to compare how well each stands out from the floor
  armies: `alone(); for (let o=0;o<8;o++) army(o,16,[0,1,2,3],64+(o%4)*25.5,o<4?87:138,0); w.units.forEach(u=>u.cooldown=999); run(3); look(102,112,+(t||14));`,
  bars: `alone(); bunker(0,3,4).hp*=0.72; bunker(1,4,4).hp*=0.4; const b3=bunker(2,5,4); b3.hp*=0.12; const b4=build(0,1,76,124); b4.built=false; b4.progress=0.6; [0,1,2,3,5,4].forEach((k,i)=>[0.95,0.75,0.5,0.2].forEach((f,j)=>{ const u=w.spawnUnit(j,k,84+i*4,124+j*3); u.hp*=f; u.facing=0.3; })); run(2); g.view.lostUnit?.fill(0); look(97,122,+(t||20));`,
  // bunkers at each step of being built, then at each step of being hurt
  building: `[.05,.3,.5,.7,.9,.975].forEach((v,i)=>{ const s=bunker(0,1+i%3,4+Math.floor(i/3)); s.built=false; s.progress=v; s.hp=s.maxHp*(.1+.9*v); }); alone(); run(2); look(62.5,125,24);`,
  hurt: `[.95,.65,.4,.15].forEach((v,i)=>{ bunker(0,1+i,7).hp*=v; }); alone(); run(+(t||90)); look(75,184,20);`,
  // FRAMES=260: twelve times as fast as a real build
  assemble: `const s=bunker(0,3,7); s.built=false; s.progress=.0; alone(); run(1); look(87.5,186,40); for(let i=2;i<230;i++) cue[i]=()=>{ if(!s.built){ s.progress=Math.min(1,s.progress+1/220); s.hp=s.maxHp*(.1+.9*s.progress); if(s.progress>=1) s.built=true; } };`,
  collapse: `const s=bunker(0,3,7); alone(); run(2); man(0,s,[0,0,3,2]); run(80); s.hp=s.maxHp*.12; const e=army(1,14,[0,2,1],87.5,171,1.57); go(1,e,87.5,180); run(+(t||50)); look(87.5,184,34); cue[40]=()=>w.destroyStruct(s,1);`,
  // cost check: 16 bunkers, a quarter each idle, going up, on fire and coming down (t=0: all idle)
  bunkerlife: `const all=[]; for(let i=0;i<16;i++) all.push(bunker(Math.floor(i/4),(i%4)*2+(Math.floor(i/4)%2),2+Math.floor(i/4))); alone(); run(2); if(+(t||1)) all.forEach((s,i)=>{ if(i%4===1){ s.built=false; s.progress=.3+i*.04; } if(i%4===2) s.hp*=.15; if(i%4===3) w.destroyStruct(s,0); }); look(100,115,9); run(30);`,
  // wrecks late in their life, one unfinished when it fell, and soldiers walking over one
  // the other buildings: every one at a time of its build, at stages of damage, coming down, and all of it at once for the cost
  models: `const h=[0,3.1,1.25,2.5,2.5,2.5]; [1,2,3,4,5].forEach((k,i)=>build(0,k,62+i*7.5,184)); alone(); run(+(t||30)); look(77,182.6,38);`,
  // the Supply Cache as it is, upgraded, half built, hurt, and a bunker beside it
  cache: `build(0,1,62,178); build(1,1,68.5,178).upgraded=true; const c=build(0,1,75,178); c.built=false; c.progress=.75; const d=build(0,1,81.5,178); d.hp=d.maxHp*.2; bunker(0,3,6); alone(); army(0,3,[0,1,2],68,184,0); run(40); look(76,181,+(t||38));`,
  stages: `[1,2,3].forEach((k,r)=>[.08,.35,.6,.85,.97].forEach((v,i)=>{ const s=build(0,k,60+i*8,170+r*8); s.built=false; s.progress=v; s.hp=s.maxHp*(.1+.9*v); })); alone(); run(2); look(76,178,24);`,
  hurts: `[1,2,3,4,5].forEach((k,r)=>[.95,.65,.4,.15].forEach((v,i)=>{ build(0,k,60+r*8,162+i*8).hp*=v; })); alone(); run(+(t||90)); look(76,173.5,22);`,
  collapses: `const all=[1,2,3,4,5].map((k,i)=>build(0,k,62+i*8,184)); all[4].built=false; all[4].progress=.6; alone(); run(4); look(78,183,32); cue[+(t||10)]=()=>all.forEach(s=>w.destroyStruct(s,1));`,
  life: `const all=[1,2,3].map((k,i)=>{ const s=build(0,k,66+i*8,184); s.built=false; s.progress=0; return s; }); alone(); run(1); look(78,183,36); let gun; for(let i=2;i<150;i++) cue[i]=()=>all.forEach(s=>{ if(!s.built){ s.progress=Math.min(1,s.progress+1/140); s.hp=s.maxHp*(.1+.9*s.progress); if(s.progress>=1) s.built=true; } }); cue[156]=()=>{ gun=build(0,4,90,184); gun.aim=.5; w.events.push({t:'built',type:4,owner:0,x:90,y:184}); all.push(gun); }; cue[185]=()=>all.forEach(s=>s.hp*=.4); cue[225]=()=>all.forEach(s=>s.hp*=.4); all.forEach((s,i)=>{}); [0,1,2,3].forEach(i=>cue[270+i*10]=()=>w.destroyStruct(all[i],1));`,
  buildcost: `for(let i=0;i<4;i++) [1,2,3,4,5].forEach((k,j)=>{ const s=build(i%4,k,60+j*9,150+i*9); if(+(t||1)){ if(i===1&&k<4){ s.built=false; s.progress=.6; } if(i===2) s.hp*=.15; if(i===3) s.dying=1; } }); alone(); run(2); w.structures.forEach(s=>s.dying&&w.destroyStruct(s,0)); run(30); look(78,164,18);`,
  wreck: `const a=bunker(0,2,7), b=bunker(0,3,7), c=bunker(0,4,7); b.built=false; b.progress=.55; alone(); run(3); [a,b,c].forEach(s=>w.destroyStruct(s,1)); run(100); const u=army(1,6,[0,1,2],112.5,178,1.57); w.players[0].alive=true; run(+(t||20)); look(87.5,186,26);`,
  // every kind of unit, near enough to see its lamps, and the three crystals
  closeup: `[0,1,2,3,5,4].forEach((k,i)=>army(0,1,[k],52+i*3.2,170,0.9)); w.crystals.length=0; [0,1,2].forEach(k=>w.crystals.push({ id: 900+k, x: 55+k*4, y: 175, kind: k })); run(12); look(60.5,172,64);`,
  // Howitzers next to infantry; try tanks:5.75 for the full-board zoom
  tanks: `army(0,4,[4],80,120,0); army(1,4,[4],108,120,3.14); army(0,8,[0,1,2],80,130,0); army(1,8,[0,1,2],108,130,3.14); for (const u of w.units) u.cooldown=99; run(110); look(94,124,+(t||30));`,
  tower: `army(0,1,[4],92,106,0); run(10); look(100,101,26);`,
  // moments of a match from the player's usual height, for judging the whole picture (t is the zoom)
  mopening: `real(20); run(4); look(48,170,+(t||21)); run(1);`,
  mskirmish: `bunker(0,2,5); bunker(2,3,3); const a=army(0,22,[0,1,0,2],70,120,-.5), b=army(2,20,[0,1,2,0],98,104,2.6); go(0,a,96,104); go(2,b,72,120); run(95); look(84,112,+(t||21));`,
  // FRAMES=240: two armies walk up, stop, aim, trade fire and die, from the player's usual height
  mmotion: `alone(); const a=army(0,26,[0,1,0,2,3],72,118,-.35), b=army(2,24,[0,1,2,0,3],108,104,2.8); run(20); look(89,111,+(t||21)); cue[8]=()=>{ go(0,a,100,107); go(2,b,80,115); };`,
  // the first view of a match, and the lowest one a player can scroll to, with HUD=1
  first: `run(12);`,
  lowest: `run(12); g.cam.y=999; g.cam.x=0; g.cam.clamp(); run(1);`,
  // the lower edge of the board behind the console, with HUD=1
  mfoot: `run(6); look(48,192,+(t||21)); run(1);`,
  medge: `army(0,14,[0,2,1],40,176,-1); bunker(0,2,7); run(6); look(26,176,+(t||21)); run(1);`,
  mbig: `bunker(0,3,5); bunker(2,5,3); bunker(4,3,3); const a=army(0,110,[0,2,1,0,3],76,122,-.6), b=army(2,110,[0,1,2,0,3],124,90,2.6), c=army(4,60,[0,1,0,2],84,82,1); go(0,a,112,98); go(2,b,88,114); go(4,c,100,104); run(150); look(100,103,+(t||21));`,
  mtanks: `bunker(2,5,4); for (let i=0;i<3;i++) { const u=w.spawnUnit(0,4,77,111+i*6); u.facing=0; u.siegeGoal=u.siege=u.pSiege=1; } army(0,14,[0,2,0,3],86,116,0); const b=army(2,34,[0,1,2,0],122,112,3.14); go(2,b,84,117); run(+(110)); look(98,114,+(t||21));`,
  mnuke: `bunker(2,4,3); const b=army(2,60,[0,1,2,0,3],108,92,3.14), a=army(0,30,[0,2,1],80,100,0); go(0,a,90,97); go(2,b,92,97); run(40); nuke(0,108,92); run(22); look(98,96,+(t||21));`,
  mfall: `const s=bunker(2,4,4); bunker(0,3,5); s.hp=s.maxHp*.2; const a=army(0,40,[0,2,1,0,3],100,130,-1.2); go(0,a,112,116); army(2,12,[0,2],112,104,1.57); run(100); w.destroyStruct(s,0); run(14); look(108,115,+(t||21));`,
  opening: `run(150); look(37.5,180,14);`,
  siege: `const a=army(0,5,[4],88,104,0), b=army(1,24,[0,2,1],112,104,3.14); go(0,a,112,104); go(1,b,88,104); w.nukes.push({ owner: 0, x: 110, y: 90, launchTick: w.tick, detonateTick: w.tick + 80 }); run(+(t||75)); look(100,100,22);`,
  // FRAMES=60: light from a blast, a fire and a row of small shots, one at a time and level with the marks they should sit on
  light: `army(0,6,[0,2,1],87.5,166,0); const b=bunker(0,3,6); alone(); army(0,6,[0,2,1],80,170,0); run(2); g.view.flash.burst(87.5,178,14,[1,.45,.14],5,.5); g.view.flash.burst(100,150,4,[1,.45,.14],3,.5); look(87.5,163,24);`,
  // one lane per weapon, top to bottom: Trooper, Raider, Brute, Sniper, turret. t picks the moment
  weapons: `g.noFog=true; alone(); w.structures.forEach(s=>{ s.x=-60; }); [0,1,2,3].forEach((k,r)=>{ const y=88+r*6; for(let c=0;c<3;c++){ const a=w.spawnUnit(0,k,64-c*1.8,y+(c%2?.9:-.9)); a.facing=0; const b=w.spawnUnit(1,k,73.5+c*1.8,y+(c%2?.9:-.9)); b.facing=3.14; a.hp=b.hp=99999; } }); build(0,4,63,113); w.spawnUnit(1,5,74,113).hp=99999;
    run(+(t||24)); look(69,97,40);`,
  // FRAMES=60: two groups of Snipers far apart shoot across the board
  snipers: `alone(); const a=army(0,9,[3],88,100,0), b=army(1,14,[0,2,1,0],101,100,3.14); a.forEach(i=>{w.units[i].hold=true; w.units[i].hp=9e4;}); b.forEach(i=>{w.units[i].hold=true; w.units[i].hp=9e4;}); run(+(t||40)); look(95,99,30);`,
  // Raiders and Brutes at an enemy bunker, and a deployed Howitzer behind them
  siegebunker: `const b1=bunker(1,3,3); alone(); const a=army(0,16,[1,2,0,3],87.5,99,-1.57); a.forEach(i=>w.units[i].hp=9e4); go(0,a,87.5,92); const h=w.spawnUnit(0,4,87.5,119); h.siege=h.siegeGoal=h.pSiege=1; h.facing=h.turret=-1.57; run(+(t||80)); look(87.5,100,20);`,
  // t: frames after the blast (30 a second)
  nuke: `bunker(1,4,3); alone(); const a=army(1,70,[0,2,1,0,3,1],100,100,3.14); run(6); const h=army(0,16,[0,2,1],73,104,0); run(1); nuke(0,102,99); run(+(t||12)); look(100,98,17);`,
  // what a player can see after a nuke: damaged Howitzers survive in the middle and fresh soldiers walk in (t: frames after the blast)
  nukeview: `bunker(1,4,3); alone(); const a=army(1,70,[0,2,1,0,3,1],100,100,3.14), h=army(1,4,[4],100,104,3.14); run(6); nuke(0,102,99); const f=army(1,16,[0,2,1],121,99,3.14); w.issue({t:'move',player:1,units:f,x:98,y:99,attack:false}); w.units.forEach(u=>u.cooldown=99); run(+(t||30)); look(100,98,17);`,
  // two armies that have fought for a while: marks and casings
  aftermath: `alone(); for(let k=0;k<5;k++){ const a=army(0,40,[2,0,1,0,3],80,100,0), b=army(1,40,[0,2,1,0,3],118,100,3.14); go(0,a,99,100); go(1,b,97,100); run(140); } w.units.forEach((u,i)=>{ if(u.alive && i%8) u.alive=false; }); run(10); g.view.infantry.corpses.length=0; look(99,100,+(t||24));`,
  // a small army has walked out and come part of the way back; FRAMES=120 shows the fog open and close
  // FRAMES=20: a scout dies and the enemies it was watching go dark
  lostsight: `g.noFog=false; g.revealAll=false; bunker(1,5,4); const foe=army(1,9,[0,1,2],98,137,3.14), scout=w.spawnUnit(0,0,84,137); foe.forEach(i=>{w.units[i].hold=true; w.units[i].damage=0;}); scout.hp=1e6; scout.hold=true; run(30); look(94,137,22);
    cue[4]=()=>{ scout.alive=false; };`,
  fog: `g.noFog=false; g.revealAll=false; bunker(0,3,5); bunker(1,5,4); const ids=army(0,8,[0,1,2],90,130,0); w.issue({t:'move',player:0,units:ids,x:150,y:120,attack:false}); run(250); w.issue({t:'move',player:0,units:ids,x:118,y:112,attack:false}); run(+(t||150)); look(104,120,11);`,
  // FRAMES=90: select an army, move it, attack a bunker, then finish an upgrade
  orders: `const e=bunker(1,4,6), m=bunker(0,2,6); const a=army(0,9,[0,1,2],82,172,0); run(8); look(90,162,+(t||17)); const act={
    8:()=>{ a.forEach(i=>g.selection.add(i)); }, 20:()=>g.commandSmart(92,176,false), 42:()=>g.commandSmart(e.x,e.y,false),
    64:()=>{ g.selection.clear(); g.selStructs.add(m.id); g.onEvent({t:'upgrade',owner:0,id:'weapons',level:1}); } }; Object.assign(cue,act);`,
  // the selection green: rings, queued orders with Shift down, an order's mark and a rally line (with HUD=1 on the minimap too)
  marks: `const m=bunker(0,2,6); alone(); const a=army(0,14,[0,1,2,3],74,168,0); run(4); a.forEach(i=>g.selection.add(i)); g.commandSmart(98,168,false); g.commandSmart(104,158,false,true); g.commandSmart(92,152,false,true); g.selStructs.add(m.id); m.rally=[{x:80,y:180}]; g.input.shift=true; run(2); look(86,166,+(t||21));`,
  // a building that waits for its place
  place: `w.players[0].minerals=2000; bunker(0,2,6); g.selectBuilders(); run(4); g.input.setMode({kind:'build',struct:1}); g.input.overBoard=true; g.input.mouseWorld=()=>[90,166]; look(86,166,+(t||21));`,
  // with HUD=1: the four faces of the bottom console
  army: `army(0,30,[0,1,2],55,170,0); run(5); g.selectArmy(); look(50,170,14); run(12);`,
  builder: `w.players[0].minerals=1200; g.selectBuilders(); run(12);`,
  // the selection panel with one unit (t is its type), and with several of one type
  portrait: `const u=w.spawnUnit(0,+(t||0),40,165); run(3); g.selection.clear(); g.selection.add(u.id); g.hud.onSelectionChange(); run(8);`,
  sametype: `army(0,12,[+(t||0)],50,170,0); run(5); g.selectArmy(); run(8);`,
  bunkercard: `w.players[0].minerals=1600; bunker(0,1,6); g.selectAt(37.5,162.5,false,false); run(12);`,
  upgrades: `w.players[0].minerals=90; w.players[0].upgrades={weapons:3,armor:2}; w.players[0].autoBuy.add('weapons'); g.hud.toggleUpgrades(); run(12);`,
  // the full screens; HUD=1. end shows a won match, lost an early exit
  start: `g.playing=false; g.hud.showStart();`,
  pause: `g.togglePause();`,
  help: `g.hud.showHelp();`,
  end: `real(120); run(12); g.hud.showEnd(0);`,
  lost: `real(120); run(12); g.hud.showEnd(w.mode==='teams'?2:1);`,
  match: `real(+(t||240)); run(12); look(100,100,5.5); run(1);`,
  // how armies move (docs/design/movement.md), FRAMES=300 each:
  // two armies of 50 walk into each other
  meet: `alone(); const a=army(0,50,[0,0,1,2,3],60,150,0), b=army(1,50,[0,0,1,2,3],116,150,3.14); run(30); look(88,150,17); cue[10]=()=>{ go(0,a,112,150); go(1,b,64,150); };`,
  // 70 soldiers attack a bunker
  attack: `alone(); const s=build(1,0,100,150); alone(); const a=army(0,70,[0,0,1,2,3],58,150,0); run(30); look(90,150,17); cue[10]=()=>go(0,a,100,150);`,
  // 100 soldiers are sent to a spot
  send: `alone(); const a=army(0,100,[0,1,0,2,0,3],64,150,0); run(30); look(84,150,17); a.forEach(i=>g.selection.add(i)); cue[15]=()=>g.commandSmart(110,150,false);`,
  // the same army, with a bunker in the way
  around: `alone(); bunker(0,3,5); alone(); const a=army(0,100,[0,1,0,2,0,3],62,137.5,0); run(30); look(84,137.5,17); a.forEach(i=>g.selection.add(i)); cue[15]=()=>g.commandSmart(110,137.5,false);`,
  // two squads swap sides through a gap
  swap: `alone(); build(0,0,87.75,133.75); build(0,0,87.75,143.25); alone(); const a=army(0,20,[0],72,138.5,0), b=army(0,20,[1],104,138.5,3.14); run(30); look(88,138.5,20); a.forEach(i=>g.selection.add(i));
    cue[15]=()=>{ w.issue({t:'move',player:0,units:a,x:104,y:138.5,attack:false}); w.issue({t:'move',player:0,units:b,x:72,y:138.5,attack:false}); };`,
  // a building goes up where soldiers stand
  site: `alone(); army(0,44,[0,1,2,3],62.5,137.5,0).forEach((id,k)=>{ const r=1.05*Math.sqrt(k+0.5), u=w.units[id]; u.x=u.px=62.5+r*Math.cos(k*2.4); u.y=u.py=137.5+r*Math.sin(k*2.4); u.anchorX=u.x; u.anchorY=u.y; }); run(60); look(62.5,138.5,27); cue[10]=()=>{ const s=w.addStructure(0,0,62.5,137.5,false); s.progress=0.02; };`,
  // through friends who stand around
  friends: `alone(); army(0,60,[0,1],88,150,0); const a=army(0,60,[2,0,3],64,150,0); run(30); look(86,150,17); a.forEach(i=>g.selection.add(i)); cue[15]=()=>g.commandSmart(111,150,false);`,
};

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  for (const scene of pick.length ? pick : Object.keys(SCENES)) {
    const [name, t] = scene.split(':');
    const p = await b.newPage({ viewport: { width: +W, height: +H }, deviceScaleFactor: +DPR });
    p.on('console', (m) => { if (/error|warn/.test(m.type()) && !/GL Driver Message/.test(m.text())) console.log(scene, m.type(), m.text().slice(0, 700)); });
    p.on('pageerror', (e) => console.log(scene, 'pageerror', e.message));
    // after an edit the dev server gives the game a new copy of a module, so remember which copy it loaded
    let dress = '';
    p.on('request', (r) => { if (r.url().includes('/forge/skins/dress.ts')) dress = r.url(); });
    await p.addInitScript(() => { let s = 7; Math.random = () => ((s = (s * 16807) % 2147483647) / 2147483647); });
    await p.goto(`${gameUrl(url)}?renderer=${RENDERER}&autostart=normal&mode=${MODE}&seed=5${HUD ? '' : '&nofog'}${QUALITY ? `&quality=${QUALITY}` : ''}`);
    await p.waitForFunction((three) => window.game?.view && (!three || (window.game.view.infantry && window.game.view.siege.ready)) && !window.game.waiting, RENDERER === 'three', { timeout: 90000 });
    await p.waitForFunction(() => document.getElementById('boot').classList.contains('gone'), null, { timeout: 90000 }); // the loading screen clears only while the match runs
    await p.mouse.move(+W / 2, +H / 2); // keep the pointer off the screen edge, which scrolls the camera
    if (WEAR) {
      await p.evaluate(async ([names, dress]) => {
        const { loadPatterns } = await import(dress);
        await loadPatterns();
        const units = ['trooper', 'raider', 'brute', 'sniper', 'howitzer', 'builder'];
        const { SPECIALS, skinNumber } = await import('/src/render/three/forge/skins/specials.ts');
        const knights = Object.fromEntries(Object.entries(SPECIALS).map(([name, unit]) => [unit, name]));
        const { view } = window.game;
        names.split(',').forEach((f, player) => view.wear(player, f === 'knights' ? knights : Object.fromEntries(units.map((u) => [u, f]))));
        // their armor is only downloaded when somebody wears it
        const here = () => Object.entries(knights).every(([unit, name]) => (unit === 'howitzer' ? view.siege.tanks : view.infantry).hasSkin(skinNumber(unit, name)));
        if (names.includes('knights')) while (!here()) await new Promise((r) => setTimeout(r, 50));
      }, [WEAR, dress]);
    }
    await p.evaluate(({ setup, hud, t }) => {
      const g = window.game;
      const w = g.world;
      g.stop();
      if (!hud) document.getElementById('hud').style.display = 'none';
      document.getElementById('boot').style.display = 'none';
      const gl = g.view.gl;
      const draw = gl && gl.render.bind(gl);
      let clock = 1e6;
      g.last = clock;
      // only the last step is drawn; the others just advance the match and the animation
      const run = (n) => {
        g.ais = [];
        for (let i = 0; i < n; i++) {
          if (gl) gl.render = () => {};
          g.frame((clock += 1000 / 30));
        }
      };
      const real = (seconds) => { for (let i = 0; i < seconds * 20; i++) { for (const a of g.ais) a.update(w); w.step(); w.events.length = 0; } };
      const build = (o, type, x, y) => w.addStructure(o, type, x, y, true);
      const bunker = (o, c, r) => build(o, 0, (c + 0.5) * 25, (r + 0.5) * 25);
      const army = (o, n, kinds, x, y, f) => {
        const ids = [];
        const wide = Math.ceil(Math.sqrt(n * 1.6));
        for (let i = 0; i < n; i++) {
          const a = -Math.floor(i / wide) * 2.1, s = ((i % wide) - (wide - 1) / 2) * 1.9;
          const u = w.spawnUnit(o, kinds[i % kinds.length], x + a * Math.cos(f) - s * Math.sin(f), y + a * Math.sin(f) + s * Math.cos(f));
          if (u) { u.facing = f; ids.push(u.id); }
        }
        return ids;
      };
      const go = (player, units, x, y) => w.issue({ t: 'move', player, units, x, y, attack: true });
      // soldiers walk into a bunker from below it; enemies stand in a ring round it
      const man = (o, s, kinds) => w.issue({ t: 'garrison', player: o, bunker: s.id, units: kinds.map((k, i) => w.spawnUnit(o, k, s.x + (i - 1.5) * 2, s.y + 9).id) });
      const foes = (s, n) => { for (let i = 0; i < n; i++) { const a = -0.3 + (i / (n - 1)) * (Math.PI + 0.6); const u = w.spawnUnit(1, [0, 2, 1][i % 3], s.x + Math.cos(a) * 11, s.y - Math.sin(a) * 9); u.hp = 9999; } };
      const alone = () => { for (const u of w.units) if (u.alive && u.inside < 0) { u.alive = false; g.view.infantry?.seen.fill(-1, u.id, u.id + 1); } for (const s of w.structures) s.makesUnits = false; };
      // lands inside a simulation step, as in a match, so the bodies it leaves are thrown
      const nuke = (o, x, y) => { w.nukes.push({ owner: o, x, y, launchTick: w.tick, detonateTick: w.tick + 1 }); while (w.nukes.length) run(1); };
      const cue = {}; // for a sequence: what happens at which frame
      const look = (x, y, zoom) => { g.cam.minZoom = 1; g.cam.maxZoom = 200; g.cam.x = x; g.cam.y = y; g.cam.zoom = zoom; };
      for (const q of w.players) q.supplyCap = hud ? q.supplyCap : 400;
      new Function('g', 'w', 'run', 'real', 'build', 'bunker', 'army', 'go', 'look', 't', 'man', 'foes', 'alone', 'cue', 'nuke', setup)(g, w, run, real, build, bunker, army, go, look, t, man, foes, alone, cue, nuke);
      if (gl) gl.render = draw;
      g.frame((clock += 1000 / 30));
      window.nextFrame = (i, drawn) => { cue[i]?.(); if (gl) gl.render = drawn ? draw : () => {}; g.frame((clock += 1000 / 30)); };
      if (gl) window.calls = gl.info.render.calls;
    }, { setup: SCENES[name], hud: HUD, t });
    if (FRAMES) {
      for (let i = 0; i < +FRAMES; i++) {
        const drawn = i % EVERY === 0;
        if (i) await p.evaluate(([i, drawn]) => window.nextFrame(i, drawn), [i, drawn]);
        if (!drawn) continue;
        await p.screenshot({ path: `${out}/${name}-${String(i).padStart(4, '0')}.jpg`, type: 'jpeg', quality: 93 });
      }
    } else {
      if (HUD) await p.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect.getTiming().iterations === Infinity), null, { timeout: 20000 }); // let panels finish fading in
      await p.screenshot({ path: `${out}/${name}.png` });
    }
    console.log(scene, 'draw calls', await p.evaluate(() => window.calls));
    await p.close();
  }
  await b.close();
})();
