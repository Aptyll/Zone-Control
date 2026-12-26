import './team.css';
import { TRADE } from '../config';
import type { Game } from '../game';
import { underFire } from '../input/groups';
import { shortName } from '../match/names';
import { ALT } from '../settings/keys';
import { TEAM_INK as TEAM } from '../render/palette';
import type { SignalKind } from '../sim/entities';
import type { World } from '../sim/world';
import { MENU, aboutPlayer } from '../ui/news';
import { cardHead, quoted, text } from '../ui/parts';
import { PartnerLine } from './line';
import { WatchPanel } from './watch';
import { SignalWheel, signalPin } from './wheel';

const BUTTONS: Array<[kind: SignalKind, title: string, text: string]> = [
  ['attack', 'Attack here', 'Click this, then an enemy bunker, on the map or the minimap. Your partner attacks it too.'],
  ['defend', 'Defend here', 'Click this, then a bunker of your team. Your partner comes to protect it.'],
];

/** The news that minerals can be sent comes when nobody of the player's is under fire, or this many seconds on the match clock later. */
const NEWS_WAITS = 60;

/** What the HUD shows about playing with a partner. Without one, nothing of it is there. */
export class TeamHud {
  private readonly signals = document.createElement('div');
  /** Whom they tell it, between them and the clock. */
  private readonly to = document.createElement('span');
  private readonly mates = document.createElement('div');
  private lines: PartnerLine[] = [];
  /** The match the lines are for. */
  private world: World | null = null;
  private trading: boolean | null = null;
  readonly wheel: SignalWheel;
  private readonly watch: WatchPanel;

  constructor(private g: Game, private readonly parent: HTMLElement) {
    this.signals.id = 'signals';
    this.signals.innerHTML = BUTTONS.map(([kind, title, text]) =>
      `<button class="slab" data-signal="${kind}" aria-label="${title}" data-tip="${quoted(`${cardHead(title)}${text}<br><span class="muted">Quicker: hold <kbd>${ALT}</kbd> and click the spot</span>`)}">${signalPin(kind)}</button>`).join('');
    this.mates.id = 'mates';
    this.to.id = 'signals-to';
    this.to.innerHTML = '<b></b><i>Tell</i>'; // from right to left (team.css)
    document.getElementById('clockbar')!.append(this.to);
    document.getElementById('mapbar')!.append(this.signals);
    parent.append(this.mates);
    this.wheel = new SignalWheel(parent);
    this.watch = new WatchPanel(g, parent);
    this.signals.addEventListener('pointerdown', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-signal]');
      if (!b) return;
      e.preventDefault();
      this.g.input.toggleSignal(b.dataset.signal as SignalKind);
      this.g.audio?.click();
      this.update();
    });
  }

  /** Every frame. */
  frame(dt: number): void {
    this.watch.frame(dt, (player) => this.lines.find((l) => l.partner === player)?.now ?? null);
  }

  update(dt = 0): void {
    const { g } = this;
    const { mode } = g.input;
    if (this.world !== g.world) {
      this.world = g.world;
      this.trading = null;
      this.mates.replaceChildren();
      const partners = g.world.partners(g.human);
      this.lines = partners.map((p) => new PartnerLine(g, p.id, this.mates, () => g.playerName(p.id)));
    }
    this.mates.hidden = !!g.scenario; // the tutorial explains one thing at a time
    for (const line of this.lines) line.update(dt);
    // the original announces this to everybody. In the middle of a fight nobody has a use for it
    const { world: w } = g;
    const fights = () => w.time < TRADE.opensAt + NEWS_WAITS && [...w.units, ...w.structures].some((x) => x.alive && g.mine(x.owner) && underFire(x, w.tick));
    const trading = w.time >= TRADE.opensAt && (!!this.trading || !fights());
    if (trading && this.trading === false && g.tradePartner >= 0) g.hud?.notice(`You can send minerals to ${g.playerName(g.tradePartner)} now`, 'info', { face: aboutPlayer(g, g.tradePartner), press: MENU });
    this.trading = trading;
    // without anything left to command, the tabs, the resources and the orders go away, and the panel has these buttons
    this.parent.classList.toggle('watching', g.fallen && !g.scenario && !g.replay);
    this.watch.update();
    this.signals.hidden = !g.canSignal || g.fallen;
    const [partner] = this.signals.hidden ? [] : g.world.partners(g.human);
    this.to.hidden = !partner;
    if (partner) {
      text(this.to.firstElementChild, shortName(g.playerName(partner.id)));
      this.to.style.setProperty('--c', TEAM[partner.id]);
    }
    for (const b of this.signals.children) b.classList.toggle('on', mode.kind === 'signal' && mode.signal === (b as HTMLElement).dataset.signal);
  }
}
