/**
 * What may be said in a match. Everybody can type, as in StarCraft II (Noah, D33), so this keeps out slurs, links and
 * spam. The server runs it, because a changed browser could skip it. Nothing that is said is ever stored.
 *
 * A word list never catches everything: spelling tricks and insults without bad words get through, and it only knows
 * English. Muting and reporting are there for the rest.
 */
import { DataSet, RegExpMatcher, TextCensor, asteriskCensorStrategy, englishDataset, englishRecommendedTransformers, parseRawPattern } from 'obscenity';
import { CHAT } from '../config';

export type ChatTarget = 'team' | 'all';

/** Insults the library does not know. `|` marks the edge of a word. */
const ALSO = ['|kys|', 'kill your[ ]self', 'kill your self', 'kill ur[ ]self', '|neck your[ ]self', 'hang your[ ]self'];
const matcher = new RegExpMatcher({
  ...new DataSet<{ originalWord: string }>().addAll(englishDataset).addPhrase((p) => ALSO.reduce((q, word) => q.addPattern(parseRawPattern(word)), p.setMetadata({ originalWord: 'kys' })).addWhitelistedTerm('cockpit')).build(),
  ...englishRecommendedTransformers,
});
const censor = new TextCensor().setStrategy(asteriskCensorStrategy());

const LINK = /(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(?:(?:com|net|org|gg|io|tv|ru|xyz|info|app|dev)\b|(?:me|co|be|ly|site|link)\/)\S*/gi;
/** Letters with gaps between them, a common way around word lists. */
const SPACED = /(?<![\p{L}\p{N}])(?:[\p{L}\p{N}$@!][ ._*-]{1,3}){2,}[\p{L}\p{N}$@!](?![\p{L}\p{N}])/gu;

/** The text as others will see it, or '' when there is nothing left to say. */
export function cleanChat(text: unknown): string {
  if (typeof text !== 'string') return '';
  const t = text.slice(0, CHAT.maxLength * 4).normalize('NFKC')
    .replace(/[\p{C}\p{Z}]+/gu, ' ') // line breaks, invisible and direction-changing characters
    .replace(/\p{M}{3,}/gu, '') // stacked accents that spill over other lines
    .replace(LINK, '[link]')
    .replace(/(.)\1{5,}/gu, '$1$1$1$1$1')
    .replace(SPACED, (gaps) => (matcher.hasMatch(gaps.replace(/[ ._*-]/g, '')) ? '***' : gaps))
    .trim().slice(0, CHAT.maxLength).trim();
  return censor.applyTo(t, matcher.getAllMatches(t));
}

/** Slows down whoever sends too much. Keep one per person. */
export class ChatLimit {
  private tokens: number = CHAT.burst;
  private at = -Infinity;
  private last = '';

  /** True if this message may go out. `now` in seconds. */
  allow(text: string, now: number): boolean {
    this.tokens = Math.min(CHAT.burst, this.tokens + (now - this.at) / CHAT.refill);
    this.at = now;
    if (this.tokens < 1) return false;
    this.tokens -= text === this.last ? CHAT.repeatCost : 1; // saying the same again counts more
    this.last = text;
    return true;
  }
}
