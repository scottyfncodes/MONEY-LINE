import { WORLD } from '../config';
import { CONTRACT, DIFFICULTY, HIDEOUTS, OUTLAWS, RIVAL, RIVALS, SEAT_TOWNS, TOWNS, type TownDef } from './config';
import type { Difficulty, Frontier, Hideout, Rival, Town } from './types';

/** How a new venture is set up: a quiet valley to build in, or a war for it. */
export interface Venture { mode: 'peace' | 'war'; difficulty: Difficulty }
export const peaceful: Venture = { mode: 'peace', difficulty: 1 };

const town = (d: TownDef): Town => ({ id: d.id, name: d.name, x: d.x, z: d.z, pop: d.pop, blurb: d.blurb, stock: 0, support: { 0: 0 }, holder: null });

export function createFrontier(v: Venture): Frontier {
  const cells = WORLD.size * WORLD.size, war = v.mode === 'war', dif = DIFFICULTY[v.difficulty];
  const seats = war ? RIVALS.slice(0, dif.rivals) : [];
  return {
    mode: v.mode, difficulty: v.difficulty, rng: 1,
    units: [], hires: [], posts: [],
    towns: [...TOWNS, ...SEAT_TOWNS.filter((t) => !seats.some((r) => r.seat === t.name))].map(town),
    hideouts: war ? HIDEOUTS.slice(0, v.difficulty === 0 ? 3 : 4).map((h, i): Hideout => ({
      ...h, hp: OUTLAWS.hp, max: OUTLAWS.hp, found: false, dead: false, raidAt: dif.outlawDay + i * Math.round(dif.outlawEvery * 0.6), bounty: OUTLAWS.bounty, loot: 0,
    })) : [],
    rivals: seats.map((r): Rival => ({
      id: r.id, x: r.x, z: r.z, hp: RIVAL.hqHp, max: RIVAL.hqHp, cash: RIVAL.startCash, today: 0, income: 0, shares: 0,
      lines: [], mines: [], thinkAt: 3 + r.id * 2, raidAt: dif.raidDay + (r.id - 1) * Math.round(dif.raidEvery / 2), raid: null, raids: 0,
      met: false, anger: 0, fallen: null, wires: {},
    })),
    contracts: [], nextOffers: CONTRACT.every - 6,
    explored: new Uint8Array(cells), visible: new Uint8Array(cells), exploredShare: 0, fogRev: 1,
    control: {}, held: {}, history: [],
    tally: { fallen: 0, felled: 0, robbed: 0, recovered: 0, gangs: 0, razed: 0, contracts: 0 },
    cityHp: -1, alarmAt: -99, outcome: null,
  };
}
