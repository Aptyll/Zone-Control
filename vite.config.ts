import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { defineConfig, runnerImport, type Plugin } from 'vite';
import { packModel } from './tools/pack-models.ts';

const files = (dir: string): string[] =>
  readdirSync(dir).sort().flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));

/** The commit this build was made from. Error reports carry it. */
function commit(): string {
  const ci = process.env.GITHUB_SHA;
  if (ci) return ci.slice(0, 7);
  try {
    return execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'unknown';
  }
}

/**
 * Fingerprint of all code that decides how an online match plays out: whatever the simulation and the messages import.
 * Two builds with the same one can play together, so an update that only changes looks interrupts nobody.
 */
function matchVersion(): string {
  const seen = new Set<string>();
  const visit = (file: string): void => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const [, from] of readFileSync(file, 'utf8').matchAll(/\bfrom '(\.[^']+)'/g)) visit(`${normalize(join(dirname(file), from))}.ts`);
  };
  visit('src/net/sim.ts');
  visit('src/net/protocol.ts');
  const h = createHash('sha256');
  for (const f of [...seen].sort()) h.update(readFileSync(f));
  return h.digest('hex').slice(0, 10);
}

/** When this version was made, in seconds since 1970: of two builds, the one with the higher number is newer. */
function madeAt(): number {
  try {
    return Number(execSync('git log -1 --format=%ct', { stdio: ['ignore', 'pipe', 'ignore'] }).toString());
  } catch {
    return Math.floor(Date.now() / 1000);
  }
}

/** Fingerprint of the art, plus the packer because it changes what is served. */
function artVersion(): string {
  const h = createHash('sha256');
  for (const f of [...files('public/forge'), 'tools/pack-models.ts']) h.update(readFileSync(f));
  return h.digest('hex').slice(0, 10);
}

/**
 * Puts the game's name, prices and so on into the pages. It reads them when a page is made and not with this file,
 * or every change to src/config.ts would restart the dev server.
 */
function words(): Plugin {
  const facts = () => runnerImport<typeof import('./src/landing/facts')>('./src/landing/facts.ts');
  return { name: 'words', transformIndexHtml: { order: 'pre', handler: async (html) => (await facts()).module.fill(html) } };
}

/** Shrinks the unit models in the finished build. */
function packModels(): Plugin {
  let out = 'dist';
  return {
    name: 'pack-models',
    apply: 'build',
    configResolved(c) {
      out = c.build.outDir;
    },
    async closeBundle() {
      let before = 0;
      let after = 0;
      for (const f of files(join(out, 'forge')).filter((p) => p.endsWith('.glb'))) {
        const from = readFileSync(f);
        const to = await packModel(from);
        writeFileSync(f, to);
        before += from.byteLength;
        after += to.byteLength;
      }
      console.log(`models packed: ${(before / 1e6).toFixed(1)} MB to ${(after / 1e6).toFixed(1)} MB`);
    },
  };
}

export default defineConfig(({ command }) => ({
  base: './',
  // the landing page and the game are two pages, / and /play, and GitHub Pages shows 404.html for any other address
  build: {
    target: 'es2022',
    rolldownOptions: { input: { index: 'index.html', play: 'play.html', 404: '404.html' } },
    // small pictures of the landing page stay files, or everybody would load them with the first screen
    assetsInlineLimit: (file) => (file.includes('/landing/media/') ? false : undefined),
  },
  define: command === 'build' ? {
    __BUILD__: JSON.stringify(commit()), __ART__: JSON.stringify(artVersion()), __MATCH_VERSION__: JSON.stringify(matchVersion()), __MADE_AT__: String(madeAt()),
  } : {},
  plugins: [words(), packModels()],
}));
