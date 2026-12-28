import { describe, expect, it } from 'vitest';
import { WORLD } from '../src/sim/config';
import { absorb } from '../src/sim/frontier/absorb';
import { FORDS, RIVALS, SHARES, STRUCT, UNITS, isFordRow } from '../src/sim/frontier/config';
import { canSee, hasSeen, updateFog } from '../src/sim/frontier/fog';
import { rivalById } from '../src/sim/frontier/refs';
import type { Venture } from '../src/sim/frontier/setup';
import { onMarket, quote, saleValue, worthOf } from '../src/sim/frontier/shares';
import { cutEdge, strike } from '../src/sim/frontier/strike';
import { standings } from '../src/sim/frontier/towns';
import { findTrail } from '../src/sim/frontier/trail';
import { OUTLAW, PLAYER, type Unit, type UnitKind } from '../src/sim/frontier/types';
import { addUnit, beds, guardOf } from '../src/sim/frontier/units';
import { exec, newGame } from '../src/sim/sim';
import type { GameState } from '../src/sim/types';
import { ci } from '../src/sim/worldgen';
import { SEED, TPD, finishLine, must, openMine, runTicks, runUntil, startLine } from './helpers';

const WAR: Venture = { mode: 'war', difficulty: 1 };
const war = (difficulty: 0 | 1 | 2 = 1) => newGame(SEED, { mode: 'war', difficulty });
/** A quiet war: nobody rides and nobody robs, so one thing can be tried at a time. */
function quiet(difficulty: 0 | 1 | 2 = 1) {
  const s = war(difficulty), f = s.frontier;
  for (const r of f.rivals) { r.raidAt = r.thinkAt = 1e9; }
  for (const h of f.hideouts) h.raidAt = 1e9;
  s.finance.cash = 100000;
  return s;
}
const put = (s: GameState, faction: number, kind: UnitKind, x: number, z: number): Unit => { const u = addUnit(s, faction, kind, x, z, faction); u.x = u.px = u.ax = x; u.z = u.pz = u.az = z; return u; };
const say = (s: GameState, c: Parameters<typeof exec>[1]) => { const r = exec(s, c); return r.ok ? null : r.error; };

describe('the fog of war', () => {
  it('opens on home, the claim and the country between them, and nothing else', () => {
    const s = war(), g = s.deposits[0];
    expect(hasSeen(s, s.city.x, s.city.z)).toBe(true);
    expect(hasSeen(s, g.x, g.z)).toBe(true);
    for (const r of s.frontier.rivals) expect(hasSeen(s, r.x, r.z)).toBe(false);
    expect(s.frontier.exploredShare).toBeGreaterThan(0.03);
    expect(s.frontier.exploredShare).toBeLessThan(0.25);
  });
  it('a scout riding out opens the map, and ground left behind is remembered but not watched', () => {
    const s = quiet(), scout = guardOf(s).find((u) => u.kind === 'scout')!, was = s.frontier.exploredShare;
    must(s, { type: 'order', units: [scout.id], order: 'move', x: 70, z: 128 });
    expect(runUntil(s, () => Math.hypot(scout.x - 70, scout.z - 128) < 3, 20)).toBe(true);
    runTicks(s, 6);
    expect(canSee(s, 70, 128)).toBe(true);
    expect(s.frontier.exploredShare).toBeGreaterThan(was + 0.02);
    must(s, { type: 'order', units: [scout.id], order: 'move', x: s.city.x, z: s.city.z + 6 });
    runUntil(s, () => scout.order.type === 'idle', 20); runTicks(s, 6);
    expect(canSee(s, 70, 128)).toBe(false);
    expect(hasSeen(s, 70, 128)).toBe(true);
  });
  it('nothing can be built on ground nobody has seen', () => {
    const s = quiet();
    expect(say(s, { type: 'post', kind: 'tower', x: 150, z: 60 })).toMatch(/scouted/);
    expect(s.finance.cash).toBe(100000);
  });
  it('there is no fog, no guard and no rival in a peaceful valley', () => {
    const s = newGame(SEED);
    expect(canSee(s, 180, 180)).toBe(true);
    expect(s.frontier.rivals).toHaveLength(0);
    expect(s.frontier.units).toHaveLength(0);
    expect(say(s, { type: 'hire', kind: 'marshal' })).toMatch(/peace/);
    runTicks(s, 40 * TPD);
    expect(s.frontier.units).toHaveLength(0);
    expect(s.frontier.outcome).toBeNull();
  });
});

describe('riding across the valley', () => {
  it('a trail to the far bank crosses the river at a ford', () => {
    const s = war(), way = findTrail(s, { x: s.city.x + 8, z: s.city.z }, { x: 118, z: 106 })!;
    expect(way.length).toBeGreaterThan(1);
    let wet = 0;                                       // no track laid yet, so there is no bridge to use
    let from = { x: s.city.x + 8, z: s.city.z };
    for (const p of way) {
      const n = Math.max(1, Math.ceil(Math.hypot(p.x - from.x, p.z - from.z) * 4));
      for (let i = 0; i <= n; i++) {
        const cx = Math.floor(from.x + ((p.x - from.x) * i) / n), cz = Math.floor(from.z + ((p.z - from.z) * i) / n);
        if (s.water[ci(cx, cz)]) { wet++; expect(isFordRow(cz), `wet at ${cx},${cz}`).toBe(true); }
      }
      from = p;
    }
    expect(wet).toBeGreaterThan(0);
    expect(FORDS.length).toBe(3);
  });
  it('every town, seat and hideout can be ridden to on every seed offered', () => {
    for (const seed of [SEED, 7, 4242, 9001]) {
      const s = newGame(seed, { mode: 'war', difficulty: 2 }), f = s.frontier;
      for (const p of [...f.towns, ...f.hideouts, ...f.rivals]) expect(findTrail(s, { x: s.city.x + 8, z: s.city.z }, { x: p.x + 3, z: p.z + 3 }), `seed ${seed}: ${p.x},${p.z}`).not.toBeNull();
    }
  });
});

describe('the company guard', () => {
  it('hiring costs money, takes days and is limited by bunks', () => {
    const s = quiet(), had = guardOf(s).length;
    must(s, { type: 'hire', kind: 'marshal' });
    expect(s.finance.cash).toBe(100000 - UNITS.marshal.cost);
    expect(guardOf(s)).toHaveLength(had);
    runTicks(s, Math.ceil(UNITS.marshal.train * TPD) + 1);
    expect(guardOf(s)).toHaveLength(had + 1);
    while (guardOf(s).length + s.frontier.hires.length < beds(s)) must(s, { type: 'hire', kind: 'scout' });
    const cash = s.finance.cash;
    expect(say(s, { type: 'hire', kind: 'scout' })).toBeTruthy();
    expect(s.finance.cash).toBe(cash);
  });
  it('a hire called off is refunded and leaves the bunk free', () => {
    const s = quiet();
    must(s, { type: 'hire', kind: 'marshal' });
    must(s, { type: 'cancelHire', id: s.frontier.hires[0].id });
    expect(s.frontier.hires).toHaveLength(0);
    expect(s.finance.cash).toBe(100000);
  });
  it('orders to people who do not work here, or to nowhere, are refused', () => {
    const s = quiet(), foe = put(s, OUTLAW, 'outlaw', 60, 100);
    expect(say(s, { type: 'order', units: [foe.id], order: 'move', x: 50, z: 100 })).toBeTruthy();
    expect(say(s, { type: 'order', units: [], order: 'move', x: 50, z: 100 })).toBeTruthy();
    expect(say(s, { type: 'order', units: [guardOf(s)[0].id], order: 'ride', train: 999 })).toBeTruthy();
  });
  it('four marshals beat two outlaws, and somebody comes out of it a veteran', () => {
    const s = quiet();
    const men = [0, 1, 2, 3].map((i) => put(s, PLAYER, 'marshal', 60 + i, 104));
    const foes = [put(s, OUTLAW, 'outlaw', 70, 100), put(s, OUTLAW, 'outlaw', 71, 101)];
    must(s, { type: 'order', units: men.map((u) => u.id), order: 'hunt', x: 70, z: 100 });
    expect(runUntil(s, () => !s.frontier.units.some((u) => foes.includes(u)), 12)).toBe(true);
    expect(s.frontier.units.filter((u) => men.includes(u)).length).toBeGreaterThanOrEqual(3);
    expect(s.frontier.tally.felled).toBe(2);
    expect(men.reduce((a, u) => a + u.kills, 0)).toBe(2);
  });
  it('each kind has its prey: guns cut down riders, powder breaks guns, marshals ride down powder', () => {
    const duel = (a: UnitKind, na: number, b: UnitKind, nb: number) => {
      const s = quiet(); s.frontier.units = [];
      const A = Array.from({ length: na }, (_, i) => put(s, PLAYER, a, 60 + i, 104)), B = Array.from({ length: nb }, (_, i) => put(s, 1, b, 64 + i, 104));
      must(s, { type: 'order', units: A.map((u) => u.id), order: 'hunt', x: 64, z: 104 });
      const up = (l: Unit[]) => s.frontier.units.filter((u) => l.includes(u)).length;
      runUntil(s, () => !up(A) || !up(B), 20);
      return up(A) > 0 && up(B) === 0;
    };
    expect(duel('gatling', 1, 'marshal', 2)).toBe(true);
    expect(duel('marshal', 2, 'powder', 2)).toBe(true);
    expect(duel('marshal', 1, 'gatling', 1)).toBe(false);
    // laid beside the wagon, a charge does four times a marshal's harm to it
    expect(UNITS.powder.dps * UNITS.powder.vs.gatling!).toBeGreaterThan(UNITS.marshal.dps);
  });
  it('a blockhouse goes up in days, faster with a gang, and fires on whoever comes near', () => {
    const days = (gang: boolean) => {
      const s = quiet(); s.frontier.units = [];
      let at: { x: number; z: number } | null = null;
      for (let x = 48; x < 60 && !at; x++) for (let z = 100; z < 112 && !at; z++) if (!say(s, { type: 'post', kind: 'blockhouse', x, z })) at = { x, z };
      expect(at).not.toBeNull();
      if (gang) put(s, PLAYER, 'gang', at!.x + 2, at!.z);
      const t = s.tick; runUntil(s, () => s.frontier.posts[0].built >= 1, 10);
      return { s, at: at!, took: (s.tick - t) / TPD };
    };
    const alone = days(false), helped = days(true);
    expect(helped.took).toBeLessThan(alone.took * 0.6);
    const { s, at } = alone, foe = put(s, OUTLAW, 'outlaw', at.x + 5, at.z);
    expect(runUntil(s, () => !s.frontier.units.includes(foe), 5)).toBe(true);
  });
});

describe('a cut line', () => {
  const built = () => { const { s } = startLine(SEED, 45000, WAR); for (const r of s.frontier.rivals) r.raidAt = 1e9; for (const h of s.frontier.hideouts) h.raidAt = 1e9; finishLine(s); openMine(s); s.finance.cash = 50000; return s; };
  it('stops the trains and is mended by the company in time, or by a gang much sooner', () => {
    const slow = built(), fast = built();
    for (const s of [slow, fast]) { cutEdge(s, s.edges[0], Math.floor(s.edges[0].pts.length / 2)); expect(s.edges[0].cut).toBeTruthy(); }
    const e = fast.edges[0], p = e.pts[e.cut!.i], gang = put(fast, PLAYER, 'gang', p.x + 6, p.z);
    must(fast, { type: 'order', units: [gang.id], order: 'repair', target: { k: 'track', id: e.id, i: e.cut!.i } });
    const time = (s: GameState) => { const t = s.tick; expect(runUntil(s, () => !s.edges[0].cut, STRUCT.cutDays + 6)).toBe(true); return s.tick - t; };
    expect(time(fast)).toBeLessThan(time(slow) * 0.6);
  });
  it('a wrecked mine produces nothing until it is put back up', () => {
    const s = built(), m = s.mines[0];
    strike(s, 1, { k: 'mine', id: m.id }, 1e6);
    expect(m.wrecked).toBe(true);
    const made = m.producedTotal; runTicks(s, TPD);
    expect(m.producedTotal).toBe(made);
    expect(runUntil(s, () => !m.wrecked, 60)).toBe(true);
    const from = m.producedTotal; runTicks(s, 4 * TPD);
    expect(m.producedTotal).toBeGreaterThan(from);
  });
});

describe('ways to win', () => {
  it('breaking every seat wins by conquest and hands over what was standing', () => {
    const s = quiet(2); runTicks(s, 1);
    for (const r of s.frontier.rivals) strike(s, PLAYER, { k: 'hq', id: r.id }, 1e6);
    runTicks(s, TPD + 1);
    expect(s.frontier.outcome).toMatchObject({ won: true, how: 'conquest', by: PLAYER });
    expect(s.frontier.rivals.every((r) => r.fallen === 'broken')).toBe(true);
    expect(s.frontier.towns.map((t) => t.name)).toEqual(expect.arrayContaining(['Ransom', 'Harrow']));
    expect(s.frontier.units.some((u) => u.faction === 1 || u.faction === 2)).toBe(false);
  });
  it('fifty-one percent buys a rival outright, a block at a time as stock comes to market', () => {
    const s = quiet(); s.finance.cash = 5e6; const r = rivalById(s, 1)!;
    expect(quote(s, r).pct).toBe(SHARES.block);
    must(s, { type: 'buyShares', rival: 1 });
    expect(say(s, { type: 'buyShares', rival: 1 })).toMatch(/until day/);
    s.day = 400; expect(onMarket(s)).toBe(100);
    let last = 0;
    while (!r.fallen) { const q = quote(s, r); if (r.shares + q.pct < SHARES.control) { expect(q.price).toBeGreaterThan(last); last = q.price; } must(s, { type: 'buyShares', rival: 1 }); }
    expect(r.fallen).toBe('bought');
    runTicks(s, TPD + 1);
    expect(s.frontier.outcome).toMatchObject({ won: true, how: 'buyout' });
  });
  it('buying and selling the same stock always loses money', () => {
    const s = quiet(), r = rivalById(s, 1)!, cash = s.finance.cash;
    must(s, { type: 'buyShares', rival: 1 });
    expect(saleValue(r)).toBeLessThan(cash - s.finance.cash);
    must(s, { type: 'sellShares', rival: 1 });
    expect(s.finance.cash).toBeLessThan(cash);
    expect(say(s, { type: 'sellShares', rival: 1 })).toBeTruthy();
    expect(worthOf(r)).toBeGreaterThan(0);
  });
  it('holding most of the valley for thirty days signs the charter, for whoever holds it', () => {
    for (const who of [PLAYER, 1]) {
      const s = quiet();
      s.deposits.forEach((d) => { if (d.id !== s.deposits[0].id) d.remaining = 0; });
      const hold = () => { for (const t of s.frontier.towns) { t.holder = who; t.support = { [PLAYER]: 0, 1: 0, [who]: 90 }; } };
      hold(); runTicks(s, TPD + 1);
      expect(standings(s).find((r) => r.id === who)!.pct).toBeGreaterThanOrEqual(60);
      expect(s.frontier.outcome).toBeNull();
      expect(runUntil(s, () => { hold(); return !!s.frontier.outcome; }, 32)).toBe(true);
      expect(s.frontier.outcome).toMatchObject({ how: 'charter', by: who, won: who === PLAYER });
      const at = s.frontier.outcome!.day; runTicks(s, 3 * TPD);
      expect(s.frontier.outcome!.day).toBe(at);        // the game may go on; the verdict does not change
    }
  });
  it('an absorbed company leaves nothing behind that points at it', () => {
    const s = war(2); runTicks(s, 120 * TPD);
    const r = rivalById(s, 1)!, mines = r.mines.length;
    expect(r.lines.length).toBeGreaterThan(0);
    const had = s.mines.length; absorb(s, r, 'broken');
    expect(s.mines.length).toBe(had + mines);
    expect(s.deposits.some((d) => d.holder === 1)).toBe(false);
    const ids = new Set(s.nodes.map((n) => n.id));
    for (const e of s.edges) { expect(ids.has(e.a)).toBe(true); expect(ids.has(e.b)).toBe(true); }
    updateFog(s); runTicks(s, 10 * TPD);
  });
});

it('the known country is the size of the map', () => expect(war().frontier.explored.length).toBe(WORLD.size * WORLD.size));
it('the barons keep to their own colours and seats', () => { expect(new Set(RIVALS.map((r) => r.color)).size).toBe(RIVALS.length); });
