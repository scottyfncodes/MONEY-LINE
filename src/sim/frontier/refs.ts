import type { GameState } from '../types';
import { cargoTons, tripPose } from '../trains';
import { DIFFICULTY, STRUCT, rivalDef } from './config';
import { OUTLAW, PLAYER, type Faction, type Ref, type Rival, type RivalLine, type Unit } from './types';

/** Deterministic dice: the state carries its own stream, so a reloaded venture rolls exactly what it would have. */
export function roll(s: GameState): number {
  const f = s.frontier;
  f.rng = (f.rng + 0x6d2b79f5) >>> 0;
  let t = (f.rng ^ Math.imul(s.seed, 2654435761)) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const dif = (s: GameState) => DIFFICULTY[s.frontier.difficulty];
export const atWar = (s: GameState) => s.frontier.mode === 'war';

/** Rivals leave each other alone; everybody shoots at outlaws, and the player is fair game to all. */
export const hostile = (a: Faction, b: Faction) => a !== b && (a === PLAYER || b === PLAYER || a === OUTLAW || b === OUTLAW);

export const unitById = (s: GameState, id: number) => s.frontier.units.find((u) => u.id === id);
export const rivalById = (s: GameState, id: Faction) => s.frontier.rivals.find((r) => r.id === id);
export const liveRivals = (s: GameState) => s.frontier.rivals.filter((r) => !r.fallen);
export const factionName = (id: Faction) => (id === PLAYER ? 'the company' : id === OUTLAW ? 'outlaws' : rivalDef(id).short);

export function lineOf(s: GameState, id: number): { r: Rival; l: RivalLine } | null {
  for (const r of s.frontier.rivals) for (const l of r.lines) if (l.id === id) return { r, l };
  return null;
}
export function trainSpot(s: GameState, id: number): { x: number; z: number } | null {
  const t = s.trains.find((q) => q.id === id); if (!t) return null;
  if (t.trip) { const p = tripPose(t.trip, t.trip.dist); return { x: p.x, z: p.z }; }
  const st = s.stations.find((q) => q.id === t.at) ?? s.stations[0];
  return { x: st.x, z: st.z };
}

export interface Mark { x: number; z: number; faction: Faction; size: number; hp: number; max: number; works: boolean; unit?: Unit; name: string }
/** Where a target stands and what state it is in; null once it is gone. */
export function mark(s: GameState, t: Ref | null): Mark | null {
  if (!t) return null;
  const f = s.frontier;
  switch (t.k) {
    case 'unit': { const u = unitById(s, t.id); return u && u.hp > 0 ? { x: u.x, z: u.z, faction: u.faction, size: 0.3, hp: u.hp, max: u.max, works: false, unit: u, name: u.name } : null; }
    case 'post': { const p = f.posts.find((q) => q.id === t.id); return p && p.hp > 0 ? { x: p.x, z: p.z, faction: p.faction, size: 1, hp: p.hp, max: p.max, works: true, name: p.name } : null; }
    case 'mine': { const m = s.mines.find((q) => q.id === t.id); const hp = m?.hp ?? STRUCT.works; return m && hp > 0 && !m.wrecked ? { x: m.x, z: m.z, faction: PLAYER, size: 1.6, hp, max: STRUCT.works, works: true, name: `${s.deposits.find((d) => d.id === m.deposit)!.name} mine` } : null; }
    case 'mill': { const m = s.mills.find((q) => q.id === t.id); const hp = m?.hp ?? STRUCT.works; return m && hp > 0 && !m.wrecked ? { x: m.x, z: m.z, faction: PLAYER, size: 1.6, hp, max: STRUCT.works, works: true, name: 'Stamp mill' } : null; }
    case 'city': return f.cityHp > 0 ? { x: s.city.x, z: s.city.z, faction: PLAYER, size: 4, hp: f.cityHp, max: STRUCT.city, works: true, name: 'Prosperity' } : null;
    case 'train': { const q = s.trains.find((x) => x.id === t.id), p = trainSpot(s, t.id); return q && p && !q.shop && q.at !== undefined && (q.trip || q.phase === 'loading') ? { ...p, faction: PLAYER, size: 0.8, hp: q.hp ?? STRUCT.train, max: STRUCT.train, works: true, name: q.name } : null; }
    case 'track': { const e = s.edges.find((q) => q.id === t.id); return e && !e.cut && e.pts[t.i] ? { x: e.pts[t.i].x, z: e.pts[t.i].z, faction: PLAYER, size: 0.4, hp: STRUCT.trackBlast, max: STRUCT.trackBlast, works: true, name: 'track' } : null; }
    case 'hideout': { const h = f.hideouts.find((q) => q.id === t.id); return h && !h.dead ? { x: h.x, z: h.z, faction: OUTLAW, size: 1.2, hp: h.hp, max: h.max, works: true, name: `The ${h.name}` } : null; }
    case 'hq': { const r = rivalById(s, t.id); return r && !r.fallen ? { x: r.x, z: r.z, faction: r.id, size: 3, hp: r.hp, max: r.max, works: true, name: `${rivalDef(r.id).seat}, seat of ${rivalDef(r.id).company}` } : null; }
    case 'rmine': { for (const r of f.rivals) { const m = r.mines.find((q) => q.id === t.id); if (m) return m.hp > 0 ? { x: m.x, z: m.z, faction: r.id, size: 1.6, hp: m.hp, max: m.max, works: true, name: `${rivalDef(r.id).short} mine` } : null; } return null; }
    case 'rtrain': { for (const r of f.rivals) for (const l of r.lines) if (l.train?.id === t.id) { if (l.train.shop > 0) return null; const p = tripPose({ pts: l.pts, cum: l.cum, length: l.length, edges: [], dist: 0, prev: 0 }, l.train.dist); return { x: p.x, z: p.z, faction: r.id, size: 0.8, hp: l.train.hp, max: STRUCT.train, works: true, name: `${rivalDef(r.id).short} train` }; } return null; }
    case 'rtrack': { const o = lineOf(s, t.id); return o && !o.r.fallen && !o.l.cut && o.l.pts[t.i] && t.i <= o.l.applied ? { x: o.l.pts[t.i].x, z: o.l.pts[t.i].z, faction: o.r.id, size: 0.4, hp: STRUCT.trackBlast, max: STRUCT.trackBlast, works: true, name: `${rivalDef(o.r.id).short} track` } : null; }
  }
}
export const sameRef = (a: Ref | null, b: Ref | null) => !!a && !!b && a.k === b.k && a.id === b.id;
export const loaded = (s: GameState, id: number) => { const t = s.trains.find((q) => q.id === id); return t ? cargoTons(t) : 0; };
