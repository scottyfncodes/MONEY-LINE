import type { CommodityId } from '../config';
import type { Cut, TrackPoint } from '../types';

/** 0 is the player's company, 1 and 2 are rival companies, 9 is anybody outside the law. */
export type Faction = number;
export const PLAYER: Faction = 0;
export const OUTLAW: Faction = 9;

export type Mode = 'peace' | 'war';
export type Difficulty = 0 | 1 | 2;

export type UnitKind = 'scout' | 'marshal' | 'powder' | 'gatling' | 'gang' | 'outlaw';
export type PostKind = 'tower' | 'blockhouse' | 'camp';

/** Anything that can be shot at, blown up or mended. */
export type Ref =
  | { k: 'unit' | 'post' | 'mine' | 'mill' | 'city' | 'train' | 'hideout' | 'hq' | 'rmine' | 'rtrain'; id: number }
  | { k: 'track'; id: number; i: number }     // a point on one of the player's edges
  | { k: 'rtrack'; id: number; i: number };   // a point on a rival line

export type Order =
  | { type: 'idle' }
  | { type: 'move'; x: number; z: number }
  /** go there and fight whatever is met on the way */
  | { type: 'hunt'; x: number; z: number }
  | { type: 'attack'; target: Ref }
  | { type: 'ride'; train: number }
  | { type: 'repair'; target: Ref }
  /** outlaws only: hold up a train, then make for the hideout with the strongbox */
  | { type: 'rob'; train: number; done: number }
  | { type: 'flee' };

export interface Unit {
  id: number; faction: Faction; kind: UnitKind; name: string;
  x: number; z: number; px: number; pz: number; dir: number;
  hp: number; max: number;
  order: Order; path: Array<{ x: number; z: number }>;
  /** where it returns to after chasing somebody off */
  ax: number; az: number;
  foe: Ref | null; cool: number;
  kills: number; rank: number;
  aboard: number | null; loot: number;
  /** the hideout or company it answers to */
  home: number;
  /** damage laid against something that goes all at once, like a charge under a rail */
  fuse: number;
  /** tick at which it may look for a new path again */
  repath: number;
}

export interface Hire { id: number; kind: UnitKind; left: number; total: number; post: number | null }
export interface Post { id: number; faction: Faction; kind: PostKind; x: number; z: number; hp: number; max: number; built: number; cool: number; name: string }

export interface Town {
  id: number; name: string; x: number; z: number; pop: number; blurb: string;
  /** passengers and mail waiting, in tons */
  stock: number;
  /** goodwill toward each company, 0..100 */
  support: Record<Faction, number>;
  holder: Faction | null;
}

export interface Hideout { id: number; name: string; x: number; z: number; hp: number; max: number; found: boolean; dead: boolean; raidAt: number; bounty: number; loot: number }

export interface RivalMine { id: number; dep: number; x: number; z: number; hp: number; max: number; stock: number }
export interface RivalTrain { id: number; dist: number; prev: number; dir: 1 | -1; hp: number; shop: number; load: number; wait: number }
export interface RivalLine {
  id: number; pts: TrackPoint[]; cum: number[]; length: number; progress: number; applied: number; done: boolean;
  dep: number | null; town: number | null; cut?: Cut; train: RivalTrain | null;
}
export interface Raid { units: number[]; target: Ref; phase: 'march' | 'home'; since: number }
export interface Rival {
  id: Faction; x: number; z: number; hp: number; max: number;
  cash: number; today: number; income: number;
  /** percent of the company the player owns */
  shares: number;
  lines: RivalLine[]; mines: RivalMine[];
  thinkAt: number; raidAt: number; raid: Raid | null; raids: number;
  met: boolean; anger: number; fallen: null | 'bought' | 'broken';
  wires: Record<string, number>;
}

export type ContractKind = 'haul' | 'connect' | 'bounty';
export interface Contract {
  id: number; kind: ContractKind; town: number; title: string;
  commodity?: CommodityId; tons?: number; done: number; hideout?: number;
  reward: number; penalty: number;
  /** offers lapse on this day; accepted contracts fall due on it */
  due: number; days: number; accepted: boolean;
}

export interface Sample { day: number; worth: number[]; control: number[] }

export interface Frontier {
  mode: Mode; difficulty: Difficulty; rng: number;
  units: Unit[]; hires: Hire[]; posts: Post[];
  towns: Town[]; hideouts: Hideout[]; rivals: Rival[];
  contracts: Contract[]; nextOffers: number;
  /** one byte per cell: has the company ever seen it, can it see it now */
  explored: Uint8Array; visible: Uint8Array; exploredShare: number; fogRev: number;
  /** share of the valley each company controls, percent, and how many days a company has held the charter's threshold */
  control: Record<Faction, number>; held: Record<Faction, number>;
  history: Sample[];
  tally: { fallen: number; felled: number; robbed: number; recovered: number; gangs: number; razed: number; contracts: number };
  cityHp: number; alarmAt: number;
  outcome: null | { won: boolean; how: 'conquest' | 'buyout' | 'charter' | 'razed'; day: number; by: Faction; seen: boolean };
}
