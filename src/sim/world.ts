import {
  BUILD, LIMITS, MAP, MAX_PLAYERS, START, ST, STRUCT_STATS, SUPPLY, type Difficulty, type StructType,
} from '../config';
import { Player, Structure, Unit, type SimEvent } from './entities';
import { buildMap, ringAt, startPositions, type MapData } from './map';
import { Rng } from './rng';

export interface WorldOptions {
  seed?: number;
  /** Difficulty per AI player; index 0 is ignored when the human plays. */
  difficulties?: Difficulty[];
  humanPlayer?: boolean;
}

export class World {
  readonly map: MapData;
  readonly rng: Rng;
  readonly players: Player[] = [];
  readonly structures: Structure[] = [];
  readonly units: Unit[] = [];
  /** One past the highest pool index that has ever been alive. */
  unitHigh = 0;
  readonly events: SimEvent[] = [];
  tick = 0;
  structVersion = 0;
  winner = -1;
  private nextStructId = 0;

  constructor(opts: WorldOptions = {}) {
    this.rng = new Rng(opts.seed ?? MAP.seed);
    this.map = buildMap();
    for (let i = 0; i < LIMITS.maxUnits; i++) this.units.push(new Unit(i));
    const starts = startPositions(START.cornerInset);
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = new Player(i);
      p.minerals = START.minerals;
      p.isAI = i !== 0 || opts.humanPlayer === false;
      this.players.push(p);
      const [x, y] = starts[i];
      this.addStructure(i, ST.Bunker, x, y, true);
    }
    this.recountPlayers();
  }

  get time(): number {
    return this.tick / 30;
  }

  addStructure(owner: number, type: StructType, x: number, y: number, built: boolean): Structure {
    const st = STRUCT_STATS[type];
    const s = new Structure(this.nextStructId++, owner, type, x, y, st.size / 2, st.hp, built);
    s.ring = ringAt(x, y);
    if (!built) {
      s.hp = Math.max(1, st.hp * BUILD.constructionStartHpFrac);
    }
    this.structures.push(s);
    this.structVersion++;
    return s;
  }

  recountPlayers(): void {
    for (const p of this.players) {
      p.bunkerCount = 0;
      p.supplyCap = SUPPLY.base;
    }
    for (const s of this.structures) {
      if (!s.alive) continue;
      const p = this.players[s.owner];
      if (s.type === ST.Bunker) {
        p.bunkerCount++;
        if (s.built) p.supplyCap += SUPPLY.perBunker;
      } else if (s.type === ST.Depot && s.built) {
        p.supplyCap += SUPPLY.perDepot;
      }
    }
    for (const p of this.players) p.supplyCap = Math.min(SUPPLY.max, p.supplyCap);
  }

  step(): void {
    this.tick++;
  }
}
