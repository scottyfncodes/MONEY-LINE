import * as THREE from 'three';
import { STRUCT } from '../sim/frontier/config';
import { canSee, hasSeen } from '../sim/frontier/fog';
import { OUTLAW, PLAYER, type Faction, type Unit, type UnitKind } from '../sim/frontier/types';
import { heightAt } from '../sim/terrain';
import { tripPose } from '../sim/trains';
import { K_TUNNEL, type GameState, type TrackPoint } from '../sim/types';
import { desert } from '../sim/worldgen';
import type { Fog } from './fog';
import { SIDE, coachGeometry, makeBreak, makeHideout, makePost, makeSeat, makeTown, unitGeometry } from './frontierKit';
import { MAT, VS, makeClaimMarker, makeLoco, makeMine } from './kit';

type Emit = (x: number, y: number, z: number, o: { vx?: number; vy?: number; vz?: number; life?: number; size?: number; grow?: number; shade?: number; tint?: number; alpha?: number }) => void;
/** People are drawn half as large again as life, or nobody would ever see them. */
const PEOPLE = 1.55;

interface Rider { mesh: THREE.Mesh; x: number; z: number; dir: number; gait: number; moving: number }
interface Fallen { mesh: THREE.Mesh; age: number; dir: number }

/** Everything on the map that is not the company's own railroad: riders, posts, towns, gangs and the barons. */
export class FrontierView {
  group = new THREE.Group();
  private still = new THREE.Group(); private riders = new Map<number, Rider>(); private fallen: Fallen[] = [];
  private geo = new Map<string, THREE.BufferGeometry>();
  /** settlements and camps stay on the map once seen, dimmed by the fog like the ground they stand on */
  private dim: THREE.Material;
  private rails = new THREE.Group(); private railKey = ''; private key = '';
  private engines = new Map<number, { group: THREE.Group; cars: THREE.Mesh[] }>();
  private smoke: Array<{ x: number; y: number; z: number; kind: 'stack' | 'fire' | 'camp'; seen: () => boolean }> = [];
  private tracers: { mesh: THREE.LineSegments; pos: Float32Array; col: Float32Array; life: Float32Array; tone: Float32Array; at: number };
  private clock = 0;

  constructor(private s: GameState, fog: Fog, private emit: Emit, private lay: (g: THREE.Group, lines: TrackPoint[][], o: { steel: boolean; wear?: (m: THREE.Material) => THREE.Material }) => void) {
    this.dim = fog.wear(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), 'solid');
    this.wear = (m) => fog.wear(m, 'solid');
    const n = 96, pos = new Float32Array(n * 6), col = new Float32Array(n * 6), g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mesh = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    mesh.frustumCulled = false; mesh.renderOrder = 4;
    this.tracers = { mesh, pos, col, life: new Float32Array(n), tone: new Float32Array(n), at: 0 };
    this.group.add(this.still, this.rails, mesh);
  }
  private wear: (m: THREE.Material) => THREE.Material;
  setState(s: GameState) {
    this.s = s; this.key = ''; this.railKey = '';
    for (const r of this.riders.values()) this.group.remove(r.mesh);
    for (const f of this.fallen) this.group.remove(f.mesh);
    for (const e of this.engines.values()) this.group.remove(e.group);
    this.riders.clear(); this.engines.clear(); this.fallen = [];
  }
  private y(x: number, z: number) { return heightAt(this.s, x, z) * VS; }

  // ───────────────────────────── what stands still ─────────────────────────────
  private syncStill() {
    const s = this.s, f = s.frontier;
    const key = [s.rev.structures, f.towns.map((t) => `${t.id}:${Math.floor(t.pop / 95)}:${t.holder}`).join(), f.hideouts.map((h) => +h.found + (h.dead ? 2 : 0)).join(''), f.posts.map((p) => `${p.id}${p.built >= 1 ? 'b' : ''}`).join(),
      f.rivals.map((r) => `${r.fallen}|${r.mines.map((m) => `${m.id}${m.hp > 0 ? '' : 'x'}`)}`).join(';'), s.deposits.map((d) => d.holder ?? '').join()].join('/');
    if (key === this.key) return;
    this.key = key;
    for (const c of [...this.still.children]) { this.still.remove(c); }
    this.smoke = [];
    const put = (o: THREE.Object3D, x: number, z: number, ry = 0, dim = true) => {
      o.position.set(x, this.y(x, z), z); o.rotation.y = ry;
      if (dim) o.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh && m.material === MAT.solid) m.material = this.dim; });
      this.still.add(o);
    };
    for (const t of f.towns) {
      put(makeTown(t.id, t.pop, t.holder, desert(t.x, t.z, s.seed) > 0.5), t.x, t.z, (t.id * 0.37) % 0.5 - 0.25);
      const burnt = f.rivals.find((r) => r.fallen === 'broken' && r.x === t.x && r.z === t.z);
      if (burnt) this.smoke.push({ x: t.x + 1, y: this.y(t.x, t.z) + 0.5, z: t.z, kind: 'fire', seen: () => canSee(s, t.x, t.z) });
      else this.smoke.push({ x: t.x - 1.2, y: this.y(t.x, t.z) + 0.8, z: t.z - 1, kind: 'camp', seen: () => canSee(s, t.x, t.z) });
    }
    for (const h of f.hideouts) if (h.found || h.dead) {
      put(makeHideout(h.dead), h.x, h.z, (h.id * 1.7) % 6);
      if (!h.dead) this.smoke.push({ x: h.x, y: this.y(h.x, h.z) + 0.2, z: h.z, kind: 'camp', seen: () => canSee(s, h.x, h.z) });
    }
    for (const p of f.posts) put(makePost(p.kind, p.faction, p.built >= 1), p.x, p.z, 0, p.faction !== PLAYER);
    for (const r of f.rivals) {
      if (!r.fallen) {
        const seat = makeSeat(r.id, desert(r.x, r.z, s.seed) > 0.5);
        put(seat.mesh, r.x, r.z);
        for (const v of seat.stacks) this.smoke.push({ x: r.x + v.x, y: this.y(r.x, r.z) + v.y, z: r.z + v.z, kind: 'stack', seen: () => canSee(s, r.x, r.z) });
      }
      for (const m of r.mines) {
        const g = makeMine(m.hp < m.max * 0.99 ? 0 : 1, false).group; put(g, m.x, m.z, 0.4);
        const flag = makeClaimMarker(SIDE[r.id], true); put(flag, m.x + 1.6, m.z + 1.4);
      }
    }
  }

  // ───────────────────────────── the barons' railroads ─────────────────────────────
  private syncRails() {
    const f = this.s.frontier;
    const key = f.rivals.map((r) => r.lines.map((l) => `${l.id}:${l.done ? 'd' : Math.floor(l.applied / 4)}${l.cut ? `c${l.cut.i}` : ''}`).join()).join(';');
    if (key !== this.railKey) {
      this.railKey = key;
      const lines = f.rivals.flatMap((r) => r.lines.map((l) => (l.done ? l.pts : l.pts.slice(0, l.applied + 1)))).filter((p) => p.length > 1);
      this.lay(this.rails, lines, { steel: false, wear: this.wear });
      for (const r of f.rivals) for (const l of r.lines) if (l.cut && l.pts[l.cut.i]) { const p = l.pts[l.cut.i], q = l.pts[Math.min(l.pts.length - 1, l.cut.i + 1)], b = makeBreak(); b.material = this.dim; b.position.set(p.x, p.h * VS, p.z); b.rotation.y = Math.atan2(-(q.z - p.z), q.x - p.x); this.rails.add(b); }
    }
  }
  private syncEngines(alpha: number, dt: number) {
    const s = this.s, live = new Set<number>();
    for (const r of s.frontier.rivals) for (const l of r.lines) {
      const t = l.train; if (!t || !l.done || t.shop > 0) continue;
      live.add(t.id);
      let v = this.engines.get(t.id);
      if (!v) {
        const group = new THREE.Group(), loco = makeLoco(l.town ? 'american' : 'tank', { cab: SIDE[r.id], boiler: 0x2c2f38 }); group.add(loco);
        const geo = this.shape(l.town ? `coach${r.id}` : `car${r.id}`, () => coachGeometry(l.town ? SIDE[r.id] : 0x5a4a3c)), cars = [0, 1, 2].map(() => { const c = new THREE.Mesh(geo, MAT.solid); c.castShadow = true; group.add(c); return c; });
        v = { group, cars }; this.engines.set(t.id, v); this.group.add(group);
      }
      const loco = v.group.children[0], len = loco.userData.length as number;
      const d = t.prev + (t.dist - t.prev) * alpha, trip = { pts: l.pts, cum: l.cum, length: l.length, edges: [], dist: 0, prev: 0 };
      const set = (o: THREE.Object3D, back: number) => {
        const p = tripPose(trip, Math.max(0, Math.min(l.length, d - back)));
        o.position.set(p.x, p.h * VS + 0.075, p.z); o.rotation.order = 'YZX'; o.rotation.y = Math.atan2(-p.dz, p.dx); o.rotation.z = Math.atan(p.dh * VS);
        o.visible = p.k !== K_TUNNEL && canSee(s, p.x, p.z);
      };
      // like the player's, the engine stays at the headquarters end
      const tail = Math.min(d, len + 0.8 * 3);
      set(loco, Math.max(0, tail - len * 0.5)); v.cars.forEach((c, i) => set(c, Math.max(0, tail - len - 0.8 * (i + 0.5))));
      if (loco.visible && Math.random() < dt * (t.wait > 0 ? 1.5 : 9)) { const w = (loco.userData.stack as THREE.Vector3).clone().applyEuler(loco.rotation).add(loco.position); this.emit(w.x, w.y, w.z, { vy: 0.8, life: 2.1, size: 0.13, grow: 0.65, shade: 0.55, alpha: 0.5 }); }
    }
    for (const [id, v] of this.engines) if (!live.has(id)) { this.group.remove(v.group); this.engines.delete(id); }
  }
  private shape(key: string, make: () => THREE.BufferGeometry) { let g = this.geo.get(key); if (!g) this.geo.set(key, (g = make())); return g; }
  private model(kind: UnitKind, side: Faction) { return this.shape(`${kind}${side}`, () => unitGeometry(kind, side)); }

  // ───────────────────────────── riders ─────────────────────────────
  /** Whether a unit is drawn at all this frame. */
  shows(u: Unit) { return u.aboard == null && (u.faction === PLAYER || canSee(this.s, u.x, u.z)); }
  spot(u: Unit): { x: number; z: number } { const r = this.riders.get(u.id); return r ? { x: r.x, z: r.z } : { x: u.x, z: u.z }; }
  private syncRiders(alpha: number, dt: number) {
    const live = new Set<number>();
    for (const u of this.s.frontier.units) {
      live.add(u.id);
      let r = this.riders.get(u.id);
      const x = u.px + (u.x - u.px) * alpha, z = u.pz + (u.z - u.pz) * alpha;
      if (!r) {
        const mesh = new THREE.Mesh(this.model(u.kind, u.faction), MAT.solid);
        mesh.castShadow = true; mesh.scale.setScalar(PEOPLE); this.group.add(mesh);
        r = { mesh, x, z, dir: u.dir, gait: u.id * 1.7, moving: 0 }; this.riders.set(u.id, r);
      }
      const shown = this.shows(u);
      r.mesh.visible = shown;
      const step = Math.hypot(x - r.x, z - r.z);
      r.x = x; r.z = z;
      if (!shown) continue;
      r.moving += ((step > 0.002 ? 1 : 0) - r.moving) * Math.min(1, dt * 8);
      const turn = Math.atan2(Math.sin(u.dir - r.dir), Math.cos(u.dir - r.dir)); r.dir += turn * Math.min(1, dt * 9);
      r.gait += Math.min(0.5, step * 5);
      const bob = Math.abs(Math.sin(r.gait)) * 0.06 * r.moving;
      r.mesh.position.set(x, this.y(x, z) + bob, z);
      r.mesh.rotation.set(0, r.dir - Math.PI / 2, Math.sin(r.gait * 2) * 0.07 * r.moving);
      if (r.moving > 0.6 && Math.random() < dt * 3) this.emit(x, this.y(x, z) + 0.05, z, { vy: 0.18, life: 0.9, size: 0.1, grow: 0.3, tint: 0xcdb48a, alpha: 0.32 });
    }
    for (const [id, r] of this.riders) if (!live.has(id)) { this.group.remove(r.mesh); this.riders.delete(id); }
    for (let i = this.fallen.length - 1; i >= 0; i--) {
      const f = this.fallen[i]; f.age += dt;
      const t = Math.min(1, f.age / 0.45);
      f.mesh.rotation.x = -Math.PI / 2 * t * t; 
      if (f.age > 5) f.mesh.position.y -= dt * 0.25;
      if (f.age > 7) { this.group.remove(f.mesh); this.fallen.splice(i, 1); }
    }
  }
  /** Somebody goes down where they stood. */
  fell(x: number, z: number, side: Faction) {
    if (this.fallen.length > 24) { this.group.remove(this.fallen[0].mesh); this.fallen.shift(); }
    const mesh = new THREE.Mesh(this.model(side === OUTLAW ? 'outlaw' : 'marshal', side), MAT.solid);
    mesh.scale.setScalar(PEOPLE); mesh.position.set(x, this.y(x, z) + 0.04, z); mesh.rotation.order = 'YXZ'; mesh.rotation.y = Math.random() * 6.28; mesh.castShadow = true;
    this.group.add(mesh); this.fallen.push({ mesh, age: 0, dir: 0 });
  }

  // ───────────────────────────── powder and lead ─────────────────────────────
  shot(x: number, z: number, tx: number, tz: number, heavy: boolean) {
    const t = this.tracers, n = t.life.length, lift = heavy ? 0.5 : 0.6;
    const y0 = this.y(x, z) + lift, y1 = this.y(tx, tz) + 0.35, dx = tx - x, dz = tz - z, l = Math.hypot(dx, dz) || 1;
    const i = t.at; t.at = (t.at + 1) % n;
    const j = (Math.random() - 0.5) * 0.35, sx = x + (dx / l) * 0.5, sz = z + (dz / l) * 0.5;
    t.pos.set([sx, y0, sz, tx - (dz / l) * j, y1 + (Math.random() - 0.5) * 0.2, tz + (dx / l) * j], i * 6);
    t.life[i] = heavy ? 0.13 : 0.17; t.tone[i] = heavy ? 1 : 0.7;
    this.emit(sx, y0, sz, { vx: (dx / l) * 0.7, vz: (dz / l) * 0.7, vy: 0.25, life: 0.75, size: heavy ? 0.16 : 0.12, grow: 0.35, shade: 0.95, alpha: 0.6 });
    if (Math.random() < 0.4) this.emit(tx, y1 - 0.25, tz, { vy: 0.5, life: 0.5, size: 0.08, grow: 0.2, tint: 0xc2a680, alpha: 0.5 });
  }
  private syncTracers(dt: number) {
    const t = this.tracers;
    for (let i = 0; i < t.life.length; i++) {
      const on = t.life[i] > 0 ? t.tone[i] : 0; t.life[i] -= dt;
      for (let k = 0; k < 2; k++) { const o = i * 6 + k * 3, v = on * (k ? 1 : 0.35); t.col[o] = v; t.col[o + 1] = v * 0.82; t.col[o + 2] = v * 0.45; }
    }
    t.mesh.geometry.attributes.position.needsUpdate = true; t.mesh.geometry.attributes.color.needsUpdate = true;
  }
  private syncSmoke(dt: number) {
    this.clock += dt;
    const s = this.s, black = (x: number, z: number, y: number, much: number) => { if (Math.random() < dt * much) this.emit(x + (Math.random() - 0.5) * 0.8, y, z + (Math.random() - 0.5) * 0.8, { vy: 0.9, life: 3, size: 0.24, grow: 1.1, shade: 0.2, alpha: 0.55 }); if (Math.random() < dt * much) this.emit(x + (Math.random() - 0.5) * 0.7, y, z + (Math.random() - 0.5) * 0.7, { vy: 0.6, life: 0.5, size: 0.2, grow: 0.15, tint: 0xffa63a, shade: 1, alpha: 0.8 }); };
    for (const p of this.smoke) {
      if (!p.seen()) continue;
      if (p.kind === 'fire') black(p.x, p.z, p.y, 5);
      else if (Math.random() < dt * (p.kind === 'stack' ? 3 : 1.4)) this.emit(p.x, p.y, p.z, { vy: 0.5, life: 3, size: 0.12, grow: 0.7, shade: p.kind === 'stack' ? 0.4 : 0.85, alpha: 0.36 });
    }
    // anything half destroyed burns, and says so from a long way off
    for (const m of [...s.mines, ...s.mills]) if (m.wrecked || (m.hp ?? STRUCT.works) < STRUCT.works * 0.5) black(m.x, m.z, this.y(m.x, m.z) + 0.5, m.wrecked ? 5 : 3);
    for (const p of s.frontier.posts) if (p.built >= 1 && p.hp < p.max * 0.5 && canSee(s, p.x, p.z)) black(p.x, p.z, this.y(p.x, p.z) + 0.8, 4);
    for (const r of s.frontier.rivals) { if (!r.fallen && r.hp < r.max * 0.6 && canSee(s, r.x, r.z)) black(r.x, r.z, this.y(r.x, r.z) + 1.2, 6); for (const m of r.mines) if (m.hp < m.max * 0.5 && canSee(s, m.x, m.z)) black(m.x, m.z, this.y(m.x, m.z) + 0.5, 4); }
    if (s.frontier.cityHp > 0 && s.frontier.cityHp < STRUCT.city * 0.6) black(s.city.x, s.city.z, this.y(s.city.x, s.city.z) + 0.8, 7);
  }

  update(alpha: number, dt: number) {
    this.syncStill(); this.syncRails(); this.syncEngines(alpha, dt); this.syncRiders(alpha, dt); this.syncTracers(dt); this.syncSmoke(dt);
  }
  /** Whether a building of somebody else's is known to be there. */
  known(x: number, z: number) { return hasSeen(this.s, x, z); }
}

