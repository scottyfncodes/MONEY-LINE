import * as THREE from 'three';
import { WORLD } from '../sim/config';
import type { GameState } from '../sim/types';

const N = WORLD.size;
/** Height of the blank survey sheet that stands in for country nobody has seen. */
export const SHEET = 1.0;
const SKIRT_BASE = -3.2;

type Role = 'terrain' | 'skirt' | 'water' | 'tree' | 'solid';

/**
 * What the company knows, laid over the model. Unseen country is a flat sheet of survey paper ruled in gold; the land
 * rises out of it as somebody rides through. Ground once seen but not watched now keeps its shape and loses its colour.
 */
export class Fog {
  /** red: explored, green: in sight; both eased so the edge rolls back instead of snapping */
  private now = new Uint8Array(N * N * 2);
  private cur = new Float32Array(N * N * 2);
  private goal = new Float32Array(N * N * 2);
  private blur = new Float32Array(N * N);
  private rev = -1; private settled = true; private wait = 0;
  readonly uniforms: { uFog: { value: THREE.DataTexture }; uSheet: { value: THREE.Color }; uGold: { value: THREE.Color } };
  /** in peace the whole valley is known */
  open = true;

  constructor(private s: GameState) {
    const t = new THREE.DataTexture(this.now, N, N, THREE.RGFormat, THREE.UnsignedByteType);
    t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    this.uniforms = { uFog: { value: t }, uSheet: { value: new THREE.Color(0x173b2c) }, uGold: { value: new THREE.Color(0xe7b63c) } };
    this.setState(s);
  }
  setState(s: GameState) {
    this.s = s; this.open = s.frontier.mode === 'peace'; this.rev = -1;
    this.read(); this.cur.set(this.goal); this.write(); this.settled = true;
  }
  /** Take the simulation's yes-or-no cells and soften their edges by a cell or two. */
  private read() {
    const f = this.s.frontier;
    this.rev = f.fogRev;
    if (this.open) { this.goal.fill(1); return; }
    for (const [ch, src] of [[0, f.explored], [1, f.visible]] as Array<[number, Uint8Array]>) {
      const b = this.blur;
      for (let z = 0; z < N; z++) { const r = z * N; for (let x = 0; x < N; x++) b[r + x] = (src[r + Math.max(0, x - 1)] + src[r + x] * 2 + src[r + Math.min(N - 1, x + 1)]) / 4; }
      for (let z = 0; z < N; z++) { const up = Math.max(0, z - 1) * N, r = z * N, dn = Math.min(N - 1, z + 1) * N; for (let x = 0; x < N; x++) this.goal[(r + x) * 2 + ch] = (b[up + x] + b[r + x] * 2 + b[dn + x]) / 4; }
    }
  }
  private write() {
    for (let i = 0; i < this.now.length; i++) this.now[i] = this.cur[i] * 255;
    this.uniforms.uFog.value.needsUpdate = true;
  }
  update(dt: number) {
    if (this.open) return;
    this.wait -= dt;
    if (this.rev !== this.s.frontier.fogRev && this.wait <= 0) { this.wait = 0.12; this.read(); this.settled = false; }
    if (this.settled) return;
    const k = Math.min(1, dt * 4.2); let far = 0;
    for (let i = 0; i < this.cur.length; i++) { const d = this.goal[i] - this.cur[i]; if (d !== 0) { if (Math.abs(d) < 0.006) this.cur[i] = this.goal[i]; else { this.cur[i] += d * k; far = 1; } } }
    this.write(); this.settled = !far;
  }
  /** How far the ground at a point has risen out of the sheet, 0..1: the same curve the shader draws. */
  risen(x: number, z: number): number {
    if (this.open) return 1;
    const fx = Math.max(0, Math.min(N - 1.001, x - 0.5)), fz = Math.max(0, Math.min(N - 1.001, z - 0.5)), ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz;
    const at = (a: number, b: number) => this.cur[(Math.min(N - 1, b) * N + Math.min(N - 1, a)) * 2];
    const e = (at(ix, iz) * (1 - u) + at(ix + 1, iz) * u) * (1 - v) + (at(ix, iz + 1) * (1 - u) + at(ix + 1, iz + 1) * u) * v;
    const t = Math.max(0, Math.min(1, (e - 0.3) / 0.5));
    return t * t * (3 - 2 * t);
  }
  /** Teach a built-in material to read the sheet. */
  wear<T extends THREE.Material>(mat: T, role: Role): T {
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uniforms);
      const lift: Record<Role, string> = {
        terrain: `transformed.y = mix(${SHEET.toFixed(2)}, transformed.y, fSeen);`,
        skirt: `float fT = ${(SHEET - SKIRT_BASE).toFixed(2)} / max(0.1, aTop - (${SKIRT_BASE.toFixed(2)})); transformed.y = ${SKIRT_BASE.toFixed(2)} + (transformed.y - (${SKIRT_BASE.toFixed(2)})) * mix(fT, 1.0, fSeen);`,
        water: `transformed.y = mix(${(SHEET + 0.05).toFixed(2)}, transformed.y, fSeen);`,
        tree: 'transformed *= fSeen;',
        solid: '',
      };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\nuniform sampler2D uFog; varying vec2 vFogAt; ${role === 'skirt' ? 'attribute float aTop;' : ''}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec4 fPos = vec4(position, 1.0);
          #ifdef USE_INSTANCING
            fPos = instanceMatrix * ${role === 'tree' ? 'vec4(0.0, 0.0, 0.0, 1.0)' : 'fPos'};
          #endif
          vFogAt = (modelMatrix * fPos).xz;
          float fSeen = smoothstep(0.3, 0.8, texture2D(uFog, vFogAt / ${N.toFixed(1)}).r);
          ${lift[role]}`);
      const sheet = role === 'solid' || role === 'water' || role === 'tree'
        ? 'if (fKnown < 0.5) discard;'
        : `vec2 fg = abs(fract(vFogAt / 16.0 - 0.5) - 0.5) * 16.0 / max(fwidth(vFogAt), vec2(1e-4));
           float fRule = 1.0 - min(1.0, min(fg.x, fg.y) / 1.1);
           vec2 ff = abs(fract(vFogAt / 4.0 - 0.5) - 0.5) * 4.0 / max(fwidth(vFogAt), vec2(1e-4));
           float fFine = (1.0 - min(1.0, min(ff.x, ff.y))) * (1.0 - smoothstep(0.12, 0.3, max(fwidth(vFogAt).x, fwidth(vFogAt).y)));
           vec3 fPaper = mix(uSheet, uGold, fRule * 0.2 + fFine * 0.05);
           ${role === 'skirt' ? 'fPaper = uSheet * 0.72;' : ''}
           fC = mix(fPaper, fC, smoothstep(0.42, 0.62, fF.r));
           ${role === 'terrain' ? 'fC = mix(fC, uGold, (1.0 - smoothstep(0.02, 0.07, abs(fF.r - 0.5))) * 0.5);' : ''}`;
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uFog; uniform vec3 uSheet; uniform vec3 uGold; varying vec2 vFogAt;')
        .replace('#include <opaque_fragment>', `#include <opaque_fragment>
          { vec2 fF = texture2D(uFog, vFogAt / ${N.toFixed(1)}).rg; float fKnown = fF.r; vec3 fC = gl_FragColor.rgb;
            float fL = dot(fC, vec3(0.3, 0.59, 0.11));
            fC = mix(mix(fC, vec3(fL) * vec3(0.88, 1.0, 0.92), 0.5) * 0.55, fC, smoothstep(0.15, 0.85, fF.g));
            ${sheet}
            gl_FragColor.rgb = fC; }`);
    };
    mat.customProgramCacheKey = () => `fog-${role}`;
    return mat;
  }
}
