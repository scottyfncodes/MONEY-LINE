import * as THREE from 'three';
import { RIVALS } from '../sim/frontier/config';
import { OUTLAW, PLAYER, type Faction, type PostKind, type UnitKind } from '../sim/frontier/types';
import { hash2 } from '../sim/rng';
import { Kit, MAT, PAL } from './kit';

/** Each side's colour: coats, flags, map marks. The player is gold leaf, outlaws are the red of a wanted poster. */
export const SIDE: Record<Faction, number> = { [PLAYER]: 0xe7b63c, [OUTLAW]: 0xd9614e, ...Object.fromEntries(RIVALS.map((r) => [r.id, new THREE.Color(r.color).getHex()])) };
export const sideCss = (f: Faction) => `#${(SIDE[f] ?? 0xffffff).toString(16).padStart(6, '0')}`;
const coat = (f: Faction) => (f === OUTLAW ? 0x3b302d : SIDE[f]);

const HORSE = [0x6a4630, 0x3c2d25, 0x9a7550, 0xc9b494];
function horse(k: Kit, x: number, z: number, hide: number, big = 1) {
  const b = big;
  k.box(hide, 0.34 * b, 0.13 * b, 0.12 * b, x, 0.15 * b, z);
  for (const [lx, lz] of [[-0.13, -0.04], [-0.13, 0.04], [0.13, -0.04], [0.13, 0.04]]) k.box(hide, 0.035 * b, 0.17 * b, 0.03 * b, x + lx * b, 0, z + lz * b);
  k.add(new THREE.BoxGeometry(0.08 * b, 0.2 * b, 0.07 * b), hide, x + 0.2 * b, 0.33 * b, z, 0, 0, -0.55);
  k.add(new THREE.BoxGeometry(0.14 * b, 0.06 * b, 0.06 * b), hide, x + 0.3 * b, 0.41 * b, z, 0, 0, -0.35);
  k.add(new THREE.BoxGeometry(0.03 * b, 0.14 * b, 0.03 * b), 0x2b211c, x - 0.19 * b, 0.2 * b, z, 0, 0, -0.35);
}
function man(k: Kit, x: number, y: number, z: number, side: Faction, hat: number, standing = true) {
  if (standing) k.box(0x4a4440, 0.06, 0.1, 0.07, x, y, z);
  const t = y + (standing ? 0.1 : 0);
  k.box(coat(side), 0.075, 0.13, 0.11, x, t, z);
  k.add(new THREE.SphereGeometry(0.036, 6, 5), 0xd9b08c, x, t + 0.165, z);
  k.cyl(hat, 0.075, 0.014, x, t + 0.185, z, 8); k.cyl(hat, 0.042, 0.05, x, t + 0.195, z, 7, 0.034);
  if (side === OUTLAW) k.box(0xc23b2a, 0.05, 0.028, 0.08, x + 0.018, t + 0.125, z);
}

/** People and wagons, built along +x with their feet on y = 0. */
export function unitGeometry(kind: UnitKind, side: Faction): THREE.BufferGeometry {
  const k = new Kit(), hat = side === OUTLAW ? 0x241d1b : side === PLAYER ? 0xf1ead6 : 0x2c2a30;
  switch (kind) {
    case 'scout':
      horse(k, 0, 0, HORSE[3]); man(k, -0.02, 0.27, 0, side, hat, false);
      k.add(new THREE.CylinderGeometry(0.014, 0.018, 0.12, 5), PAL.brass, 0.09, 0.42, 0.03, 0, 0, Math.PI / 2); // spyglass
      k.cyl(PAL.timberDark, 0.008, 0.42, -0.12, 0.28, 0, 4); k.box(SIDE[side], 0.14, 0.08, 0.01, -0.19, 0.6, 0);
      break;
    case 'marshal': case 'outlaw':
      horse(k, 0, 0, side === OUTLAW ? HORSE[1] : HORSE[0]); man(k, -0.02, 0.27, 0, side, hat, false);
      k.add(new THREE.BoxGeometry(0.3, 0.018, 0.022), 0x2a2624, 0.1, 0.36, 0.075, 0, 0.12, 0.12);
      if (side !== OUTLAW) k.box(PAL.brass, 0.012, 0.03, 0.03, 0.022, 0.35, -0.025);
      else k.box(PAL.canvas, 0.09, 0.09, 0.05, -0.16, 0.24, 0.08);
      break;
    case 'gatling':
      horse(k, 0.36, 0, HORSE[1]);
      k.box(PAL.timber, 0.46, 0.05, 0.24, -0.12, 0.13, 0);
      for (const [x, z] of [[-0.26, -0.15], [-0.26, 0.15], [0.05, -0.15], [0.05, 0.15]]) k.add(new THREE.CylinderGeometry(0.1, 0.1, 0.022, 10), PAL.timberDark, x, 0.1, z, Math.PI / 2, 0, 0);
      k.box(PAL.iron, 0.05, 0.12, 0.05, -0.1, 0.18, 0);
      k.barrel(PAL.brass, 0.045, 0.14, -0.14, 0.33, 0, 8);
      for (let i = 0; i < 6; i++) k.barrel(0x34343a, 0.011, 0.3, 0.06, 0.33 + Math.sin(i * 1.047) * 0.026, Math.cos(i * 1.047) * 0.026, 5);
      man(k, -0.29, 0.18, 0, side, hat, false);
      k.box(SIDE[side], 0.02, 0.05, 0.25, -0.35, 0.13, 0);
      break;
    case 'powder':
      horse(k, 0.16, 0.06, HORSE[2]);
      k.box(0x9c3b2c, 0.12, 0.09, 0.07, 0.14, 0.24, 0.15); k.box(0x9c3b2c, 0.12, 0.09, 0.07, 0.14, 0.24, -0.03); k.box(PAL.canvas, 0.13, 0.03, 0.2, 0.14, 0.33, 0.06);
      man(k, -0.14, 0, -0.1, side, hat); man(k, -0.24, 0, 0.12, side, hat);
      for (const z of [-0.16, 0.18]) { k.cyl(0xc8442f, 0.018, 0.09, -0.12, 0.17, z, 5); k.cyl(PAL.window, 0.008, 0.02, -0.12, 0.26, z, 4); }
      break;
    case 'gang':
      k.box(PAL.timber, 0.34, 0.09, 0.2, -0.04, 0.1, 0); k.box(PAL.steel, 0.4, 0.02, 0.03, -0.04, 0.19, 0.04); k.box(PAL.timberDark, 0.34, 0.04, 0.05, -0.04, 0.19, -0.05);
      for (const z of [-0.13, 0.13]) k.add(new THREE.CylinderGeometry(0.09, 0.09, 0.022, 9), PAL.timberDark, -0.04, 0.09, z, Math.PI / 2, 0, 0);
      man(k, 0.24, 0, 0.06, side, 0x8a6a45); man(k, -0.32, 0, -0.08, side, 0x8a6a45); man(k, 0.08, 0, -0.24, side, 0x8a6a45);
      for (const [x, z] of [[0.26, 0.13], [-0.3, -0.02], [0.1, -0.3]]) { k.add(new THREE.CylinderGeometry(0.007, 0.007, 0.26, 4), PAL.timber, x, 0.2, z, 0, 0, 0.35); k.box(PAL.iron, 0.05, 0.035, 0.012, x - 0.04, 0.31, z); }
      break;
  }
  return k.geometry();
}

function flag(k: Kit, color: number, x: number, z: number, h: number, w = 0.5) {
  k.cyl(PAL.timberDark, 0.028, h, x, 0, z, 5); k.box(color, w, w * 0.56, 0.02, x + w / 2 + 0.02, h - w * 0.6, z);
}
function house(k: Kit, x: number, z: number, w: number, d: number, h: number, wall: number, roof: number, ry = 0) {
  k.box(wall, w, h, d, x, 0, z, ry); k.roof(roof, w * 1.06, Math.min(w, d) * 0.42, d * 1.1, x, h, z, ry);
}
/** Adobe: thick walls, a flat roof with a parapet and the ends of the beams showing. */
function adobe(k: Kit, x: number, z: number, w: number, d: number, h: number, ry = 0) {
  k.box(PAL.adobe, w, h, d, x, 0, z, ry); k.box(0xb98a61, w * 0.86, 0.03, d * 0.86, x, h - 0.02, z, ry); k.box(PAL.adobe, w * 1.02, 0.07, d * 1.02, x, h - 0.05, z, ry);
  k.box(0x5a4030, 0.14, 0.24, 0.02, x + Math.sin(ry) * (d / 2 + 0.005), 0, z + Math.cos(ry) * (d / 2 + 0.005), ry);
}

/** A post: the lookout's tower, the riflemen's blockhouse, or the camp where riders bunk. */
export function makePost(kind: PostKind, side: Faction, done: boolean): THREE.Mesh {
  const k = new Kit(), c = SIDE[side];
  if (!done) {
    // timber on the ground, and the first posts up
    for (const [x, z] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]]) k.box(PAL.timberDark, 0.09, kind === 'camp' ? 0.4 : 0.8, 0.09, x, 0, z);
    for (let i = 0; i < 4; i++) k.barrel(PAL.timber, 0.05, 1, 0, 0.06 + (i > 2 ? 0.09 : 0), -0.12 + (i % 3) * 0.12, 6);
    k.box(PAL.timber, 1.3, 0.06, 0.06, 0, 0.5, -0.6); k.box(PAL.timber, 0.06, 0.06, 1.3, -0.6, 0.4, 0);
    flag(k, c, 0.75, 0.75, 1.0, 0.3);
    return k.build(MAT.solid);
  }
  if (kind === 'tower') {
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.add(new THREE.BoxGeometry(0.075, 2.1, 0.075), PAL.timberDark, x * 0.4, 1.02, z * 0.4, z * -0.11, 0, x * 0.11);
    for (const y of [0.5, 1.15]) { const w = 0.92 - y * 0.24; for (const s of [-1, 1]) { k.box(PAL.timber, w, 0.05, 0.04, 0, y, s * w * 0.5); k.box(PAL.timber, 0.04, 0.05, w, s * w * 0.5, y, 0); } }
    k.box(PAL.timber, 0.92, 0.07, 0.92, 0, 2.0, 0);
    for (const s of [-1, 1]) { k.box(PAL.timberDark, 0.92, 0.18, 0.03, 0, 2.1, s * 0.44); k.box(PAL.timberDark, 0.03, 0.18, 0.92, s * 0.44, 2.1, 0); }
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.box(PAL.timberDark, 0.05, 0.62, 0.05, x * 0.4, 2.05, z * 0.4);
    k.add(new THREE.ConeGeometry(0.78, 0.36, 4), PAL.roofRed, 0, 2.84, 0, 0, Math.PI / 4, 0);
    man(k, 0.12, 2.07, 0.1, side, 0xf1ead6);
    k.cyl(PAL.timberDark, 0.02, 0.5, 0, 2.95, 0, 4); k.box(c, 0.4, 0.22, 0.02, 0.21, 3.2, 0);
  } else if (kind === 'blockhouse') {
    k.box(PAL.stone, 1.36, 0.16, 1.36);
    for (let i = 0; i < 5; i++) k.box(i % 2 ? PAL.timber : PAL.timberDark, 1.24, 0.13, 1.24, 0, 0.16 + i * 0.13, 0);
    k.box(PAL.timberDark, 1.6, 0.08, 1.6, 0, 0.81, 0);
    for (let i = 0; i < 4; i++) k.box(i % 2 ? PAL.timberDark : PAL.timber, 1.5, 0.13, 1.5, 0, 0.89 + i * 0.13, 0);
    for (const s of [-1, 1]) for (const o of [-0.45, 0, 0.45]) { k.box(PAL.black, 0.16, 0.06, 0.03, o, 1.12, s * 0.75); k.box(PAL.black, 0.03, 0.06, 0.16, s * 0.75, 1.12, o); }
    k.add(new THREE.ConeGeometry(1.26, 0.5, 4), PAL.roof, 0, 1.66, 0, 0, Math.PI / 4, 0);
    k.box(PAL.timberDark, 0.3, 0.42, 0.03, 0, 0.16, 0.63);
    k.cyl(PAL.timberDark, 0.025, 0.7, 0, 1.8, 0, 5); k.box(c, 0.5, 0.28, 0.02, 0.27, 2.2, 0);
  } else {
    house(k, -0.55, -0.6, 1.25, 0.62, 0.42, PAL.timber, PAL.roof);
    for (const [x, z, r] of [[0.6, -0.65, 0.2], [0.85, 0.1, -0.3], [0.45, 0.75, 0.5]]) k.roof(PAL.canvas, 0.52, 0.36, 0.46, x, 0, z, r);
    for (let i = 0; i < 5; i++) k.box(PAL.timberDark, 0.05, 0.26, 0.05, -1.05 + i * 0.26, 0, 0.95);
    k.box(PAL.timberDark, 1.1, 0.035, 0.03, -0.53, 0.2, 0.95); k.box(PAL.timberDark, 0.03, 0.035, 0.8, -1.05, 0.2, 0.56);
    horse(k, -0.55, 0.5, HORSE[0]); horse(k, -0.75, 0.72, HORSE[2]);
    k.cyl(0x6b625a, 0.13, 0.05, 0.05, 0, 0.15, 7); k.cone(0xe8923a, 0.07, 0.16, 0.05, 0.05, 0.15, 5);
    flag(k, c, 0, -0.1, 1.5, 0.52);
  }
  return k.build(MAT.solid);
}

/** A settlement. It grows with its people, is built of what the country offers, and flies the colours of whoever it has declared for. */
export function makeTown(id: number, pop: number, holder: Faction | null, desert: boolean): THREE.Mesh {
  const k = new Kit(), rnd = (i: number, j: number) => hash2(id * 31 + i, j, 77);
  k.box(desert ? 0xc79a6b : 0xa98f63, 7.6, 0.03, 0.85, 0, 0.0, 0); k.box(desert ? 0xc79a6b : 0xa98f63, 0.7, 0.03, 5.6, 0.4, 0, 0);
  const homes = Math.min(18, 7 + Math.floor(pop / 95));
  for (let i = 0; i < homes; i++) {
    const row = i % 4, along = Math.floor(i / 4), x = (along % 2 ? -1 : 1) * (0.9 + Math.ceil(along / 2) * 1.25) + (rnd(i, 1) - 0.5) * 0.3 + 0.2, z = [-0.98, 0.98, -2.2, 2.2][row] + (rnd(i, 2) - 0.5) * 0.35;
    if (Math.abs(x - 0.4) < 0.7) continue;
    const w = 0.72 + rnd(i, 3) * 0.36, h = 0.4 + rnd(i, 4) * 0.2 + (row < 2 ? 0.12 : 0);
    if (desert) adobe(k, x, z, w, 0.66, h, row % 2 ? Math.PI : 0);
    else {
      house(k, x, z, w, 0.64, h, [PAL.timber, PAL.plaster, 0xb98f5f, PAL.brick][Math.floor(rnd(i, 5) * 4)], rnd(i, 6) > 0.6 ? PAL.roofRed : PAL.roof, 0);
      // a false front on the main street
      if (row < 2) k.box(PAL.plaster, w * 0.96, h + 0.3, 0.05, x, 0, z + (row ? -1 : 1) * 0.35);
    }
  }
  if (desert) { // mission bell
    k.box(PAL.adobe, 1.0, 0.85, 1.4, 0.4, 0, -3.1); k.box(PAL.adobe, 1.0, 1.35, 0.22, 0.4, 0, -2.36); k.box(PAL.black, 0.2, 0.22, 0.24, 0.4, 0.98, -2.36); k.add(new THREE.SphereGeometry(0.07, 6, 5), PAL.brass, 0.4, 1.08, -2.36); k.box(PAL.timberDark, 0.05, 0.32, 0.05, 0.4, 1.35, -2.36); k.box(PAL.timberDark, 0.2, 0.05, 0.05, 0.4, 1.52, -2.36);
  } else { // white church
    k.box(PAL.stake, 0.8, 0.6, 1.3, 0.4, 0, -3.1); k.roof(PAL.roof, 1.36, 0.4, 0.9, 0.4, 0.6, -3.1, Math.PI / 2); k.box(PAL.stake, 0.36, 1.15, 0.36, 0.4, 0, -2.36); k.add(new THREE.ConeGeometry(0.3, 0.7, 4), PAL.roof, 0.4, 1.5, -2.36, 0, Math.PI / 4, 0);
  }
  // a water tower, or on the prairie a windmill
  if (id === 3 || id === 6 || id === 22) {
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.add(new THREE.BoxGeometry(0.05, 1.7, 0.05), PAL.timberDark, -3.1 + x * 0.17, 0.85, 2.9 + z * 0.17, z * -0.08, 0, x * 0.08);
    for (let i = 0; i < 8; i++) k.add(new THREE.BoxGeometry(0.1, 0.42, 0.015), PAL.stake, -3.1 + Math.sin(i * 0.785) * 0.28, 1.75 + Math.cos(i * 0.785) * 0.28, 3.12, 0, 0, -i * 0.785);
  } else {
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.box(PAL.timberDark, 0.06, 0.8, 0.06, -3.1 + x * 0.24, 0, 2.9 + z * 0.24);
    k.cyl(PAL.timber, 0.4, 0.55, -3.1, 0.8, 2.9, 9); k.cone(PAL.roof, 0.46, 0.24, -3.1, 1.35, 2.9, 9);
  }
  if (holder != null) { flag(k, SIDE[holder], 0.95, 0.62, 2.3, 0.86); flag(k, SIDE[holder], -0.7, -0.62, 1.7, 0.6); }
  else flag(k, PAL.stake, 0.95, 0.62, 1.9, 0.5);
  return k.build(MAT.solid);
}

/** A baron's seat: a railroad headquarters behind a wall, with his colours on every roof. */
export function makeSeat(side: Faction, desert: boolean): { mesh: THREE.Mesh; stacks: THREE.Vector3[] } {
  const k = new Kit(), c = SIDE[side], wall = desert ? PAL.adobe : PAL.brick;
  k.box(PAL.stone, 7.4, 0.06, 6.4, 0, 0, 0);
  // headquarters
  k.box(wall, 2.6, 1.15, 1.5, -0.8, 0.06, -1.3); k.box(PAL.stone, 2.72, 0.08, 1.62, -0.8, 1.21, -1.3); k.roof(c, 2.6, 0.55, 1.6, -0.8, 1.29, -1.3);
  for (let i = 0; i < 5; i++) for (const y of [0.3, 0.78]) k.box(PAL.window, 0.2, 0.24, 0.02, -1.8 + i * 0.5, y, -0.54);
  for (let i = 0; i < 4; i++) k.cyl(PAL.rockPale, 0.05, 0.6, -1.5 + i * 0.46, 0.06, -0.4, 6); k.box(PAL.rockPale, 1.7, 0.08, 0.36, -0.8, 0.66, -0.4);
  k.box(wall, 0.72, 2.3, 0.72, 0.9, 0.06, -1.3); k.box(PAL.stake, 0.4, 0.4, 0.76, 0.9, 1.72, -1.3); k.add(new THREE.ConeGeometry(0.62, 0.8, 4), c, 0.9, 2.76, -1.3, 0, Math.PI / 4, 0);
  // engine shed over the yard track, coal bunker, warehouses
  k.box(PAL.timberDark, 2.3, 0.75, 1.1, 1.7, 0.06, 1.2); k.roof(c, 2.4, 0.4, 1.24, 1.7, 0.81, 1.2); k.box(PAL.black, 0.03, 0.55, 0.6, 2.86, 0.06, 1.2);
  k.box(PAL.timber, 1.3, 0.6, 0.9, -2.3, 0.06, 1.3); k.roof(c, 1.36, 0.34, 1.0, -2.3, 0.66, 1.3); k.box(PAL.timber, 1.0, 0.5, 0.8, -0.8, 0.06, 1.7); k.roof(PAL.roof, 1.06, 0.3, 0.9, -0.8, 0.56, 1.7);
  k.cyl(PAL.brick, 0.13, 1.9, 2.7, 0.06, -1.5, 8, 0.09);
  // wall with a gate, and a gun platform at each corner
  for (const s of [-1, 1]) { k.box(PAL.timberDark, 7.4, 0.42, 0.09, 0, 0.06, s * 3.15); }
  k.box(PAL.timberDark, 0.09, 0.42, 6.3, -3.65, 0.06, 0); k.box(PAL.timberDark, 0.09, 0.42, 2.3, 3.65, 0.06, -2.0); k.box(PAL.timberDark, 0.09, 0.42, 1.0, 3.65, 0.06, 2.6);
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { k.box(PAL.timber, 0.55, 0.85, 0.55, x * 3.5, 0.06, z * 3.0); k.add(new THREE.ConeGeometry(0.5, 0.3, 4), c, x * 3.5, 1.06, z * 3.0, 0, Math.PI / 4, 0); }
  flag(k, c, -2.6, -2.6, 2.6, 0.9); flag(k, c, 3.0, 0.2, 2.0, 0.7);
  return { mesh: k.build(MAT.solid), stacks: [new THREE.Vector3(2.7, 2.0, -1.5)] };
}

/** A gang's camp in the rocks; burnt black once somebody has settled accounts there. */
export function makeHideout(dead: boolean): THREE.Mesh {
  const k = new Kit();
  if (dead) {
    k.cyl(0x3a332e, 1.3, 0.03, 0, 0, 0, 9);
    for (const [x, z, r] of [[-0.5, -0.4, 0.3], [0.1, -0.7, 1.1], [0.6, 0.1, -0.5], [-0.3, 0.4, 0.9]]) k.box(0x241f1d, 0.7, 0.06, 0.07, x, 0.04, z, r);
    k.box(0x2a2422, 0.08, 0.5, 0.08, -0.7, 0, -0.7); k.box(0x2a2422, 0.08, 0.3, 0.08, 0.3, 0, -0.8);
    return k.build(MAT.solid);
  }
  house(k, -0.55, -0.6, 1.1, 0.7, 0.4, 0x6d5946, 0x51453b, 0.2);
  for (const [x, z, r] of [[0.75, -0.5, 0.5], [0.95, 0.45, -0.4]]) k.roof(0xb9a98a, 0.6, 0.4, 0.5, x, 0, z, r);
  k.box(PAL.timberDark, 0.3, 0.2, 0.3, 0.15, 0, 0.75); k.cyl(0x6b4a30, 0.1, 0.24, 0.45, 0, 0.95, 7); k.box(0x7a2d22, 0.2, 0.14, 0.14, -0.1, 0, 0.98);
  for (let i = 0; i < 5; i++) k.box(PAL.timberDark, 0.05, 0.28, 0.05, -1.2 + i * 0.24, 0, 0.6 + i * 0.12);
  horse(k, -0.75, 1.05, HORSE[1]);
  k.cyl(0x5b534c, 0.15, 0.05, 0.1, 0, 0.1, 7); k.cone(0xe8923a, 0.08, 0.2, 0.1, 0.05, 0.1, 5);
  for (const [x, z, r] of [[1.5, -0.9, 0.42], [-1.5, -0.4, 0.5], [-1.3, -1.2, 0.35]]) k.add(new THREE.IcosahedronGeometry(r, 0), PAL.rockDark, x, r * 0.35, z, r, r * 3, 0);
  k.cyl(PAL.timberDark, 0.025, 1.5, 0.1, 0, -0.9, 4); k.box(0xc23b2a, 0.42, 0.26, 0.02, 0.32, 1.2, -0.9);
  return k.build(MAT.solid);
}

/** What is left of a mine or a mill after the powder has gone off. */
export function makeRuin(): THREE.Mesh {
  const k = new Kit();
  k.cyl(0x4a4039, 1.5, 0.04, 0, 0, 0, 9);
  for (const [x, z, r, t] of [[-0.6, -0.5, 0.3, 0.3], [0.2, -0.8, 1.2, 0.1], [0.7, 0.2, -0.4, 0.5], [-0.2, 0.5, 0.8, 0.2], [0.3, 0.0, 2.1, 0.35]]) k.add(new THREE.BoxGeometry(1.1, 0.08, 0.09), 0x2c2623, x, 0.14, z, 0, r, t);
  for (const [x, z, h] of [[-0.9, 0.3, 0.7], [0.9, -0.7, 0.5], [-0.3, -1.0, 0.9]]) k.box(0x332b27, 0.09, h, 0.09, x, 0, z);
  k.box(PAL.brickDark, 0.5, 0.35, 0.12, 0.8, 0, 0.8, 0.3); k.box(PAL.brickDark, 0.3, 0.2, 0.3, 0.45, 0, 1.0, 0.7);
  return k.build(MAT.solid);
}
/** Rails bent up around a crater, with a red flag at the break. */
export function makeBreak(): THREE.Mesh {
  const k = new Kit();
  k.cyl(0x4a3a2c, 0.62, 0.05, 0, 0.02, 0, 9, 0.34);
  for (const [x, z, ry, rz] of [[-0.35, -0.13, 0.25, 0.55], [-0.3, 0.15, -0.3, 0.35], [0.36, 0.1, 0.2, -0.6], [0.3, -0.16, -0.2, -0.3]]) k.add(new THREE.BoxGeometry(0.55, 0.025, 0.03), PAL.steel, x, 0.2, z, 0, ry, rz);
  for (const [x, z, r] of [[0.1, 0.4, 0.5], [-0.2, -0.42, 1.3], [0.45, -0.35, 2.2]]) k.box(PAL.tie, 0.4, 0.045, 0.07, x, 0.04, z, r);
  k.cyl(PAL.timberDark, 0.02, 0.8, 0, 0, 0.6, 4); k.box(PAL.flag, 0.3, 0.19, 0.02, 0.16, 0.6, 0.6);
  return k.build(MAT.solid);
}
/** A pole with a crossarm and two glass insulators. */
export function poleGeometry(): THREE.BufferGeometry {
  const k = new Kit();
  k.cyl(PAL.timberDark, 0.026, 1.15, 0, 0, 0, 5, 0.02); k.box(PAL.timberDark, 0.03, 0.03, 0.34, 0, 1.02, 0);
  for (const z of [-0.14, 0.14]) k.cyl(0x9fd0c4, 0.016, 0.045, 0, 1.05, z, 5);
  return k.geometry();
}
/** A mail and passenger car: what a train to a town carries instead of hoppers. */
export function coachGeometry(body: number): THREE.BufferGeometry {
  const k = new Kit();
  k.box(PAL.black, 0.74, 0.04, 0.26, 0, 0.09, 0); k.box(body, 0.7, 0.22, 0.3, 0, 0.13, 0); k.box(PAL.window, 0.6, 0.08, 0.31, 0, 0.22, 0);
  for (let i = 0; i < 6; i++) k.box(body, 0.04, 0.09, 0.315, -0.28 + i * 0.112, 0.215, 0);
  k.box(PAL.roof, 0.74, 0.03, 0.33, 0, 0.35, 0); k.box(PAL.roof, 0.6, 0.04, 0.14, 0, 0.38, 0); k.box(PAL.brass, 0.7, 0.015, 0.305, 0, 0.17, 0);
  for (const x of [-0.24, 0.24]) for (const z of [-1, 1]) k.add(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 8), PAL.iron, x, 0.055, z * 0.13, Math.PI / 2, 0, 0);
  return k.geometry();
}
