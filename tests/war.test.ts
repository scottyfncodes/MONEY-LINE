// Long games against live opponents: raids, robberies, contracts, and the promise that a war can be saved and replayed exactly.
import { describe, expect, it } from 'vitest';
import { WORLD } from '../src/sim/config';
import { worthOf } from '../src/sim/frontier/shares';
import { OUTLAW, PLAYER } from '../src/sim/frontier/types';
import { SAVE_VERSION, fromSave, toSave } from '../src/sim/save';
import { exec, newGame, tick } from '../src/sim/sim';
import type { GameState } from '../src/sim/types';
import { generateWorld } from '../src/sim/worldgen';
import { SEED, TPD, expectSame, fingerprint, finishLine, hashArray, must, openMine, roundTrip, runTicks, runUntil, startLine, world } from './helpers';

const working = (seed = SEED, difficulty: 0 | 1 | 2 = 2) => {
  const { s } = startLine(seed, 45000, { mode: 'war', difficulty });
  finishLine(s); openMine(s);
  return s;
};
const whole = (s: GameState) => { const { explored, visible, ...f } = s.frontier; return { sim: fingerprint(s), explored: hashArray(explored), visible: hashArray(visible), f: structuredClone(f) }; };
/** Things that must be true of every frontier at every hour. */
function sound(s: GameState) {
  const f = s.frontier;
  expect(new Set(f.units.map((u) => u.id)).size).toBe(f.units.length);
  for (const u of f.units) {
    expect(Number.isFinite(u.x + u.z + u.hp), `${u.kind} ${u.id}`).toBe(true);
    expect(u.hp).toBeGreaterThan(0); expect(u.hp).toBeLessThanOrEqual(u.max + 1e-6);
    expect(u.x).toBeGreaterThanOrEqual(0); expect(u.x).toBeLessThanOrEqual(WORLD.size); expect(u.z).toBeGreaterThanOrEqual(0); expect(u.z).toBeLessThanOrEqual(WORLD.size);
    if (u.aboard != null) expect(s.trains.some((t) => t.id === u.aboard)).toBe(true);
  }
  for (const r of f.rivals) { expect(Number.isFinite(r.cash)).toBe(true); expect(r.cash).toBeGreaterThan(-20000); expect(worthOf(r)).toBeGreaterThan(0); for (const m of r.mines) expect(s.deposits.find((d) => d.id === m.dep)!.holder).toBe(r.id); }
  for (const t of f.towns) for (const v of Object.values(t.support)) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(100); }
  expect(Number.isFinite(s.finance.cash)).toBe(true);
}

describe('a living frontier', () => {
  it('the barons build, dig, court towns and send raids; the gangs come for the trains', () => {
    const s = working(); let raided = false, robbed = false;
    for (let d = 0; d < 170; d++) {
      s.finance.cash = Math.max(s.finance.cash, 20000);           // the company is kept solvent; the war is not
      runTicks(s, TPD); s.events.length = 0; sound(s);
      raided ||= s.frontier.rivals.some((r) => r.raid != null);
      robbed ||= s.frontier.units.some((u) => u.faction === OUTLAW && u.order.type === 'rob');
    }
    for (const r of s.frontier.rivals) { expect(r.lines.some((l) => l.done)).toBe(true); expect(r.mines.length).toBeGreaterThan(0); expect(r.lines.some((l) => l.town != null)).toBe(true); }
    expect(raided).toBe(true); expect(robbed).toBe(true);
    expect(s.frontier.history.length).toBeGreaterThan(10);
  });
  it('other valleys give the barons something to do as well', () => {
    for (const seed of [7, 4242]) {
      const s = newGame(seed, { mode: 'war', difficulty: 2 });
      runTicks(s, 130 * TPD); sound(s);
      for (const r of s.frontier.rivals) expect(r.lines.filter((l) => l.done).length, `seed ${seed}, company ${r.id}`).toBeGreaterThan(0);
    }
  });
  it('a robbed strongbox comes back if the thieves are ridden down', () => {
    const s = working(); s.stats.firstSale = true;
    for (const r of s.frontier.rivals) r.raidAt = 1e9;
    for (const h of s.frontier.hideouts) h.raidAt = h.id === 1 ? s.day : 1e9;
    expect(runUntil(s, () => s.frontier.tally.robbed > 0, 60)).toBe(true);
    const thief = s.frontier.units.find((u) => u.loot > 0)!;
    expect(thief.faction).toBe(OUTLAW);
    const loot = thief.loot; thief.hp = 1; thief.path = [];
    must(s, { type: 'hire', kind: 'marshal' });
    const m = s.frontier.units.find((u) => u.faction === PLAYER && u.kind === 'marshal')!;
    m.x = m.px = thief.x + 1; m.z = m.pz = thief.z; m.order = { type: 'attack', target: { k: 'unit', id: thief.id } }; m.path = [];
    expect(runUntil(s, () => !s.frontier.units.includes(thief), 3)).toBe(true);
    expect(s.frontier.tally.recovered).toBeGreaterThanOrEqual(loot);
  });
  it('signed contracts pay when kept and cost when broken', () => {
    const s = working(SEED, 0), f = s.frontier; for (const h of f.hideouts) h.raidAt = 1e9; for (const r of f.rivals) r.raidAt = 1e9;
    expect(runUntil(s, () => f.contracts.some((c) => c.kind === 'haul'), 90)).toBe(true);
    const c = f.contracts.find((q) => q.kind === 'haul')!;
    must(s, { type: 'acceptContract', id: c.id });
    c.done = c.tons!;
    runTicks(s, TPD + 1);
    expect(f.tally.contracts).toBe(1);
    expect(f.contracts.includes(c)).toBe(false);
    expect(runUntil(s, () => f.contracts.some((q) => q.kind === 'haul' && !q.accepted), 60)).toBe(true);
    const d = f.contracts.find((q) => q.kind === 'haul' && !q.accepted)!; must(s, { type: 'acceptContract', id: d.id });
    const cash = s.finance.cash; must(s, { type: 'dropContract', id: d.id });
    expect(cash - s.finance.cash).toBeCloseTo(d.penalty, 5);
    expect(exec(s, { type: 'acceptContract', id: d.id }).ok).toBe(false);
  });
});

describe('a war can be kept', () => {
  it('saved in the middle of the fighting, it goes on exactly as it would have', () => {
    const s = working(); s.finance.cash = 60000; runTicks(s, 70 * TPD + 7);
    expect(s.frontier.units.length).toBeGreaterThan(5);
    const t = roundTrip(s);
    expect(whole(t)).toEqual(whole(s));
    for (let i = 0; i < 40 * TPD; i++) { tick(s); tick(t); }
    expect(whole(t)).toEqual(whole(s));
  });
  it('a venture saved on the old, smaller map opens at peace with every hill and rail where it was', () => {
    const s = world.mine(), from = 128, file = toSave(s, 0), st = file.state as Record<string, unknown>;
    // cut the state back to what version 2 wrote
    const crop = <T extends Float32Array | Uint8Array>(a: T, side: number): T => { const w = from + side, W = WORLD.size + side, out = new (a.constructor as new (n: number) => T)(w * w); for (let z = 0; z < w; z++) for (let x = 0; x < w; x++) out[z * w + x] = a[z * W + x]; return out; };
    for (const k of ['height', 'soil', 'baseHeight'] as const) st[k] = crop(s[k], 1);
    for (const k of ['forest', 'water', 'waterLevel'] as const) st[k] = crop(s[k], 0);
    st.size = from; delete st.frontier;
    const old = (st.deposits as GameState['deposits']).filter((d) => d.x < from && d.z < from); st.deposits = old;
    const t = fromSave({ ...file, version: 2 });
    expect(SAVE_VERSION).toBe(3); expect(t.size).toBe(WORLD.size);
    for (const k of ['height', 'soil', 'baseHeight'] as const) expectSame(crop(t[k], 1), crop(s[k], 1), k);
    expect(t.frontier.mode).toBe('peace');
    expect(t.edges).toEqual(s.edges); expect(t.mines).toEqual(s.mines);
    expect(t.deposits.length).toBe(generateWorld(SEED).deposits.length);
    expect(new Set(t.deposits.map((d) => d.id)).size).toBe(t.deposits.length);
    runTicks(t, 5 * TPD);
    expect(t.mines[0].producedTotal).toBeGreaterThan(s.mines[0].producedTotal);
  });
});
