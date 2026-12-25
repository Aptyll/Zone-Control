/** The rank of a soldier by its kills, as in StarCraft II. It is only for show. */
const RANKS = ['Recruit', 'Corporal', 'Sergeant', 'Captain', 'Commander'];
const KILLS_PER_RANK = 5;

export const rankOf = (kills: number): string => RANKS[Math.min(RANKS.length - 1, Math.floor(kills / KILLS_PER_RANK))];
