import { WORLD } from '../config';
import { canAfford, note, shortfall, spend } from '../economy';
import { fail, ok, type GameState, type Result } from '../types';
import { GUARD, STRUCT, UNITS } from './config';
import { hasSeen } from './fog';
import { hostile, mark, roll, sameRef, trainSpot } from './refs';
import { damageOf, mendEdge, strike } from './strike';
import { findTrail, footing, ground } from './trail';
import { OUTLAW, PLAYER, type Faction, type Order, type Ref, type Unit, type UnitKind } from './types';

const N = WORLD.size;
const FIRST = ['Ada', 'Amos', 'Belle', 'Caleb', 'Clara', 'Cole', 'Delia', 'Eli', 'Etta', 'Ezra', 'Flora', 'Gideon', 'Hattie', 'Ike', 'Jasper', 'Josie', 'Levi', 'Lottie', 'Mabel', 'Micah', 'Nell', 'Orrin', 'Pearl', 'Reuben', 'Ruth', 'Silas', 'Tess', 'Virgil', 'Willa', 'Zeke'];
const LAST = ['Abbott', 'Bell', 'Boone', 'Cade', 'Cobb', 'Cutter', 'Dunn', 'Fairley', 'Garrett', 'Hale', 'Holt', 'Kincaid', 'Lark', 'Maddox', 'McCall', 'Nash', 'Pike', 'Quill', 'Rusk', 'Shaw', 'Starr', 'Tate', 'Vance', 'Ward', 'Yates'];

export function addUnit(s: GameState, faction: Faction, kind: UnitKind, x: number, z: number, home: number): Unit {
  const at = footing(s, x, z), d = UNITS[kind];
  const u: Unit = {
    id: s.nextId++, faction, kind, name: `${FIRST[Math.floor(roll(s) * FIRST.length)]} ${LAST[Math.floor(roll(s) * LAST.length)]}`,
    x: at.x, z: at.z, px: at.x, pz: at.z, dir: roll(s) * 6.28, hp: d.hp, max: d.hp, order: { type: 'idle' }, path: [], ax: at.x, az: at.z,
    foe: null, cool: 0, kills: 0, rank: 0, aboard: null, loot: 0, home, fuse: 0, repath: 0,
  };
  s.frontier.units.push(u);
  return u;
}

// ───────────────────────────── the payroll ─────────────────────────────
export const beds = (s: GameState) => GUARD.beds + s.frontier.posts.filter((p) => p.faction === PLAYER && p.kind === 'camp' && p.built >= 1).length * GUARD.campBeds + (s.upgrades.agency ? GUARD.agencyBeds : 0);
export const guardOf = (s: GameState) => s.frontier.units.filter((u) => u.faction === PLAYER);
export const bedsUsed = (s: GameState) => guardOf(s).length + s.frontier.hires.length;
export const guardWages = (s: GameState) => guardOf(s).reduce((a, u) => a + UNITS[u.kind].wage, 0);

export function hire(s: GameState, kind: UnitKind, post: number | null): Result {
  const d = UNITS[kind];
  if (!d || kind === 'outlaw') return fail('Nobody of that description is for hire.');
  if (kind === 'gatling' && !s.upgrades.gatling_battery) return fail('The company has no Gatling battery. Order one under Works first.');
  if (bedsUsed(s) >= beds(s)) return fail(`Every bunk is taken (${beds(s)}). A company camp sleeps four more.`);
  if (post != null && !s.frontier.posts.some((p) => p.id === post && p.faction === PLAYER && p.kind === 'camp' && p.built >= 1)) post = null;
  if (!canAfford(s, d.cost)) return fail(shortfall(s, d.cost));
  spend(s, d.cost, 'guard');
  const total = d.train * (s.upgrades.agency ? 0.5 : 1);
  s.frontier.hires.push({ id: s.nextId++, kind, left: total, total, post });
  return ok();
}
export function cancelHire(s: GameState, id: number): Result {
  const f = s.frontier, i = f.hires.findIndex((h) => h.id === id);
  if (i < 0) return fail('That hire has already reported.');
  const d = UNITS[f.hires[i].kind];
  f.hires.splice(i, 1);
  // money not yet handed over goes back where it came from
  s.finance.cash += d.cost; const by = s.finance.period.by; by.guard = (by.guard ?? 0) - d.cost;
  s.finance.period.operating -= d.cost; s.finance.totals.operating -= d.cost; s.finance.today += d.cost;
  return ok();
}
export function dismiss(s: GameState, ids: number[]): Result {
  const f = s.frontier, before = f.units.length;
  f.units = f.units.filter((u) => u.faction !== PLAYER || !ids.includes(u.id));
  return f.units.length < before ? ok() : fail('Nobody to pay off.');
}
export function tickHires(s: GameState, dt: number) {
  const f = s.frontier;
  // one recruiting table at the terminal, and one at each camp
  const seen = new Set<number>();
  for (const h of f.hires.slice()) {
    const key = h.post ?? -1;
    if (seen.has(key)) continue;
    seen.add(key);
    h.left -= dt;
    if (h.left > 0) continue;
    f.hires.splice(f.hires.indexOf(h), 1);
    const p = h.post != null ? f.posts.find((q) => q.id === h.post) : null;
    const at = p ? { x: p.x + 1.8, z: p.z + 1.6 } : { x: s.city.x + 6.4, z: s.city.z + 4.6 };
    const n = guardOf(s).filter((u) => Math.hypot(u.x - at.x, u.z - at.z) < 4).length;
    const u = addUnit(s, PLAYER, h.kind, at.x + (n % 4) * 0.9, at.z + Math.floor(n / 4) * 0.9, 0);
    note(s, 'good', `${u.name}, ${UNITS[h.kind].name.toLowerCase()}, reports for duty${p ? ` at ${p.name}` : ''}.`);
  }
}

// ───────────────────────────── orders ─────────────────────────────
/** Places in a loose column around a point, nearest first. */
export function slot(i: number): { x: number; z: number } {
  if (i === 0) return { x: 0, z: 0 };
  let ring = 1, k = i - 1;
  while (k >= ring * 6) { k -= ring * 6; ring++; }
  const a = (k / (ring * 6)) * 6.2832 + ring * 0.4;
  return { x: Math.cos(a) * ring * GUARD.formation, z: Math.sin(a) * ring * GUARD.formation };
}
export function alight(s: GameState, u: Unit) {
  if (u.aboard == null) return;
  const p = trainSpot(s, u.aboard) ?? { x: s.city.x + 6, z: s.city.z + 4 }, at = footing(s, p.x + 0.8, p.z + 0.8);
  u.aboard = null; u.x = u.px = at.x; u.z = u.pz = at.z;
}
export function setOrder(s: GameState, u: Unit, o: Order, path?: Array<{ x: number; z: number }>) {
  if (o.type !== 'ride') alight(s, u);
  u.order = o; u.foe = o.type === 'attack' ? o.target : null; u.path = path ?? []; u.repath = 0; u.fuse = 0;
  if (o.type === 'idle') { u.ax = u.x; u.az = u.z; }
}
/** Send a party somewhere together: one trail is found and shared, and each rider ends in a place of their own. */
export function march(s: GameState, units: Unit[], x: number, z: number, type: 'move' | 'hunt'): boolean {
  if (!units.length) return false;
  let any = false;
  const lead: Array<{ u: Unit; path: Array<{ x: number; z: number }> }> = [];
  units.forEach((u, i) => {
    alight(s, u);
    const o = slot(i), to = footing(s, x + o.x, z + o.z);
    const near = lead.find((l) => Math.hypot(l.u.x - u.x, l.u.z - u.z) < 7);
    const path = near ? [...near.path.slice(0, -1), to] : findTrail(s, u, to);
    if (!path) return;
    if (!near) lead.push({ u, path });
    setOrder(s, u, { type, x: to.x, z: to.z }, path.map((p) => ({ ...p })));
    any = true;
  });
  return any;
}

export interface PlayerOrder { units: number[]; order: 'move' | 'hunt' | 'attack' | 'ride' | 'repair' | 'stop'; x?: number; z?: number; target?: Ref; train?: number }
export function command(s: GameState, c: PlayerOrder): Result {
  const units = guardOf(s).filter((u) => c.units.includes(u.id));
  if (!units.length) return fail('Nobody is listening.');
  switch (c.order) {
    case 'stop': for (const u of units) setOrder(s, u, { type: 'idle' }); return ok();
    case 'move': case 'hunt': {
      if (!Number.isFinite(c.x) || !Number.isFinite(c.z)) return fail('Point to where they should go.');
      return march(s, units, Math.max(0.5, Math.min(N - 0.5, c.x!)), Math.max(0.5, Math.min(N - 0.5, c.z!)), c.order) ? ok() : fail('There is no way there on horseback.');
    }
    case 'attack': {
      const m = mark(s, c.target ?? null);
      if (!m) return fail('There is nothing left to attack there.');
      if (!hostile(PLAYER, m.faction)) return fail('Those are our own people.');
      const armed = units.filter((u) => u.kind !== 'gang');
      if (!armed.length) return fail('A work gang carries shovels, not rifles.');
      for (const u of armed) setOrder(s, u, { type: 'attack', target: c.target! });
      return ok();
    }
    case 'ride': {
      const t = s.trains.find((q) => q.id === c.train);
      if (!t) return fail('No such train.');
      const riders = units.filter((u) => u.kind === 'marshal' || u.kind === 'scout');
      if (!riders.length) return fail('Only scouts and marshals ride the trains.');
      const aboard = guardOf(s).filter((u) => u.order.type === 'ride' && u.order.train === t.id && !riders.includes(u)).length;
      if (aboard >= 4) return fail('Four riders fill the caboose.');
      for (const u of riders.slice(0, 4 - aboard)) setOrder(s, u, { type: 'ride', train: t.id });
      return ok();
    }
    case 'repair': {
      const gangs = units.filter((u) => u.kind === 'gang');
      if (!gangs.length) return fail('Mending is a job for a work gang.');
      const job = c.target ?? nearestDamage(s, gangs[0], 400);
      if (!job) return fail('Nothing is broken.');
      for (const u of gangs) setOrder(s, u, { type: 'repair', target: job });
      return ok();
    }
  }
}

// ───────────────────────────── mending ─────────────────────────────
/** Everything of the player's that a gang could put right, with where it stands. */
export function damage(s: GameState): Array<{ ref: Ref; x: number; z: number; grave: number }> {
  const out: Array<{ ref: Ref; x: number; z: number; grave: number }> = [];
  for (const e of s.edges) if (e.cut) { const p = e.pts[e.cut.i]; out.push({ ref: { k: 'track', id: e.id, i: e.cut.i }, x: p.x, z: p.z, grave: 0 }); }
  for (const m of s.mines) if ((m.hp ?? STRUCT.works) < STRUCT.works) out.push({ ref: { k: 'mine', id: m.id }, x: m.x, z: m.z, grave: m.wrecked ? 4 : 12 });
  for (const m of s.mills) if ((m.hp ?? STRUCT.works) < STRUCT.works) out.push({ ref: { k: 'mill', id: m.id }, x: m.x, z: m.z, grave: m.wrecked ? 4 : 12 });
  for (const p of s.frontier.posts) if (p.faction === PLAYER && (p.built < 1 || p.hp < p.max)) out.push({ ref: { k: 'post', id: p.id }, x: p.x, z: p.z, grave: 10 });
  return out;
}
/** Put some of a works back together. It starts turning again at half strength; true once it is as good as new. */
export function mendWorks(s: GameState, w: { hp?: number; wrecked?: boolean }, by: number): boolean {
  w.hp = Math.min(STRUCT.works, (w.hp ?? STRUCT.works) + by);
  if (w.wrecked && w.hp >= STRUCT.works / 2) { delete w.wrecked; s.rev.structures++; }
  if (w.hp < STRUCT.works) return false;
  delete w.hp; return true;
}
function nearestDamage(s: GameState, u: Unit, reach: number): Ref | null {
  let best: Ref | null = null, bd = reach;
  for (const d of damage(s)) { const v = Math.hypot(d.x - u.x, d.z - u.z) + (reach > 100 ? 0 : d.grave * 0.2); if (v < bd) { bd = v; best = d.ref; } }
  return best;
}
function repair(s: GameState, u: Unit, dt: number, ref: Ref): boolean {
  const spot = damage(s).find((d) => sameRef(d.ref, ref));
  if (!spot) return false;
  const reach = ref.k === 'track' ? 1.3 : 2.5;
  if (Math.hypot(spot.x - u.x, spot.z - u.z) > reach) { approach(s, u, spot.x, spot.z, dt); return true; }
  u.path = []; u.dir = Math.atan2(spot.x - u.x, spot.z - u.z);
  if (ref.k === 'track') { const e = s.edges.find((q) => q.id === ref.id)!; e.cut!.fix += dt / 1.2; if (e.cut!.fix >= 1) { mendEdge(s, e); note(s, 'good', 'The line is whole again.'); } }
  else if (ref.k === 'post') { const p = s.frontier.posts.find((q) => q.id === ref.id)!; if (p.built >= 1) p.hp = Math.min(p.max, p.hp + GUARD.repairPerDay * dt); }
  else {
    if (mendWorks(s, (ref.k === 'mine' ? s.mines : s.mills).find((q) => q.id === ref.id)!, GUARD.repairPerDay * dt)) note(s, 'good', `The ${ref.k} is back in good order.`);
  }
  u.cool -= dt;
  if (u.cool <= 0) { u.cool = 0.5; s.events.push({ type: 'dig', x: spot.x, z: spot.z }); }
  return true;
}

// ───────────────────────────── riding and fighting ─────────────────────────────
function rideTo(s: GameState, u: Unit, x: number, z: number, dt: number) {
  const dx = x - u.x, dz = z - u.z, d = Math.hypot(dx, dz);
  if (d < 1e-4) return true;
  const g = ground(s, Math.floor(u.x), Math.floor(u.z));
  const v = UNITS[u.kind].speed * (u.loot > 0 ? 0.86 : 1) / Math.min(3, g === Infinity ? 2 : g);
  const m = Math.min(d, v * dt);
  u.x += (dx / d) * m; u.z += (dz / d) * m; u.dir = Math.atan2(dx, dz);
  return m >= d - 1e-6;
}
function follow(s: GameState, u: Unit, dt: number): boolean {
  if (!u.path.length) return true;
  if (rideTo(s, u, u.path[0].x, u.path[0].z, dt)) u.path.shift();
  return u.path.length === 0;
}
/** Close on a point that may itself be moving, finding a new trail only now and then. */
export function approach(s: GameState, u: Unit, x: number, z: number, dt: number) {
  const end = u.path[u.path.length - 1];
  if (s.tick >= u.repath && (!end || Math.hypot(end.x - x, end.z - z) > 1.2)) {
    u.repath = s.tick + 12 + (u.id % 5);
    u.path = findTrail(s, u, { x, z }) ?? [];
  }
  follow(s, u, dt);
}

/** The enemy worth shooting at from here. Riders look for riders; crews with powder look for something to blow up. */
function lookFor(s: GameState, u: Unit, reach: number, works: boolean): Ref | null {
  const f = s.frontier; let best: Ref | null = null, bd = Infinity;
  const consider = (ref: Ref, x: number, z: number, bias: number) => { const d = Math.hypot(x - u.x, z - u.z); if (d <= reach && d + bias < bd) { bd = d + bias; best = ref; } };
  const sapper = u.kind === 'powder';
  for (const o of f.units) if (o.aboard == null && hostile(u.faction, o.faction) && o.hp > 0) consider({ k: 'unit', id: o.id }, o.x, o.z, sapper && o.kind !== 'gatling' ? 5 : (UNITS[u.kind].vs[o.kind] ?? 1) > 1 ? -1 : 0);
  for (const p of f.posts) if (hostile(u.faction, p.faction)) consider({ k: 'post', id: p.id }, p.x, p.z, sapper ? -3 : p.kind === 'blockhouse' ? 1.5 : 4);
  if (works) {
    if (u.faction === PLAYER) {
      for (const h of f.hideouts) if (!h.dead) consider({ k: 'hideout', id: h.id }, h.x, h.z, 3);
      for (const r of f.rivals) if (!r.fallen) {
        consider({ k: 'hq', id: r.id }, r.x, r.z, 3);
        for (const m of r.mines) consider({ k: 'rmine', id: m.id }, m.x, m.z, 2);
        for (const l of r.lines) if (l.train && l.train.shop <= 0) { const m = mark(s, { k: 'rtrain', id: l.train.id }); if (m) consider({ k: 'rtrain', id: l.train.id }, m.x, m.z, 2); }
      }
    } else {
      for (const m of s.mines) if (!m.wrecked) consider({ k: 'mine', id: m.id }, m.x, m.z, 3);
      for (const m of s.mills) if (!m.wrecked) consider({ k: 'mill', id: m.id }, m.x, m.z, 3);
      if (u.faction !== OUTLAW) for (const t of s.trains) if (t.trip) { const p = trainSpot(s, t.id)!; consider({ k: 'train', id: t.id }, p.x, p.z, 1); }
      if (f.cityHp > 0) consider({ k: 'city', id: 0 }, s.city.x, s.city.z, 4);
    }
  }
  return best;
}

export function shoot(s: GameState, u: Unit, foe: Ref, m: NonNullable<ReturnType<typeof mark>>, dt: number) {
  u.dir = Math.atan2(m.x - u.x, m.z - u.z);
  u.cool -= dt;
  if (u.cool <= 0) { u.cool = u.kind === 'gatling' ? 0.16 : 0.32 + (u.id % 3) * 0.05; if (s.events.length < 400) s.events.push({ type: 'shot', x: u.x, z: u.z, tx: m.x, tz: m.z, heavy: u.kind === 'gatling' }); }
  strike(s, u.faction, foe, damageOf(s, u, m.works, m.unit) * dt, u);
  // whoever is shot at shoots back
  if (m.unit && !m.unit.foe && m.unit.aboard == null && m.unit.order.type === 'idle' && m.unit.kind !== 'gang') m.unit.foe = { k: 'unit', id: u.id };
}

function fightOrMove(s: GameState, u: Unit, dt: number) {
  const d = UNITS[u.kind], o = u.order;
  const watch = (s.tick + u.id) % 5 === 0;
  if (o.type === 'attack') {
    const m = mark(s, o.target);
    if (!m) { setOrder(s, u, { type: 'idle' }); return; }
    u.foe = o.target;
  } else if (watch && u.kind !== 'gang' && o.type !== 'move' && o.type !== 'flee') {
    const reach = o.type === 'hunt' ? Math.max(d.sight * 0.85, d.range + 1) : d.range + 3.5;
    const cur = mark(s, u.foe);
    // break off a chase that has gone too far from the post
    if (cur && o.type === 'idle' && Math.hypot(u.x - u.ax, u.z - u.az) > GUARD.leash) u.foe = null;
    else if (!cur || cur.works) u.foe = lookFor(s, u, reach, o.type === 'hunt' || u.faction !== PLAYER);
  }
  const m = mark(s, u.foe);
  if (!m) u.foe = null;
  if (m && u.foe) {
    const dist = Math.hypot(m.x - u.x, m.z - u.z);
    if (dist <= d.range + m.size) { if (o.type !== 'move') u.path = o.type === 'hunt' ? u.path : []; shoot(s, u, u.foe, m, dt); return; }
    if (o.type === 'attack' || o.type === 'hunt' || o.type === 'idle') {
      if (o.type === 'idle' && Math.hypot(u.x - u.ax, u.z - u.az) > GUARD.leash) { u.foe = null; }
      else { approach(s, u, m.x, m.z, dt); return; }
    }
  }
  if (o.type === 'move' || o.type === 'hunt') {
    if (!u.path.length && Math.hypot(o.x - u.x, o.z - u.z) > 1) { approach(s, u, o.x, o.z, dt); if (!u.path.length) setOrder(s, u, { type: 'idle' }); return; }
    if (follow(s, u, dt)) setOrder(s, u, { type: 'idle' });
  } else if (o.type === 'idle' && !u.foe && Math.hypot(u.x - u.ax, u.z - u.az) > 1.4) approach(s, u, u.ax, u.az, dt);
}

/** A rider aboard goes where the train goes and shoots at whoever comes near it. */
function rideAlong(s: GameState, u: Unit, train: number, dt: number) {
  const t = s.trains.find((q) => q.id === train), at = trainSpot(s, train);
  if (!t || !at) { setOrder(s, u, { type: 'idle' }); return; }
  if (u.aboard == null) {
    const home = s.stations[0], goal = t.trip ? home : at;
    if (!t.shop && Math.hypot(at.x - u.x, at.z - u.z) < 2.6) { u.aboard = train; u.path = []; }
    else if (Math.hypot(goal.x - u.x, goal.z - u.z) > 1.8) approach(s, u, goal.x, goal.z, dt);
    return;
  }
  u.x = at.x; u.z = at.z; u.ax = at.x; u.az = at.z;
  if (t.shop) { alight(s, u); u.order = { type: 'ride', train }; return; }
  if ((s.tick + u.id) % 4 === 0 || !mark(s, u.foe)) u.foe = lookFor(s, u, UNITS[u.kind].range + 1.5, false);
  const m = mark(s, u.foe);
  if (m && Math.hypot(m.x - u.x, m.z - u.z) <= UNITS[u.kind].range + 1.5 + m.size) shoot(s, u, u.foe!, m, dt);
}

export type Extra = (s: GameState, u: Unit, dt: number) => boolean;
/** One tick of everybody on horseback or on foot. `extra` handles what only outlaws do. */
export function tickUnits(s: GameState, dt: number, extra: Extra) {
  const f = s.frontier;
  for (const u of f.units) { u.px = u.x; u.pz = u.z; }
  for (const u of f.units.slice()) {
    if (u.hp <= 0) continue;
    if (u.order.type === 'ride') { rideAlong(s, u, u.order.train, dt); continue; }
    if (extra(s, u, dt)) continue;
    if (u.order.type === 'repair') { if (!repair(s, u, dt, u.order.target)) setOrder(s, u, { type: 'idle' }); continue; }
    if (u.kind === 'gang' && u.order.type === 'idle' && (s.tick + u.id) % 10 === 0) { const job = nearestDamage(s, u, 30); if (job) { setOrder(s, u, { type: 'repair', target: job }); continue; } }
    fightOrMove(s, u, dt);
  }
  elbowRoom(s, dt);
  mendRiders(s, dt);
}

/** Nobody stands on anybody's boots: riders at rest ease apart. */
function elbowRoom(s: GameState, dt: number) {
  const us = s.frontier.units;
  for (let i = 0; i < us.length; i++) {
    const a = us[i]; if (a.aboard != null) continue;
    for (let j = i + 1; j < us.length; j++) {
      const b = us[j]; if (b.aboard != null) continue;
      const dx = b.x - a.x, dz = b.z - a.z;
      if (Math.abs(dx) > 0.75 || Math.abs(dz) > 0.75) continue;
      const d = Math.hypot(dx, dz);
      if (d >= 0.75) continue;
      const push = ((0.75 - d) / 2) * Math.min(1, dt * 9), nx = d > 1e-3 ? dx / d : Math.cos(a.id), nz = d > 1e-3 ? dz / d : Math.sin(a.id);
      for (const [u, k] of [[a, -1], [b, 1]] as Array<[Unit, number]>) {
        const x = u.x + nx * push * k, z = u.z + nz * push * k;
        if (ground(s, Math.floor(x), Math.floor(z)) < Infinity) { u.x = x; u.z = z; if (u.order.type === 'idle' && !u.foe && Math.hypot(x - u.ax, z - u.az) < 1.6) { u.ax = x; u.az = z; } }
      }
    }
  }
}

function mendRiders(s: GameState, dt: number) {
  const f = s.frontier, surgeon = !!s.upgrades.surgeon;
  for (const u of f.units) {
    if (u.hp >= u.max || u.foe) continue;
    let rate = 0;
    if (u.faction === PLAYER) {
      const bed = Math.hypot(u.x - s.city.x, u.z - s.city.z) < 11 || f.posts.some((p) => p.faction === PLAYER && p.kind === 'camp' && p.built >= 1 && Math.hypot(p.x - u.x, p.z - u.z) < 6);
      rate = bed ? GUARD.healPerDay * (surgeon ? 2 : 1) : surgeon ? GUARD.fieldHeal : 0;
    } else if (u.faction === OUTLAW) { const h = f.hideouts.find((q) => q.id === u.home); rate = h && !h.dead && Math.hypot(h.x - u.x, h.z - u.z) < 5 ? 20 : 0; }
    else { const r = f.rivals.find((q) => q.id === u.faction); rate = r && Math.hypot(r.x - u.x, r.z - u.z) < 10 ? 24 : 0; }
    u.hp = Math.min(u.max, u.hp + rate * dt);
  }
}
/** Refuse to place or plan anything on ground nobody has seen. */
export const unseen = (s: GameState, x: number, z: number) => !hasSeen(s, x, z);
