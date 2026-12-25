import { BRAND } from '../brand';
import { collectionData, lookInto, takeCollection } from '../collection';
import { isDifficulty, isMode } from '../net/protocol';
import { fillKeys } from '../settings/keys';
import { fillSettings, settingsData } from '../settings/store';
import { object } from './clean';
import { addMatches, historyData, matchesIn } from './matches';
import { nameIn, playerName, profileData, takeProfile } from './profile';
import { milestoneData, takeMilestones } from './reached';
import { keep, parse, recall } from './saved';

/**
 * A copy of the whole profile in one file, for another computer, or for a browser that forgot the player. Loading one
 * joins it with what is there and never takes anything away, so it does not matter how old it is.
 *
 * The signed skill card of quick match is not in it: loading an old one would undo a lost rating.
 */
interface ProfileCopy {
  kind: 'zc-profile-copy';
  /** Of this file's shape. A reader refuses files with a higher one. */
  version: number;
  at: number;
  profile: unknown;
  collection: unknown;
  history: unknown;
  milestones: unknown;
  settings: unknown;
  /** Small things from the browser's storage that only matter where they are missing. */
  small: Record<string, string>;
}

const KIND = 'zc-profile-copy';
const VERSION = 1;

/** Keys of `small`, and what may be in them. */
const SMALL: Record<string, (text: string) => boolean> = {
  'zc-mode': isMode, 'zc-difficulty': isDifficulty, 'zc-tutorial-done': (t) => t === '1', 'zc-tips-learned': (t) => Array.isArray(parse(t)),
};
/** These belong to a screen and a computer, not to a person. */
const OF_THE_COMPUTER = ['interfaceSize', 'graphicsQuality'];

/** The text of the file, and a name for it. */
export function makeCopy(now = new Date()): { file: string; text: string } {
  const small = Object.fromEntries(Object.keys(SMALL).flatMap((k) => (recall(k) === null ? [] : [[k, recall(k)!]])));
  const copy: ProfileCopy = {
    kind: KIND, version: VERSION, at: now.getTime(), profile: profileData(), collection: collectionData(), history: historyData(), milestones: milestoneData(), settings: settingsData(), small,
  };
  const name = playerName().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  return { file: `${BRAND.name.toLowerCase()}-${name}-${day}.json`, text: JSON.stringify(copy) };
}

/** What a file holds, to show before it is loaded. */
export interface CopyLook {
  name: string;
  picture: string;
  level: number;
  at: number;
  matches: number;
  /** How many of them are not in this browser. */
  fresh: number;
  /** Joins it with what is here. */
  load(): void;
}

/** `newer`: from a newer version of the game than this page. `wrong`: some other file. */
export function readCopy(text: string): CopyLook | 'newer' | 'wrong' {
  const c = object(parse(text)) as Partial<ProfileCopy>;
  if (c.kind !== KIND || typeof c.version !== 'number') return 'wrong';
  if (c.version > VERSION) return 'newer';
  const { all, fresh } = matchesIn(c.history);
  return {
    ...lookInto(c.collection), name: nameIn(c.profile) || 'Somebody', at: typeof c.at === 'number' ? c.at : 0, matches: all.length, fresh: fresh.length,
    load() {
      const settings = object(c.settings);
      const small = object(c.small);
      takeProfile(c.profile);
      takeCollection(c.collection, addMatches(c.history));
      fillSettings(settings, OF_THE_COMPUTER);
      fillKeys(settings.hotkeys);
      for (const [k, valid] of Object.entries(SMALL)) {
        const v = small[k];
        if (recall(k) === null && typeof v === 'string' && valid(v)) keep(k, v);
      }
      takeMilestones(c.milestones);
    },
  };
}
