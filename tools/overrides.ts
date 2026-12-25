/**
 * `--set BLOCK.key=value` (repeatable) changes a config value for one run only, for example
 *   --set COMBAT.helpRadius=0 --set AI.normal.attackFill=0.7
 * so tuning candidates can be compared without editing src/config.ts.
 */
export function override(config: object, flag = '--set'): string[] {
  const done: string[] = [];
  for (let i = 0; i < process.argv.length; i++) {
    if (process.argv[i] !== flag) continue;
    const [path, raw] = process.argv[i + 1].split('=');
    const keys = path.split('.');
    let obj = config as Record<string, unknown>;
    for (const k of keys.slice(0, -1)) obj = (obj?.[k] ?? {}) as Record<string, unknown>;
    const last = keys[keys.length - 1];
    if (keys.length < 2 || !(last in obj)) throw new Error(`${flag}: unknown config path ${path}`);
    obj[last] = raw === 'true' ? true : raw === 'false' ? false : Number(raw);
    done.push(`${path} = ${obj[last]}`);
  }
  return done;
}
