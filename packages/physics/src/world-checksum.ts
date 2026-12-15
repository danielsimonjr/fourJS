import { CHECKSUM_SEED, appendChecksumFloat } from "@fourjs/core";
import { Quaternion, Vector3 } from "@fourjs/math";
import type { SolverBodyAccess } from "./body-access.js";
import type { PhysicsBodyHandle } from "./types.js";

function appendXYZ(state: number, value: Vector3 | Quaternion): number {
  state = appendChecksumFloat(state, value.x);
  state = appendChecksumFloat(state, value.y);
  return appendChecksumFloat(state, value.z);
}

/**
 * Build the §33 rigid-body traversal once per world. The adapter visits live
 * bodies in ascending id order, including sleeping bodies. Both the visitor
 * and its scratch vectors are reused on every call.
 */
export function createWorldChecksum(adapter: SolverBodyAccess): () => number {
  const position = new Vector3();
  const rotation = new Quaternion();
  const linear = new Vector3();
  const angular = new Vector3();
  let state = CHECKSUM_SEED;

  function visit(handle: PhysicsBodyHandle): void {
    adapter.getBodyTransform(handle, position, rotation);
    adapter.getBodyVelocities(handle, linear, angular);
    state = appendXYZ(state, position);
    state = appendXYZ(state, rotation);
    state = appendChecksumFloat(state, rotation.w);
    state = appendXYZ(state, linear);
    state = appendXYZ(state, angular);
  }

  return () => {
    state = CHECKSUM_SEED;
    adapter.forEachBody(visit);
    return state;
  };
}
