import { earn, note } from '../economy';
import type { Cut, GameState, RailEdge } from '../types';
import { GUARD, RANKS, STRUCT, UNITS, rivalDef } from './config';
import { absorb } from './absorb';
import { lineOf, mark, rivalById } from './refs';
import { OUTLAW, PLAYER, type Faction, type Ref, type Unit } from './types';

const money = (v: number) => `$${Math.round(v).toLocaleString('en-US')}`;

/** Sound the alarm once for a place under attack, not once a tick. */
export function alarm(s: GameState, x: number, z: number, text: string, grave = false) {
  const f = s.frontier;
  if (s.tick - f.alarmAt < 60) return;
  f.alarmAt = s.tick;
  s.events.push({ type: 'alarm', x, z, text, grave });
}

export const damageOf = (s: GameState, u: Unit, works: boolean, foe?: Unit) => {
  const d = UNITS[u.kind];
  const arms = u.faction === PLAYER && s.upgrades.repeaters ? GUARD.repeaters : 1;
  return d.dps * arms * (1 + RANKS.bonus * u.rank) * (works ? d.vsWorks : foe ? d.vs[foe.kind] ?? 1 : 1);
};

function promote(u: Unit) {
  u.kills++;
  const rank = RANKS.kills.filter((k) => u.kills >= k).length - 1;
  if (rank > u.rank) { u.rank = rank; const max = Math.round(UNITS[u.kind].hp * (1 + RANKS.bonus * rank)); u.hp += max - u.max; u.max = max; return true; }
  return false;
}

/** Tear up the rails at one point of a line and hold every train that has still to pass it. */
export function cutEdge(s: GameState, e: RailEdge, i: number) {
  if (e.cut) return;
  e.cut = { i, fix: 0 };
  holdTrains(s, e);
  s.rev.track++;
}
export function holdTrains(s: GameState, e: RailEdge) {
  const p = e.pts[e.cut!.i];
  for (const t of s.trains) if (t.trip?.edges.includes(e.id)) {
    let bi = -1, bd = 0.6;
    t.trip.pts.forEach((q, k) => { const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd) { bd = d; bi = k; } });
    if (bi >= 0 && t.trip.cum[bi] > t.trip.dist) t.trip.stop = Math.max(t.trip.dist, Math.min(t.trip.stop ?? Infinity, t.trip.cum[bi] - 0.9));
  }
}
export function mendEdge(s: GameState, e: RailEdge) {
  delete e.cut;
  for (const t of s.trains) if (t.trip) { delete t.trip.stop; }
  for (const o of s.edges) if (o.cut) holdTrains(s, o);
  s.rev.track++;
}

/** One blow from anybody at anything. All damage in the game passes through here. */
export function strike(s: GameState, by: Faction, at: Ref, dmg: number, who?: Unit) {
  const f = s.frontier, m = mark(s, at);
  if (!m || !(dmg > 0)) return;
  if (m.faction !== PLAYER && m.faction !== OUTLAW && by === PLAYER) { const r = rivalById(s, m.faction); if (r) r.anger = Math.min(6, r.anger + dmg / 700); }
  switch (at.k) {
    case 'unit': {
      const u = m.unit!; u.hp -= dmg;
      if (u.faction === PLAYER && !u.foe) alarm(s, u.x, u.z, `${u.name} is under fire.`);
      if (u.hp <= 0) {
        f.units.splice(f.units.indexOf(u), 1);
        s.events.push({ type: 'fell', x: u.x, z: u.z, faction: u.faction });
        if (u.faction === PLAYER) { f.tally.fallen++; note(s, 'bad', `${u.name}, ${UNITS[u.kind].name.toLowerCase()}, was killed.`); }
        else if (by === PLAYER) {
          f.tally.felled++;
          if (u.loot > 0) { earn(s, u.loot, 'bounties'); f.tally.recovered += u.loot; note(s, 'good', `Strongbox recovered: ${money(u.loot)} back in the till.`); }
        }
        if (who && promote(who) && who.faction === PLAYER) note(s, 'good', `${who.name} is now a ${RANKS.names[who.rank].toLowerCase()}.`);
      }
      return;
    }
    case 'post': {
      const p = f.posts.find((q) => q.id === at.id)!; p.hp -= dmg;
      if (p.faction === PLAYER) alarm(s, p.x, p.z, `${p.name} is under attack.`, true);
      if (p.hp <= 0) {
        f.posts.splice(f.posts.indexOf(p), 1); s.rev.structures++;
        for (const h of f.hires) if (h.post === p.id) h.post = null;
        s.events.push({ type: 'wreck', x: p.x, z: p.z });
        if (p.faction === PLAYER) note(s, 'bad', `${p.name} has been destroyed.`); else if (by === PLAYER) f.tally.razed++;
      }
      return;
    }
    case 'mine': case 'mill': {
      const w = (at.k === 'mine' ? s.mines : s.mills).find((q) => q.id === at.id)!;
      w.hp = Math.max(0, m.hp - dmg);
      alarm(s, w.x, w.z, `The ${m.name} is under attack.`, true);
      if (w.hp <= 0) { w.wrecked = true; s.rev.structures++; s.events.push({ type: 'wreck', x: w.x, z: w.z }); note(s, 'bad', `The ${m.name} has been wrecked. A work gang can put it right; left alone it will take weeks.`); }
      return;
    }
    case 'city': {
      f.cityHp -= dmg;
      alarm(s, s.city.x, s.city.z, 'Prosperity itself is under attack.', true);
      if (f.cityHp <= 0 && !f.outcome) { f.cityHp = 0; f.outcome = { won: false, how: 'razed', day: s.day, by, seen: false }; s.events.push({ type: 'outcome' }); note(s, 'bad', 'The Prosperity terminal has been burned. The company is finished in this valley.'); }
      return;
    }
    case 'train': {
      const t = s.trains.find((q) => q.id === at.id)!;
      t.hp = m.hp - dmg * (s.upgrades.express_guard ? 0.5 : 1);
      alarm(s, m.x, m.z, `${t.name} is under attack.`, true);
      if (t.hp <= 0) {
        delete t.hp; t.cargo = {}; t.trip = null; t.phase = 'idle'; t.at = t.home; t.dwell = 0; t.speed = 0; t.shop = STRUCT.trainShop;
        for (const u of f.units) if (u.aboard === t.id) { u.aboard = null; u.order = { type: 'idle' }; }
        s.events.push({ type: 'wreck', x: m.x, z: m.z });
        note(s, 'bad', `${t.name} was wrecked and its load lost. The shops need ${STRUCT.trainShop} days.`);
      }
      return;
    }
    case 'track': case 'rtrack': {
      // rails go all at once, when the charge is laid
      if (!who) return;
      who.fuse += dmg;
      if (who.fuse < STRUCT.trackBlast) return;
      who.fuse = 0;
      s.events.push({ type: 'blast', x: m.x, z: m.z });
      if (at.k === 'track') { cutEdge(s, s.edges.find((e) => e.id === at.id)!, at.i); alarm(s, m.x, m.z, 'The line has been cut.', true); note(s, 'bad', 'Track blown up. No train passes until it is mended: send a work gang, or wait for the section men.'); }
      else { const o = lineOf(s, at.id)!; o.l.cut = { i: at.i, fix: 0 } satisfies Cut; f.fogRev++; if (by === PLAYER) note(s, 'good', `The ${rivalDef(o.r.id).short} line is cut. Nothing moves on it until they mend it.`); }
      return;
    }
    case 'hideout': {
      const h = f.hideouts.find((q) => q.id === at.id)!; h.hp -= dmg;
      if (h.hp <= 0) {
        h.dead = true; h.hp = 0; s.rev.structures++; f.fogRev++;
        s.events.push({ type: 'wreck', x: h.x, z: h.z });
        if (by === PLAYER) {
          f.tally.gangs++;
          const pay = h.bounty + h.loot;
          earn(s, pay, 'bounties'); f.tally.recovered += h.loot;
          note(s, 'good', `The ${h.name} are finished. ${money(h.bounty)} bounty${h.loot > 0 ? ` and ${money(h.loot)} of stolen money` : ''} collected.`);
          for (const t of f.towns) if (Math.hypot(t.x - h.x, t.z - h.z) < 48) favour(t.support, PLAYER, 10);
        }
      }
      return;
    }
    case 'rmine': {
      for (const r of f.rivals) for (const q of r.mines) if (q.id === at.id) {
        q.hp -= dmg;
        if (q.hp <= 0) {
          r.mines.splice(r.mines.indexOf(q), 1); f.fogRev++;
          const d = s.deposits.find((x) => x.id === q.dep)!; delete d.holder;
          s.events.push({ type: 'wreck', x: q.x, z: q.z });
          if (by === PLAYER) { f.tally.razed++; d.discovered = true; s.rev.structures++; note(s, 'good', `The ${rivalDef(r.id).short} mine on the ${d.name} is wrecked and their claim has lapsed. It is open for filing.`); }
        }
        return;
      }
      return;
    }
    case 'rtrain': {
      for (const r of f.rivals) for (const l of r.lines) if (l.train?.id === at.id) {
        l.train.hp -= dmg;
        if (l.train.hp <= 0) { l.train.hp = STRUCT.train; l.train.shop = STRUCT.trainShop; l.train.load = 0; l.train.dist = l.train.prev = 0; l.train.dir = 1; s.events.push({ type: 'wreck', x: m.x, z: m.z }); if (by === PLAYER) { f.tally.razed++; note(s, 'good', `A ${rivalDef(r.id).short} train is off the rails.`); } }
        return;
      }
      return;
    }
    case 'hq': {
      const r = rivalById(s, at.id)!; r.hp -= dmg;
      if (r.hp <= 0) { r.hp = 0; s.events.push({ type: 'wreck', x: r.x, z: r.z }); absorb(s, r, 'broken'); }
      return;
    }
  }
}

/** Move a town's goodwill: what one company gains comes out of the others' standing once the town has made up its mind. */
export function favour(support: Record<Faction, number>, who: Faction, by: number) {
  support[who] = Math.max(0, Math.min(100, (support[who] ?? 0) + by));
  if (by <= 0) return;
  const others = Object.keys(support).map(Number).filter((k) => k !== who), sum = others.reduce((a, k) => a + support[k], 0);
  const over = support[who] + sum - 100;
  if (over > 0 && sum > 0) for (const k of others) support[k] = Math.max(0, support[k] - (over * support[k]) / sum);
}
