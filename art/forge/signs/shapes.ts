/** Writes the outlines of all signs that signs.py makes out of steel, in the order of their sheet and then the large one: npx tsx art/forge/signs/shapes.ts <file> */
import { writeFileSync } from 'node:fs';
import { icon, STEEL } from '../../../src/ui/icons';

writeFileSync(process.argv[2], JSON.stringify([...STEEL, 'mouse' as const].map((name) => [name, icon(name)])));
