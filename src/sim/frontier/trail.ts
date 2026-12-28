import { WORLD } from '../config';
import { K_BRIDGE, type GameState } from '../types';
import { ci, vi } from '../worldgen';
import { isFordRow } from './config';

const N = WORLD.size;
type XZ = { x: number; z: number };

/** Cells a rider can cross the river on because somebody's railroad bridge stands there. */
const bridges = new WeakMap<GameState, { key: string; cells: Set<number> }>();
function bridgeCells(s: GameState): Set<number> {
  const key = `${s.edges.map((e) => e.id).join()}|${s.frontier.rivals.map((r) => r.lines.map((l) => l.id + (l.done ? '+' : '-')).join()).join('/')}`;
  const have = bridges.get(s);
  if (have && have.key === key) return have.cells;
  const cells = new Set<number>();
  const add = (pts: Array<{ x: number; z: number; k: number }>) => { for (const p of pts) if (p.k === K_BRIDGE) for (const d of [-0.45, 0.45]) { cells.add(ci(Math.floor(p.x + d), Math.floor(p.z))); cells.add(ci(Math.floor(p.x), Math.floor(p.z + d))); } };
  for (const e of s.edges) add(e.pts);
  for (const r of s.frontier.rivals) for (const l of r.lines) if (l.done) add(l.pts);
  bridges.set(s, { key, cells });
  return cells;
}

/** How hard a cell is to cross on horseback: 1 is open level ground, Infinity cannot be crossed. */
export function ground(s: GameState, cx: number, cz: number, br: Set<number> = bridgeCells(s)): number {
  if (cx < 0 || cz < 0 || cx >= N || cz >= N) return Infinity;
  const i = ci(cx, cz);
  if (s.water[i]) return br.has(i) ? 1.3 : isFordRow(cz) ? 2.4 : Infinity;
  const h = s.height, a = h[vi(cx, cz)], b = h[vi(cx + 1, cz)], c = h[vi(cx, cz + 1)], d = h[vi(cx + 1, cz + 1)];
  const steep = Math.max(a, b, c, d) - Math.min(a, b, c, d);
  if (steep > 4.2) return br.has(i) ? 1.3 : Infinity;
  return 1 + steep * 0.42 + (s.forest[i] ? 0.35 : 0);
}

const gCost = new Float32Array(N * N), came = new Int32Array(N * N), stamp = new Int32Array(N * N), shut = new Int32Array(N * N);
let run = 0;
const heapF = new Float64Array(N * N * 4), heapI = new Int32Array(N * N * 4);

/** The nearest cell to a point that a rider can stand on. */
export function footing(s: GameState, x: number, z: number, reach = 6): XZ {
  const cx = Math.max(0, Math.min(N - 1, Math.floor(x))), cz = Math.max(0, Math.min(N - 1, Math.floor(z)));
  const br = bridgeCells(s);
  if (ground(s, cx, cz, br) < Infinity) return { x: Math.max(0.3, Math.min(N - 0.3, x)), z: Math.max(0.3, Math.min(N - 0.3, z)) };
  let best: XZ | null = null, bd = Infinity;
  for (let dz = -reach; dz <= reach; dz++) for (let dx = -reach; dx <= reach; dx++) {
    const d = Math.hypot(dx, dz);
    if (d < bd && ground(s, cx + dx, cz + dz, br) < Infinity) { bd = d; best = { x: cx + dx + 0.5, z: cz + dz + 0.5 }; }
  }
  return best ?? { x, z };
}

/** The easiest way across country for a rider (A* over the cells), straightened where the ground allows. */
export function findTrail(s: GameState, from: XZ, to: XZ): XZ[] | null {
  const br = bridgeCells(s);
  const a = footing(s, from.x, from.z), b = footing(s, to.x, to.z);
  const sx = Math.floor(a.x), sz = Math.floor(a.z), tx = Math.floor(b.x), tz = Math.floor(b.z);
  if (ground(s, tx, tz, br) === Infinity) return null;
  if (clearRun(s, a, b, br)) return [b];
  run++;
  const start = ci(sx, sz), goal = ci(tx, tz);
  let size = 0;
  const push = (f: number, i: number) => {
    let c = size++;
    while (c > 0) { const p = (c - 1) >> 1; if (heapF[p] <= f) break; heapF[c] = heapF[p]; heapI[c] = heapI[p]; c = p; }
    heapF[c] = f; heapI[c] = i;
  };
  const pop = () => {
    const top = heapI[0], f = heapF[--size], i = heapI[size];
    let c = 0;
    for (;;) { let k = c * 2 + 1; if (k >= size) break; if (k + 1 < size && heapF[k + 1] < heapF[k]) k++; if (heapF[k] >= f) break; heapF[c] = heapF[k]; heapI[c] = heapI[k]; c = k; }
    heapF[c] = f; heapI[c] = i;
    return top;
  };
  gCost[start] = 0; stamp[start] = run; came[start] = -1;
  push(0, start);
  let found = false;
  while (size > 0) {
    const cur = pop();
    if (shut[cur] === run) continue;
    shut[cur] = run;
    if (cur === goal) { found = true; break; }
    const cx = cur % N, cz = (cur - cx) / N;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dz) continue;
      const nx = cx + dx, nz = cz + dz;
      if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
      const ni = nz * N + nx;
      if (shut[ni] === run) continue;
      const g = ground(s, nx, nz, br);
      if (g === Infinity) continue;
      // never squeeze diagonally past a cliff or the corner of deep water
      if (dx && dz && (ground(s, cx + dx, cz, br) === Infinity || ground(s, cx, cz + dz, br) === Infinity)) continue;
      const ng = gCost[cur] + g * (dx && dz ? 1.4142 : 1);
      if (stamp[ni] !== run || ng < gCost[ni]) { stamp[ni] = run; gCost[ni] = ng; came[ni] = cur; if (size < heapF.length - 1) push(ng + Math.hypot(tx - nx, tz - nz), ni); }
    }
  }
  if (!found) return null;
  const cells: XZ[] = [];
  for (let i = goal; i >= 0 && i !== start; i = came[i]) cells.push({ x: (i % N) + 0.5, z: Math.floor(i / N) + 0.5 });
  cells.reverse();
  cells[cells.length - 1] = b;
  // straighten: skip every point that can be ridden past without worse going
  const out: XZ[] = [];
  let at = a, k = 0;
  while (k < cells.length) {
    let far = k;
    for (let j = Math.min(cells.length - 1, k + 14); j > k; j--) if (clearRun(s, at, cells[j], br)) { far = j; break; }
    out.push(cells[far]); at = cells[far]; k = far + 1;
  }
  return out;
}

/** True when the straight way between two points is easy going throughout. */
function clearRun(s: GameState, a: XZ, b: XZ, br: Set<number>): boolean {
  const len = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(len / 0.45);
  if (len > 40) return false;
  let worst = 0;
  for (let i = 1; i <= n; i++) { const g = ground(s, Math.floor(a.x + ((b.x - a.x) * i) / n), Math.floor(a.z + ((b.z - a.z) * i) / n), br); if (g === Infinity) return false; if (g > worst) worst = g; }
  return worst < 1.75;
}
