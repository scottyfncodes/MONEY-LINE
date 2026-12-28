import { suggestRoute } from '../autoroute';
import { RESOURCES, TRACK } from '../config';
import { note, price } from '../economy';
import { fellTrees } from '../facilities';
import { earthworkAt } from '../rail';
import { DEFAULT_ROUTE_OPTIONS, cumulative, planRoute } from '../route';
import { heightAt, padRelief, padWet, recomputeLocks } from '../terrain';
import { K_BRIDGE, K_TUNNEL, type GameState } from '../types';
import { GUARD, POSTS, RIVAL, STRUCT, UNITS, rivalDef } from './config';
import { canSee, hasSeen } from './fog';
import { placePost } from './posts';
import { dif, mark, roll } from './refs';
import { trainArrives } from './towns';
import { OUTLAW, PLAYER, type Ref, type Rival, type RivalLine, type Unit, type UnitKind } from './types';
import { addUnit, march, setOrder, slot } from './units';

/** Raise the money and the men for one company, and move its trains. Everything it builds it pays for out of its own till. */
export function tickRivals(s: GameState, dt: number) {
  for (const r of s.frontier.rivals) {
    if (r.fallen) continue;
    const gain = (v: number) => { r.cash += v; r.today += v; };
    gain(dif(s).stipend * dt);
    for (const l of r.lines) tickLine(s, r, l, dt, gain);
    for (const m of r.mines) {
      const d = s.deposits.find((q) => q.id === m.dep)!;
      const out = Math.max(0, Math.min(RIVAL.mineRate * dt, d.remaining, 160 - m.stock));
      m.stock += out; d.remaining -= out;
      if (m.hp < m.max) m.hp = Math.min(m.max, m.hp + 8 * dt);
    }
    if (r.hp < r.max && !besieged(s, r.x, r.z)) r.hp = Math.min(r.max, r.hp + 14 * dt);
    if (s.tick % 10 === r.id) { defend(s, r); marchRaid(s, r); if (!r.met) meet(s, r); }
    if (s.day >= r.thinkAt) { r.thinkAt = s.day + RIVAL.thinkDays; think(s, r); }
  }
}
export function dailyRivals(s: GameState) {
  for (const r of s.frontier.rivals) {
    if (r.fallen) continue;
    const force = forceOf(s, r);
    const costs = force.reduce((a, u) => a + UNITS[u.kind].wage, 0) + r.mines.length * 70 + r.lines.reduce((a, l) => a + (l.done ? l.length * TRACK.maintenance : 0), 0);
    r.cash -= costs; r.today -= costs;
    r.income = r.income * 0.92 + r.today * 0.08; r.today = 0;
    if (r.cash < 0) { r.cash = 0; if (force.length > 2 && s.day % 5 === 0) s.frontier.units.splice(s.frontier.units.indexOf(force[force.length - 1]), 1); }
    r.anger = Math.max(0, r.anger - 0.012);
    // a baron with money in the bank builds himself a house on Nob Hill
    if (r.cash > RIVAL.hoard) r.cash -= (r.cash - RIVAL.hoard) * 0.03;
  }
}
export const forceOf = (s: GameState, r: Rival) => s.frontier.units.filter((u) => u.faction === r.id);
const besieged = (s: GameState, x: number, z: number, reach = 11) => s.frontier.units.some((u) => u.faction === PLAYER && Math.hypot(u.x - x, u.z - z) < reach);
const wire = (s: GameState, r: Rival, key: string, text: string) => { if (r.wires[key] != null) return; r.wires[key] = s.day; s.events.push({ type: 'wire', from: r.id, text }); note(s, 'info', `Telegram from ${rivalDef(r.id).baron}: “${text.replace(/ STOP$/, '').replace(/ STOP /g, '. ').toLowerCase().replace(/(^|\. )([a-z])/g, (_m, a, b) => a + b.toUpperCase())}.”`); };

function meet(s: GameState, r: Rival) {
  const seen = hasSeen(s, r.x, r.z) || forceOf(s, r).some((u) => canSee(s, u.x, u.z)) || r.mines.some((m) => canSee(s, m.x, m.z)) || r.lines.some((l) => l.pts.some((p, i) => i % 8 === 0 && i <= l.applied && canSee(s, p.x, p.z)));
  if (!seen) return;
  r.met = true;
  wire(s, r, 'met', r.id === 1 ? 'SO YOU ARE THE GOLD PEOPLE STOP I HAD PICTURED SOMETHING LARGER STOP KEEP TO YOUR SIDE OF THE RIVER STOP VANE STOP'
    : 'I HAVE BURIED THREE HUSBANDS AND TWO RAILROADS STOP DO CALL IN IF YOU ARE PASSING STOP A HARROW STOP');
}

// ───────────────────────────── track and trains ─────────────────────────────
function tickLine(s: GameState, r: Rival, l: RivalLine, dt: number, gain: (v: number) => void) {
  if (!l.done) {
    const at = l.pts[Math.min(l.pts.length - 1, l.applied + 1)];
    if (besieged(s, at.x, at.z, 6)) return;       // the graders have gone home until the shooting stops
    l.progress = Math.min(l.length, l.progress + dif(s).buildSpeed * (at.k === K_BRIDGE ? 0.5 : at.k === K_TUNNEL ? 0.25 : 1) * dt);
    while (l.applied + 1 < l.pts.length && l.cum[l.applied + 1] <= l.progress + 1e-6) { l.applied++; earthworkAt(s, l.pts[l.applied], true); }
    if (l.progress >= l.length - 1e-6) opened(s, r, l);
    return;
  }
  if (l.cut) {
    const p = l.pts[l.cut.i];
    if (!besieged(s, p.x, p.z, 6)) l.cut.fix += dt / RIVAL.fixDays;
    if (l.cut.fix >= 1) { delete l.cut; s.frontier.fogRev++; gain(-STRUCT.cutCost); }
  }
  const t = l.train; if (!t) return;
  t.prev = t.dist;
  if (t.shop > 0) { t.shop -= dt; return; }
  if (t.wait > 0) { t.wait -= dt; return; }
  const mine = l.dep != null ? r.mines.find((m) => m.dep === l.dep) : null;
  if (t.dir === 1 && t.dist >= l.length - 1e-6) {
    if (mine) {
      const q = Math.min(RIVAL.trainLoad - t.load, mine.stock, 70 * dt); mine.stock -= q; t.load += q;
      if (t.load < RIVAL.trainLoad - 0.5) return;
    } else if (l.town != null) { t.load = RIVAL.expressLoad; t.wait = 1.5; const town = s.frontier.towns.find((q) => q.id === l.town); if (town) trainArrives(s, town, r.id); }
    else return;
    t.dir = -1;
  } else if (t.dir === -1 && t.dist <= 1e-6) {
    if (t.load > 0) {
      const d = l.dep != null ? s.deposits.find((q) => q.id === l.dep)! : null;
      gain(d ? t.load * price(s, RESOURCES[d.resource].ore, s.day) * d.grade * RIVAL.oreYield : t.load * price(s, 'express', s.day) * 0.7);
      t.load = 0; t.wait = 1; t.dir = 1; return;
    }
    t.dir = 1;
  }
  const stopAt = l.cut ? l.cum[l.cut.i] : null;
  let next = t.dist + t.dir * RIVAL.trainSpeed * dt;
  if (stopAt != null && ((t.dir === 1 && t.dist < stopAt && next > stopAt - 1) || (t.dir === -1 && t.dist > stopAt && next < stopAt + 1))) next = t.dist;
  t.dist = Math.max(0, Math.min(l.length, next));
}
function opened(s: GameState, r: Rival, l: RivalLine) {
  l.done = true; s.frontier.fogRev++;
  l.train = { id: s.nextId++, dist: 0, prev: 0, dir: 1, hp: STRUCT.train, shop: 0, load: 0, wait: 1 };
  recomputeLocks(s);
  if (l.dep != null) {
    const d = s.deposits.find((q) => q.id === l.dep)!;
    r.mines.push({ id: s.nextId++, dep: d.id, x: d.x, z: d.z, hp: RIVAL.mineHp, max: RIVAL.mineHp, stock: 0 });
    fellTrees(s, d.x, d.z, 3);
    recomputeLocks(s);
    if (hasSeen(s, d.x, d.z)) { d.discovered = true; note(s, 'warn', `${rivalDef(r.id).company} has a mine working on the ${d.name}.`); }
  }
}

interface Aim { key: string; dep: number | null; town: number | null; x: number; z: number; cost: number; plan: ReturnType<typeof planRoute> }
/** Survey a line from the seat to somewhere worth having. Remembered prices keep a poor company from resurveying every week. */
function lay(s: GameState, r: Rival, to: { x: number; z: number }, short: number): ReturnType<typeof planRoute> | null {
  const a = Math.atan2(to.z - r.z, to.x - r.x);
  const from = { x: Math.round((r.x + Math.cos(a) * 4.2) * 2) / 2, z: Math.round((r.z + Math.sin(a) * 4.2) * 2) / 2 };
  const end = { x: Math.round((to.x - Math.cos(a) * short) * 2) / 2, z: Math.round((to.z - Math.sin(a) * short) * 2) / 2 };
  const way = suggestRoute(s, from, end);
  if (!way) return null;
  const plan = planRoute(s, way, { ...DEFAULT_ROUTE_OPTIONS, startH: heightAt(s, from.x, from.z) });
  return plan.pts.length && plan.maxGrade <= RIVAL.maxGrade && !plan.errors.some((e) => e.includes('river')) ? plan : null;
}
/** Pick the next thing worth a railroad. One prospect is surveyed at a time; when all are priced, the baron takes the best bargain. */
export function nextAim(s: GameState, r: Rival): Aim | null {
  const first = rivalDef(r.id).first;
  const near = (p: { x: number; z: number }) => Math.hypot(p.x - r.x, p.z - r.z) < RIVAL.reach;
  const claims = s.deposits.filter((d) => !d.owned && d.holder == null && d.remaining > 1500 && near(d) && Math.hypot(d.x - s.city.x, d.z - s.city.z) > 34)
    .map((d) => ({ key: `d${d.id}`, dep: d.id as number | null, town: null as number | null, x: d.x, z: d.z, taste: first.includes(d.id) ? 1 : 1.5 }));
  const towns = s.frontier.towns.filter((t) => near(t) && !r.lines.some((l) => l.town === t.id))
    .map((t) => ({ key: `t${t.id}`, dep: null as number | null, town: t.id as number | null, x: t.x, z: t.z, taste: 1 }));
  const open = (l: typeof claims) => l.filter((a) => !(r.wires[`no:${a.key}`] > 0));
  const mines = r.lines.filter((l) => l.dep != null).length, depots = r.lines.filter((l) => l.town != null).length;
  // a mine to pay for it, then a town to vote for it, turn about
  const list = mines > depots && open(towns).length ? open(towns) : open(claims).length ? open(claims) : open(towns);
  if (!list.length) return null;
  const unknown = list.find((a) => r.wires[`need:${a.key}`] == null);
  const pick = unknown ?? list.reduce((a, b) => (r.wires[`need:${a.key}`] * a.taste <= r.wires[`need:${b.key}`] * b.taste ? a : b));
  if (!unknown && r.cash < r.wires[`need:${pick.key}`]) return null;
  const plan = lay(s, r, pick, pick.town != null ? 4.6 : 3);
  if (!plan) { r.wires[`no:${pick.key}`] = 1; return null; }
  const cost = Math.round(plan.total * RIVAL.costFactor) + (pick.dep != null ? RIVAL.mineCost : 1500);
  r.wires[`need:${pick.key}`] = cost;
  return unknown ? null : { ...pick, cost, plan };
}

/** Every other day the baron reads the mail and makes up his mind. */
function think(s: GameState, r: Rival) {
  const d = dif(s), force = forceOf(s, r);
  const garrison = Math.min(RIVAL.unitCap, d.raidSize + 1 + Math.floor(s.day / d.raidGrowth) + Math.floor(r.anger) + Math.floor(Math.max(0, r.cash - 12000) / 14000));
  if (r.cash > 900 && force.length < garrison && s.day > 20) recruit(s, r, force);
  const building = r.lines.some((l) => !l.done);
  if (!building && s.day >= Math.max(8, (r.wires.contract ?? -999) + d.pace)) {
    const aim = nextAim(s, r);
    if (aim && r.cash >= aim.cost) {
      r.cash -= aim.cost; r.wires.contract = s.day;
      const cum = cumulative(aim.plan.pts);
      const l: RivalLine = { id: s.nextId++, pts: aim.plan.pts, cum, length: cum[cum.length - 1], progress: 0, applied: -1, done: false, dep: aim.dep, town: aim.town, train: null };
      r.lines.push(l);
      if (aim.dep != null) {
        const dep = s.deposits.find((q) => q.id === aim.dep)!; dep.holder = r.id;
        if (dep.discovered) note(s, 'warn', `${rivalDef(r.id).company} has filed on the ${dep.name} and is laying track toward it.`);
      } else note(s, 'warn', `${rivalDef(r.id).company} is laying track toward ${s.frontier.towns.find((t) => t.id === aim.town)!.name}.`);
    }
  }
  // log walls, once there is something to lose
  const forts = s.frontier.posts.filter((p) => p.faction === r.id).length;
  if (s.day > 70 + forts * 90 && forts < 1 + s.frontier.difficulty && r.cash > 7000) {
    const at = forts === 0 ? r : r.mines[(forts - 1) % Math.max(1, r.mines.length)] ?? r;
    for (let k = 0; k < 16; k++) {
      const a = roll(s) * 6.283, x = Math.round(at.x + Math.cos(a) * 6.5), z = Math.round(at.z + Math.sin(a) * 6.5);
      if (padWet(s, x, z, 1) || padRelief(s, x, z, 1) > 2.6 || r.lines.some((l) => l.pts.some((p) => Math.hypot(p.x - x, p.z - z) < 2)) || s.edges.some((e) => e.pts.some((p) => Math.hypot(p.x - x, p.z - z) < 3)) || s.frontier.posts.some((p) => Math.hypot(p.x - x, p.z - z) < 4)) continue;
      r.cash -= POSTS.blockhouse.cost; placePost(s, r.id, 'blockhouse', x, z, `${rivalDef(r.id).short} blockhouse`); break;
    }
  }
  if (s.day >= r.raidAt && !r.raid) startRaid(s, r);
}
function recruit(s: GameState, r: Rival, force: Unit[]) {
  const have = (k: UnitKind) => force.filter((u) => u.kind === k).length;
  const kind: UnitKind = have('powder') < 1 + Math.floor(force.length / 4) && force.length >= 1 ? 'powder' : s.day > 130 && have('gatling') < Math.floor(force.length / 5) ? 'gatling' : 'marshal';
  const c = UNITS[kind].cost * 0.8;
  if (r.cash < c + 400) return;
  r.cash -= c;
  const o = slot(1 + (force.length % 12)), u = addUnit(s, r.id, kind, r.x + 5.5 + o.x, r.z + 4 + o.z, r.id);
  if (s.day > 260) { u.rank = 1; u.max = u.hp = Math.round(u.max * 1.18); }
}

// ───────────────────────────── war ─────────────────────────────
const atHome = (s: GameState, r: Rival) => forceOf(s, r).filter((u) => u.order.type === 'idle' && !r.raid?.units.includes(u.id));

/** Everything of the player's a raid could hurt, weighed by how much it would hurt and how far it is to ride. */
export function targets(s: GameState, r: Rival): Array<{ ref: Ref; x: number; z: number; w: number }> {
  const out: Array<{ ref: Ref; x: number; z: number; w: number }> = [];
  const cover = (x: number, z: number) => s.frontier.posts.filter((p) => p.faction === PLAYER && p.kind === 'blockhouse' && Math.hypot(p.x - x, p.z - z) < 8).length;
  const add = (ref: Ref, x: number, z: number, value: number) => { const d = Math.hypot(x - r.x, z - r.z); out.push({ ref, x, z, w: (value / (30 + d)) / (1 + cover(x, z) * 0.8) }); };
  for (const m of s.mines) if (!m.wrecked && !m.exhausted) add({ k: 'mine', id: m.id }, m.x, m.z, 3);
  for (const m of s.mills) if (!m.wrecked) add({ k: 'mill', id: m.id }, m.x, m.z, 3.2);
  for (const p of s.frontier.posts) if (p.faction === PLAYER) add({ k: 'post', id: p.id }, p.x, p.z, p.kind === 'tower' ? 1.6 : 1.9);
  for (const e of s.edges) if (!e.cut) for (let i = 12; i < e.pts.length - 6; i += 34) { const p = e.pts[i]; if (Math.hypot(p.x - s.city.x, p.z - s.city.z) > 18) add({ k: 'track', id: e.id, i }, p.x, p.z, p.k === K_BRIDGE ? 3.4 : 1.5); }
  if (s.day > 240 + (2 - s.frontier.difficulty) * 80 && r.raids >= 4) add({ k: 'city', id: 0 }, s.city.x, s.city.z, 2.6);
  return out;
}
function startRaid(s: GameState, r: Rival) {
  const d = dif(s), home = atHome(s, r), size = Math.min(home.length - 1, d.raidSize + Math.floor(s.day / d.raidGrowth) + Math.floor(r.anger / 2));
  const list = targets(s, r);
  if (size < 2 || !list.length) { r.raidAt = s.day + 8; return; }
  let sum = list.reduce((a, t) => a + t.w, 0) * roll(s), aim = list[0];
  for (const t of list) { sum -= t.w; if (sum <= 0) { aim = t; break; } }
  // powder first if there is anything to blow up, then whoever can shoot
  const party = [...home].sort((a, b) => (b.kind === 'powder' ? 1 : 0) - (a.kind === 'powder' ? 1 : 0));
  const crew = [...party.filter((u) => u.kind === 'powder').slice(0, Math.max(1, Math.floor(size / 3))), ...party.filter((u) => u.kind !== 'powder')].slice(0, size);
  if (!march(s, crew, aim.x + (r.x > aim.x ? 2 : -2), aim.z + 1, 'hunt')) { r.raidAt = s.day + 6; return; }
  for (const u of crew) if (u.kind === 'powder') u.order = { type: 'attack', target: aim.ref };
  r.raid = { units: crew.map((u) => u.id), target: aim.ref, phase: 'march', since: s.day };
  r.raids++;
  r.raidAt = s.day + Math.round(d.raidEvery * (1 - 0.06 * r.anger) + roll(s) * 8);
  if (r.raids === 1) wire(s, r, 'raid', r.id === 1 ? 'MY MEN ARE FOND OF RIDING STOP YOUR FENCES LOOK LOW STOP' : 'ONE HEARS THE NIGHTS ARE DARK ON YOUR LINE STOP HOW DARK WE SHALL SEE STOP');
  if (s.upgrades.telegraph) s.events.push({ type: 'alarm', x: aim.x, z: aim.z, text: `${crew.length} riders have left ${rivalDef(r.id).seat}, bound this way.`, grave: true });
}
function marchRaid(s: GameState, r: Rival) {
  const raid = r.raid; if (!raid) return;
  const crew = s.frontier.units.filter((u) => raid.units.includes(u.id));
  if (!crew.length) { r.raid = null; r.raidAt = Math.max(r.raidAt, s.day + Math.round(dif(s).raidEvery * 0.6)); if (r.raids >= 2) wire(s, r, 'beaten', 'THAT WAS EXPENSIVE STOP YOU HAVE MY ATTENTION STOP'); return; }
  if (raid.phase === 'march') {
    const goal = mark(s, raid.target);
    const spent = !goal || crew.length <= raid.units.length * 0.34 || s.day - raid.since > 34 || !crew.some((u) => u.kind === 'powder' || UNITS[u.kind].vsWorks >= 0.3);
    if (!spent) {
      // stragglers and men who have finished one fight go looking for the next
      for (const u of crew) if (u.order.type === 'idle' && !u.foe) { if (u.kind === 'powder') setOrder(s, u, { type: 'attack', target: raid.target }); else if (Math.hypot(u.x - goal.x, u.z - goal.z) > 6) march(s, [u], goal.x + 1.5, goal.z + 1.5, 'hunt'); else setOrder(s, u, { type: 'attack', target: raid.target }); }
      return;
    }
    raid.phase = 'home';
    march(s, crew, r.x + 6, r.z + 4, 'move');
  } else if (crew.every((u) => u.order.type === 'idle')) {
    const away = crew.filter((u) => Math.hypot(u.x - r.x, u.z - r.z) > 16);
    if (away.length && s.day - raid.since < 70) march(s, away, r.x + 6, r.z + 4, 'move'); else r.raid = null;
  }
}
/** Men at the seat ride out when a claim or a line of theirs is attacked. */
function defend(s: GameState, r: Rival) {
  const spots = [{ x: r.x, z: r.z, reach: 15 }, ...r.mines.map((m) => ({ x: m.x, z: m.z, reach: 9 })), ...s.frontier.posts.filter((p) => p.faction === r.id).map((p) => ({ x: p.x, z: p.z, reach: 9 }))];
  for (const p of spots) {
    const foe = s.frontier.units.find((u) => (u.faction === PLAYER || u.faction === OUTLAW) && u.kind !== 'gang' && u.kind !== 'scout' && Math.hypot(u.x - p.x, u.z - p.z) < p.reach);
    if (!foe) continue;
    const men = atHome(s, r).filter((u) => !u.foe && Math.hypot(u.x - foe.x, u.z - foe.z) > UNITS[u.kind].range);
    if (men.length) march(s, men.slice(0, 8), foe.x, foe.z, 'hunt');
    return;
  }
  // back to barracks when the trouble is over
  if (s.tick % 100 === r.id * 10) { const strays = atHome(s, r).filter((u) => !u.foe && Math.hypot(u.x - r.x, u.z - r.z) > GUARD.leash + 6); if (strays.length) march(s, strays, r.x + 6, r.z + 4, 'move'); }
}
