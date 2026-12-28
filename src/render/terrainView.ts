import * as THREE from 'three';
import { WORLD } from '../sim/config';
import { hash2, noise2 } from '../sim/rng';
import type { GameState } from '../sim/types';
import { ci, desert, riverSurface, riverX, vi } from '../sim/worldgen';
import { FORDS, isFordRow } from '../sim/frontier/config';
import type { Fog } from './fog';
import { Kit, PAL, VS } from './kit';

const N = WORLD.size;
const CH = 16;                  // cells per chunk side
const CN = N / CH;

const c = (hex: number) => new THREE.Color(hex);
const C = {
  grassLow: c(PAL.grassLow), grassHigh: c(PAL.grassHigh), forest: c(PAL.forestFloor), meadow: c(PAL.meadow),
  rock: c(PAL.rock), rockDark: c(PAL.rockDark), rockPale: c(PAL.rockPale), snow: c(PAL.snow),
  earth: c(PAL.earth), earthDark: c(PAL.earthDark), bed: c(PAL.riverbed), ford: c(0xb9ad8c),
  sand: c(PAL.sand), sandPale: c(PAL.sandPale), red: c(PAL.redRock), redDark: c(PAL.redRockDark), redPale: c(PAL.redRockPale), prairie: c(PAL.prairie),
};
const tmp = new THREE.Color();
/** How dry each cell is, 0..1: green valley, golden prairie to the south, red desert to the east. Fixed by the seed. */
let dry = new Float32Array(0), drySeed = NaN;
function climate(seed: number): Float32Array {
  if (drySeed === seed) return dry;
  dry = new Float32Array(N * N); drySeed = seed;
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) dry[ci(x, z)] = desert(x + 0.5, z + 0.5, seed);
  return dry;
}
const prairieAt = (z: number) => THREE.MathUtils.smoothstep(z, WORLD.home - 6, WORLD.home + 16);

const band = new THREE.Color();
/** Colour of one terrain triangle: what the ground is made of, how high it is, and whether people have dug it. */
function faceColor(s: GameState, cx: number, cz: number, i0: number, i1: number, i2: number, out: THREE.Color) {
  const h = (s.height[i0] + s.height[i1] + s.height[i2]) / 3;
  const soil = (s.soil[i0] + s.soil[i1] + s.soil[i2]) / 3;
  const worked = Math.max(Math.abs(s.height[i0] - s.baseHeight[i0]), Math.abs(s.height[i1] - s.baseHeight[i1]), Math.abs(s.height[i2] - s.baseHeight[i2]));
  const n = hash2(cx, cz, s.seed + 9) - 0.5;
  const cell = ci(cx, cz);
  if (s.water[cell]) { out.copy(isFordRow(cz) ? C.ford : C.bed); return; }
  const arid = climate(s.seed)[cell];
  const lo = Math.min(s.height[i0], s.height[i1], s.height[i2]), hi = Math.max(s.height[i0], s.height[i1], s.height[i2]);
  const steep = hi - lo;
  if (soil < 0.22) {
    // bare rock: paler with height, fresh-cut rock darker
    out.copy(C.rock).lerp(C.rockPale, THREE.MathUtils.clamp((h - 18) / 16, 0, 1));
    if (h > 36) out.lerp(C.snow, THREE.MathUtils.clamp((h - 36) / 6, 0, 0.85));
    if (steep > 1.3) out.lerp(C.rockDark, 0.35);
    if (worked > 0.15) out.lerp(C.rockDark, 0.3);
    if (arid > 0) { band.copy(C.red).lerp(Math.floor(h * 0.7) % 2 ? C.redDark : C.redPale, 0.42); if (steep > 1.3) band.lerp(C.redDark, 0.25); out.lerp(band, arid); }
  } else if (worked > 0.15) {
    out.copy(C.earth).lerp(C.earthDark, steep > 0.6 ? 0.45 : 0.1);
  } else {
    out.copy(C.grassLow).lerp(C.grassHigh, THREE.MathUtils.clamp((h - 4) / 14, 0, 1));
    out.lerp(C.meadow, THREE.MathUtils.clamp((noise2(cx * 0.11, cz * 0.11, s.seed + 3) - 0.45) * 2.2, 0, 0.55) * THREE.MathUtils.clamp((9 - h) / 5, 0, 1));
    out.lerp(C.prairie, prairieAt(cz) * (0.45 + 0.4 * noise2(cx * 0.07, cz * 0.07, s.seed + 5)));
    if (s.forest[cell]) out.lerp(C.forest, 0.7);
    if (arid > 0) out.lerp(band.copy(C.sand).lerp(C.sandPale, noise2(cx * 0.09, cz * 0.09, s.seed + 6)), arid);
    if (steep > 1.5) out.lerp(band.copy(C.rock).lerp(Math.floor(h * 0.7) % 2 ? C.redDark : C.red, arid), THREE.MathUtils.clamp((steep - 1.5) / 1.5, 0, 0.7 + 0.25 * arid));
    if (soil < 0.7) out.lerp(band.copy(C.rock).lerp(C.red, arid), 0.35);
  }
  out.offsetHSL(0, 0, n * 0.014);
}

/** The ground's colour at a cell, for the overview map. */
export function groundColor(s: GameState, x: number, z: number, out: THREE.Color): THREE.Color {
  if (s.water[ci(x, z)]) return out.copy(isFordRow(z) ? C.ford : WATER);
  faceColor(s, x, z, vi(x, z), vi(x + 1, z), vi(x, z + 1), out);
  return out;
}
const WATER = c(PAL.water);

export class TerrainView {
  group = new THREE.Group();
  private chunks: THREE.Mesh[] = [];
  private material: THREE.Material;
  private woods: THREE.Material;
  private trees = new Map<string, THREE.InstancedMesh>();
  private skirt: THREE.Mesh | null = null;
  private treeRev = '';
  private darkRev = '';
  water: THREE.Mesh | null = null;

  constructor(private s: GameState, private fog: Fog) {
    this.material = fog.wear(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), 'terrain');
    this.woods = fog.wear(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), 'tree');
    for (let cz = 0; cz < CN; cz++) for (let cx = 0; cx < CN; cx++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(CH * CH * 18), 3));
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(CH * CH * 18), 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(CH * CH * 18), 3));
      const m = new THREE.Mesh(geo, this.material);
      m.receiveShadow = true; m.castShadow = true;
      this.chunks.push(m); this.group.add(m);
      this.buildChunk(cx, cz);
    }
    this.buildSkirt();
    this.buildWater();
    this.syncTrees();
  }

  setState(s: GameState) { this.s = s; for (let cz = 0; cz < CN; cz++) for (let cx = 0; cx < CN; cx++) this.buildChunk(cx, cz); this.buildSkirt(); this.buildWater(); this.treeRev = ''; this.syncTrees(); }

  private buildChunk(chx: number, chz: number) {
    const s = this.s;
    const mesh = this.chunks[chz * CN + chx];
    const pos = mesh.geometry.attributes.position.array as Float32Array;
    const col = mesh.geometry.attributes.color.array as Float32Array;
    const nor = mesh.geometry.attributes.normal.array as Float32Array;
    let o = 0;
    const put = (x: number, z: number, i: number, color: THREE.Color, nx: number, ny: number, nz: number) => {
      pos[o] = x; pos[o + 1] = s.height[i] * VS; pos[o + 2] = z;
      col[o] = color.r; col[o + 1] = color.g; col[o + 2] = color.b;
      nor[o] = nx; nor[o + 1] = ny; nor[o + 2] = nz; o += 3;
    };
    for (let z = chz * CH; z < (chz + 1) * CH; z++) for (let x = chx * CH; x < (chx + 1) * CH; x++) {
      const a = vi(x, z), b = vi(x + 1, z), d = vi(x, z + 1), e = vi(x + 1, z + 1);
      // split along the diagonal that keeps the surface smoother
      const flip = Math.abs(s.height[a] - s.height[e]) > Math.abs(s.height[b] - s.height[d]);
      const tris: Array<[number, number, number, number, number, number, number, number, number]> = flip
        ? [[x, z, a, x, z + 1, d, x + 1, z, b], [x + 1, z, b, x, z + 1, d, x + 1, z + 1, e]]
        : [[x, z, a, x, z + 1, d, x + 1, z + 1, e], [x, z, a, x + 1, z + 1, e, x + 1, z, b]];
      for (const t of tris) {
        faceColor(s, x, z, t[2], t[5], t[8], tmp);
        const ux = t[3] - t[0], uy = (s.height[t[5]] - s.height[t[2]]) * VS, uz = t[4] - t[1];
        const vx = t[6] - t[0], vy = (s.height[t[8]] - s.height[t[2]]) * VS, vz = t[7] - t[1];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
        put(t[0], t[1], t[2], tmp, nx, ny, nz); put(t[3], t[4], t[5], tmp, nx, ny, nz); put(t[6], t[7], t[8], tmp, nx, ny, nz);
      }
    }
    mesh.geometry.attributes.position.needsUpdate = true;
    mesh.geometry.attributes.color.needsUpdate = true;
    mesh.geometry.attributes.normal.needsUpdate = true;
    mesh.geometry.computeBoundingSphere();
  }

  /** Rebuild only the chunks the simulation says were touched. */
  applyDirty() {
    const d = this.s.dirtyCells;
    if (!d.length) return;
    const touched = new Set<number>();
    for (let i = 0; i < d.length; i += 4) {
      const x0 = Math.max(0, Math.floor((d[i] - 1) / CH)), z0 = Math.max(0, Math.floor((d[i + 1] - 1) / CH));
      const x1 = Math.min(CN - 1, Math.floor((d[i + 2] + 1) / CH)), z1 = Math.min(CN - 1, Math.floor((d[i + 3] + 1) / CH));
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) touched.add(z * CN + x);
    }
    d.length = 0;
    for (const k of touched) this.buildChunk(k % CN, Math.floor(k / CN));
  }

  /** The cut sides of the diorama: strata down to the table. */
  private buildSkirt() {
    const s = this.s;
    if (this.skirt) { this.group.remove(this.skirt); this.skirt.geometry.dispose(); }
    const pos: number[] = [], col: number[] = [], tops: number[] = [];
    const base = -3.2;
    const bands = [c(PAL.strata1), c(PAL.strata2), c(PAL.strata3)];
    const quad = (x0: number, z0: number, h0: number, x1: number, z1: number, h1: number) => {
      const top0 = h0 * VS, top1 = h1 * VS;
      const levels = [1, 0.55, 0.2, 0];
      for (let b = 0; b < 3; b++) {
        const ya0 = base + (top0 - base) * levels[b], yb0 = base + (top0 - base) * levels[b + 1];
        const ya1 = base + (top1 - base) * levels[b], yb1 = base + (top1 - base) * levels[b + 1];
        pos.push(x0, ya0, z0, x0, yb0, z0, x1, ya1, z1, x1, ya1, z1, x0, yb0, z0, x1, yb1, z1);
        for (let k = 0; k < 6; k++) col.push(bands[b].r, bands[b].g, bands[b].b);
        tops.push(top0, top0, top1, top1, top0, top1);
      }
    };
    for (let i = 0; i < N; i++) {
      quad(i, N, s.height[vi(i, N)], i + 1, N, s.height[vi(i + 1, N)]);
      quad(i + 1, 0, s.height[vi(i + 1, 0)], i, 0, s.height[vi(i, 0)]);
      quad(N, i + 1, s.height[vi(N, i + 1)], N, i, s.height[vi(N, i)]);
      quad(0, i, s.height[vi(0, i)], 0, i + 1, s.height[vi(0, i + 1)]);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setAttribute('aTop', new THREE.Float32BufferAttribute(tops, 1));
    geo.computeVertexNormals();
    const mat = (this.skirt?.material as THREE.Material | undefined) ?? this.fog.wear(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }), 'skirt');
    this.skirt = new THREE.Mesh(geo, mat);
    this.group.add(this.skirt);
  }

  /** The river: one smooth ribbon along its course, wide enough to run under both banks. */
  private buildWater() {
    const s = this.s;
    if (this.water) { this.group.remove(this.water); this.water.geometry.dispose(); }
    const pos: number[] = [], col: number[] = [], deep = c(PAL.water), shoal = c(0xa7c4ac);
    const half = 3.4, step = 0.5;
    for (let z = -0.5; z < N + 0.5; z += step) {
      const x0 = riverX(z, s.seed), x1 = riverX(z + step, s.seed);
      const y0 = riverSurface(z) * VS, y1 = riverSurface(z + step) * VS;
      pos.push(x0 - half, y0, z, x0 + half, y0, z, x1 + half, y1, z + step, x0 - half, y0, z, x1 + half, y1, z + step, x1 - half, y1, z + step);
      // the river runs pale and broken over the gravel where it can be crossed
      const at = (zz: number) => tmp.copy(deep).lerp(shoal, 0.8 * FORDS.reduce((a, [f, t]) => Math.max(a, 1 - Math.min(1, Math.max(0, Math.abs(zz - (f + t + 1) / 2) - 1) / 1.6)), 0));
      for (const zz of [z, z, z + step, z, z + step, z + step]) { const q = at(zz); col.push(q.r, q.g, q.b); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const mat = (this.water?.material as THREE.Material | undefined) ?? this.fog.wear(new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0x9fc4c0, shininess: 60, transparent: true, opacity: 0.9, side: THREE.DoubleSide }), 'water');
    this.water = new THREE.Mesh(geo, mat);
    this.water.receiveShadow = true;
    this.group.add(this.water);
  }

  private models: Record<Wood, THREE.BufferGeometry> | null = null;
  /** Instanced woods: pines in the high valley, cottonwoods on the prairie, saguaro and sage in the desert. Rebuilt when trees are cleared. */
  syncTrees() { this.plant(); this.hideUnseen(); }
  /** Woods nobody has seen are folded flat under the sheet: leave them out of the frame altogether. */
  private hideUnseen() {
    const s = this.s, f = s.frontier, rev = `${this.treeRev}|${f.fogRev}|${f.mode}`;
    if (this.darkRev === rev) return;
    this.darkRev = rev;
    for (const [key, im] of this.trees) {
      const [, lx, lz] = key.split('|').map(Number);
      let seen = f.mode === 'peace';
      for (let z = Math.max(0, lz * LOT - 2); !seen && z < Math.min(N, (lz + 1) * LOT + 2); z++) {
        const row = z * N, from = row + Math.max(0, lx * LOT - 2), at = f.explored.indexOf(1, from);
        seen = at >= 0 && at < row + Math.min(N, (lx + 1) * LOT + 2);
      }
      im.visible = seen;
    }
  }
  private plant() {
    const s = this.s;
    const rev = `${s.rev.trees}|${s.rev.structures}|${s.edges.length}|${s.jobs.length}`;
    if (this.treeRev === rev) return;
    this.treeRev = rev;
    const models = (this.models ??= woods()), arid = climate(s.seed);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const lots = new Map<string, { kind: Wood; mats: THREE.Matrix4[]; tints: THREE.Color[] }>();
    for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
      const d = arid[ci(x, z)];
      let f = s.forest[ci(x, z)];
      if (!f) { // dry country is never quite empty: scrub and tall grass, wherever nobody has built
        const lone = hash2(x, z, 41), wild = d > 0.6 ? 0.075 : prairieAt(z) * (1 - d) * 0.085;
        if (lone > wild || s.water[ci(x, z)] || s.locked[vi(x, z)] || s.locked[vi(x + 1, z + 1)] || Math.abs(s.height[vi(x, z)] - s.height[vi(x + 1, z + 1)]) > 1) continue;
        f = 1;
      }
      const wood = s.forest[ci(x, z)] > 0, count = f >= 3 && d < 0.5 ? 2 : 1;
      for (let k = 0; k < count; k++) {
        const rx = hash2(x * 3 + k, z, 11), rz = hash2(x, z * 3 + k, 12), rs = hash2(x + k * 7, z, 13);
        const kind: Wood = d > 0.35 + rs * 0.3 ? (rx > 0.42 ? 'sage' : 'cactus') : !wood ? 'tuft' : prairieAt(z) > 0.3 + rs * 0.6 ? 'cottonwood' : 'pine';
        const px = x + 0.15 + rx * 0.7, pz = z + 0.15 + rz * 0.7;
        const fx = px - x, fz = pz - z;
        const h = s.height[vi(x, z)] * (1 - fx) * (1 - fz) + s.height[vi(x + 1, z)] * fx * (1 - fz) + s.height[vi(x, z + 1)] * (1 - fx) * fz + s.height[vi(x + 1, z + 1)] * fx * fz;
        const size = 0.75 + rs * 0.6 + (f - 1) * 0.08;
        const key = `${kind}|${Math.floor(x / LOT)}|${Math.floor(z / LOT)}`;
        let lot = lots.get(key); if (!lot) lots.set(key, (lot = { kind, mats: [], tints: [] }));
        p.set(px, h * VS - 0.02, pz); q.setFromAxisAngle(up, rs * 6.28); sc.set(size, size * (0.9 + rx * 0.35), size);
        lot.mats.push(m.compose(p, q, sc).clone());
        lot.tints.push(new THREE.Color().setHSL(0.25 + (rz - 0.5) * 0.2, 0.25, 0.88 + (rx - 0.5) * 0.2));
      }
    }
    // woods are laid out in lots so the ones off screen cost nothing
    for (const [key, im] of this.trees) if (!lots.has(key)) im.count = 0;
    for (const [key, lot] of lots) {
      let im = this.trees.get(key);
      if (!im || im.instanceMatrix.count < lot.mats.length) {
        if (im) { this.group.remove(im); im.dispose(); }
        im = new THREE.InstancedMesh(models[lot.kind], this.woods, lot.mats.length);
        im.castShadow = true; this.trees.set(key, im); this.group.add(im);
      }
      lot.mats.forEach((mm, i) => { im!.setMatrixAt(i, mm); im!.setColorAt(i, lot.tints[i]); });
      im.count = lot.mats.length;
      im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.computeBoundingSphere();
    }
  }
}

type Wood = 'pine' | 'cottonwood' | 'cactus' | 'sage' | 'tuft';
/** Cells along the side of one lot of trees. */
const LOT = 24;
function woods(): Record<Wood, THREE.BufferGeometry> {
  const pine = new Kit();
  pine.cone(PAL.pine, 0.34, 0.62, 0, 0.11, 0); pine.cone(PAL.pineLight, 0.23, 0.52, 0, 0.56, 0); pine.cyl(PAL.trunk, 0.06, 0.2, 0, 0, 0, 5, 0.045);
  const cotton = new Kit();
  cotton.add(new THREE.IcosahedronGeometry(0.34, 0), 0x7d9a52, 0, 0.62, 0, 0.3, 0.2, 0, 1, 0.82, 1); cotton.add(new THREE.IcosahedronGeometry(0.22, 0), 0x93ad5f, 0.18, 0.82, 0.08); cotton.cyl(PAL.trunk, 0.06, 0.4, 0, 0, 0, 5, 0.04);
  const cactus = new Kit();
  cactus.cyl(0x5f8a57, 0.075, 0.82, 0, 0, 0, 6, 0.06);
  cactus.barrel(0x5f8a57, 0.045, 0.2, 0.13, 0.38, 0, 5); cactus.cyl(0x6b9861, 0.045, 0.3, 0.22, 0.36, 0, 5); cactus.barrel(0x5f8a57, 0.04, 0.16, -0.11, 0.5, 0, 5); cactus.cyl(0x6b9861, 0.04, 0.2, -0.18, 0.48, 0, 5);
  const sage = new Kit();
  sage.add(new THREE.IcosahedronGeometry(0.16, 0), 0x9aa77c, 0, 0.08, 0, 0, 0, 0, 1, 0.7, 1); sage.add(new THREE.IcosahedronGeometry(0.11, 0), 0xaab389, 0.16, 0.05, 0.08, 0, 0.5, 0, 1, 0.7, 1);
  const tuft = new Kit();
  for (const [x, z, h] of [[0, 0, 0.24], [0.12, 0.07, 0.17], [-0.09, 0.1, 0.19], [0.03, -0.12, 0.16]]) tuft.cone(0xd9c878, 0.07, h, x, 0, z, 4);
  return { tuft: tuft.geometry(), pine: pine.geometry(), cottonwood: cotton.geometry(), cactus: cactus.geometry(), sage: sage.geometry() };
}
