import { spend, note } from '../economy';
import type { GameState, Result } from '../types';
import { fail, ok } from '../types';
import { RESOURCES } from '../config';
import { FOG, STRUCT } from './config';
import { firstSurvey, updateFog } from './fog';
import { outlawTurn, tickMessengers, tickOutlaws } from './outlaws';
import { abandonPost, buildPost, postUpkeep, tickPosts } from './posts';
import { atWar } from './refs';
import { dailyRivals, tickRivals } from './rival';
import { buyShares, payDividends, sellShares } from './shares';
import { mendEdge } from './strike';
import { acceptContract, dailyContracts, dailyControl, dailyTowns, dropContract } from './towns';
import { PLAYER, type PostKind, type Ref, type UnitKind } from './types';
import { addUnit, cancelHire, command, damage, dismiss, guardWages, hire, mendWorks, tickHires, tickUnits, type PlayerOrder } from './units';

/** The first morning of a war: a scout and a marshal on the payroll, and the country between home and the claim known. */
export function openFrontier(s: GameState) {
  const f = s.frontier;
  f.cityHp = STRUCT.city;
  if (!atWar(s)) return;
  addUnit(s, PLAYER, 'scout', s.city.x + 7, s.city.z + 1.5, 0);
  addUnit(s, PLAYER, 'marshal', s.city.x + 7.6, s.city.z + 3, 0);
  firstSurvey(s);
}

/** One tick of everything beyond the company's fence. In peace there are only towns and contracts, and those go by the day. */
export function tickFrontier(s: GameState, dt: number) {
  if (!atWar(s)) return;
  tickHires(s, dt);
  tickUnits(s, dt, outlawTurn);
  tickPosts(s, dt);
  tickMessengers(s, dt);
  tickOutlaws(s);
  tickRivals(s, dt);
  if (s.tick % 10 === 0) { sectionMen(s, dt * 10); prospectors(s); }
  if (s.tick % FOG.every === 0) updateFog(s);
}
export function dailyFrontier(s: GameState) {
  if (atWar(s)) {
    spend(s, guardWages(s) + postUpkeep(s), 'guard');
    dailyRivals(s); payDividends(s);
  }
  dailyTowns(s); dailyContracts(s); dailyControl(s);
}

const enemyNear = (s: GameState, x: number, z: number, r: number) => s.frontier.units.some((u) => u.faction !== PLAYER && Math.hypot(u.x - x, u.z - z) < r);
/** The company's own section men mend what is broken in time, if nobody is shooting at them. */
function sectionMen(s: GameState, dt: number) {
  for (const d of damage(s)) {
    if (d.ref.k === 'post' || enemyNear(s, d.x, d.z, 8)) continue;
    if (d.ref.k === 'track') { const e = s.edges.find((q) => q.id === d.ref.id)!; e.cut!.fix += dt / STRUCT.cutDays; if (e.cut!.fix >= 1) { mendEdge(s, e); spend(s, STRUCT.cutCost, 'repairs'); note(s, 'info', 'Section men have relaid the broken track.'); } }
    else { const w = (d.ref.k === 'mine' ? s.mines : s.mills).find((q) => q.id === d.ref.id)!; mendWorks(s, w, STRUCT.selfMend * dt); spend(s, STRUCT.selfMend * STRUCT.mendCost * dt, 'repairs'); }
  }
}
/** Ore is found by riding over it: anybody on the payroll who passes a showing sends word. */
function prospectors(s: GameState) {
  for (const d of s.deposits) {
    if (d.discovered) continue;
    const u = s.frontier.units.find((q) => q.faction === PLAYER && Math.hypot(q.x - d.x, q.z - d.z) < (q.kind === 'scout' ? 7 : 4.5));
    if (!u) continue;
    d.discovered = true; d.surveyLevel = 0; d.rumor = null; s.stats.discoveries++;
    s.events.push({ type: 'discovery', deposit: d.id });
    note(s, 'good', `${u.name} sends word of ${RESOURCES[d.resource].name.toLowerCase()} showing at surface: the ${d.name}.${d.holder != null ? '' : ' The claim is open for filing.'}`);
  }
}

export type FrontierCommand =
  | { type: 'hire'; kind: UnitKind; post?: number | null } | { type: 'cancelHire'; id: number } | { type: 'dismiss'; units: number[] }
  | ({ type: 'order'; target?: Ref } & PlayerOrder)
  | { type: 'post'; kind: PostKind; x: number; z: number } | { type: 'abandonPost'; id: number }
  | { type: 'acceptContract'; id: number } | { type: 'dropContract'; id: number }
  | { type: 'buyShares'; rival: number } | { type: 'sellShares'; rival: number }
  | { type: 'readOutcome' };

export function execFrontier(s: GameState, c: FrontierCommand): Result<unknown> {
  switch (c.type) {
    case 'acceptContract': return acceptContract(s, c.id);
    case 'dropContract': return dropContract(s, c.id);
    case 'readOutcome': if (s.frontier.outcome) s.frontier.outcome.seen = true; return ok();
  }
  if (!atWar(s)) return fail('This venture is at peace.');
  switch (c.type) {
    case 'hire': return hire(s, c.kind, c.post ?? null);
    case 'cancelHire': return cancelHire(s, c.id);
    case 'dismiss': return dismiss(s, c.units);
    case 'order': return command(s, c);
    case 'post': return buildPost(s, c.kind, c.x, c.z);
    case 'abandonPost': return abandonPost(s, c.id);
    case 'buyShares': return buyShares(s, c.rival);
    case 'sellShares': return sellShares(s, c.rival);
  }
}
/** True beside a railhead with a work gang lending a hand. */
export const gangAt = (s: GameState, x: number, z: number) => s.frontier.units.some((u) => u.faction === PLAYER && u.kind === 'gang' && Math.hypot(u.x - x, u.z - z) < 6);
