import { WORLD } from '../config';
import type { GameState } from '../types';
import { ci } from '../worldgen';
import { FOG, POSTS, UNITS } from './config';
import { PLAYER } from './types';

const N = WORLD.size;

function reveal(s: GameState, x: number, z: number, r: number) {
  const f = s.frontier, r2 = r * r;
  const z0 = Math.max(0, Math.floor(z - r)), z1 = Math.min(N - 1, Math.ceil(z + r));
  for (let cz = z0; cz <= z1; cz++) {
    const dz = cz + 0.5 - z, w2 = r2 - dz * dz;
    if (w2 <= 0) continue;
    const w = Math.sqrt(w2);
    const x0 = Math.max(0, Math.round(x - w)), x1 = Math.min(N, Math.round(x + w));
    if (x1 > x0) { f.visible.fill(1, cz * N + x0, cz * N + x1); f.explored.fill(1, cz * N + x0, cz * N + x1); }
  }
}

/** Work out what the company can see from its people, posts, works and railroad. */
export function updateFog(s: GameState) {
  const f = s.frontier;
  if (f.mode === 'peace') return;
  f.visible.fill(0);
  const wire = s.upgrades.telegraph ? 1 : 0;
  reveal(s, s.city.x, s.city.z, FOG.city);
  for (const u of f.units) if (u.faction === PLAYER) reveal(s, u.x, u.z, UNITS[u.kind].sight);
  for (const p of f.posts) if (p.faction === PLAYER) reveal(s, p.x, p.z, p.built >= 1 ? POSTS[p.kind].sight + wire * 4 : 4);
  for (const m of s.mines) reveal(s, m.x, m.z, FOG.works);
  for (const m of s.mills) reveal(s, m.x, m.z, FOG.works);
  for (const st of s.stations) reveal(s, st.x, st.z, FOG.station + wire * 4);
  const rt = wire ? FOG.trackWire : FOG.track;
  for (const e of s.edges) for (let i = 0; i < e.pts.length; i += 6) reveal(s, e.pts[i].x, e.pts[i].z, rt);
  for (const j of s.jobs) for (let i = 0; i <= j.applied; i += 6) reveal(s, j.pts[i].x, j.pts[i].z, FOG.track + 1);
  let n = 0;
  for (let i = 0; i < f.explored.length; i++) n += f.explored[i];
  f.exploredShare = n / f.explored.length;
  f.fogRev++;
  // seeing is discovering: a camp of outlaws cannot stay a rumour once somebody has ridden past it
  for (const h of f.hideouts) if (!h.found && !h.dead && canSee(s, h.x, h.z)) {
    h.found = true;
    s.events.push({ type: 'alarm', x: h.x, z: h.z, text: `The ${h.name} are camped here.`, grave: false });
  }
}

const cellOf = (x: number, z: number) => ci(Math.max(0, Math.min(N - 1, Math.floor(x))), Math.max(0, Math.min(N - 1, Math.floor(z))));
export const canSee = (s: GameState, x: number, z: number) => s.frontier.mode === 'peace' || s.frontier.visible[cellOf(x, z)] === 1;
export const hasSeen = (s: GameState, x: number, z: number) => s.frontier.mode === 'peace' || s.frontier.explored[cellOf(x, z)] === 1;

/** What the company knows on its first morning: home, the claim, and the country between them. */
export function firstSurvey(s: GameState) {
  const gold = s.deposits[0], c = s.city;
  for (let k = 0; k <= 12; k++) {
    const t = k / 12;
    reveal(s, c.x + (gold.x - c.x) * t, c.z + (gold.z - c.z) * t, 21 - 8 * t);
  }
  updateFog(s);
}
