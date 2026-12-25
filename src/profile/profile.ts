import { isListedName, randomName } from '../match/names';
import { cleanName } from '../net/protocol';
import { Saved, recall } from './saved';

/** Who the player is. The picture and the level are in the collection, the matches in matches.ts. */
interface Profile {
  /** First visit, in milliseconds since 1970. */
  since: number;
  /** What the player calls themselves, or '' until they choose something. Friends see it. */
  name: string;
  /**
   * Two words from our list. Strangers in quick match see only this, so nobody can greet them with an insult. It is also
   * the name of a new player, who should not have to fill in a form before the first match.
   */
  nickname: string;
}

const KEY = 'zc-profile';

const saved = new Saved<Profile>(KEY, (data) => {
  const p = (typeof data === 'object' && data !== null ? data : {}) as Partial<Profile>;
  return {
    since: typeof p.since === 'number' ? p.since : Date.now(),
    name: cleanName(p.name),
    nickname: typeof p.nickname === 'string' && isListedName(p.nickname) ? p.nickname : randomName(Math.random),
  };
});
if (recall(KEY) === null) saved.update((p) => p); // a first visit: the new name stays

export const playerName = (): string => saved.value.name || saved.value.nickname;
/** The name the player typed, or '' when they never did. */
export const typedName = (): string => saved.value.name;
export const nickname = (): string => saved.value.nickname;
export const playingSince = (): Date => new Date(saved.value.since);

/** An empty name goes back to the nickname. */
export function rename(text: string): void {
  saved.update((p) => ({ ...p, name: cleanName(text) }));
}

export function newNickname(): string {
  saved.update((p) => {
    let next = p.nickname;
    while (next === p.nickname) next = randomName(Math.random);
    return { ...p, nickname: next };
  });
  return nickname();
}

/** Calls `f` after every change, also from another tab. Returns a function that stops it. */
export const onProfileChange = (f: () => void): (() => void) => saved.watch(f);
