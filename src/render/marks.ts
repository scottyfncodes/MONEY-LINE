import { STRUCT } from '../sim/frontier/config';
import { canSee } from '../sim/frontier/fog';
import { mark } from '../sim/frontier/refs';
import { OUTLAW, PLAYER, type Ref, type Unit } from '../sim/frontier/types';
import type { GameState } from '../sim/types';
import { GLYPH } from '../ui/glyphs';
import { sideCss } from './frontierKit';
import type { World } from './world';

const CARD = '#143327', GOLD = '#e7b63c', INK = '#12241c', RED = '#f0694a';
const paths = new Map<string, Path2D>();
const glyph = (k: keyof typeof GLYPH) => { let p = paths.get(k); if (!p) paths.set(k, (p = new Path2D(GLYPH[k]))); return p; };

export interface Pennant { x: number; z: number; tone: 'march' | 'attack' | 'mend'; at: number }
export interface MarkView {
  squad: Set<number>; box: { x0: number; y0: number; x1: number; y1: number } | null;
  /** what the pointer is over, outlined so an order lands where it is meant to */
  over: { x: number; z: number; r: number; hostile: boolean } | null;
  pennants: Pennant[];
}
export interface Token { id: number; x: number; y: number; r: number }

/** Marks laid over the valley: whose rider that is, how badly hurt, and where they have been told to go. */
export class Marks {
  /** where each unit's token was drawn last, for picking */
  tokens: Token[] = [];
  private ctx: CanvasRenderingContext2D;
  constructor(private canvas: HTMLCanvasElement, private world: World) { this.ctx = canvas.getContext('2d')!; }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1), w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) { this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr); }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.clearRect(0, 0, w, h);
  }

  draw(s: GameState, v: MarkView) {
    const c = this.ctx, w = this.world, f = s.frontier, now = w.now(), flat = Math.sin(w.cam.pitch);
    this.resize(); this.tokens = [];
    const ring = (x: number, z: number, r: number, color: string, width: number, dash?: number[]) => {
      const p = w.project(x, z, 0.05); if (!p.visible) return;
      const k = w.scaleAt(x, z) * r;
      c.beginPath(); c.ellipse(p.x, p.y, Math.max(7, k), Math.max(7 * flat, k * flat), 0, 0, 6.2832); c.lineWidth = width; c.strokeStyle = color; if (dash) c.setLineDash(dash); c.stroke(); c.setLineDash([]);
    };

    if (f.mode === 'war') {
      // where the party has been sent
      // one trail to a place is enough, however many ride it
      const said = new Set<string>();
      for (const u of f.units) if (v.squad.has(u.id) && u.aboard == null) {
        const o = u.order, to = o.type === 'move' || o.type === 'hunt' ? o : o.type === 'attack' || o.type === 'repair' ? mark(s, o.target) ?? null : null;
        if (!to) continue;
        const a = w.project(u.x, u.z, 0.1), b = w.project(to.x, to.z, 0.1);
        if (!a.visible && !b.visible) continue;
        const key = `${Math.round(to.x / 4)},${Math.round(to.z / 4)}`, from = `${key}:${Math.round(u.x / 6)},${Math.round(u.z / 6)}`;
        if (said.has(from)) continue; said.add(from);
        c.beginPath(); c.moveTo(a.x, a.y);
        for (const q of u.path.slice(0, 60)) { const p = w.project(q.x, q.z, 0.1); c.lineTo(p.x, p.y); }
        c.lineTo(b.x, b.y);
        c.setLineDash([5, 6]); c.lineDashOffset = -now * 14; c.lineWidth = 1.6; c.globalAlpha = 0.6; c.strokeStyle = o.type === 'attack' ? RED : GOLD; c.stroke(); c.globalAlpha = 1; c.setLineDash([]);
        if (!said.has(key)) { said.add(key); ring(to.x, to.z, o.type === 'attack' ? 1.4 : 0.5, o.type === 'attack' ? RED : GOLD, 1.6); }
      }
      for (const u of f.units) if (v.squad.has(u.id) && u.aboard == null) { const p = w.frontier.spot(u); ring(p.x, p.z, 0.46, GOLD, 1.8); }
    }
    if (v.over) ring(v.over.x, v.over.z, v.over.r, v.over.hostile ? RED : GOLD, 2.2);
    for (const p of v.pennants) { const t = (now - p.at) / 0.55; if (t < 1) ring(p.x, p.z, 2.4 * (1 - t) + 0.4, p.tone === 'attack' ? RED : GOLD, 2.6); }

    this.buildings(s, v);
    if (f.mode === 'war') this.riders(s, v);

    for (const p of w.pings) { const age = now - p.at; if (age > 6) continue; const t = (age % 1.1) / 1.1; c.globalAlpha = 1 - t; ring(p.x, p.z, 0.8 + t * 5, RED, 3); c.globalAlpha = 1; }
    if (v.box) {
      const { x0, y0, x1, y1 } = v.box, x = Math.min(x0, x1), y = Math.min(y0, y1), bw = Math.abs(x1 - x0), bh = Math.abs(y1 - y0);
      c.fillStyle = 'rgba(231,182,60,.14)'; c.fillRect(x, y, bw, bh); c.strokeStyle = GOLD; c.lineWidth = 1.5; c.strokeRect(x + 0.5, y + 0.5, bw, bh);
    }
  }

  private bar(x: number, y: number, width: number, part: number, color: string) {
    const c = this.ctx, h = 5;
    c.fillStyle = INK; c.beginPath(); c.roundRect(x - width / 2 - 1.5, y - 1.5, width + 3, h + 3, 3); c.fill();
    c.fillStyle = part < 0.35 ? RED : color; c.beginPath(); c.roundRect(x - width / 2, y, Math.max(2, width * Math.max(0, Math.min(1, part))), h, 2); c.fill();
  }

  private riders(s: GameState, v: MarkView) {
    const c = this.ctx, w = this.world, far = w.cam.dist;
    const r = far > 190 ? 9 : far > 60 ? 10.5 : 12;
    type Tok = { u: Unit; x: number; y: number; n: number; picked: boolean };
    const toks: Tok[] = [];
    // from far off a party shares one mark with a count on it
    const near = far > 95 ? 20 : 0;
    const list = s.frontier.units.filter((u) => w.frontier.shows(u)).sort((a, b) => b.max - a.max);
    for (const u of list) {
      const at = w.frontier.spot(u), p = w.project(at.x, at.z, 1.15); if (!p.visible) continue;
      const picked = v.squad.has(u.id), mate = near ? toks.find((t) => t.u.faction === u.faction && t.picked === picked && Math.hypot(t.x - p.x, t.y - p.y) < near) : undefined;
      this.tokens.push({ id: u.id, x: p.x, y: p.y - r, r });
      if (mate) { mate.n++; continue; }
      toks.push({ u, x: p.x, y: p.y - r, n: 1, picked });
    }
    toks.sort((a, b) => a.y - b.y);
    for (const t of toks) {
      const side = sideCss(t.u.faction), { x, y } = t;
      c.beginPath(); c.moveTo(x - 4, y + r - 2); c.lineTo(x, y + r + 5); c.lineTo(x + 4, y + r - 2); c.closePath(); c.fillStyle = side; c.fill();
      c.beginPath(); c.arc(x, y, r + 1.5, 0, 6.2832); c.fillStyle = INK; c.fill();
      c.beginPath(); c.arc(x, y, r, 0, 6.2832); c.fillStyle = t.picked ? side : CARD; c.fill(); c.lineWidth = 2; c.strokeStyle = side; c.stroke();
      const k = (r * 1.34) / 24;
      c.save(); c.translate(x - 12 * k, y - 12 * k); c.scale(k, k); c.lineWidth = 2.3; c.lineCap = c.lineJoin = 'round'; c.strokeStyle = t.picked ? INK : side; c.stroke(glyph(t.u.kind)); c.restore();
      if (t.n > 1) this.badge(x + r * 0.9, y - r * 0.8, `${t.n}`, side);
      else if (t.u.loot > 0) this.badge(x + r * 0.9, y - r * 0.8, '$', GOLD);
      else if (t.u.rank > 0) for (let i = 0; i < t.u.rank; i++) { c.beginPath(); c.moveTo(x - 4, y - r - 3 - i * 3.6); c.lineTo(x, y - r - 6 - i * 3.6); c.lineTo(x + 4, y - r - 3 - i * 3.6); c.lineWidth = 2.6; c.strokeStyle = INK; c.stroke(); c.lineWidth = 1.5; c.strokeStyle = side; c.stroke(); }
      if (t.n === 1 && (t.u.hp < t.u.max - 0.5)) this.bar(x, y + r + 6, 26, t.u.hp / t.u.max, side);
    }
  }
  private badge(x: number, y: number, text: string, color: string) {
    const c = this.ctx; c.beginPath(); c.arc(x, y, 7, 0, 6.2832); c.fillStyle = color; c.fill(); c.lineWidth = 1.5; c.strokeStyle = INK; c.stroke();
    c.fillStyle = INK; c.font = '700 10px Archivo, Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, x, y + 0.5);
  }

  private buildings(s: GameState, v: MarkView) {
    const w = this.world, f = s.frontier;
    const show = (x: number, z: number, lift: number, part: number, color: string, width = 40) => { if (part >= 0.999) return; const p = w.project(x, z, lift); if (p.visible) this.bar(p.x, p.y, width, part, color); };
    for (const m of [...s.mines, ...s.mills]) show(m.x, m.z, 1.9, (m.hp ?? STRUCT.works) / STRUCT.works, GOLD);
    for (const p of f.posts) { const mine = p.faction === PLAYER; if (!mine && !canSee(s, p.x, p.z)) continue; show(p.x, p.z, 2.8, p.built < 1 ? p.built : p.hp / p.max, p.built < 1 ? '#f4ead0' : sideCss(p.faction)); }
    for (const t of s.trains) if (t.hp != null && t.trip) { const p = w.trainPos(t.id); if (p) show(p.x, p.z, 1.2, t.hp / STRUCT.train, GOLD, 30); }
    if (f.cityHp > 0) show(s.city.x, s.city.z, 2.9, f.cityHp / STRUCT.city, GOLD, 60);
    for (const h of f.hideouts) if (h.found && !h.dead && canSee(s, h.x, h.z)) show(h.x, h.z, 2.2, h.hp / h.max, sideCss(OUTLAW));
    for (const r of f.rivals) {
      if (!r.fallen && canSee(s, r.x, r.z)) show(r.x, r.z, 3.9, r.hp / r.max, sideCss(r.id), 64);
      for (const m of r.mines) if (canSee(s, m.x, m.z)) show(m.x, m.z, 1.9, m.hp / m.max, sideCss(r.id));
    }
    for (const e of s.edges) if (e.cut) this.repair(e.pts[e.cut.i], e.cut.fix);
    void v;
  }
  /** A break in the player's track: a pick in a red ring, filling as it is mended. */
  private repair(at: { x: number; z: number }, part: number) {
    const c = this.ctx, p = this.world.project(at.x, at.z, 0.7); if (!p.visible) return;
    c.beginPath(); c.arc(p.x, p.y, 13, 0, 6.2832); c.fillStyle = CARD; c.fill(); c.lineWidth = 3; c.strokeStyle = RED; c.stroke();
    if (part > 0) { c.beginPath(); c.arc(p.x, p.y, 13, -1.5708, -1.5708 + 6.2832 * Math.min(1, part)); c.strokeStyle = GOLD; c.stroke(); }
    c.save(); c.translate(p.x - 8, p.y - 8); c.scale(0.667, 0.667); c.lineWidth = 2.4; c.lineCap = c.lineJoin = 'round'; c.strokeStyle = '#f4ead0'; c.stroke(glyph('gang')); c.restore();
  }

  /** The unit whose token or body is nearest a screen point, within reach. */
  unitAt(s: GameState, x: number, y: number, reach: number, want: (u: Unit) => boolean): Unit | null {
    let best: Unit | null = null, bd = reach;
    for (const u of s.frontier.units) {
      if (!want(u) || !this.world.frontier.shows(u)) continue;
      const t = this.tokens.find((q) => q.id === u.id), at = this.world.frontier.spot(u), p = this.world.project(at.x, at.z, 0.4);
      const d = Math.min(t ? Math.hypot(t.x - x, t.y - y) - 4 : Infinity, Math.hypot(p.x - x, p.y - y));
      if (d < bd) { bd = d; best = u; }
    }
    return best;
  }
}

/** Something hostile near a point on the ground, that is not a rider. */
export function hostileAt(s: GameState, at: { x: number; z: number }, slack: number, track: boolean): Ref | null {
  const f = s.frontier, near = (o: { x: number; z: number }, r: number) => Math.hypot(o.x - at.x, o.z - at.z) <= Math.max(r, slack);
  for (const p of f.posts) if (p.faction !== PLAYER && canSee(s, p.x, p.z) && near(p, 1.3)) return { k: 'post', id: p.id };
  for (const h of f.hideouts) if (h.found && !h.dead && near(h, 2)) return { k: 'hideout', id: h.id };
  for (const r of f.rivals) {
    for (const l of r.lines) if (l.train && l.train.shop <= 0) { const m = mark(s, { k: 'rtrain', id: l.train.id }); if (m && canSee(s, m.x, m.z) && near(m, 1.4)) return { k: 'rtrain', id: l.train.id }; }
    for (const m of r.mines) if (m.hp > 0 && f.explored[Math.floor(m.z) * s.size + Math.floor(m.x)] && near(m, 1.9)) return { k: 'rmine', id: m.id };
    if (!r.fallen && f.explored[r.z * s.size + r.x] && near(r, 4)) return { k: 'hq', id: r.id };
    if (track) for (const l of r.lines) { let bi = -1, bd = Math.max(0.9, slack * 0.6); for (let i = 2; i <= Math.min(l.applied, l.pts.length - 2); i++) { const d = Math.hypot(l.pts[i].x - at.x, l.pts[i].z - at.z); if (d < bd && canSee(s, l.pts[i].x, l.pts[i].z)) { bd = d; bi = i; } } if (bi >= 0 && !l.cut) return { k: 'rtrack', id: l.id, i: bi }; }
  }
  return null;
}
