/** Names come from two word lists, so nobody can type an insult as a name. Players can roll again. */
const FIRST = ['Bold', 'Brave', 'Brisk', 'Bright', 'Calm', 'Clever', 'Cosmic', 'Daring', 'Electric', 'Gentle', 'Golden', 'Iron',
  'Jolly', 'Lucky', 'Lunar', 'Mighty', 'Nimble', 'Noble', 'Quiet', 'Rapid', 'Silver', 'Solar', 'Steady', 'Swift'];
/** At most seven letters, or "Electric" and the word are longer than a name may be. No animals: Noah does not like them. */
const SECOND = ['Ace', 'Archer', 'Beacon', 'Blade', 'Cadet', 'Captain', 'Comet', 'Duelist', 'Eclipse', 'Herald', 'Hero', 'Knight', 'Lancer',
  'Marshal', 'Meteor', 'Nomad', 'Pilot', 'Pioneer', 'Ranger', 'Rocket', 'Scout', 'Squire', 'Storm', 'Thunder', 'Titan', 'Voyager', 'Warden'];

/** Nobody gets these any more, but whoever has one keeps it. Amber is also what a computer player is called. */
const OLD_FIRST = ['Amber'];
const OLD_SECOND = ['Badger', 'Bear', 'Condor', 'Falcon', 'Fox', 'Heron', 'Ibex', 'Jaguar', 'Kestrel', 'Lynx', 'Marten', 'Orca', 'Otter',
  'Owl', 'Panther', 'Puffin', 'Raven', 'Tiger', 'Wolf'];

export const randomName = (random: () => number) =>
  `${FIRST[Math.floor(random() * FIRST.length)]} ${SECOND[Math.floor(random() * SECOND.length)]}`;

/** Names travel between browsers, so check that one really came from the lists. */
export function isListedName(name: string): boolean {
  const [a, b, ...rest] = name.split(' ');
  return !rest.length && [...FIRST, ...OLD_FIRST].includes(a) && [...SECOND, ...OLD_SECOND].includes(b);
}

/** For a narrow place: "Voyager" for "Electric Voyager". A name that somebody made up stays whole. */
export const shortName = (name: string): string => (isListedName(name) ? name.split(' ')[1] : name);
