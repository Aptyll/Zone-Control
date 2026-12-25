import { allMatches, onMatchSaved } from '../profile/matches';
import { onTutorialDone, tutorialDone } from '../tutorial/done';
import { isNew, payMatch, payTutorial, type Reward } from './store';

/**
 * Skins, backgrounds and profile pictures: what there is (`catalog.ts`), what the player has and wears (`store.ts`), and how it is
 * earned (`points.ts`, `crate.ts`). Guide: docs/design/collection.md.
 */
export { pictureIn } from './catalog';
export { chosen, choose, collectionData, cratesWaiting, lookInto, myBackground, myLook, myPicture, mySkins, onCollectionChange, owns, playerLevel, takeCollection } from './store';
export { computerFace, playerFace } from './faces';
export { pictureEl } from './pictures';
export type { Level } from './points';

let last: Reward | null = null;

/** What the newest match brought, for the end screen. */
export const lastReward = (): Reward | null => last;

/** Call once when the game starts. From then on every match pays. */
export function startCollection(): void {
  if (isNew()) for (const m of [...allMatches()].reverse()) payMatch(m); // played before there was a collection
  if (tutorialDone()) payTutorial();
  onTutorialDone(payTutorial);
  onMatchSaved((m) => void (last = payMatch(m)));
}
