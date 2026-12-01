import { Vector3 } from "@fourjs/math";
import type { SolverBodyAccess } from "./body-access.js";
import type { RigidBodyCommands } from "./rigid-body.js";
import type { PhysicsBodyHandle } from "./types.js";

/** Opt-in, reusable records of world-space linear force commands submitted during a fixed step. */
export class AppliedForceFrame {
  readonly #rows: { id: number; point: Vector3; force: Vector3 }[] = [];
  readonly #center = new Vector3();
  #count = 0;
  #published = 0;

  /** Starts a new frame, dropping the previous step's samples. */
  clear(): void {
    this.#count = 0;
    this.#published = 0;
  }

  /** Makes the frame visible after the solver and world's publish pipeline complete. */
  publish(): void {
    this.#published = this.#count;
  }

  /** Copies accepted linear commands before their per-step storage is cleared. */
  record(
    id: number,
    handle: PhysicsBodyHandle,
    commands: RigidBodyCommands,
    adapter: SolverBodyAccess,
  ): void {
    if (commands.force.lengthSq() !== 0) {
      adapter.getBodyCenterOfMass(handle, this.#center);
      this.#append(id, this.#center, commands.force);
    }
    for (let i = 0; i < commands.pointForceCount; i++) {
      const load = commands.pointForces[i];
      if (load.value.lengthSq() !== 0) this.#append(id, load.point, load.value);
    }
  }
  #append(id: number, point: Vector3, force: Vector3): void {
    const i = this.#count++;
    const row =
      this.#rows[i] ??
      (this.#rows[i] = { id, point: new Vector3(), force: new Vector3() });
    row.id = id;
    row.point.copy(point);
    row.force.copy(force);
  }
  /** Visits surviving bodies in submission order. Vectors are borrowed until the visitor returns. */
  visit(
    bodies: ReadonlyMap<number, unknown>,
    visitor: (point: Readonly<Vector3>, force: Readonly<Vector3>) => void,
  ): void {
    for (let i = 0; i < this.#published; i++) {
      const row = this.#rows[i];
      if (bodies.has(row.id)) visitor(row.point, row.force);
    }
  }
}
