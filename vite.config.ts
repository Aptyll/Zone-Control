import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { BRAND } from './src/brand.ts';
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

/** Fingerprint of the art, plus the packer because it changes what is served. */
function artVersion(): string {
  const h = createHash('sha256');
  for (const f of [...files('public/forge'), 'tools/pack-models.ts']) h.update(readFileSync(f));
  return h.digest('hex').slice(0, 10);
}

function brand(): Plugin {
  return {
    name: 'brand',
    transformIndexHtml: (html) =>
      html.replaceAll('%NAME%', BRAND.name).replaceAll('%TITLE_1%', BRAND.title[0]).replaceAll('%TITLE_2%', BRAND.title[1]).replaceAll('%TAGLINE%', BRAND.tagline),
  };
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
  build: { target: 'es2022' },
  define: command === 'build' ? { __BUILD__: JSON.stringify(commit()), __ART__: JSON.stringify(artVersion()) } : {},
  plugins: [brand(), packModels()],
}));
