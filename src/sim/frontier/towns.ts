import { COMMODITIES, RESOURCES, type CommodityId } from '../config';
import { earn, note, price, spend } from '../economy';
import { fail, ok, type GameState, type Result } from '../types';
import { CHARTER, CONTRACT, TOWN, rivalDef } from './config';
import { atWar, liveRivals, roll } from './refs';
import { worthOf } from './shares';
import { favour } from './strike';
import { PLAYER, type Contract, type Faction, type Town } from './types';

export const townById = (s: GameState, id: number) => s.frontier.towns.find((t) => t.id === id);
export const townNear = (s: GameState, x: number, z: number) => s.frontier.towns.find((t) => Math.hypot(t.x - x, t.z - z) <= TOWN.radius) ?? null;
export const expressRate = (t: Town) => TOWN.baseRate + t.pop * TOWN.perPop;
export const companyName = (id: Faction) => (id === PLAYER ? 'The company' : rivalDef(id).company);

/** A company train pulls in: the town gets its mail, its dry goods, and a reason to be grateful. */
export function trainArrives(s: GameState, t: Town, who: Faction) {
  favour(t.support, who, TOWN.tripSupport * (who === PLAYER ? 1 : TOWN.rivalSupport));
  t.pop = Math.min(TOWN.maxPop, t.pop + TOWN.tripGrowth);
}

export function dailyTowns(s: GameState) {
  const f = s.frontier;
  for (const t of f.towns) {
    t.stock = Math.min(TOWN.cap + t.pop * 0.03, t.stock + expressRate(t));
    for (const k of Object.keys(t.support).map(Number)) t.support[k] = Math.max(0, t.support[k] - TOWN.decay);
    if (atWar(s)) {
      const guards = f.units.some((u) => u.faction === PLAYER && Math.hypot(u.x - t.x, u.z - t.z) < TOWN.guardRadius) || f.posts.some((p) => p.faction === PLAYER && p.built >= 1 && Math.hypot(p.x - t.x, p.z - t.z) < TOWN.guardRadius + 2);
      if (guards && (t.support[PLAYER] ?? 0) < TOWN.holdAt) favour(t.support, PLAYER, TOWN.guardSupport);
    }
    // a town declares for whoever stands clearly first
    const ranked = Object.entries(t.support).map(([k, v]) => ({ k: Number(k), v })).sort((a, b) => b.v - a.v);
    const top = ranked[0], next = ranked[1]?.v ?? 0;
    const was = t.holder;
    if (was != null) { const mine = t.support[was] ?? 0; if (mine < TOWN.holdAt - TOWN.lead || (top.k !== was && top.v >= mine + TOWN.lead)) t.holder = null; }
    if (t.holder == null && top && top.v >= TOWN.holdAt && top.v >= next + TOWN.lead) t.holder = top.k;
    if (t.holder !== was) {
      f.fogRev++;
      if (t.holder === PLAYER) { note(s, 'good', `${t.name} has declared for the company.`); s.events.push({ type: 'alarm', x: t.x, z: t.z, text: `${t.name} is with us.`, grave: false }); const r = liveRivals(s)[0]; if (r && !r.wires.town) { r.wires.town = s.day; s.events.push({ type: 'wire', from: r.id, text: `ENJOY ${t.name.toUpperCase()} STOP TOWNS ARE LIKE HOTEL TOWELS STOP EASILY TAKEN STOP` }); } }
      else if (t.holder != null) note(s, 'warn', `${t.name} has declared for ${companyName(t.holder)}.`);
      else if (was === PLAYER) note(s, 'warn', `${t.name} is wavering. Run trains there or lose it.`);
    }
  }
}

// ───────────────────────────── contracts ─────────────────────────────
const BUYERS = ['assay house', 'foundry', 'merchants', 'bank', 'smelter'];
/** What the company could plausibly ship: whatever its claims yield. */
function shippable(s: GameState): Array<{ c: CommodityId; rate: number }> {
  const out: Array<{ c: CommodityId; rate: number }> = [];
  for (const m of s.mines) {
    const d = s.deposits.find((q) => q.id === m.deposit)!; if (m.exhausted) continue;
    const r = RESOURCES[d.resource], mill = s.mills.some((l) => l.mine === m.id);
    out.push(mill && r.concentrate ? { c: r.concentrate, rate: 14 * r.concentrateRatio * d.grade * 0.82 } : { c: r.ore, rate: 12 });
  }
  if (s.stations.some((t) => t.town)) out.push({ c: 'express', rate: 6 });
  return out;
}
function offer(s: GameState): Contract | null {
  const f = s.frontier, taken = (k: Contract['kind'], id: number) => f.contracts.some((c) => c.kind === k && (k === 'bounty' ? c.hideout === id : c.town === id));
  const base = { id: s.nextId++, done: 0, accepted: false, due: s.day + CONTRACT.lapse };
  const r = roll(s);
  const camps = f.hideouts.filter((h) => !h.dead && h.found && !taken('bounty', h.id));
  if (atWar(s) && camps.length && r < 0.35) {
    const h = camps[Math.floor(roll(s) * camps.length)];
    const t = [...f.towns].sort((a, b) => Math.hypot(a.x - h.x, a.z - h.z) - Math.hypot(b.x - h.x, b.z - h.z))[0];
    return { ...base, kind: 'bounty', town: t.id, hideout: h.id, title: `Clear out the ${h.name}`, reward: 2200 + Math.round(roll(s) * 8) * 100, penalty: 0, days: 60 };
  }
  const away = f.towns.filter((t) => !s.stations.some((st) => st.town === t.id) && !taken('connect', t.id));
  if (away.length && s.stats.firstSale && r < 0.62) {
    const t = [...away].sort((a, b) => Math.hypot(a.x - s.city.x, a.z - s.city.z) - Math.hypot(b.x - s.city.x, b.z - s.city.z))[Math.floor(roll(s) * Math.min(2, away.length))];
    const far = Math.hypot(t.x - s.city.x, t.z - s.city.z);
    return { ...base, kind: 'connect', town: t.id, title: `Bring the railroad to ${t.name}`, reward: Math.round((4000 + far * 65) / 100) * 100, penalty: 0, days: Math.round(70 + far) };
  }
  const goods = shippable(s);
  if (!goods.length) return null;
  const g = goods[Math.floor(roll(s) * goods.length)], days = 40 + Math.round(roll(s) * 4) * 5;
  const tons = Math.max(5, Math.round(g.rate * days * (0.5 + roll(s) * 0.25)));
  const t = f.towns[Math.floor(roll(s) * f.towns.length)];
  const value = tons * price(s, g.c, s.day), reward = Math.round((600 + value * 0.42) / 100) * 100;
  return { ...base, kind: 'haul', town: t.id, commodity: g.c, tons, title: g.c === 'express' ? `Carry ${tons} t of mail and passengers` : `${tons} t of ${COMMODITIES[g.c].name.toLowerCase()} for the ${t.name} ${BUYERS[Math.floor(roll(s) * BUYERS.length)]}`, reward, penalty: Math.round((reward * 0.3) / 100) * 100, days };
}
export function dailyContracts(s: GameState) {
  const f = s.frontier;
  for (const c of f.contracts.slice()) {
    const kept = c.kind === 'haul' ? c.done >= c.tons! : c.kind === 'connect' ? s.stations.some((st) => st.town === c.town) : f.hideouts.some((h) => h.id === c.hideout && h.dead);
    if (c.accepted && kept) {
      f.contracts.splice(f.contracts.indexOf(c), 1); f.tally.contracts++;
      earn(s, c.reward, 'contracts');
      const t = townById(s, c.town); if (t) favour(t.support, PLAYER, TOWN.contractSupport);
      note(s, 'good', `Contract kept: ${c.title}. $${c.reward.toLocaleString('en-US')} paid${t ? `, and ${t.name} will remember it` : ''}.`);
    } else if (s.day >= c.due || (!c.accepted && kept)) {
      f.contracts.splice(f.contracts.indexOf(c), 1);
      if (c.accepted) breakContract(s, c);
    }
  }
  if (s.day >= f.nextOffers) {
    f.nextOffers = s.day + CONTRACT.every;
    let fresh = 0;
    while (f.contracts.filter((c) => !c.accepted).length < CONTRACT.offers) { const o = offer(s); if (!o) break; f.contracts.push(o); if (++fresh > 3) break; }
    if (fresh) note(s, 'info', `${fresh === 1 ? 'A new contract is' : 'New contracts are'} on offer. See the Valley panel.`);
  }
}
function breakContract(s: GameState, c: Contract) {
  if (c.penalty) spend(s, c.penalty, 'penalties');
  const t = townById(s, c.town); if (t) favour(t.support, PLAYER, -TOWN.contractFail);
  note(s, 'bad', `Contract broken: ${c.title}.${c.penalty ? ` $${c.penalty.toLocaleString('en-US')} forfeited.` : ''}`);
}
export function acceptContract(s: GameState, id: number): Result {
  const f = s.frontier, c = f.contracts.find((q) => q.id === id && !q.accepted);
  if (!c) return fail('That offer has lapsed.');
  if (f.contracts.filter((q) => q.accepted).length >= CONTRACT.maxOpen) return fail(`Three contracts are as many as the company's word will stretch to.`);
  c.accepted = true; c.due = s.day + c.days;
  note(s, 'info', `Contract signed: ${c.title}, within ${c.days} days.`);
  return ok();
}
export function dropContract(s: GameState, id: number): Result {
  const f = s.frontier, c = f.contracts.find((q) => q.id === id);
  if (!c) return fail('No such contract.');
  f.contracts.splice(f.contracts.indexOf(c), 1);
  if (c.accepted) breakContract(s, c);
  return ok();
}
export function creditCargo(s: GameState, c: CommodityId, tons: number) {
  for (const k of s.frontier.contracts) if (k.accepted && k.kind === 'haul' && k.commodity === c && k.done < k.tons!) { k.done = Math.min(k.tons!, k.done + tons); return; }
}

// ───────────────────────────── who runs the valley ─────────────────────────────
export interface Standing { id: Faction; pct: number; towns: number; mines: number; held: number }
/** Points toward the charter: two for every town that has declared, one for every working claim. */
export function standings(s: GameState): Standing[] {
  const f = s.frontier, live = s.deposits.filter((d) => d.remaining > 0), total = f.towns.length * CHARTER.townPoints + live.length * CHARTER.minePoints;
  const row = (id: Faction, mines: number): Standing => { const towns = f.towns.filter((t) => t.holder === id).length; return { id, towns, mines, pct: total ? (100 * (towns * CHARTER.townPoints + mines * CHARTER.minePoints)) / total : 0, held: f.held[id] ?? 0 }; };
  return [row(PLAYER, s.mines.filter((m) => !m.exhausted && !m.wrecked && m.active).length), ...liveRivals(s).map((r) => row(r.id, r.mines.filter((m) => live.some((d) => d.id === m.dep)).length))];
}
export const playerWorth = (s: GameState) => Math.round(s.finance.cash - s.finance.debt + s.finance.assetValue);
export function dailyControl(s: GameState) {
  const f = s.frontier, rows = standings(s);
  f.control = {}; for (const r of rows) f.control[r.id] = r.pct;
  if (s.day % 10 === 0) { f.history.push({ day: s.day, worth: [playerWorth(s), ...f.rivals.map((r) => (r.fallen ? 0 : worthOf(r)))], control: [rows[0].pct, ...f.rivals.map((r) => f.control[r.id] ?? 0)] }); if (f.history.length > 240) f.history = f.history.filter((_, i) => i % 2 === 0); }
  if (!atWar(s) || f.outcome) return;
  for (const r of rows) {
    const was = f.held[r.id] ?? 0;
    f.held[r.id] = r.pct >= CHARTER.threshold - 1e-9 ? was + 1 : Math.max(0, was - 2);
    if (was === 0 && f.held[r.id] === 1) {
      note(s, r.id === PLAYER ? 'good' : 'bad', `${companyName(r.id)} ${r.id === PLAYER ? 'controls' : 'now controls'} most of the valley. Hold it ${CHARTER.days} days and the governor signs the charter${r.id === PLAYER ? '' : ' over to them'}.`);
      if (r.id !== PLAYER) s.events.push({ type: 'wire', from: r.id, text: 'THE GOVERNOR DINES WITH ME ON THE FIRST STOP BRING YOUR HAT IN YOUR HAND STOP' });
    }
    if (f.held[r.id] >= CHARTER.days) { finish(s, r.id === PLAYER, 'charter', r.id); return; }
  }
  if (f.rivals.length && f.rivals.every((r) => r.fallen)) finish(s, true, f.rivals.some((r) => r.fallen === 'broken') ? 'conquest' : 'buyout', PLAYER);
}
function finish(s: GameState, won: boolean, how: 'charter' | 'conquest' | 'buyout', by: Faction) {
  s.frontier.outcome = { won, how, day: s.day, by, seen: false };
  s.events.push({ type: 'outcome' });
  note(s, won ? 'good' : 'bad', won ? 'The valley is ours.' : `${companyName(by)} has the governor's charter. The valley is theirs.`);
}
