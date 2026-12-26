import { specialOf, type SpecialName } from './specials';

/**
 * The armor of special skins, whatever it is made of. It is only downloaded once somebody asks for it, and until it has
 * come its units wear the standard look. If it never comes, that is what they keep.
 */
export class Armory<T> {
  private readonly here: Array<T | undefined> = [];
  /** Downloads by the number of the skin: false once one has failed. */
  private readonly asked = new Map<number, boolean>();

  constructor(private readonly fetch: (name: SpecialName) => Promise<T>) {}

  /** The armor of a skin, if it has come. */
  get(skin: number): T | undefined {
    return this.here[skin];
  }

  /** Whether a skin can be drawn, with nothing left to wait for. */
  has(skin: number): boolean {
    const name = specialOf(skin);
    if (!name || this.here[skin]) return true;
    if (!this.asked.has(skin)) {
      this.asked.set(skin, true);
      this.fetch(name).then((armor) => (this.here[skin] = armor)).catch((err) => {
        this.asked.set(skin, false);
        console.warn(`special skin ${name} could not load:`, err);
      });
    }
    return !this.asked.get(skin);
  }
}
