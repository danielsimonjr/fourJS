/**
 * The CPU position-based-dynamics kernel (RFC 0011 #1-#4, #8).
 *
 * All state lives in typed arrays sized once at construction; `step` allocates
 * nothing (7b). Particles and constraints are processed in index order only (8).
 */

import {
  PBD_SOLVER_WASM_THRESHOLD,
  SOFT_NORMALS_WASM_THRESHOLD,
  createResidentPbdWasmState,
  isWasmEnabled,
  runWasmSoftComputeNormalsF32,
  type ResidentPbdWasmState,
} from "@fourjs/wasm-kernels/physics-soft";

/** A rest layout and the constraint set a descriptor expands to. */
export interface SoftTopology {
  /** Local-space rest positions, xyz triplets. */
  readonly rest: Float64Array;
  /** Constraint endpoints, `a[i]`-`b[i]`. */
  readonly a: Uint32Array;
  readonly b: Uint32Array;
  /** Rest length per constraint. */
  readonly length: Float64Array;
  /** `1` for a stretch constraint, `0` for a bending constraint. */
  readonly stretch: Uint8Array;
  /** Pinned particle indices, ascending. */
  readonly pinned: Uint32Array;
  /** Triangle indices of a closed mesh; present only for a pressure body. */
  readonly triangles?: Uint32Array;
}

/** Per-body numeric tuning, already defaulted. */
export interface PbdTuning {
  substeps: number;
  iterations: number;
  stiffness: number;
  bendingStiffness: number;
  damping: number;
  mass: number;
  /** Target volume as a multiple of the volume at `reset` (default 1). */
  pressure?: number;
  /** Volume-constraint stiffness fraction in [0, 1] (default 1). */
  pressureStiffness?: number;
}

/**
 * Called once per substep after constraint projection and before the velocity
 * update, so it may move `solver.positions` (one-way rigid coupling, RFC 0011 #7).
 */
export type ParticleCollider = (solver: PbdSolver) => void;

/** Signed volume of a closed triangle mesh: `1/6 * sum(p0 . (p1 x p2))`. */
export function signedVolume(
  pos: ArrayLike<number>,
  tris: ArrayLike<number>,
): number {
  let v = 0;
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t] * 3;
    const b = tris[t + 1] * 3;
    const c = tris[t + 2] * 3;
    v +=
      pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) +
      pos[a + 1] * (pos[b + 2] * pos[c] - pos[b] * pos[c + 2]) +
      pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c]);
  }
  return v / 6;
}

/**
 * Builds the pressure-body topology from a closed triangle mesh: one stretch
 * constraint per unique edge (ascending key order), one bending constraint per
 * adjacent triangle pair (across the hinge), and the triangle list for the
 * volume constraint. @throws Error naming the defect if the mesh is not a
 * closed 2-manifold, an index is out of range, or the volume is degenerate.
 */
export function pressureTopology(
  positions: ArrayLike<number>,
  indices: ArrayLike<number>,
): SoftTopology {
  const n = positions.length / 3;
  const rest = Float64Array.from(positions);
  const edges = new Map<number, number[]>();
  for (let t = 0; t < indices.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const i = indices[t + e];
      const j = indices[t + ((e + 1) % 3)];
      const o = indices[t + ((e + 2) % 3)];
      if (
        !(Number.isInteger(i) && Number.isInteger(j) && Number.isInteger(o)) ||
        !(i >= 0 && j >= 0 && o >= 0 && i < n && j < n && o < n)
      ) {
        throw new Error(`index out of range 0..${n - 1}`);
      }
      if (i === j || j === o || i === o) throw new Error("degenerate triangle");
      const key = Math.min(i, j) * n + Math.max(i, j);
      const list = edges.get(key);
      if (list === undefined) edges.set(key, [o]);
      else list.push(o);
    }
  }
  const keys = [...edges.keys()].sort((x, y) => x - y);
  for (const k of keys) {
    if (edges.get(k)!.length !== 2) throw new Error("mesh is not closed");
  }
  const total = keys.length * 2;
  const a = new Uint32Array(total);
  const b = new Uint32Array(total);
  const len = new Float64Array(total);
  const stretch = new Uint8Array(total);
  const dist = (i: number, j: number): number => {
    const dx = rest[i * 3] - rest[j * 3];
    const dy = rest[i * 3 + 1] - rest[j * 3 + 1];
    const dz = rest[i * 3 + 2] - rest[j * 3 + 2];
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  };
  let c = 0;
  for (const key of keys) {
    a[c] = Math.floor(key / n);
    b[c] = key % n;
    len[c] = dist(a[c], b[c]);
    stretch[c++] = 1;
  }
  for (const key of keys) {
    const [o1, o2] = edges.get(key)!;
    a[c] = o1;
    b[c] = o2;
    len[c] = dist(o1, o2);
    stretch[c++] = 0;
  }
  const triangles = Uint32Array.from(indices);
  if (Math.abs(signedVolume(rest, triangles)) < 1e-12) {
    throw new Error("mesh has zero volume");
  }
  return {
    rest,
    a,
    b,
    length: len,
    stretch,
    pinned: new Uint32Array(0),
    triangles,
  };
}

/** Iteration-count-independent stiffness: `1 - (1 - k)^(1/iterations)` (RFC 0011 #3). */
export function effectiveStiffness(k: number, iterations: number): number {
  return 1 - Math.pow(1 - k, 1 / iterations);
}

/** Builds the rope topology: a chain hanging down -Y from the origin. */
export function ropeTopology(
  segments: number,
  length: number,
  pinned: readonly number[],
): SoftTopology {
  const rest = new Float64Array(segments * 3);
  const spacing = length / (segments - 1);
  for (let i = 0; i < segments; i++) rest[i * 3 + 1] = -i * spacing;
  const count = segments - 1 + Math.max(0, segments - 2);
  const a = new Uint32Array(count);
  const b = new Uint32Array(count);
  const len = new Float64Array(count);
  const stretch = new Uint8Array(count);
  let k = 0;
  for (let i = 0; i < segments - 1; i++, k++) {
    a[k] = i;
    b[k] = i + 1;
    len[k] = spacing;
    stretch[k] = 1;
  }
  for (let i = 0; i < segments - 2; i++, k++) {
    a[k] = i;
    b[k] = i + 2;
    len[k] = spacing * 2;
  }
  return { rest, a, b, length: len, stretch, pinned: sortedUnique(pinned) };
}

/** Builds the cloth topology: a grid in the local XZ plane at y = 0, row 0 at -Z/2. */
export function clothTopology(
  columns: number,
  rows: number,
  width: number,
  height: number,
  pinned: readonly number[],
): SoftTopology {
  const rest = new Float64Array(columns * rows * 3);
  const dx = width / (columns - 1);
  const dz = height / (rows - 1);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const i = (r * columns + c) * 3;
      rest[i] = -width / 2 + c * dx;
      rest[i + 2] = -height / 2 + r * dz;
    }
  }
  const edges = (columns - 1) * rows + columns * (rows - 1);
  const diagonals = 2 * (columns - 1) * (rows - 1);
  const total = edges + diagonals;
  const a = new Uint32Array(total);
  const b = new Uint32Array(total);
  const len = new Float64Array(total);
  const stretch = new Uint8Array(total);
  let k = 0;
  const add = (i: number, j: number, isStretch: number): void => {
    a[k] = i;
    b[k] = j;
    const dx = rest[i * 3] - rest[j * 3];
    const dy = rest[i * 3 + 1] - rest[j * 3 + 1];
    const dz = rest[i * 3 + 2] - rest[j * 3 + 2];
    len[k] = Math.sqrt(dx * dx + dy * dy + dz * dz);
    stretch[k] = isStretch;
    k++;
  };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const i = r * columns + c;
      if (c < columns - 1) add(i, i + 1, 1);
      if (r < rows - 1) add(i, i + columns, 1);
    }
  }
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < columns - 1; c++) {
      const i = r * columns + c;
      add(i, i + columns + 1, 0);
      add(i + 1, i + columns, 0);
    }
  }
  return { rest, a, b, length: len, stretch, pinned: sortedUnique(pinned) };
}

function sortedUnique(values: readonly number[]): Uint32Array {
  return Uint32Array.from([...new Set(values)].sort((x, y) => x - y));
}

/** Particle state and the PBD loop for one body. */
export class PbdSolver {
  readonly count: number;
  /** Simulation-space (world) positions, previous positions, velocities. */
  readonly positions: Float64Array;
  readonly previous: Float64Array;
  readonly velocities: Float64Array;
  readonly inverseMasses: Float64Array;
  /** Pin targets at the start and end of the current fixed step (xyz per pin). */
  readonly #pinFrom: Float64Array;
  readonly #pinTo: Float64Array;
  readonly #topology: SoftTopology;
  readonly #tuning: PbdTuning;
  readonly #stretchK: number;
  readonly #bendK: number;
  readonly #volumeK: number;
  readonly #grad: Float64Array;
  /** Pre-scaled active constraint index tables (`~idx` marks a pinned endpoint). */
  readonly #a3: Int32Array;
  readonly #b3: Int32Array;
  readonly #activeLen: Float64Array;
  readonly #stretchEnd: number;
  readonly #contiguousFast: boolean;
  /** Optional zero-copy resident WASM linear-memory solver state. */
  readonly #wasmResident: ResidentPbdWasmState | null;
  /** Volume constraint target (signed, world units^3); 0 without a volume. */
  #volumeTarget = 0;
  /** Optional one-way coupling hook, see {@link ParticleCollider}. */
  collider: ParticleCollider | null = null;
  /** Counters the tests spy on. */
  substepsRun = 0;
  iterationsRun = 0;

  constructor(topology: SoftTopology, tuning: PbdTuning) {
    this.#topology = topology;
    this.#tuning = tuning;
    this.count = topology.rest.length / 3;
    const invMassInit = new Float64Array(this.count).fill(
      this.count / tuning.mass,
    );
    for (const p of topology.pinned) invMassInit[p] = 0;
    this.#stretchK = effectiveStiffness(tuning.stiffness, tuning.iterations);
    this.#bendK = effectiveStiffness(
      tuning.bendingStiffness,
      tuning.iterations,
    );
    this.#volumeK = effectiveStiffness(
      tuning.pressureStiffness ?? 1,
      tuning.iterations,
    );
    this.#grad = new Float64Array(
      topology.triangles === undefined ? 0 : this.count * 3,
    );

    // Precompute active constraint tables with pre-multiplied (* 3) offsets and
    // sign-encoded pinned endpoints (`~idx`), dropping pinned-pinned constraints
    // that can never move. Built-in topologies place all stretch constraints
    // before all bending constraints (`contiguousFast`), eliminating per-
    // constraint stretch/mass lookups and redundant divisions in `#project`.
    const { a, b, length, stretch } = topology;
    const total = a.length;
    let activeCount = 0;
    let seenBend = false;
    let contiguous = true;
    let stretchEnd = 0;
    for (let c = 0; c < total; c++) {
      const wi = invMassInit[a[c]];
      const wk = invMassInit[b[c]];
      if (wi === 0 && wk === 0) continue;
      if (stretch[c] === 1) {
        if (seenBend) contiguous = false;
        else stretchEnd += 1;
      } else {
        seenBend = true;
      }
      activeCount += 1;
    }
    this.#contiguousFast = contiguous;
    this.#stretchEnd = stretchEnd;
    const a3 = new Int32Array(activeCount);
    const b3 = new Int32Array(activeCount);
    const activeLen = new Float64Array(activeCount);
    let out = 0;
    for (let c = 0; c < total; c++) {
      const i = a[c];
      const k = b[c];
      const wi = invMassInit[i];
      const wk = invMassInit[k];
      if (wi === 0 && wk === 0) continue;
      a3[out] = wi === 0 ? ~(i * 3) : i * 3;
      b3[out] = wk === 0 ? ~(k * 3) : k * 3;
      activeLen[out] = length[c];
      out += 1;
    }
    this.#a3 = a3;
    this.#b3 = b3;
    this.#activeLen = activeLen;

    const resident =
      this.count >= PBD_SOLVER_WASM_THRESHOLD &&
      contiguous &&
      topology.triangles === undefined
        ? createResidentPbdWasmState(
            this.count,
            a3,
            b3,
            activeLen,
            stretchEnd,
            topology.pinned,
          )
        : null;
    this.#wasmResident = resident;
    if (resident !== null) {
      this.positions = resident.positions;
      this.previous = resident.previous;
      this.velocities = resident.velocities;
      this.inverseMasses = resident.inverseMasses;
      this.#pinFrom = resident.pinFrom;
      this.#pinTo = resident.pinTo;
      this.positions.set(topology.rest);
      this.previous.set(topology.rest);
      this.inverseMasses.set(invMassInit);
    } else {
      this.positions = new Float64Array(topology.rest);
      this.previous = new Float64Array(topology.rest);
      this.velocities = new Float64Array(this.count * 3);
      this.inverseMasses = invMassInit;
      this.#pinFrom = new Float64Array(topology.pinned.length * 3);
      this.#pinTo = new Float64Array(topology.pinned.length * 3);
    }
  }

  /**
   * Overwrites the dynamic state (snapshot restore). Pin targets are the
   * restored positions of the pinned particles, which the last substep left
   * exactly on the end-of-step pin target.
   */
  restoreState(
    positions: ArrayLike<number>,
    previous: ArrayLike<number>,
    velocities: ArrayLike<number>,
  ): void {
    this.positions.set(positions);
    this.previous.set(previous);
    this.velocities.set(velocities);
    const pinned = this.#topology.pinned;
    for (let k = 0; k < pinned.length; k++) {
      for (let c = 0; c < 3; c++) {
        this.#pinTo[k * 3 + c] = this.positions[pinned[k] * 3 + c];
      }
    }
    this.#pinFrom.set(this.#pinTo);
  }

  /** Places every particle at `world * rest` and zeroes the velocities. */
  reset(world: ArrayLike<number>): void {
    const rest = this.#topology.rest;
    for (let i = 0; i < this.count; i++) {
      this.#transformPoint(world, rest, i * 3, this.positions, i * 3);
    }
    this.previous.set(this.positions);
    this.velocities.fill(0);
    const tris = this.#topology.triangles;
    if (tris !== undefined) {
      this.#volumeTarget =
        signedVolume(this.positions, tris) * (this.#tuning.pressure ?? 1);
    }
    this.#capturePins(world, this.#pinTo);
    this.#pinFrom.set(this.#pinTo);
  }

  #transformPoint(
    m: ArrayLike<number>,
    src: Float64Array,
    si: number,
    dst: Float64Array,
    di: number,
  ): void {
    const x = src[si];
    const y = src[si + 1];
    const z = src[si + 2];
    dst[di] = m[0] * x + m[4] * y + m[8] * z + m[12];
    dst[di + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
    dst[di + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
  }

  #capturePins(world: ArrayLike<number>, out: Float64Array): void {
    const pinned = this.#topology.pinned;
    for (let k = 0; k < pinned.length; k++) {
      this.#transformPoint(
        world,
        this.#topology.rest,
        pinned[k] * 3,
        out,
        k * 3,
      );
    }
  }

  /** One fixed step of `dt` seconds under gravity `(gx, gy, gz)`. */
  step(
    dt: number,
    gx: number,
    gy: number,
    gz: number,
    world: ArrayLike<number>,
  ): void {
    const { substeps, iterations, damping } = this.#tuning;
    const h = dt / substeps;
    const invH = 1 / h;
    const damp = Math.exp(-damping * h);
    const gxh = gx * h;
    const gyh = gy * h;
    const gzh = gz * h;
    this.#pinFrom.set(this.#pinTo);
    this.#capturePins(world, this.#pinTo);
    if (
      this.#wasmResident !== null &&
      this.collider === null &&
      isWasmEnabled()
    ) {
      this.substepsRun += substeps;
      this.iterationsRun += substeps * iterations;
      this.#wasmResident.step(
        substeps,
        iterations,
        dt,
        gx,
        gy,
        gz,
        damp,
        this.#stretchK,
        this.#bendK,
      );
      return;
    }
    const pos = this.positions;
    const prev = this.previous;
    const vel = this.velocities;
    const w = this.inverseMasses;
    const pinned = this.#topology.pinned;
    const pinCount = pinned.length;
    const pinFrom = this.#pinFrom;
    const pinTo = this.#pinTo;
    const count = this.count;
    const triangles = this.#volumeK > 0 ? this.#topology.triangles : undefined;
    for (let s = 0; s < substeps; s++) {
      this.substepsRun++;
      const t = (s + 1) / substeps;
      prev.set(pos);
      if (pinCount === 0) {
        for (let j = 0, len = count * 3; j < len; j += 3) {
          const vx = (vel[j] + gxh) * damp;
          const vy = (vel[j + 1] + gyh) * damp;
          const vz = (vel[j + 2] + gzh) * damp;
          vel[j] = vx;
          vel[j + 1] = vy;
          vel[j + 2] = vz;
          pos[j] += vx * h;
          pos[j + 1] += vy * h;
          pos[j + 2] += vz * h;
        }
      } else {
        for (let i = 0; i < count; i++) {
          if (w[i] === 0) continue;
          const j = i * 3;
          const vx = (vel[j] + gxh) * damp;
          const vy = (vel[j + 1] + gyh) * damp;
          const vz = (vel[j + 2] + gzh) * damp;
          vel[j] = vx;
          vel[j + 1] = vy;
          vel[j + 2] = vz;
          pos[j] += vx * h;
          pos[j + 1] += vy * h;
          pos[j + 2] += vz * h;
        }
        if (t === 1) {
          // t === 1 lands exactly on the target so a snapshot can recover it.
          for (let k = 0; k < pinCount; k++) {
            const j = pinned[k] * 3;
            const k3 = k * 3;
            pos[j] = pinTo[k3];
            pos[j + 1] = pinTo[k3 + 1];
            pos[j + 2] = pinTo[k3 + 2];
          }
        } else {
          for (let k = 0; k < pinCount; k++) {
            const j = pinned[k] * 3;
            const k3 = k * 3;
            pos[j] = pinFrom[k3] + (pinTo[k3] - pinFrom[k3]) * t;
            pos[j + 1] =
              pinFrom[k3 + 1] + (pinTo[k3 + 1] - pinFrom[k3 + 1]) * t;
            pos[j + 2] =
              pinFrom[k3 + 2] + (pinTo[k3 + 2] - pinFrom[k3 + 2]) * t;
          }
        }
      }
      for (let it = 0; it < iterations; it++) {
        this.iterationsRun++;
        this.#project();
        if (triangles !== undefined) {
          this.#projectVolume(triangles);
        }
      }
      this.collider?.(this);
      if (pinCount === 0) {
        for (let j = 0, len = count * 3; j < len; j += 3) {
          vel[j] = (pos[j] - prev[j]) * invH;
          vel[j + 1] = (pos[j + 1] - prev[j + 1]) * invH;
          vel[j + 2] = (pos[j + 2] - prev[j + 2]) * invH;
        }
      } else {
        for (let i = 0; i < count; i++) {
          if (w[i] === 0) continue;
          const j = i * 3;
          vel[j] = (pos[j] - prev[j]) * invH;
          vel[j + 1] = (pos[j + 1] - prev[j + 1]) * invH;
          vel[j + 2] = (pos[j + 2] - prev[j + 2]) * invH;
        }
      }
    }
  }

  #project(): void {
    const pos = this.positions;
    if (this.#contiguousFast) {
      const a3 = this.#a3;
      const b3 = this.#b3;
      const len = this.#activeLen;
      const stretchEnd = this.#stretchEnd;
      if (stretchEnd > 0 && this.#stretchK > 0) {
        projectRange(pos, a3, b3, len, 0, stretchEnd, this.#stretchK);
      }
      if (stretchEnd < a3.length && this.#bendK > 0) {
        projectRange(pos, a3, b3, len, stretchEnd, a3.length, this.#bendK);
      }
      return;
    }
    const { a, b, length, stretch } = this.#topology;
    const w = this.inverseMasses;
    for (let c = 0; c < a.length; c++) {
      const i = a[c];
      const k = b[c];
      const wsum = w[i] + w[k];
      if (wsum === 0) continue;
      const ia = i * 3;
      const ib = k * 3;
      const dx = pos[ia] - pos[ib];
      const dy = pos[ia + 1] - pos[ib + 1];
      const dz = pos[ia + 2] - pos[ib + 2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d < 1e-12) continue;
      const stiff = stretch[c] === 1 ? this.#stretchK : this.#bendK;
      const s = ((d - length[c]) / d / wsum) * stiff;
      const sa = s * w[i];
      const sb = s * w[k];
      pos[ia] = pos[ia] - dx * sa;
      pos[ia + 1] = pos[ia + 1] - dy * sa;
      pos[ia + 2] = pos[ia + 2] - dz * sa;
      pos[ib] = pos[ib] + dx * sb;
      pos[ib + 1] = pos[ib + 1] + dy * sb;
      pos[ib + 2] = pos[ib + 2] + dz * sb;
    }
  }

  /**
   * Volume constraint (Mueller et al., PBD): `C = V - Vtarget`, gradient per
   * vertex from the adjacent faces (`d V / d p0 = (p1 x p2) / 6`, cyclic),
   * mass-weighted correction `lambda = -C / sum(w |grad|^2)`. Triangles and
   * vertices are visited in index order. Orientation-independent: the signed
   * target carries the sign of the rest volume.
   */
  #projectVolume(tris: Uint32Array): void {
    const pos = this.positions;
    const w = this.inverseMasses;
    const g = this.#grad;
    g.fill(0);
    let v = 0;
    for (let t = 0; t < tris.length; t += 3) {
      const a = tris[t] * 3;
      const b = tris[t + 1] * 3;
      const c = tris[t + 2] * 3;
      const bcx = pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1];
      const bcy = pos[b + 2] * pos[c] - pos[b] * pos[c + 2];
      const bcz = pos[b] * pos[c + 1] - pos[b + 1] * pos[c];
      v += (pos[a] * bcx + pos[a + 1] * bcy + pos[a + 2] * bcz) / 6;
      g[a] += bcx / 6;
      g[a + 1] += bcy / 6;
      g[a + 2] += bcz / 6;
      g[b] += (pos[c + 1] * pos[a + 2] - pos[c + 2] * pos[a + 1]) / 6;
      g[b + 1] += (pos[c + 2] * pos[a] - pos[c] * pos[a + 2]) / 6;
      g[b + 2] += (pos[c] * pos[a + 1] - pos[c + 1] * pos[a]) / 6;
      g[c] += (pos[a + 1] * pos[b + 2] - pos[a + 2] * pos[b + 1]) / 6;
      g[c + 1] += (pos[a + 2] * pos[b] - pos[a] * pos[b + 2]) / 6;
      g[c + 2] += (pos[a] * pos[b + 1] - pos[a + 1] * pos[b]) / 6;
    }
    let denom = 0;
    for (let i = 0; i < this.count; i++) {
      const j = i * 3;
      denom += w[i] * (g[j] * g[j] + g[j + 1] * g[j + 1] + g[j + 2] * g[j + 2]);
    }
    if (denom < 1e-18) return;
    const lambda = (-(v - this.#volumeTarget) / denom) * this.#volumeK;
    for (let i = 0; i < this.count; i++) {
      const j = i * 3;
      const s = lambda * w[i];
      pos[j] += s * g[j];
      pos[j + 1] += s * g[j + 1];
      pos[j + 2] += s * g[j + 2];
    }
  }

  /** Current signed volume of a pressure body (`0` for rope and cloth). */
  volume(): number {
    const t = this.#topology.triangles;
    return t === undefined ? 0 : signedVolume(this.positions, t);
  }

  /** The signed volume the constraint is holding (`0` for rope and cloth). */
  get targetVolume(): number {
    return this.#volumeTarget;
  }

  /** Total kinetic energy, joules (for tests and diagnostics). */
  kineticEnergy(): number {
    const m = this.#tuning.mass / this.count;
    let e = 0;
    for (let i = 0; i < this.velocities.length; i++) {
      e += 0.5 * m * this.velocities[i] * this.velocities[i];
    }
    return e;
  }
}

/** Projects a contiguous equal-mass distance-constraint range in place. */
function projectRange(
  pos: Float64Array,
  a3: Int32Array,
  b3: Int32Array,
  len: Float64Array,
  start: number,
  end: number,
  k: number,
): void {
  const halfK = k * 0.5;
  for (let c = start; c < end; c++) {
    const ia = a3[c];
    const ib = b3[c];
    if ((ia | ib) >= 0) {
      const ax = pos[ia];
      const ay = pos[ia + 1];
      const az = pos[ia + 2];
      const dx = ax - pos[ib];
      const dy = ay - pos[ib + 1];
      const dz = az - pos[ib + 2];
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < 1e-24) continue;
      const d = Math.sqrt(dSq);
      const s = ((d - len[c]) / d) * halfK;
      const sx = dx * s;
      const sy = dy * s;
      const sz = dz * s;
      pos[ia] = ax - sx;
      pos[ia + 1] = ay - sy;
      pos[ia + 2] = az - sz;
      pos[ib] += sx;
      pos[ib + 1] += sy;
      pos[ib + 2] += sz;
    } else if (ia < 0) {
      const ra = ~ia;
      const dx = pos[ra] - pos[ib];
      const dy = pos[ra + 1] - pos[ib + 1];
      const dz = pos[ra + 2] - pos[ib + 2];
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < 1e-24) continue;
      const d = Math.sqrt(dSq);
      const s = ((d - len[c]) / d) * k;
      pos[ib] += dx * s;
      pos[ib + 1] += dy * s;
      pos[ib + 2] += dz * s;
    } else {
      const rb = ~ib;
      const dx = pos[ia] - pos[rb];
      const dy = pos[ia + 1] - pos[rb + 1];
      const dz = pos[ia + 2] - pos[rb + 2];
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < 1e-24) continue;
      const d = Math.sqrt(dSq);
      const s = ((d - len[c]) / d) * k;
      pos[ia] -= dx * s;
      pos[ia + 1] -= dy * s;
      pos[ia + 2] -= dz * s;
    }
  }
}

/** Area-weighted vertex normals into `normals` (no allocation). */
export function computeNormals(
  positions: Float32Array,
  indices: ArrayLike<number>,
  normals: Float32Array,
): void {
  if (
    positions.length >= SOFT_NORMALS_WASM_THRESHOLD * 3 &&
    runWasmSoftComputeNormalsF32(positions, indices, normals)
  ) {
    return;
  }
  normals.fill(0);
  const indexLen = indices.length;
  for (let t = 0; t < indexLen; t += 3) {
    const i = indices[t] * 3;
    const j = indices[t + 1] * 3;
    const k = indices[t + 2] * 3;
    const px = positions[i];
    const py = positions[i + 1];
    const pz = positions[i + 2];
    const ux = positions[j] - px;
    const uy = positions[j + 1] - py;
    const uz = positions[j + 2] - pz;
    const vx = positions[k] - px;
    const vy = positions[k + 1] - py;
    const vz = positions[k + 2] - pz;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    normals[i] += nx;
    normals[i + 1] += ny;
    normals[i + 2] += nz;
    normals[j] += nx;
    normals[j + 1] += ny;
    normals[j + 2] += nz;
    normals[k] += nx;
    normals[k + 1] += ny;
    normals[k + 2] += nz;
  }
  const normalLen = normals.length;
  for (let v = 0; v < normalLen; v += 3) {
    const x = normals[v];
    const y = normals[v + 1];
    const z = normals[v + 2];
    const l = Math.sqrt(x * x + y * y + z * z);
    if (l > 0) {
      const invL = 1 / l;
      normals[v] = x * invL;
      normals[v + 1] = y * invL;
      normals[v + 2] = z * invL;
    } else {
      normals[v + 1] = 1;
    }
  }
}
