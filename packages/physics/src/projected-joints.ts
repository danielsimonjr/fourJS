/** §28 solver-independent rigid distance and shaft coupling. */
import { Quaternion, Vector3 } from "@fourjs/math";
import type { SolverBodyAccess } from "./body-access.js";
import type { PhysicsBodyHandle } from "./types.js";
import type { RigidBody } from "./rigid-body.js";

/** Two bodies attached to the same world. */
interface Pair {
  readonly bodyA: RigidBody;
  readonly bodyB: RigidBody;
}

/** Reusable solver-space state for one end of a projection. */
class End {
  readonly p = new Vector3();
  readonly q = new Quaternion();
  readonly v = new Vector3();
  readonly w = new Vector3();
  /** Read pose and velocities before correcting either endpoint. */
  read(access: SolverBodyAccess, handle: PhysicsBodyHandle): void {
    access.getBodyTransform(handle, this.p, this.q);
    access.getBodyVelocities(handle, this.v, this.w);
  }
  /** Publish the corrected pose and velocities together. */
  write(access: SolverBodyAccess, handle: PhysicsBodyHandle): void {
    access.setBodyTransform(handle, this.p, this.q);
    access.setBodyVelocities(handle, this.v, this.w);
  }
}

/** Scratch storage shared by distance and gear projections. */
abstract class Projection {
  readonly bodyA: RigidBody;
  readonly bodyB: RigidBody;
  protected readonly a = new End();
  protected readonly b = new End();
  constructor(pair: Pair) {
    if (pair.bodyA === pair.bodyB)
      throw new RangeError("A projected joint needs distinct bodies.");
    this.bodyA = pair.bodyA;
    this.bodyB = pair.bodyB;
  }
}

/** Rigid origin-to-origin distance in authored length units. The post-solve
 * projection removes only radial relative velocity and preserves tangents. */
export class DistanceJoint extends Projection {
  readonly type = "distance";
  readonly length: number;
  readonly #n = new Vector3();
  constructor(options: Pair & { length: number }) {
    super(options);
    if (!(Number.isFinite(options.length) && options.length > 0))
      throw new RangeError("DistanceJoint length must be finite and positive.");
    this.length = options.length;
  }

  /** Project position and radial velocity using inverse mass.
   * @internal
   */
  solve(
    access: SolverBodyAccess,
    ha: PhysicsBodyHandle,
    hb: PhysicsBodyHandle,
    scale: number,
  ): void {
    const wa = this.bodyA.type === "dynamic" ? this.bodyA.inverseMass : 0;
    const wb = this.bodyB.type === "dynamic" ? this.bodyB.inverseMass : 0;
    const total = wa + wb;
    if (!total) return;
    const { a, b } = this;
    a.read(access, ha);
    b.read(access, hb);
    const n = this.#n.copy(b.p).sub(a.p);
    const length = n.length();
    if (length === 0) n.set(1, 0, 0);
    else n.normalize();
    const correction = (length - this.length * scale) / total;
    const impulse = (b.v.dot(n) - a.v.dot(n)) / total;
    if (!correction && !impulse) return;
    if (wa) {
      a.p.addScaledVector(n, correction * wa);
      a.v.addScaledVector(n, impulse * wa);
      a.write(access, ha);
    }
    if (wb) {
      b.p.addScaledVector(n, -correction * wb);
      b.v.addScaledVector(n, -impulse * wb);
      b.write(access, hb);
    }
  }
}

/** Axis of a planar shaft in solver space. */
const zAxis = new Vector3(0, 0, 1);
/** Signed Z twist for a shaft with its axis fixed. */
function twist(q: Quaternion): number {
  return 2 * Math.atan2(q.z, q.w);
}
/** Choose the shortest step across an angle wrap. */
function wrap(value: number): number {
  return Math.atan2(Math.sin(value), Math.cos(value));
}

/** Parallel Z shafts. For each fixed step, ΔB = −ratio × ΔA.
 * Use revolute mounts to hold the shaft axes. Keep rotation per step under π.
 * Inertias are the two effective shaft moments in the same units. */
export class GearJoint extends Projection {
  readonly type = "gear";
  readonly ratio: number;
  readonly #inertiaA: number;
  readonly #inertiaB: number;
  readonly #turn = new Quaternion();
  constructor(
    options: Pair & { ratio: number; inertiaA?: number; inertiaB?: number },
  ) {
    super(options);
    this.ratio = options.ratio;
    this.#inertiaA = options.inertiaA ?? 1;
    this.#inertiaB = options.inertiaB ?? 1;
    if (
      !Number.isFinite(this.ratio) ||
      this.ratio === 0 ||
      ![this.#inertiaA, this.#inertiaB].every(
        (v) => Number.isFinite(v) && v > 0,
      )
    )
      throw new RangeError(
        "GearJoint requires a finite nonzero ratio and positive finite inertias.",
      );
  }
  /** Read both twists immediately before the native step.
   * @internal
   */
  capture(
    access: SolverBodyAccess,
    ha: PhysicsBodyHandle,
    hb: PhysicsBodyHandle,
  ): void {
    access.getBodyTransform(ha, this.a.p, this.a.q);
    access.getBodyTransform(hb, this.b.p, this.b.q);
  }
  /** Project relative angles and speeds using effective inertia.
   * @internal
   */
  solve(
    access: SolverBodyAccess,
    ha: PhysicsBodyHandle,
    hb: PhysicsBodyHandle,
  ): void {
    const { ratio: r, a, b } = this;
    const wa = this.bodyA.type === "dynamic" ? 1 / this.#inertiaA : 0;
    const wb = this.bodyB.type === "dynamic" ? 1 / this.#inertiaB : 0;
    const total = r * r * wa + wb;
    if (!total) return;
    const ta = twist(a.q),
      tb = twist(b.q);
    a.read(access, ha);
    b.read(access, hb);
    const correction =
      (r * wrap(twist(a.q) - ta) + wrap(twist(b.q) - tb)) / total;
    const impulse = (r * a.w.z + b.w.z) / total;
    if (!correction && !impulse) return;
    if (wa) {
      a.q.premultiply(this.#turn.setFromAxisAngle(zAxis, -r * wa * correction));
      a.w.z -= r * wa * impulse;
      a.write(access, ha);
    }
    if (wb) {
      b.q.premultiply(this.#turn.setFromAxisAngle(zAxis, -wb * correction));
      b.w.z -= wb * impulse;
      b.write(access, hb);
    }
  }
}

/** Engine constraints evaluated after each native solve. */
export type ProjectedJoint = DistanceJoint | GearJoint;
