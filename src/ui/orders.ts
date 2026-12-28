import { hostileAt, type Marks } from '../render/marks';
import type { World } from '../render/world';
import { UNITS } from '../sim/frontier/config';
import { hostile, mark } from '../sim/frontier/refs';
import type { FrontierCommand } from '../sim/frontier';
import { PLAYER, type Ref, type Unit, type UnitKind } from '../sim/frontier/types';
import { damage } from '../sim/frontier/units';
import type { GameState } from '../sim/types';

export const isFighter = (k: UnitKind) => k !== 'scout' && k !== 'gang' && k !== 'outlaw';
export const mine = (s: GameState) => s.frontier.units.filter((u) => u.faction === PLAYER);
export const squadOf = (s: GameState, ids: number[]) => mine(s).filter((u) => ids.includes(u.id));

export interface Intent { cmds: FrontierCommand[]; label: string; tone: 'march' | 'attack' | 'mend'; at: { x: number; z: number; r: number } }
/** What pointing at a place means to the riders picked: shoot it, mend it, board it, or simply go there. */
export function intentAt(s: GameState, world: World, marks: Marks, squad: Unit[], hit: { x: number; z: number }, x: number, y: number, touch: boolean): Intent | null {
  if (!squad.length) return null;
  const ids = squad.map((u) => u.id), slack = world.cellsPerPx() * (touch ? 24 : 12);
  const armed = squad.filter((u) => u.kind !== 'gang');
  const attack = (target: Ref): Intent | null => { const m = mark(s, target); return m ? { cmds: [{ type: 'order', units: ids, order: 'attack', target }], label: `Attack: ${m.name}`, tone: 'attack', at: { x: m.x, z: m.z, r: Math.max(1, m.size + 0.6) } } : null; };
  if (armed.length) {
    const foe = marks.unitAt(s, x, y, touch ? 26 : 16, (u) => hostile(PLAYER, u.faction));
    const target: Ref | null = foe ? { k: 'unit', id: foe.id } : hostileAt(s, hit, slack, squad.some((u) => u.kind === 'powder'));
    const a = target && attack(target); if (a) return a;
  }
  if (squad.some((u) => u.kind === 'gang')) {
    const job = damage(s).map((d) => ({ d, q: Math.hypot(d.x - hit.x, d.z - hit.z) })).filter((o) => o.q < Math.max(2.2, slack)).sort((a, b) => a.q - b.q)[0]?.d;
    if (job) return { cmds: [{ type: 'order', units: ids, order: 'repair', target: job.ref }], label: job.ref.k === 'track' ? 'Mend the track' : 'Mend it', tone: 'mend', at: { x: job.x, z: job.z, r: 1.6 } };
  }
  if (squad.some((u) => u.kind === 'marshal' || u.kind === 'scout')) for (const t of s.trains) {
    const p = world.trainPos(t.id);
    if (p && !t.shop && Math.hypot(p.x - hit.x, p.z - hit.z) < Math.max(1.5, slack)) return { cmds: [{ type: 'order', units: ids, order: 'ride', train: t.id }], label: `Ride with ${t.name}`, tone: 'march', at: { x: p.x, z: p.z, r: 1.4 } };
  }
  const fighters = squad.filter((u) => isFighter(u.kind)).map((u) => u.id), rest = squad.filter((u) => !isFighter(u.kind)).map((u) => u.id);
  const cmds: FrontierCommand[] = [];
  if (fighters.length) cmds.push({ type: 'order', units: fighters, order: 'hunt', x: hit.x, z: hit.z });
  if (rest.length) cmds.push({ type: 'order', units: rest, order: 'move', x: hit.x, z: hit.z });
  return { cmds, label: fighters.length ? 'Ride here, and fight what they meet' : 'Ride here', tone: 'march', at: { x: hit.x, z: hit.z, r: 0.6 } };
}

/** "3 marshals, 1 work gang" */
export function rollCall(units: Unit[]): string {
  const n = new Map<UnitKind, number>(); for (const u of units) n.set(u.kind, (n.get(u.kind) ?? 0) + 1);
  return [...n].map(([k, c]) => `${c} ${(c === 1 ? UNITS[k].name : UNITS[k].plural).toLowerCase()}`).join(', ');
}
/** What a rider is doing, in a few words. */
export function doing(s: GameState, u: Unit): string {
  const o = u.order;
  if (u.aboard != null) return `Aboard ${s.trains.find((t) => t.id === u.aboard)?.name ?? 'a train'}`;
  if (u.foe && u.kind !== 'gang') return 'In a fight';
  switch (o.type) {
    case 'move': return 'Riding out'; case 'hunt': return 'On patrol';
    case 'attack': return `After ${mark(s, o.target)?.name ?? 'a target'}`;
    case 'repair': return 'Mending'; case 'ride': return 'Catching a train';
    default: return u.hp < u.max - 1 ? 'Hurt, resting' : 'Standing by';
  }
}
