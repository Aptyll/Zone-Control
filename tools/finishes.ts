/*
 * Writes the finishes of all skins and the names of their patterns to a JSON file, for the Blender script that renders
 * their portraits (art/forge/units/wear.py):
 *   npx tsx tools/finishes.ts <file.json>
 */
import { writeFileSync } from 'node:fs';
import { FINISHES, LANES, LEAN, PATTERNS } from '../src/render/three/forge/skins/finishes';

const file = process.argv[2];
if (!file) throw new Error('usage: npx tsx tools/finishes.ts <file.json>');
writeFileSync(file, JSON.stringify({ patterns: PATTERNS, finishes: FINISHES, lean: LEAN, lanes: LANES }, null, 1));
console.log(Object.keys(FINISHES).length, 'finishes');
