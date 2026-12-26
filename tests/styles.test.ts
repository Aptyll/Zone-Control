import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * Every style file applies to the whole game, so two files that use the same class name change each other's elements.
 * That broke the Esc menu and the end screen on 2026-12-25, and no other test noticed.
 */

/** Classes that are made for other files to build on. The same goes for everything in style.css. */
const SHARED = new Set(['plate', 'menu-layer', 'board-picture', 'notice-face', 'word', 'word-why']);
const BASE = 'src/style.css';

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(join(dir, f.name)) : f.name.endsWith('.css') ? [join(dir, f.name).replaceAll('\\', '/')] : []));

/** The selectors of a style file, one by one. */
function selectors(css: string): string[] {
  const heads = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{};]+)\{/g)].map((m) => m[1].trim());
  return heads.filter((h) => !/^(@|from\b|to\b|\d)/.test(h)).flatMap((h) => h.split(/,(?![^(]*\))/)).map((s) => s.trim());
}

const classes = (selector: string): string[] => [...selector.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]);

/** The class a rule takes for itself: `.row` and `.row b` style every row in the game, `.mine .row` only some. */
function taken(selector: string): string[] {
  const first = selector.replace(/::?[\w-]+(\([^)]*\))?|\[[^\]]*\]/g, '').trim().split(/[\s>+~]+/)[0];
  return /^\.[\w-]+$/.test(first) ? [first.slice(1)] : [];
}

/** Every class name that two files fight over, as "class: file, file". */
function fights(styles: Record<string, string>): string[] {
  const all = Object.entries(styles).map(([file, css]) => {
    const list = selectors(css);
    return { file, takes: new Set(list.flatMap(taken)), uses: new Set(list.flatMap(classes)) };
  });
  return all.flatMap(({ file, takes }) => [...takes].filter((c) => !SHARED.has(c)).flatMap((c) => {
    const others = all.filter((o) => o.file !== file && (file === BASE ? o.takes : o.uses).has(c)).map((o) => o.file);
    return others.length ? [`${c}: ${[file, ...others].sort().join(', ')}`] : [];
  })).filter((line, i, lines) => lines.indexOf(line) === i);
}

/** The text sizes of a style file that the match screen does not have. The smallest one is --small in style.css. */
const SIZES = new Set([24, 20, 16]);
const oddSizes = (css: string): string[] =>
  [...css.matchAll(/font(?:-size)?:\s*([^;}]+)/g)].flatMap(([rule, value]) => [...value.matchAll(/(?<![/\d.])(\d+(?:\.\d+)?)px/g)].filter((m) => !SIZES.has(+m[1]) && +m[1] > 0).map(() => rule));

describe('style files', () => {
  it('of the match screen use four text sizes', () => {
    expect(oddSizes('.a { font: 700 16px/18px var(--font); } .b { font-size: 13px; }')).toEqual(['font-size: 13px']);
    for (const f of ['bought', 'buttons', 'chat', 'news', 'scoreboard', 'selection', 'tabs'].map((n) => `src/ui/${n}.css`).concat('src/team/team.css', 'src/replay/replay.css')) expect(oddSizes(readFileSync(f, 'utf8')), f).toEqual([]);
  });

  it('of the game leave the mouse pointer to ui/pointer.ts', () => {
    const own = files('src').filter((f) => !f.startsWith('src/landing/')).flatMap((f) => readFileSync(f, 'utf8').match(/cursor: [^;]+/g) ?? []);
    expect(own.filter((rule) => !/^cursor: (inherit|var\(--(pointer|pull), \w+\))$/.test(rule))).toEqual([]);
  });

  // without screen shake every movement is over at once (`#hud.calm`). One that repeats without end needs a look that stands still, or it flickers on every frame
  it('of the game have a still version of what moves without end', () => {
    for (const f of files('src').filter((n) => !n.startsWith('src/landing/'))) {
      const css = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      const endless = [...css.matchAll(/([^{}]+)\{[^{}]*\binfinite\b/g)].flatMap((m) => m[1].split(',')).map((s) => s.trim().replace(/^#hud /, ''));
      expect(endless.filter((s) => !css.includes(`#hud.calm ${s} {`)), f).toEqual([]);
    }
  });

  it('finds a class name that two files use', () => {
    expect(fights({ 'a.css': '.row { color: red; }', 'b.css': '.row b { color: blue; }' })).toEqual(['row: a.css, b.css']);
    expect(fights({ 'a.css': '.row:hover { color: red; }', 'b.css': '@container hud (width > 9px) { table.row { color: blue; } }' })).toEqual(['row: a.css, b.css']);
    expect(fights({ 'a.css': '.a .row { color: red; }', 'b.css': '.b .row, .b > .row b { color: blue; }' })).toEqual([]);
    expect(fights({ [BASE]: '.button { color: red; }', 'b.css': '.b .button { color: blue; } @keyframes in { from { top: 0; } 50% { top: 1px; } }' })).toEqual([]);
  });

  // the landing page is a page of its own and shares only the player's picture with the game
  it.each<[string, (file: string) => boolean]>([
    ['the game', (f) => !f.startsWith('src/landing/')],
    ['the landing page', (f) => f.startsWith('src/landing/') || f === 'src/collection/collection.css'],
  ])('of %s do not change the elements of another file. Give your class a name of its own, or name the place first: `.my-page .row`', (_, onPage) => {
    const page = files('src').filter(onPage);
    expect(page.length).toBeGreaterThan(1);
    expect(fights(Object.fromEntries(page.map((f) => [f, readFileSync(f, 'utf8')])))).toEqual([]);
  });
});
