import { isListedName, randomName } from '../match/names';
import { cleanName } from '../net/protocol';
import { object } from './clean';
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

/** What is valid in stored data. */
function read(data: unknown): Partial<Profile> {
  const { since, name, nickname } = object(data);
  return {
    since: typeof since === 'number' && since > 0 ? Math.min(since, Date.now()) : undefined,
    name: cleanName(name),
    nickname: typeof nickname === 'string' && isListedName(nickname) ? nickname : undefined,
  };
}

const saved = new Saved<Profile>(KEY, (data) => {
  const { since = Date.now(), name = '', nickname = randomName(Math.random) } = read(data);
  return { since, name, nickname };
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

/** Everything about the player, to save it somewhere else. `takeProfile` takes it. */
export const profileData = (): unknown => saved.value;

/** The name in such data, or '' when there is none. */
export const nameIn = (data: unknown): string => read(data).name || read(data).nickname || '';

/** The player is who such data says, from now on. */
export function takeProfile(data: unknown): void {
  const { since = Infinity, name, nickname } = read(data);
  saved.update((now) => ({ since: Math.min(now.since, since), name: name || now.name, nickname: nickname ?? now.nickname }));
}

/** Calls `f` after every change, also from another tab. Returns a function that stops it. */
export const onProfileChange = (f: () => void): (() => void) => saved.watch(f);
