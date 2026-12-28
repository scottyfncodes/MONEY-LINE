import { STRUCT, rivalDef } from './config';
import { earn, note } from '../economy';
import { cumulative } from '../route';
import { recomputeLocks } from '../terrain';
import { gradePct } from '../config';
import { K_BRIDGE, K_TUNNEL, type GameState, type Mine, type RailEdge } from '../types';
import { PLAYER, type Rival } from './types';

/**
 * A rival is finished, by purchase or by force. The company takes over what is left: claims, mines, and every mile of
 * finished line, which joins the player's own track wherever the two meet a surveyor's pen.
 */
export function absorb(s: GameState, r: Rival, how: 'bought' | 'broken') {
  if (r.fallen) return;
  const f = s.frontier, def = rivalDef(r.id);
  r.fallen = how; r.raid = null;
  f.units = f.units.filter((u) => u.faction !== r.id);
  f.posts = f.posts.filter((p) => p.faction !== r.id);
  const seat = { id: s.nextId++, x: r.x, z: r.z, h: r.lines[0]?.pts[0].h ?? 0 };
  let used = false;
  for (const l of r.lines) {
    if (!l.done) continue;
    const last = l.pts[l.pts.length - 1], end = { id: s.nextId++, x: last.x, z: last.z, h: last.h };
    const cum = cumulative(l.pts);
    let maxGrade = 0, bridgeCells = 0, tunnelCells = 0;
    for (let i = 1; i < l.pts.length; i++) {
      const d = cum[i] - cum[i - 1];
      if (d > 1e-6) maxGrade = Math.max(maxGrade, Math.abs(gradePct((l.pts[i].h - l.pts[i - 1].h) / d)));
      if (l.pts[i].k === K_BRIDGE) bridgeCells += d; if (l.pts[i].k === K_TUNNEL) tunnelCells += d;
    }
    const e: RailEdge = { id: s.nextId++, a: seat.id, b: end.id, pts: l.pts, length: cum[cum.length - 1], maxGrade, bridgeCells, tunnelCells, builtDay: s.day };
    if (l.cut) e.cut = l.cut;
    s.nodes.push(end); s.edges.push(e); used = true;
  }
  if (used) s.nodes.push(seat);
  for (const m of r.mines) {
    const d = s.deposits.find((q) => q.id === m.dep)!;
    delete d.holder; d.discovered = true; d.owned = true;
    const mine: Mine = { id: m.id, deposit: m.dep, x: m.x, z: m.z, stock: m.stock, active: false, exhausted: d.remaining <= 0, producedTotal: 0, builtDay: s.day, status: 'Suspended', hp: Math.round((m.hp / m.max) * STRUCT.works) };
    s.mines.push(mine);
  }
  for (const d of s.deposits) if (d.holder === r.id) delete d.holder;
  r.lines = []; r.mines = [];
  if (how === 'bought' && r.cash > 0) earn(s, Math.round(r.cash * 0.5), 'dividends');
  for (const t of f.towns) { delete t.support[r.id]; if (t.holder === r.id) t.holder = null; }
  // a seat without a company is a town like any other, and remembers who took it
  f.towns.push({ id: 20 + r.id, name: def.seat, x: r.x, z: r.z, pop: 380, blurb: `Once the seat of ${def.company}.`, stock: 0, support: { [PLAYER]: how === 'bought' ? 55 : 30 }, holder: null });
  recomputeLocks(s);
  s.rev.track++; s.rev.structures++; f.fogRev++;
  s.stats.minesBuilt = Math.max(s.stats.minesBuilt, s.mines.length);
  note(s, 'good', how === 'bought'
    ? `${def.company} is ours: its claims, its mines and every mile of its line.`
    : `${def.seat} has fallen and ${def.company} with it. What still stands belongs to the company.`);
  s.events.push({ type: 'wire', from: r.id, text: how === 'bought' ? 'YOU HAVE MY COMPANY STOP I HOPE IT RUINS YOU AS IT DID ME STOP' : 'RANSOM IS ASHES STOP SO IS YOUR GOOD NAME STOP'.replace('RANSOM', def.seat.toUpperCase()) });
}
