import { canAfford, note, shortfall, spend } from '../economy';
import { levelPad, siteProblem } from '../facilities';
import { recomputeLocks } from '../terrain';
import { fail, ok, type GameState, type Result } from '../types';
import { GUARD, POSTS, POST_RULES, rivalDef } from './config';
import { hasSeen } from './fog';
import { atWar, hostile, liveRivals } from './refs';
import { alarm, strike } from './strike';
import { PLAYER, type Faction, type Post, type PostKind } from './types';

export const myPosts = (s: GameState) => s.frontier.posts.filter((p) => p.faction === PLAYER);
export const postUpkeep = (s: GameState) => myPosts(s).reduce((a, p) => a + (p.built >= 1 ? POSTS[p.kind].upkeep : 0), 0);

export function postSite(s: GameState, x: number, z: number): string | null {
  if (!atWar(s)) return 'Nobody threatens this valley. There is nothing to guard against.';
  if (!hasSeen(s, x, z)) return 'Nobody has scouted that ground yet.';
  if (myPosts(s).length >= POST_RULES.max) return `The company can man ${POST_RULES.max} posts and no more.`;
  if (s.frontier.posts.some((p) => Math.hypot(p.x - x, p.z - z) < POST_RULES.apart)) return 'Too close to another post.';
  for (const r of liveRivals(s)) if (Math.hypot(r.x - x, r.z - z) < POST_RULES.fromHq) return `${rivalDef(r.id).seat} would never allow it.`;
  return siteProblem(s, x, z, POST_RULES.half, POST_RULES.maxRelief);
}

export function placePost(s: GameState, faction: Faction, kind: PostKind, x: number, z: number, name: string): Post {
  const d = POSTS[kind];
  levelPad(s, x, z, POST_RULES.half);
  const p: Post = { id: s.nextId++, faction, kind, x, z, hp: Math.round(d.hp * 0.25), max: d.hp, built: 0, cool: 0, name };
  s.frontier.posts.push(p);
  recomputeLocks(s); s.rev.structures++;
  return p;
}

const PLACES = ['Lonesome', 'Cutbank', 'Magpie', 'Split Rock', 'Badger', 'Whitetail', 'Dry Fork', 'Lantern', 'Cottonwood', 'Buzzard', 'Horseshoe', 'Tin Cup'];
export function buildPost(s: GameState, kind: PostKind, x: number, z: number): Result<Post> {
  const d = POSTS[kind];
  if (!d) return fail('The company does not build that.');
  x = Math.round(x); z = Math.round(z);
  const why = postSite(s, x, z);
  if (why) return fail(why);
  if (!canAfford(s, d.cost)) return fail(shortfall(s, d.cost));
  spend(s, d.cost, 'construction');
  const free = PLACES.filter((n) => !myPosts(s).some((p) => p.name.startsWith(n)));
  const place = free.length ? free[(x * 7 + z * 13) % free.length] : 'Company';
  const p = placePost(s, PLAYER, kind, x, z, `${place} ${kind === 'tower' ? 'Lookout' : kind === 'camp' ? 'Camp' : 'Blockhouse'}`);
  note(s, 'info', `Timber is on its way for ${p.name}. It will stand in ${d.days} days, sooner with a work gang.`);
  return ok(p);
}
export function abandonPost(s: GameState, id: number): Result {
  const f = s.frontier, p = f.posts.find((q) => q.id === id && q.faction === PLAYER);
  if (!p) return fail('No such post.');
  f.posts.splice(f.posts.indexOf(p), 1);
  for (const h of f.hires) if (h.post === id) h.post = null;
  recomputeLocks(s); s.rev.structures++;
  note(s, 'info', `${p.name} has been pulled down.`);
  return ok();
}

/** Raise posts under construction and let the finished ones shoot. */
export function tickPosts(s: GameState, dt: number) {
  const f = s.frontier;
  for (const p of f.posts.slice()) {
    const d = POSTS[p.kind];
    if (p.built < 1) {
      const gangs = p.faction === PLAYER ? f.units.filter((u) => u.faction === PLAYER && u.kind === 'gang' && Math.hypot(u.x - p.x, u.z - p.z) < 3.5).length : 0;
      const step = (dt / d.days) * (1 + Math.min(3, gangs));
      p.built = Math.min(1, p.built + step); p.hp = Math.min(p.max, p.hp + p.max * 0.75 * step);
      if (p.built >= 1) { s.rev.structures++; if (p.faction === PLAYER) { s.events.push({ type: 'built', what: 'post', x: p.x, z: p.z }); note(s, 'good', `${p.name} is manned.`); } }
      continue;
    }
    if (!d.dps) continue;
    let best = null, bd: number = d.range;
    for (const u of f.units) { if (u.aboard != null || !hostile(p.faction, u.faction)) continue; const q = Math.hypot(u.x - p.x, u.z - p.z); if (q < bd) { bd = q; best = u; } }
    if (!best) continue;
    p.cool -= dt;
    if (p.cool <= 0) { p.cool = 0.28; s.events.push({ type: 'shot', x: p.x, z: p.z, tx: best.x, tz: best.z, heavy: false }); }
    if (p.faction === PLAYER) alarm(s, p.x, p.z, `${p.name} has opened fire.`);
    strike(s, p.faction, { k: 'unit', id: best.id }, d.dps * (p.faction === PLAYER && s.upgrades.repeaters ? GUARD.repeaters : 1) * dt);
  }
}
