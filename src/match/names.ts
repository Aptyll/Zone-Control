/** Names come from two word lists, so nobody can type an insult as a name. Players can roll again. */
const FIRST = ['Amber', 'Bold', 'Brisk', 'Bright', 'Calm', 'Clever', 'Cosmic', 'Daring', 'Electric', 'Gentle', 'Golden', 'Iron',
  'Jolly', 'Lucky', 'Lunar', 'Mighty', 'Nimble', 'Noble', 'Quiet', 'Rapid', 'Silver', 'Solar', 'Steady', 'Swift'];
const SECOND = ['Badger', 'Bear', 'Comet', 'Condor', 'Falcon', 'Fox', 'Heron', 'Ibex', 'Jaguar', 'Kestrel', 'Lynx', 'Marten',
  'Meteor', 'Orca', 'Otter', 'Owl', 'Panther', 'Pilot', 'Puffin', 'Ranger', 'Raven', 'Scout', 'Tiger', 'Wolf'];

export const randomName = (random: () => number) =>
  `${FIRST[Math.floor(random() * FIRST.length)]} ${SECOND[Math.floor(random() * SECOND.length)]}`;

/** Names travel between browsers, so check that one really came from the lists. */
export function isListedName(name: string): boolean {
  const [a, b, ...rest] = name.split(' ');
  return !rest.length && FIRST.includes(a) && SECOND.includes(b);
}
