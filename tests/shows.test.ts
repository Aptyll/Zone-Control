import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

test('no rule asks what is somewhere inside the HUD: that slows down every frame (src/ui/shows.ts)', () => {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.css'));
  expect(files.length).toBeGreaterThan(5);
  const slow = files.flatMap((f) => (readFileSync(`src/${f}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').match(/#hud[^\s{,>+~]*:has\(/g) ?? []).map((m) => `${f}: ${m}`));
  expect(slow).toEqual([]);
});
