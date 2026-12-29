/**
 * Analytic two-bone inverse kinematics (§111 "inverse kinematics"; plan P8-1).
 *
 * One solver: {@link solveTwoBoneIK}, the law-of-cosines solution for a chain of
 * exactly two bones — shoulder/elbow/hand, hip/knee/foot, the two links of a
 * robot arm. It is closed form, allocation-free, and pure (§33): the same inputs
 * always produce the same pose, with no iteration count, tolerance, or seed to
 * tune.
 *
 * ## What ships, and what is still staged
 *
 * - **Two-bone analytic** — {@link solveTwoBoneIK}. Closed form, no iteration.
 * - **CCD** and **FABRIK** — {@link solveCCD} / {@link solveFABRIK}. The
 *   limits / ownership / convergence contract this header used to wait on
 *   is the one below. The `@fourjs/scene` `Bone`/`Skeleton` (RFC 0003) is a
 *   valid chain: bones are ordinary nodes, and a node chain is read, never
 *   retained.
 * - **Full-body / multi-effector IK, twist limits, path-planning adapters**
 *   (§111) — still staged. Path-planning waits on an adapter RFC.
 *
 * ### Limits / ownership / convergence (decision)
 *
 * - **Ownership.** The chain is an array of world positions or of nodes.
 *   The caller owns it. The solver never stores a node reference and never
 *   writes a node — results land in `out` (world positions).
 * - **Limits.** Optional per-joint `{ min, max }` radians about a local
 *   axis. An omitted entry is unlimited. With an `axis`, the outgoing bone
 *   is hinged to that axis and the signed angle from the rest outgoing
 *   (measured at solve start) is clamped to `[min, max]`. Without an
 *   `axis`, the limit is a ball: the angle between the rest outgoing and
 *   the current outgoing is clamped to `[min, max]`.
 * - **Convergence.** Iterate until the tip error is `< tolerance` (default
 *   {@link DEFAULT_IK_TOLERANCE}, `1e-4` world units) **or**
 *   `maxIterations` (default {@link DEFAULT_IK_MAX_ITERATIONS}, 16) is
 *   reached. The return is `{ iterations, error, converged }` plus the
 *   positions in `out`.
 *
 * Same-runtime determinism (§33): no RNG. Transcendental (`acos`, `atan2`,
 * `sin`, `cos`, `sqrt`) is accepted, as it is everywhere else in this
 * package.
 *
 * ## Output: positions, not joint angles (decision, WP-8.3)
 *
 * {@link solveTwoBoneIK} returns the **world positions** of the middle joint and
 * of the chain tip ({@link TwoBoneIKSolution}), not Euler angles or quaternions.
 * Angles are not convention-free: turning this pose into rotations requires a
 * pinned bone-orientation convention (which local axis points down the bone, how
 * the roll around it is chosen, what the rest pose is), and this repository
 * deliberately pins none — RFC 0003's adopted disposition (2026-08-28): the
 * engine imposes **no** bone-axis convention on the data model, because the
 * inverse bind matrix absorbs whatever convention an authoring tool used, so a
 * `Bone`'s local frame stays arbitrary and this solver stays correct as
 * written. Positions are the whole geometric answer and the caller can build
 * whatever rotation its rig wants from `root → joint → end` plus its own rest
 * pose. A rotation-producing wrapper, when one lands, uses **+Y as the bone's
 * length axis** — RFC 0003's *helper* convention, matching §7a's Y-up world,
 * a promise about helpers and never about authored rigs — and layers on this
 * without changing it.
 *
 * ## Conventions
 *
 * Right-handed, Y-up, radians, world-space vectors throughout (§7a/§7b); no
 * times are involved, so nothing here is a rate. Lengths are world units.
 *
 * ## Allocation (§7b, plan D7)
 *
 * Solving allocates nothing when an `out` solution is passed (build one with
 * {@link createTwoBoneIKSolution} and reuse it). Two module-level scratch
 * vectors hold the chain frame; they are fully written before they are read on
 * every call, so they carry no state between calls and are never part of a
 * determinism checksum (§33). There is no callback anywhere in this file, so the
 * scratch cannot be re-entered.
 */

import { Vector3 } from "@fourjs/math";
import { resolveWorldTransform, type Node } from "@fourjs/scene";

/**
 * Below this length a direction is treated as undefined rather than normalized
 * (world units). It is the same order as the coincident-point floor the
 * trajectory splines use.
 */
const DEGENERATE_LENGTH = 1e-12;

/** Chain direction used when the target coincides with the root (see {@link solveTwoBoneIK}). */
const FALLBACK_FORWARD_X = 1;

/**
 * The pose produced by {@link solveTwoBoneIK}.
 *
 * `joint` and `end` are stable object references that the solver writes into —
 * the *vectors* are mutable, the fields are not reassigned — so a caller can
 * hold one solution and reuse it every frame.
 */
export interface TwoBoneIKSolution {
  /** World position of the middle joint (elbow, knee), on the pole side. */
  readonly joint: Vector3;

  /** World position of the chain tip after solving. Equals the target when reachable. */
  readonly end: Vector3;

  /**
   * `false` when the target lay outside the chain's annulus and the pose was
   * clamped — `end` is then the closest the tip can get, not the target.
   */
  reachable: boolean;
}

/** A reusable {@link TwoBoneIKSolution} at the origin, marked reachable. */
export function createTwoBoneIKSolution(): TwoBoneIKSolution {
  return { joint: new Vector3(), end: new Vector3(), reachable: true };
}

/**
 * Solves a two-bone chain so its tip reaches `target`, bending towards
 * `poleHint`.
 *
 * The chain is `root → joint → end`, with `|root − joint| = upperLength` and
 * `|joint − end| = lowerLength` **always** — bones never stretch, which is what
 * makes the unreachable case a clamp rather than a scale.
 *
 * ```text
 * d      = |target − root|, clamped to [|a − b|, a + b]
 * cos θ  = (a² + d² − b²) / (2·a·d)              // law of cosines at the root
 * joint  = root + a·(cos θ · forward + sin θ · pole)
 * end    = root + d·forward
 * ```
 *
 * where `a = upperLength`, `b = lowerLength`, `forward` is the unit vector from
 * the root to the target, and `pole` is the unit vector towards `poleHint` with
 * its `forward` component removed. `θ` is measured from `forward`, and `sin θ`
 * is taken non-negative, so the joint always lands on the pole side of the
 * root–target line: that is what stops a knee from flipping between frames.
 *
 * ## Unreachable targets clamp (decision, WP-8.3)
 *
 * Both failures clamp the *distance* and keep the direction, and both report
 * `reachable: false`:
 *
 * - **Too far** (`d > a + b`): the chain straightens and points at the target,
 *   `end = root + (a + b)·forward`. The tip stops short along the line to the
 *   target — the closest a rigid chain can get.
 * - **Too close** (`d < |a − b|`, only possible with unequal bones): the chain
 *   folds as far as it goes, `end = root + |a − b|·forward`, again the closest
 *   reachable point.
 *
 * Clamping rather than throwing is deliberate: a target sliding out of range is
 * an ordinary runtime event (a reaching character, a dragged handle), and the
 * clamped pose is continuous with the reachable ones, so the limb settles at
 * full extension instead of popping.
 *
 * ## Degenerate inputs
 *
 * - **Pole hint on the root–target line** (or at the root): the bend plane is
 *   undefined, so the solver picks a deterministic perpendicular of `forward` —
 *   the world axis least aligned with it, made perpendicular. The pose is valid
 *   and repeatable, just not authored; pass a meaningful hint to control it.
 * - **Target coincident with the root**: the chain direction is undefined and
 *   the solver uses `+X` as `forward` (documented, deterministic). With equal
 *   bones this is exactly reachable — the chain folds flat and the joint lands
 *   at `root + a·pole`, so the pole hint still chooses the fold direction.
 * - **A zero-length bone** is allowed (the chain degenerates to one bone, and
 *   the joint coincides with the root or the tip); **both** bones zero is
 *   rejected, because then there is no chain to solve.
 *
 * @param root World position of the chain's base. Not modified.
 * @param target World position the tip should reach. Not modified.
 * @param upperLength Length of the root→joint bone, in world units; finite, `>= 0`.
 * @param lowerLength Length of the joint→end bone, in world units; finite, `>= 0`.
 * @param poleHint World position the middle joint should bend towards. Not modified.
 * @param out Solution to write into; allocated when omitted.
 * @throws RangeError when either length is negative or not finite, or when both
 * lengths are zero.
 */
export function solveTwoBoneIK(
  root: Vector3,
  target: Vector3,
  upperLength: number,
  lowerLength: number,
  poleHint: Vector3,
  out?: TwoBoneIKSolution,
): TwoBoneIKSolution {
  assertLength(upperLength, "upperLength");
  assertLength(lowerLength, "lowerLength");
  if (upperLength + lowerLength === 0) {
    throw new RangeError(
      "solveTwoBoneIK needs a chain: upperLength and lowerLength cannot both be zero",
    );
  }
  const solution = out ?? createTwoBoneIKSolution();

  // Chain frame: `forward` towards the target, `poleDirection` perpendicular to
  // it on the side of the pole hint.
  const rx = root.x;
  const ry = root.y;
  const rz = root.z;
  const toTargetX = target.x - rx;
  const toTargetY = target.y - ry;
  const toTargetZ = target.z - rz;
  const distance = Math.sqrt(
    toTargetX * toTargetX + toTargetY * toTargetY + toTargetZ * toTargetZ,
  );
  let fx: number;
  let fy: number;
  let fz: number;
  if (distance > DEGENERATE_LENGTH) {
    const invDist = 1 / distance;
    fx = toTargetX * invDist;
    fy = toTargetY * invDist;
    fz = toTargetZ * invDist;
  } else {
    fx = FALLBACK_FORWARD_X;
    fy = 0;
    fz = 0;
  }

  // Pole direction: `poleHint - root` with its `forward` component removed.
  const hintX = poleHint.x - rx;
  const hintY = poleHint.y - ry;
  const hintZ = poleHint.z - rz;
  const alongForward = hintX * fx + hintY * fy + hintZ * fz;
  let px = hintX - fx * alongForward;
  let py = hintY - fy * alongForward;
  let pz = hintZ - fz * alongForward;
  const poleLen = Math.sqrt(px * px + py * py + pz * pz);
  if (poleLen > DEGENERATE_LENGTH) {
    const invPole = 1 / poleLen;
    px *= invPole;
    py *= invPole;
    pz *= invPole;
  } else {
    const absX = Math.abs(fx);
    const absY = Math.abs(fy);
    const absZ = Math.abs(fz);
    if (absX <= absY && absX <= absZ) {
      px = 0;
      py = -fz;
      pz = fy;
    } else if (absY <= absZ) {
      px = fz;
      py = 0;
      pz = -fx;
    } else {
      px = -fy;
      py = fx;
      pz = 0;
    }
    const invFallback = 1 / Math.sqrt(px * px + py * py + pz * pz);
    px *= invFallback;
    py *= invFallback;
    pz *= invFallback;
  }

  // Reach limits: the tip can only sit in the annulus between the folded and the
  // straightened chain.
  const straight = upperLength + lowerLength;
  const folded = Math.abs(upperLength - lowerLength);
  let reach = distance;
  let reachable = true;
  if (distance > straight) {
    reach = straight;
    reachable = false;
  } else if (distance < folded) {
    reach = folded;
    reachable = false;
  }

  if (upperLength === 0) {
    // No first bone: the joint sits on the root.
    solution.joint.set(rx, ry, rz);
  } else if (reach === 0) {
    // Root and tip coincide (equal bones, target at the root): the chain folds
    // flat and the pole hint alone decides where the joint goes.
    solution.joint.set(
      rx + px * upperLength,
      ry + py * upperLength,
      rz + pz * upperLength,
    );
  } else {
    const cosine = clampToUnit(
      (upperLength * upperLength + reach * reach - lowerLength * lowerLength) /
        (2 * upperLength * reach),
    );
    const sine = Math.sqrt(Math.max(0, 1 - cosine * cosine));
    const along = upperLength * cosine;
    const aside = upperLength * sine;
    solution.joint.set(
      rx + fx * along + px * aside,
      ry + fy * along + py * aside,
      rz + fz * along + pz * aside,
    );
  }

  solution.end.set(rx + fx * reach, ry + fy * reach, rz + fz * reach);
  solution.reachable = reachable;
  return solution;
}

/** Throws unless `value` is a finite number `>= 0`. */
function assertLength(value: number, what: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(
      `solveTwoBoneIK ${what} must be a finite number >= 0 world units; received ${String(value)}`,
    );
  }
}

/** `value` limited to `[-1, 1]`, undoing rounding on a fully folded chain. */
function clampToUnit(value: number): number {
  return value < -1 ? -1 : value > 1 ? 1 : value;
}

// ---------------------------------------------------------------------------
// Iterative solvers — CCD and FABRIK (WP-8.2 / §111)
// ---------------------------------------------------------------------------

/**
 * Default tip-error tolerance, in world units. A chain whose tip is closer
 * than this to the target is treated as converged.
 */
export const DEFAULT_IK_TOLERANCE = 1e-4;

/**
 * Default iteration budget. Excess iterations are not run: the last
 * iterate is returned with `converged: false`.
 */
export const DEFAULT_IK_MAX_ITERATIONS = 16;

/**
 * A world-space chain: positions the caller owns, or nodes whose world
 * origins are read at the start of the solve and then forgotten.
 */
export type IKChain = ReadonlyArray<Vector3 | Node>;

/**
 * Per-joint hinge or ball limit, in radians about a local axis.
 *
 * Omit the entry (or pass `null` / `undefined`) for an unlimited joint.
 * `axis` omitted is a **ball**: the angle between the rest outgoing bone
 * and the current outgoing is clamped to `[min, max]`. `axis` supplied is
 * a **hinge**: the outgoing bone is projected onto the plane ⊥ `axis` and
 * the signed angle from the rest outgoing, about that axis, is clamped.
 */
export interface JointLimit {
  /** Lower bound, in radians (§7a). */
  min: number;
  /** Upper bound, in radians (§7a). Must be `>= min`. */
  max: number;
  /**
   * Hinge axis in the coordinates the chain is solved in (world, for a
   * world-position chain). **Not** copied after the solve starts — the
   * caller owns it. Omit for a ball limit.
   */
  axis?: Vector3;
}

/** Options for {@link solveCCD} and {@link solveFABRIK}. */
export interface IKSolveOptions {
  /**
   * Tip-error threshold in world units. Finite and `> 0`. Default
   * {@link DEFAULT_IK_TOLERANCE}.
   */
  tolerance?: number;
  /**
   * Iteration ceiling. Integer `>= 1`. Default
   * {@link DEFAULT_IK_MAX_ITERATIONS}.
   */
  maxIterations?: number;
  /**
   * Per-joint limits, indexed from the root. Missing / nullish entries
   * are unlimited. Extra entries past the last moving joint are ignored.
   */
  limits?: ReadonlyArray<JointLimit | undefined | null>;
}

/** Per-iteration angular step bounds for cyclic coordinate descent, in radians. */
export interface CCDSolveOptions extends IKSolveOptions {
  /** First movable joint, indexed from the root. Use the tip index to freeze the chain. */
  readonly firstActiveJoint?: number;
  readonly minAngle?: number;
  readonly maxAngle?: number;
}

/**
 * The report {@link solveCCD} and {@link solveFABRIK} return. Positions
 * live in `out`, not here — this record is three numbers and a flag.
 */
export interface IKSolveResult {
  /** Iterations actually run. `0` when the tip already met `tolerance`. */
  iterations: number;
  /** World-space distance from the tip to the target after the last iterate. */
  error: number;
  /** `true` when `error < tolerance`. */
  converged: boolean;
}

/**
 * Writes `chain`'s world positions into `out` and solves cyclic coordinate
 * descent so the tip reaches `target`.
 *
 * Each iteration walks the joints from the tip backward to the root and
 * rotates the suffix so that joint's outgoing points closer to the target,
 * then applies that joint's limit if one was given. Bone lengths are taken
 * from the input chain and never stretch.
 *
 * Allocation-free when `out` is provided and already holds one `Vector3`
 * per chain entry (scratch is module-level, write-before-read). The
 * solver does not retain nodes.
 *
 * @param chain World positions or nodes; length `>= 2`. Not modified.
 * @param target World position the tip should reach. Not modified.
 * @param options Tolerance, iteration budget, optional per-joint limits.
 * @param out Positions to write; allocated when omitted.
 * @throws RangeError when the chain is shorter than two, `out` is too
 * short, a length/option is not finite, or a limit has `min > max`.
 */
export function solveCCD(
  chain: IKChain,
  target: Vector3,
  options?: CCDSolveOptions,
  out?: Vector3[],
): IKSolveResult {
  const positions = prepareChain(chain, out);
  const tolerance = options?.tolerance ?? DEFAULT_IK_TOLERANCE;
  if (!Number.isFinite(tolerance) || tolerance <= 0) {
    throw new RangeError(
      `IK tolerance must be a finite number of world units > 0; received ${String(tolerance)}`,
    );
  }
  const maxIterations = options?.maxIterations ?? DEFAULT_IK_MAX_ITERATIONS;
  if (
    !Number.isFinite(maxIterations) ||
    maxIterations < 1 ||
    !Number.isInteger(maxIterations)
  ) {
    throw new RangeError(
      `IK maxIterations must be an integer >= 1; received ${String(maxIterations)}`,
    );
  }
  const limits = options?.limits ?? EMPTY_LIMITS;
  const hasLimits = limits.length > 0;
  if (hasLimits) validateLimits(limits);
  const minAngle = options?.minAngle ?? 0;
  const maxAngle = options?.maxAngle ?? Math.PI;
  if (!(minAngle >= 0 && maxAngle <= Math.PI && minAngle <= maxAngle))
    throw new RangeError(
      "CCD angular steps require 0 <= minAngle <= maxAngle <= pi.",
    );
  const n = chain.length;
  const firstActiveJoint = options?.firstActiveJoint ?? 0;
  if (
    !Number.isInteger(firstActiveJoint) ||
    firstActiveJoint < 0 ||
    firstActiveJoint >= n
  )
    throw new RangeError("CCD firstActiveJoint must be a chain index.");
  if (hasLimits) {
    captureRestAndLengths(n);
  }

  const tx = target.x;
  const ty = target.y;
  const tz = target.z;
  const wx = workX;
  const wy = workY;
  const wz = workZ;
  const tipIdx = n - 1;
  const tolSq = tolerance * tolerance;
  let dx = wx[tipIdx] - tx;
  let dy = wy[tipIdx] - ty;
  let dz = wz[tipIdx] - tz;
  let errSq = dx * dx + dy * dy + dz * dz;
  if (errSq < tolSq || firstActiveJoint === tipIdx) {
    writePositions(positions, n);
    const error = Math.sqrt(errSq);
    return { iterations: 0, error, converged: error < tolerance };
  }

  const unclampedAngles = minAngle === 0 && maxAngle === Math.PI;
  let iterations = 0;
  for (let iter = 1; iter <= maxIterations; iter += 1) {
    iterations = iter;
    for (let j = n - 2; j >= firstActiveJoint; j -= 1) {
      rotateJointToward(
        j,
        n,
        tx,
        ty,
        tz,
        minAngle,
        maxAngle,
        unclampedAngles,
      );
      if (hasLimits) {
        applyJointLimit(j, n, limits[j], true);
      }
    }
    // A parent rotation can move a previously clamped descendant out of
    // its world-space limits. Restore them root-first before measuring error.
    if (hasLimits) {
      for (let j = firstActiveJoint + 1; j < n - 1 && j < limits.length; j++) {
        applyJointLimit(j, n, limits[j], true);
      }
    }
    dx = wx[tipIdx] - tx;
    dy = wy[tipIdx] - ty;
    dz = wz[tipIdx] - tz;
    errSq = dx * dx + dy * dy + dz * dz;
    if (errSq < tolSq) {
      writePositions(positions, n);
      return { iterations, error: Math.sqrt(errSq), converged: true };
    }
  }
  writePositions(positions, n);
  return { iterations, error: Math.sqrt(errSq), converged: false };
}

/**
 * Writes `chain`'s world positions into `out` and solves FABRIK
 * (Forward And Backward Reaching Inverse Kinematics) so the tip reaches
 * `target`.
 *
 * Each iteration pulls the tip onto the target and walks back to the root
 * at the recorded bone lengths, then pins the root and walks forward
 * again. Limits are applied on the forward pass, after each child is
 * placed. An unreachable target leaves `converged: false` and the last
 * iterate — the chain points at the target, stretched as far as the
 * lengths allow.
 *
 * Allocation-free when `out` is provided (see {@link solveCCD}). The
 * solver does not retain nodes. No RNG.
 *
 * @param chain World positions or nodes; length `>= 2`. Not modified.
 * @param target World position the tip should reach. Not modified.
 * @param options Tolerance, iteration budget, optional per-joint limits.
 * @param out Positions to write; allocated when omitted.
 * @throws RangeError when the chain is shorter than two, `out` is too
 * short, a length/option is not finite, or a limit has `min > max`.
 */
export function solveFABRIK(
  chain: IKChain,
  target: Vector3,
  options?: IKSolveOptions,
  out?: Vector3[],
): IKSolveResult {
  const positions = prepareChain(chain, out);
  const tolerance = options?.tolerance ?? DEFAULT_IK_TOLERANCE;
  if (!Number.isFinite(tolerance) || tolerance <= 0) {
    throw new RangeError(
      `IK tolerance must be a finite number of world units > 0; received ${String(tolerance)}`,
    );
  }
  const maxIterations = options?.maxIterations ?? DEFAULT_IK_MAX_ITERATIONS;
  if (
    !Number.isFinite(maxIterations) ||
    maxIterations < 1 ||
    !Number.isInteger(maxIterations)
  ) {
    throw new RangeError(
      `IK maxIterations must be an integer >= 1; received ${String(maxIterations)}`,
    );
  }
  const limits = options?.limits ?? EMPTY_LIMITS;
  const hasLimits = limits.length > 0;
  if (hasLimits) validateLimits(limits);
  const n = chain.length;
  captureRestAndLengths(n);

  const wx = workX;
  const wy = workY;
  const wz = workZ;
  const rootX = wx[0];
  const rootY = wy[0];
  const rootZ = wz[0];
  const tx = target.x;
  const ty = target.y;
  const tz = target.z;
  const tipIdx = n - 1;
  const tolSq = tolerance * tolerance;

  let dx = wx[tipIdx] - tx;
  let dy = wy[tipIdx] - ty;
  let dz = wz[tipIdx] - tz;
  let errSq = dx * dx + dy * dy + dz * dz;
  if (errSq < tolSq) {
    writePositions(positions, n);
    return { iterations: 0, error: Math.sqrt(errSq), converged: true };
  }

  let iterations = 0;
  for (let iter = 1; iter <= maxIterations; iter += 1) {
    iterations = iter;

    // Forward: tip onto the target, then each previous joint toward the next.
    wx[tipIdx] = tx;
    wy[tipIdx] = ty;
    wz[tipIdx] = tz;
    let ax = tx;
    let ay = ty;
    let az = tz;
    for (let i = n - 2; i >= 0; i -= 1) {
      const len = boneLengths[i];
      const vx = wx[i] - ax;
      const vy = wy[i] - ay;
      const vz = wz[i] - az;
      const cur = Math.sqrt(vx * vx + vy * vy + vz * vz);
      if (cur > DEGENERATE_LENGTH) {
        const scale = len / cur;
        ax += vx * scale;
        ay += vy * scale;
        az += vz * scale;
      } else {
        ax += len;
      }
      wx[i] = ax;
      wy[i] = ay;
      wz[i] = az;
    }

    // Backward: pin the root, then each next joint toward the previous.
    wx[0] = rootX;
    wy[0] = rootY;
    wz[0] = rootZ;
    ax = rootX;
    ay = rootY;
    az = rootZ;
    for (let i = 0; i < tipIdx; i += 1) {
      const next = i + 1;
      const len = boneLengths[i];
      const vx = wx[next] - ax;
      const vy = wy[next] - ay;
      const vz = wz[next] - az;
      const cur = Math.sqrt(vx * vx + vy * vy + vz * vz);
      if (cur > DEGENERATE_LENGTH) {
        const scale = len / cur;
        ax += vx * scale;
        ay += vy * scale;
        az += vz * scale;
      } else {
        ax += len;
      }
      wx[next] = ax;
      wy[next] = ay;
      wz[next] = az;
      if (hasLimits) {
        applyJointLimit(i, n, limits[i], false);
        ax = wx[next];
        ay = wy[next];
        az = wz[next];
      }
    }

    dx = wx[tipIdx] - tx;
    dy = wy[tipIdx] - ty;
    dz = wz[tipIdx] - tz;
    errSq = dx * dx + dy * dy + dz * dz;
    if (errSq < tolSq) {
      writePositions(positions, n);
      return { iterations, error: Math.sqrt(errSq), converged: true };
    }
  }
  writePositions(positions, n);
  return { iterations, error: Math.sqrt(errSq), converged: false };
}

/** Grow-only working chain coordinates (x/y/z packed). Written every call before read. */
let workX = new Float64Array(16);
let workY = new Float64Array(16);
let workZ = new Float64Array(16);

/** Grow-only bone-length scratch. Written every call before it is read. */
let boneLengths = new Float64Array(16);

/** Rest outgoing directions, one per moving joint (x/y/z packed). */
let restOutX = new Float64Array(16);
let restOutY = new Float64Array(16);
let restOutZ = new Float64Array(16);

/** Shared empty limits list — `?? []` would allocate per unlimited solve. */
const EMPTY_LIMITS: ReadonlyArray<JointLimit | undefined | null> = [];

/** Scratch for a deterministic perpendicular; write-before-read. */
const perpScratch = { x: 0, y: 0, z: 0 };

/** Scratch for a plane projection; write-before-read. */
const planeScratch = { x: 0, y: 0, z: 0 };

/**
 * Validates `chain` and `out`, loads world positions into flat working arrays,
 * and returns the output `Vector3[]`.
 */
function prepareChain(chain: IKChain, out: Vector3[] | undefined): Vector3[] {
  const n = chain.length;
  if (n < 2) {
    throw new RangeError(
      `IK chain must have at least two points (a root and a tip); received ${String(n)}`,
    );
  }
  const positions = out ?? allocatePositions(n);
  if (positions.length < n) {
    throw new RangeError(
      `IK out must hold one Vector3 per chain entry; received ${String(positions.length)} for a chain of ${String(n)}`,
    );
  }
  if (workX.length < n) {
    let cap = workX.length;
    while (cap < n) cap *= 2;
    workX = new Float64Array(cap);
    workY = new Float64Array(cap);
    workZ = new Float64Array(cap);
  }
  const wx = workX;
  const wy = workY;
  const wz = workZ;
  for (let i = 0; i < n; i += 1) {
    const point = chain[i];
    if (positions[i] === undefined) {
      throw new RangeError(
        `IK out[${String(i)}] is missing; pass a Vector3 per chain entry`,
      );
    }
    if (point instanceof Vector3) {
      wx[i] = point.x;
      wy[i] = point.y;
      wz[i] = point.z;
    } else {
      const elements = resolveWorldTransform(point).elements;
      wx[i] = elements[12];
      wy[i] = elements[13];
      wz[i] = elements[14];
    }
  }
  return positions;
}

/** Copies flat working coordinates back into the caller's `out` vectors once. */
function writePositions(positions: Vector3[], n: number): void {
  const wx = workX;
  const wy = workY;
  const wz = workZ;
  for (let i = 0; i < n; i += 1) {
    positions[i].set(wx[i], wy[i], wz[i]);
  }
}

/** Allocates `n` fresh origin vectors. */
function allocatePositions(n: number): Vector3[] {
  const positions: Vector3[] = [];
  for (let i = 0; i < n; i += 1) {
    positions.push(new Vector3());
  }
  return positions;
}

/** Records rest outgoing directions and bone lengths from flat working coordinates. */
function captureRestAndLengths(n: number): void {
  const count = n - 1;
  if (boneLengths.length < count) {
    let cap = boneLengths.length;
    while (cap < count) cap *= 2;
    boneLengths = new Float64Array(cap);
    restOutX = new Float64Array(cap);
    restOutY = new Float64Array(cap);
    restOutZ = new Float64Array(cap);
  }
  const wx = workX;
  const wy = workY;
  const wz = workZ;
  for (let i = 0; i < count; i += 1) {
    const ax = wx[i + 1] - wx[i];
    const ay = wy[i + 1] - wy[i];
    const az = wz[i + 1] - wz[i];
    const length = Math.sqrt(ax * ax + ay * ay + az * az);
    boneLengths[i] = length;
    if (length > DEGENERATE_LENGTH) {
      const inv = 1 / length;
      restOutX[i] = ax * inv;
      restOutY[i] = ay * inv;
      restOutZ[i] = az * inv;
    } else {
      restOutX[i] = 1;
      restOutY[i] = 0;
      restOutZ[i] = 0;
    }
  }
}

/** Validates per-joint limit entries. */
function validateLimits(
  limits: ReadonlyArray<JointLimit | undefined | null>,
): void {
  for (let i = 0; i < limits.length; i += 1) {
    const limit = limits[i];
    if (limit == null) {
      continue;
    }
    if (!Number.isFinite(limit.min) || !Number.isFinite(limit.max)) {
      throw new RangeError(
        `IK JointLimit[${String(i)}] min/max must be finite radians; received ${String(limit.min)} / ${String(limit.max)}`,
      );
    }
    if (limit.min > limit.max) {
      throw new RangeError(
        `IK JointLimit[${String(i)}] min must not exceed max; received ${String(limit.min)} > ${String(limit.max)}`,
      );
    }
  }
}

/**
 * Rotates the suffix `work[j+1 … n)` about joint `j` so the tip
 * swings toward `target`. A degenerate (parallel) pair is a no-op.
 */
function rotateJointToward(
  j: number,
  n: number,
  tx: number,
  ty: number,
  tz: number,
  minAngle: number,
  maxAngle: number,
  unclampedAngles: boolean,
): void {
  const wx = workX;
  const wy = workY;
  const wz = workZ;
  const jx = wx[j];
  const jy = wy[j];
  const jz = wz[j];
  const tipIdx = n - 1;
  const toTipX = wx[tipIdx] - jx;
  const toTipY = wy[tipIdx] - jy;
  const toTipZ = wz[tipIdx] - jz;
  const toTargetX = tx - jx;
  const toTargetY = ty - jy;
  const toTargetZ = tz - jz;
  const tipLength = Math.sqrt(
    toTipX * toTipX + toTipY * toTipY + toTipZ * toTipZ,
  );
  const targetLength = Math.sqrt(
    toTargetX * toTargetX + toTargetY * toTargetY + toTargetZ * toTargetZ,
  );
  if (tipLength <= DEGENERATE_LENGTH || targetLength <= DEGENERATE_LENGTH) {
    return;
  }
  const invTip = 1 / tipLength;
  const invTarget = 1 / targetLength;
  const ux = toTipX * invTip;
  const uy = toTipY * invTip;
  const uz = toTipZ * invTip;
  const vx = toTargetX * invTarget;
  const vy = toTargetY * invTarget;
  const vz = toTargetZ * invTarget;
  const axisX = uy * vz - uz * vy;
  const axisY = uz * vx - ux * vz;
  const axisZ = ux * vy - uy * vx;
  const axisLength = Math.sqrt(axisX * axisX + axisY * axisY + axisZ * axisZ);
  const cos = clampToUnit(ux * vx + uy * vy + uz * vz);
  if (axisLength <= DEGENERATE_LENGTH) {
    // Parallel or anti-parallel: no unique axis. Anti-parallel still
    // needs a 180° flip so a folded chain can unfold; pick a
    // deterministic perpendicular of `u`.
    if (cos > 0) {
      return;
    }
    const perp = writePerpendicular(ux, uy, uz);
    rotateSuffix(
      j,
      n,
      jx,
      jy,
      jz,
      perp.x,
      perp.y,
      perp.z,
      Math.cos(maxAngle),
      maxAngle === Math.PI ? 0 : Math.sin(maxAngle),
    );
    return;
  }
  const invAxis = 1 / axisLength;
  let sin: number;
  let cosA: number;
  if (unclampedAngles) {
    sin = axisLength;
    cosA = cos;
  } else {
    const angle = Math.max(
      minAngle,
      Math.min(maxAngle, Math.atan2(axisLength, cos)),
    );
    sin = Math.sin(angle);
    cosA = Math.cos(angle);
  }
  rotateSuffix(
    j,
    n,
    jx,
    jy,
    jz,
    axisX * invAxis,
    axisY * invAxis,
    axisZ * invAxis,
    cosA,
    sin,
  );
}

/** Writes a deterministic unit perpendicular of `(x, y, z)` into {@link perpScratch}. */
function writePerpendicular(
  x: number,
  y: number,
  z: number,
): { x: number; y: number; z: number } {
  const absoluteX = Math.abs(x);
  const absoluteY = Math.abs(y);
  const absoluteZ = Math.abs(z);
  let px: number;
  let py: number;
  let pz: number;
  if (absoluteX <= absoluteY && absoluteX <= absoluteZ) {
    px = 0;
    py = -z;
    pz = y;
  } else if (absoluteY <= absoluteZ) {
    px = z;
    py = 0;
    pz = -x;
  } else {
    px = -y;
    py = x;
    pz = 0;
  }
  const length = Math.sqrt(px * px + py * py + pz * pz);
  perpScratch.x = px / length;
  perpScratch.y = py / length;
  perpScratch.z = pz / length;
  return perpScratch;
}

/**
 * Applies a hinge or ball limit at joint `j`. `rotateDescendants` is
 * CCD's rule (the whole suffix rotates with the outgoing bone). FABRIK
 * only needs the next point moved — the rest of the chain is rewritten
 * on the following steps.
 */
function applyJointLimit(
  j: number,
  n: number,
  limit: JointLimit | undefined | null,
  rotateDescendants: boolean,
): void {
  if (limit == null) {
    return;
  }
  const wx = workX;
  const wy = workY;
  const wz = workZ;
  const jx = wx[j];
  const jy = wy[j];
  const jz = wz[j];
  const childIdx = j + 1;
  let ox = wx[childIdx] - jx;
  let oy = wy[childIdx] - jy;
  let oz = wz[childIdx] - jz;
  const currentLength = Math.sqrt(ox * ox + oy * oy + oz * oz);
  if (currentLength <= DEGENERATE_LENGTH) {
    return;
  }
  const inv = 1 / currentLength;
  ox *= inv;
  oy *= inv;
  oz *= inv;

  const restX = restOutX[j];
  const restY = restOutY[j];
  const restZ = restOutZ[j];
  const axis = limit.axis;

  let delta = 0;
  let rotX: number;
  let rotY: number;
  let rotZ: number;

  if (axis !== undefined) {
    let ax = axis.x;
    let ay = axis.y;
    let az = axis.z;
    const axisLength = Math.sqrt(ax * ax + ay * ay + az * az);
    if (axisLength <= DEGENERATE_LENGTH) {
      return;
    }
    const invAxis = 1 / axisLength;
    ax *= invAxis;
    ay *= invAxis;
    az *= invAxis;

    const restProj = writeProjected(restX, restY, restZ, ax, ay, az);
    if (restProj === null) {
      return;
    }
    const rpx = restProj.x;
    const rpy = restProj.y;
    const rpz = restProj.z;
    // Bring the bone into the hinge plane before applying its angular
    // limits. For a direction along the hinge axis use the rest bearing.
    const currProj = writeProjected(ox, oy, oz, ax, ay, az) ?? restProj;
    const px = oy * currProj.z - oz * currProj.y;
    const py = oz * currProj.x - ox * currProj.z;
    const pz = ox * currProj.y - oy * currProj.x;
    const projectionSin = Math.sqrt(px * px + py * py + pz * pz);
    if (projectionSin > DEGENERATE_LENGTH) {
      rotateSuffix(
        j,
        rotateDescendants ? n : j + 2,
        jx,
        jy,
        jz,
        px / projectionSin,
        py / projectionSin,
        pz / projectionSin,
        ox * currProj.x + oy * currProj.y + oz * currProj.z,
        projectionSin,
      );
    }
    const crossX = rpy * currProj.z - rpz * currProj.y;
    const crossY = rpz * currProj.x - rpx * currProj.z;
    const crossZ = rpx * currProj.y - rpy * currProj.x;
    const sin = ax * crossX + ay * crossY + az * crossZ;
    const cos = rpx * currProj.x + rpy * currProj.y + rpz * currProj.z;
    const angle = Math.atan2(sin, cos);
    const clamped = Math.min(limit.max, Math.max(limit.min, angle));
    delta = clamped - angle;
    rotX = ax;
    rotY = ay;
    rotZ = az;
  } else {
    const cos = clampToUnit(ox * restX + oy * restY + oz * restZ);
    const angle = Math.acos(cos);
    if (angle <= limit.max && angle >= limit.min) {
      return;
    }
    const clamped = Math.min(limit.max, Math.max(limit.min, angle));
    delta = clamped - angle;
    const cx = restY * oz - restZ * oy;
    const cy = restZ * ox - restX * oz;
    const cz = restX * oy - restY * ox;
    const cLen = Math.sqrt(cx * cx + cy * cy + cz * cz);
    if (cLen <= DEGENERATE_LENGTH) {
      // Parallel and antiparallel directions still need a correction
      // when the allowed cone excludes the current angle.
      const perp = writePerpendicular(restX, restY, restZ);
      rotX = perp.x;
      rotY = perp.y;
      rotZ = perp.z;
    } else {
      rotX = cx / cLen;
      rotY = cy / cLen;
      rotZ = cz / cLen;
    }
  }

  if (delta === 0) {
    return;
  }
  const cosA = Math.cos(delta);
  const sinA = Math.sin(delta);
  rotateSuffix(
    j,
    rotateDescendants ? n : j + 2,
    jx,
    jy,
    jz,
    rotX,
    rotY,
    rotZ,
    cosA,
    sinA,
  );
}

/** Unit projection of `v` onto the plane ⊥ `axis`, or `null` if it collapses. */
function writeProjected(
  vx: number,
  vy: number,
  vz: number,
  ax: number,
  ay: number,
  az: number,
): { x: number; y: number; z: number } | null {
  const along = vx * ax + vy * ay + vz * az;
  const x = vx - ax * along;
  const y = vy - ay * along;
  const z = vz - az * along;
  const length = Math.sqrt(x * x + y * y + z * z);
  if (length <= DEGENERATE_LENGTH) {
    return null;
  }
  planeScratch.x = x / length;
  planeScratch.y = y / length;
  planeScratch.z = z / length;
  return planeScratch;
}

/** Rodrigues-rotates `work[j+1 … end)` about `(px, py, pz)`. */
function rotateSuffix(
  j: number,
  end: number,
  px: number,
  py: number,
  pz: number,
  axisX: number,
  axisY: number,
  axisZ: number,
  cosA: number,
  sinA: number,
): void {
  const wx = workX;
  const wy = workY;
  const wz = workZ;
  const omc = 1 - cosA;
  const axOmc = axisX * omc;
  const ayOmc = axisY * omc;
  const azOmc = axisZ * omc;
  for (let k = j + 1; k < end; k += 1) {
    const vx = wx[k] - px;
    const vy = wy[k] - py;
    const vz = wz[k] - pz;
    const dot = vx * axisX + vy * axisY + vz * axisZ;
    const cx = axisY * vz - axisZ * vy;
    const cy = axisZ * vx - axisX * vz;
    const cz = axisX * vy - axisY * vx;
    wx[k] = px + vx * cosA + cx * sinA + axOmc * dot;
    wy[k] = py + vy * cosA + cy * sinA + ayOmc * dot;
    wz[k] = pz + vz * cosA + cz * sinA + azOmc * dot;
  }
}
