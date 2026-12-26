import type { Game } from '../game';
import type { Menu } from './menu';
import type { Stage } from './stage';

/** What a page or a part gets to work with. */
export interface Place {
  game: Game;
  menu: Menu;
}

/** The end screen. It can show twice in a match: when the player's team is out, and again when the match is decided. */
export interface EndPlace extends Place {
  over: boolean;
  won: boolean;
}

type Cleanup = void | (() => void);

export interface Page {
  /** Name to open it by: `menu.open(id)`. */
  id: string;
  title: string;
  /** Place among the tabs of the top bar, low numbers first. Without it, a page only opens from another one. */
  tab?: number;
  /** True while something new waits there. Puts a mark on the tab. */
  news?(): boolean;
  /** What is to be seen behind the page instead of the player's camp. Asked for before `mount`, and not at all when the menu lies over a match. */
  stage?(place: Place): Stage;
  /** Fills the page. `arg` is what it was opened with. May return a function that cleans up. */
  mount(host: HTMLElement, place: Place & { arg: unknown }): Cleanup;
}

/** Spots that other modules fill. */
interface Spots {
  /** The button at the top right of every page. It opens the page 'profile'. */
  player: Place;
  /** Beside the main button of the first page, for people who have played before. */
  home: Place;
  /** On the end screen, below the player's numbers. */
  end: EndPlace;
  /** In its middle, at the feet of the soldiers: what this match has earned. */
  honors: EndPlace;
  /** On the last card of the tutorial, above the buttons. */
  tutorial: Place;
}

const pages = new Map<string, Page>();
const parts: Array<{ spot: keyof Spots; order: number; mount: (host: HTMLElement, place: EndPlace) => Cleanup }> = [];

export function addPage(p: Page): void {
  pages.set(p.id, p);
}

export const pageOf = (id: string): Page | undefined => pages.get(id);

export const tabs = (): Page[] => [...pages.values()].filter((p) => p.tab !== undefined).sort((a, b) => a.tab! - b.tab!);

/** Low numbers come first. */
export function addPart<S extends keyof Spots>(spot: S, order: number, mount: (host: HTMLElement, place: Spots[S]) => Cleanup): void {
  parts.push({ spot, order, mount });
  parts.sort((a, b) => a.order - b.order);
}

/** Fills `host` with every part of a spot, each in an element of its own. Returns the function that cleans them all up. */
export function mountParts<S extends keyof Spots>(spot: S, host: HTMLElement, place: Spots[S]): () => void {
  const stops = parts.filter((p) => p.spot === spot).map((p) => {
    const el = document.createElement('div');
    el.className = `part-${spot}`;
    host.append(el);
    return p.mount(el, place as EndPlace);
  });
  return () => stops.forEach((stop) => stop?.());
}

export const hasParts = (spot: keyof Spots): boolean => parts.some((p) => p.spot === spot);
