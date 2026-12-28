/** The frontier's tunable numbers: people, posts, gangs, rival companies, towns and the ways to win. */
import type { Difficulty, Faction, PostKind, UnitKind } from './types';

export interface UnitDef {
  kind: UnitKind; name: string; plural: string; cost: number; wage: number; train: number;
  hp: number; dps: number; range: number; speed: number; sight: number;
  /** damage multiplier against buildings, track and trains */
  vsWorks: number;
  /** damage multiplier against particular people */
  vs: Partial<Record<UnitKind, number>>;
  blurb: string; strong: string;
}
export const UNITS: Record<UnitKind, UnitDef> = {
  scout:   { kind: 'scout', name: 'Scout', plural: 'Scouts', cost: 320, wage: 4, train: 1.2, hp: 60, dps: 18, range: 3.6, speed: 19, sight: 13, vsWorks: 0.1, vs: {},
             blurb: 'Fast horse, good eyes. Opens the map and finds ore by riding over it.', strong: 'Sees farthest' },
  marshal: { kind: 'marshal', name: 'Marshal', plural: 'Marshals', cost: 540, wage: 8, train: 2, hp: 120, dps: 56, range: 4, speed: 13, sight: 8, vsWorks: 0.3, vs: { powder: 1.6, outlaw: 1.15 },
             blurb: 'A mounted rifle on the company payroll. The backbone of any guard.', strong: 'Rides down powder crews' },
  gatling: { kind: 'gatling', name: 'Gatling wagon', plural: 'Gatling wagons', cost: 2100, wage: 18, train: 4, hp: 170, dps: 120, range: 6.8, speed: 7, sight: 8, vsWorks: 0.55, vs: { marshal: 1.35, outlaw: 1.35, scout: 1.35 },
             blurb: 'Ten barrels on a buckboard. Nothing on a horse survives long in front of it.', strong: 'Cuts down riders' },
  powder:  { kind: 'powder', name: 'Powder crew', plural: 'Powder crews', cost: 980, wage: 10, train: 3, hp: 95, dps: 24, range: 2.2, speed: 10, sight: 7, vsWorks: 7, vs: { gatling: 4 },
             blurb: 'Dynamite men. They bring down blockhouses, wreck works and cut a line in one blast.', strong: 'Levels buildings, track and Gatlings' },
  gang:    { kind: 'gang', name: 'Work gang', plural: 'Work gangs', cost: 460, wage: 7, train: 1.5, hp: 110, dps: 6, range: 1.4, speed: 10, sight: 6, vsWorks: 0.2, vs: {},
             blurb: 'Mends track and works, raises posts twice as fast, and hurries any railhead they stand beside.', strong: 'Repairs and builds' },
  outlaw:  { kind: 'outlaw', name: 'Outlaw', plural: 'Outlaws', cost: 0, wage: 0, train: 0, hp: 88, dps: 36, range: 3.8, speed: 13.5, sight: 8, vsWorks: 0.35, vs: {},
             blurb: 'Rides for a gang.', strong: 'Robs trains' },
};
export const HIREABLE: UnitKind[] = ['scout', 'marshal', 'gang', 'powder', 'gatling'];
/** What a rank adds: nobody is born a sharpshooter. */
export const RANKS = { kills: [0, 2, 5], names: ['', 'Veteran', 'Sharpshooter'], bonus: 0.18 } as const;
export const GUARD = { beds: 8, campBeds: 4, agencyBeds: 8, healPerDay: 26, fieldHeal: 9, leash: 9, formation: 0.95, repairPerDay: 95, repeaters: 1.35, messengers: 34 } as const;

export interface PostDef { kind: PostKind; name: string; cost: number; upkeep: number; hp: number; sight: number; range: number; dps: number; days: number; blurb: string }
export const POSTS: Record<PostKind, PostDef> = {
  tower:      { kind: 'tower', name: 'Lookout tower', cost: 600, upkeep: 3, hp: 150, sight: 19, range: 0, dps: 0, days: 1.5, blurb: 'Eyes on a wide stretch of country, day and night. Unarmed.' },
  blockhouse: { kind: 'blockhouse', name: 'Blockhouse', cost: 2400, upkeep: 11, hp: 560, sight: 11, range: 7.4, dps: 84, days: 4, blurb: 'Loopholed logs and steady rifles. Fires on anyone hostile who comes near.' },
  camp:       { kind: 'camp', name: 'Company camp', cost: 4200, upkeep: 18, hp: 440, sight: 9, range: 0, dps: 0, days: 5, blurb: 'Bunks for four more riders. Hire and mend here, close to the trouble.' },
};
export const POST_RULES = { half: 1, maxRelief: 2.6, apart: 4, max: 12, fromHq: 10 } as const;

export const STRUCT = { works: 300, train: 160, city: 1600, trackBlast: 85, selfMend: 9, mendCost: 4.2, cutDays: 7, cutCost: 480, trainShop: 9, trainShopCost: 750 } as const;

export const FOG = { city: 27, track: 5, trackWire: 9, works: 9, station: 8, every: 5 } as const;

export interface DifficultyDef { name: string; tag: string; blurb: string; rivals: number; stipend: number; raidDay: number; raidEvery: number; raidSize: number; raidGrowth: number; outlawDay: number; outlawEvery: number; gangSize: number; buildSpeed: number; /** days a baron lets pass between one railroad contract and the next */ pace: number }
export const DIFFICULTY: Record<Difficulty, DifficultyDef> = {
  0: { name: 'Greenhorn', tag: 'One rival, slow to anger', blurb: 'Vane takes his time and the gangs are small. A good first war.',
       rivals: 1, stipend: 130, raidDay: 150, raidEvery: 62, raidSize: 2, raidGrowth: 150, outlawDay: 85, outlawEvery: 88, gangSize: 2, buildSpeed: 2.4, pace: 72 },
  1: { name: 'Operator', tag: 'One rival, playing to win', blurb: 'Vane expands as fast as his books allow and raids what he cannot outbid.',
       rivals: 1, stipend: 210, raidDay: 105, raidEvery: 44, raidSize: 3, raidGrowth: 95, outlawDay: 62, outlawEvery: 64, gangSize: 3, buildSpeed: 3.2, pace: 48 },
  2: { name: 'Robber Baron', tag: 'Two rivals and bold gangs', blurb: 'Vane from the east, Harrow from the south, and no patience on either side.',
       rivals: 2, stipend: 250, raidDay: 82, raidEvery: 36, raidSize: 3, raidGrowth: 78, outlawDay: 48, outlawEvery: 48, gangSize: 4, buildSpeed: 3.6, pace: 32 },
};

export interface RivalDef { id: Faction; company: string; short: string; baron: string; sign: string; seat: string; x: number; z: number; /** claims it goes for first, by deposit id */ first: number[]; color: string }
export const RIVALS: RivalDef[] = [
  { id: 1, company: 'Consolidated Pacific', short: 'Consolidated', baron: 'Cornelius Vane', sign: 'VANE', seat: 'Ransom', x: 162, z: 116, first: [8, 4, 5], color: '#5b8def' },
  { id: 2, company: 'Harrow & Western', short: 'Harrow', baron: 'Augusta Harrow', sign: 'HARROW', seat: 'Harrow', x: 104, z: 170, first: [6, 7, 8], color: '#e59bd0' },
];
export const rivalDef = (id: Faction) => RIVALS.find((r) => r.id === id)!;
export const RIVAL = {
  hqHp: 1500, mineHp: 280, startCash: 26000, mineRate: 15, oreYield: 1.25, expressLoad: 12, reach: 105, hoard: 40000, trainSpeed: 40, trainLoad: 60, mineCost: 6500, wage: 11,
  costFactor: 0.8, maxGrade: 6, unitCap: 16, thinkDays: 2, fixDays: 5, saveFor: 5000,
  /** a company is worth something before it owns anything: goodwill, a charter, a banker's faith */
  goodwill: 62000, perMine: 10500, perCell: 110, incomeDays: 45,
} as const;
/** Shares come to market a block at a time, dearer the more of the company you already hold. */
export const SHARES = { block: 10, final: 11, control: 51, floatFirst: 10, floatEvery: 18, climb: 0.24, sellFactor: 0.82, angerPerBlock: 0.5 } as const;

export interface TownDef { id: number; name: string; x: number; z: number; pop: number; blurb: string }
export const TOWNS: TownDef[] = [
  { id: 1, name: 'Coldwater', x: 45, z: 33, pop: 260, blurb: 'Trappers and sheepmen beyond the western ridge.' },
  { id: 2, name: 'Juniper', x: 118, z: 106, pop: 420, blurb: 'The crossroads of the valley. Whoever feeds Juniper hears everything.' },
  { id: 3, name: 'Harmony', x: 40, z: 166, pop: 340, blurb: 'Wheat, windmills and four churches.' },
  { id: 4, name: 'Sandoval', x: 166, z: 138, pop: 300, blurb: 'Adobe and copper dust on the edge of the mesas.' },
];
/** A baron's name is on everything the company owns. */
export const surname = (id: Faction) => rivalDef(id).baron.split(' ').pop()!;
/** Rival seats are ordinary towns when no rival is playing from them. */
export const SEAT_TOWNS: TownDef[] = [
  { id: 5, name: 'Ransom', x: 162, z: 116, pop: 380, blurb: 'A red-rock town with more ambition than water.' },
  { id: 6, name: 'Harrow', x: 104, z: 170, pop: 320, blurb: 'Cattle pens and a grain elevator on the southern prairie.' },
];
export const TOWN = {
  radius: 6.5, baseRate: 3.2, perPop: 0.011, cap: 70, tripSupport: 9, tripGrowth: 9, guardSupport: 0.5, guardRadius: 7, holdAt: 45, lead: 8,
  rivalSupport: 1.15, decay: 0.12, contractSupport: 16, contractFail: 10, maxPop: 1400,
} as const;

export interface HideoutDef { id: number; name: string; x: number; z: number }
export const HIDEOUTS: HideoutDef[] = [
  { id: 1, name: 'Dry Creek Gang', x: 103, z: 84 },
  { id: 2, name: 'Saddle Gap Boys', x: 15, z: 52 },
  { id: 3, name: 'Mesa Riders', x: 136, z: 132 },
  { id: 4, name: 'Bitterroot Gang', x: 76, z: 128 },
];
export const OUTLAWS = { hp: 340, guards: 2, bounty: 2600, bountyPerDay: 9, maxBounty: 6000, robDays: 0.7, share: 0.7, wakeRadius: 9 } as const;

export const CHARTER = { threshold: 60, days: 30, townPoints: 2, minePoints: 1 } as const;
export const CONTRACT = { offers: 3, every: 24, maxOpen: 3, lapse: 24 } as const;

/** Where the river runs shallow over gravel and can be crossed on foot: [from z, to z]. */
export const FORDS: Array<[number, number]> = [[34, 37], [103, 106], [150, 153]];
export const isFordRow = (z: number) => FORDS.some(([a, b]) => z >= a && z <= b);
