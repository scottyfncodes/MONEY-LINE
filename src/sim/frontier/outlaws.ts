import { COMMODITIES, type CommodityId } from '../config';
import { note, price } from '../economy';
import { cargoTons } from '../trains';
import type { GameState, Train } from '../types';
import { WORLD } from '../config';
import { GUARD, OUTLAWS } from './config';
import { dif, hostile, mark, roll, trainSpot } from './refs';
import { alarm, strike } from './strike';
import { addUnit, approach, setOrder, shoot, slot } from './units';
import { findTrail } from './trail';
import { OUTLAW, type Hideout, type Unit } from './types';

const ROB_REACH = 2.7, WAIT_DAYS = 16;

/** The robbers, if any, who have a train stopped. */
export const robbersOf = (s: GameState, train: number) => s.frontier.units.filter((u) => u.order.type === 'rob' && u.order.train === train);
export const heldUp = (s: GameState, t: Train) => s.frontier.mode === 'war' && robbersOf(s, t.id).some((u) => { const p = trainSpot(s, t.id)!; return Math.hypot(p.x - u.x, p.z - u.z) < ROB_REACH + 1.5; });

function muster(s: GameState, h: Hideout) {
  const f = s.frontier;
  // lie in wait where a working line passes closest to home
  let best: { x: number; z: number } | null = null, bd = Infinity;
  for (const t of s.trains) {
    if (t.dest == null && !t.trip) continue;
    const pts = t.trip?.pts ?? [];
    for (let i = 8; i < pts.length - 8; i += 3) {
      const p = pts[i], d = Math.hypot(p.x - h.x, p.z - h.z) + Math.max(0, 14 - Math.hypot(p.x - s.city.x, p.z - s.city.z)) * 8 + roll(s) * 14;
      if (d < bd && !f.posts.some((q) => q.faction === 0 && q.kind === 'blockhouse' && Math.hypot(q.x - p.x, q.z - p.z) < 9)) { bd = d; best = { x: p.x, z: p.z }; }
    }
  }
  if (!best) { h.raidAt = s.day + 6; return; }
  const n = dif(s).gangSize + (s.day > 220 ? 1 : 0) + (s.day > 380 ? 1 : 0);
  const path = findTrail(s, h, best);
  if (!path) { h.raidAt = s.day + 12; return; }
  for (let i = 0; i < n; i++) {
    const o = slot(i), u = addUnit(s, OUTLAW, 'outlaw', h.x + o.x + 1.5, h.z + o.z, h.id);
    setOrder(s, u, { type: 'rob', train: -1, done: 0 }, path.map((p) => ({ ...p })));
    u.ax = best.x + o.x; u.az = best.z + o.z;
    u.repath = s.tick + 20 * WAIT_DAYS;
  }
  h.raidAt = s.day + dif(s).outlawEvery + Math.floor(roll(s) * 10);
  if (s.upgrades.telegraph) { s.events.push({ type: 'alarm', x: best.x, z: best.z, text: `Riders from the ${h.name} are out. They mean to stop a train here.`, grave: false }); }
}

export function tickOutlaws(s: GameState) {
  const f = s.frontier;
  for (const h of f.hideouts) {
    if (h.dead) continue;
    if (s.tick % 20 === h.id) h.bounty = Math.min(OUTLAWS.maxBounty, OUTLAWS.bounty + OUTLAWS.bountyPerDay * s.day);
    const guards = f.units.filter((u) => u.home === h.id && u.faction === OUTLAW && (u.order.type === 'idle' || u.order.type === 'attack'));
    if (guards.length < OUTLAWS.guards && (s.tick <= 1 || s.tick % 320 === h.id)) for (let i = guards.length; i < OUTLAWS.guards; i++) addUnit(s, OUTLAW, 'outlaw', h.x + (i ? -1.6 : 1.6), h.z + 1.4, h.id);
    // the whole camp turns out when anybody rides in
    if (s.tick % 6 === 0) { const near = f.units.find((u) => hostile(OUTLAW, u.faction) && u.aboard == null && Math.hypot(u.x - h.x, u.z - h.z) < OUTLAWS.wakeRadius); if (near) for (const g of guards) if (!g.foe) g.foe = { k: 'unit', id: near.id }; }
    if (s.day >= h.raidAt && s.stats.firstSale) muster(s, h);
  }
}

/** What only robbers do: wait by the line, stop a train, and run for home with the strongbox. */
export function outlawTurn(s: GameState, u: Unit, dt: number): boolean {
  if (u.faction !== OUTLAW) return false;
  const f = s.frontier, o = u.order;
  if (o.type === 'flee') {
    const h = f.hideouts.find((q) => q.id === u.home && !q.dead);
    const to = h ?? { x: u.x < WORLD.size / 2 ? 3 : WORLD.size - 3, z: u.z };
    if (Math.hypot(to.x - u.x, to.z - u.z) < 3) {
      if (h && u.loot > 0) h.loot += u.loot;
      f.units.splice(f.units.indexOf(u), 1);
      return true;
    }
    const foe = mark(s, u.foe);
    if (foe && Math.hypot(foe.x - u.x, foe.z - u.z) < 3.4 && u.loot === 0) shoot(s, u, u.foe!, foe, dt); else approach(s, u, to.x, to.z, dt);
    return true;
  }
  if (o.type !== 'rob') return false;
  // anybody who comes shooting is dealt with first
  const threat = f.units.find((q) => hostile(OUTLAW, q.faction) && Math.hypot(q.x - u.x, q.z - u.z) < 4.2);
  if (threat && threat.aboard == null) { u.foe = { k: 'unit', id: threat.id }; const m = mark(s, u.foe); if (m) { shoot(s, u, u.foe, m, dt); return true; } }
  if (o.train >= 0) {
    const t = s.trains.find((q) => q.id === o.train), p = t && t.trip && !t.shop ? trainSpot(s, t.id) : null;
    if (!t || !p) { setOrder(s, u, { type: 'flee' }); return true; }
    if (Math.hypot(p.x - u.x, p.z - u.z) > 1.4) approach(s, u, p.x, p.z, dt);
    if (Math.hypot(p.x - u.x, p.z - u.z) > ROB_REACH) return true;
    const guards = f.units.some((q) => q.aboard === t.id);
    if (!guards) o.done += dt;
    u.cool -= dt;
    if (u.cool <= 0) { u.cool = 0.4; s.events.push({ type: 'shot', x: u.x, z: u.z, tx: p.x, tz: p.z, heavy: false }); }
    if (o.done >= OUTLAWS.robDays) rob(s, t, p);
    return true;
  }
  if (u.path.length || Math.hypot(u.ax - u.x, u.az - u.z) > 1) { if (u.path.length) { const n = u.path[0]; if (step(s, u, n.x, n.z, dt)) u.path.shift(); } else step(s, u, u.ax, u.az, dt); }
  for (const t of s.trains) if (t.trip && t.phase === 'inbound' && cargoTons(t) > 0.5) {
    const p = trainSpot(s, t.id)!;
    if (Math.hypot(p.x - u.x, p.z - u.z) < ROB_REACH) {
      for (const q of f.units) if (q.order.type === 'rob' && q.order.train < 0 && q.home === u.home) { q.order = { type: 'rob', train: t.id, done: 0 }; q.path = []; q.repath = 0; }
      f.alarmAt = -99; alarm(s, p.x, p.z, `${t.name} is being held up.`, true);
      note(s, 'bad', `Outlaws have stopped ${t.name}. Get riders there before they empty the strongbox.`);
      return true;
    }
  }
  if (s.tick >= u.repath) setOrder(s, u, { type: 'flee' });
  return true;
}
function step(s: GameState, u: Unit, x: number, z: number, dt: number) {
  const keep = u.repath; u.repath = Infinity;           // stay on the trail already found: `repath` is this party's patience
  const path = u.path; u.path = [{ x, z }];
  approach(s, u, x, z, dt);
  const there = u.path.length === 0;
  u.path = path; u.repath = keep;
  return there;
}

function rob(s: GameState, t: Train, at: { x: number; z: number }) {
  const party = robbersOf(s, t.id);
  let value = 0; const parts: string[] = [];
  for (const [c, q] of Object.entries(t.cargo) as Array<[CommodityId, number]>) if (q > 0) {
    value += q * price(s, c, s.day) * OUTLAWS.share; t.cargo[c] = q * (1 - OUTLAWS.share);
    parts.push(COMMODITIES[c].name.toLowerCase());
  }
  value = Math.round(value);
  s.frontier.tally.robbed += value;
  party.forEach((u) => { u.loot = Math.round(value / party.length); setOrder(s, u, { type: 'flee' }); });
  note(s, 'bad', `${t.name} was robbed of $${value.toLocaleString('en-US')} in ${parts.join(' and ')}. Ride the thieves down before they reach their camp and the money is still yours.`);
  s.events.push({ type: 'alarm', x: at.x, z: at.z, text: 'The robbers are running with the strongbox.', grave: true });
}

/** Messengers in an armoured express car shoot back at whoever troubles the train. */
export function tickMessengers(s: GameState, dt: number) {
  if (!s.upgrades.express_guard) return;
  for (const t of s.trains) {
    if (!t.trip || t.shop) continue;
    const p = trainSpot(s, t.id)!;
    const u = s.frontier.units.find((q) => hostile(0, q.faction) && Math.hypot(q.x - p.x, q.z - p.z) < 4.2);
    if (!u) continue;
    if (s.tick % 6 === 0) s.events.push({ type: 'shot', x: p.x, z: p.z, tx: u.x, tz: u.z, heavy: false });
    strike(s, 0, { k: 'unit', id: u.id }, GUARD.messengers * 2 * dt);
  }
}
