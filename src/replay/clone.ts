/**
 * A copy of a running match that shares nothing with it. Works for plain data and for objects of simple classes, which is
 * all that `src/sim` is made of: no closures, no private `#fields`, no DOM. What two things share, their copies share too.
 * `kindOf` has the classes of objects that lost theirs on the way through a message, see ship.ts.
 */
export function clone<T>(root: T, kindOf?: ReadonlyMap<object, object>): T {
  const done = new Map<object, object>();
  const copy = (v: unknown): unknown => {
    if (typeof v === 'function') throw new Error('a match with functions in it cannot be copied');
    if (typeof v !== 'object' || v === null) return v;
    const before = done.get(v);
    if (before) return before;
    if (ArrayBuffer.isView(v)) {
      const list = (v as Uint8Array).slice();
      done.set(v, list);
      return list;
    }
    if (Array.isArray(v)) {
      const list: unknown[] = new Array(v.length);
      done.set(v, list);
      for (let i = 0; i < v.length; i++) list[i] = copy(v[i]);
      return list;
    }
    if (v instanceof Map) {
      const map = new Map<unknown, unknown>();
      done.set(v, map);
      for (const [k, x] of v) map.set(copy(k), copy(x));
      return map;
    }
    if (v instanceof Set) {
      const set = new Set<unknown>();
      done.set(v, set);
      for (const x of v) set.add(copy(x));
      return set;
    }
    const from = v as Record<string, unknown>;
    const to = Object.create(kindOf?.get(v) ?? (Object.getPrototypeOf(v) as object | null)) as Record<string, unknown>;
    done.set(v, to);
    for (const key of Object.keys(from)) to[key] = copy(from[key]);
    return to;
  };
  return copy(root) as T;
}

/** Tells about every object in a match that belongs to a class of its own, with the class's prototype. */
export function visit(root: object, tell: (o: object, kind: object) => void): void {
  const seen = new Set<object>([root]);
  for (const o of seen) {
    // a set also goes through what is added on the way
    const look = (v: unknown): void => {
      if (typeof v === 'object' && v !== null) seen.add(v);
    };
    if (ArrayBuffer.isView(o)) continue;
    if (Array.isArray(o) || o instanceof Set) {
      for (const v of o) look(v);
      continue;
    }
    if (o instanceof Map) {
      for (const [k, v] of o) {
        look(k);
        look(v);
      }
      continue;
    }
    const kind = Object.getPrototypeOf(o) as object | null;
    if (kind && kind !== Object.prototype) tell(o, kind);
    for (const v of Object.values(o)) look(v);
  }
}
