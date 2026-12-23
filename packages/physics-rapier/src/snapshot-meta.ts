/**
 * Shape checks shared by the 2D and 3D snapshot envelopes (§34, §96).
 *
 * A snapshot is content: it may come from a save file or a replay. Its JSON
 * metadata drives the adapter's registries and its solver bytes go to Rapier's
 * deserializer, so both are checked in full before the live world is replaced.
 * Every refusal is `UNTRUSTED_INPUT_REJECTED` and leaves the adapter as it was.
 */

import { FourError } from "@fourjs/core";

/** What each adapter's envelope differs in. */
export interface SnapshotTableRules {
  readonly adapter: string;
  /** Joint types this adapter can have written. */
  readonly jointTypes: readonly string[];
  /** Whether a joint row carries an axis sign after its type (2D only). */
  readonly jointAxisSign: boolean;
}

/** The part of a Rapier world the handle check reads. */
export interface RestoredSolverWorld {
  getRigidBody(handle: number): { readonly handle: number } | null | undefined;
  getCollider(handle: number): { readonly handle: number } | null | undefined;
  getImpulseJoint(
    handle: number,
  ): { readonly handle: number } | null | undefined;
  free(): void;
}

/** The three registry tables, once {@link validateSnapshotTables} has passed. */
export interface SnapshotTables {
  readonly bodies: readonly (readonly unknown[])[];
  readonly colliders: readonly (readonly unknown[])[];
  readonly joints: readonly (readonly unknown[])[];
}

function reject(adapter: string, detail: string): never {
  throw new FourError(
    "UNTRUSTED_INPUT_REJECTED",
    `Snapshot envelope meta ${detail} (§34, §96).`,
    { context: { adapter } },
  );
}

const isId = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

/**
 * Reads one table, checking that it is an array of fixed-width rows whose first
 * two entries are a unique id below `nextId` and a unique finite solver handle.
 */
function table(
  meta: Record<string, unknown>,
  name: string,
  width: number,
  nextId: unknown,
  adapter: string,
): readonly (readonly unknown[])[] {
  const value = meta[name];
  if (!Array.isArray(value)) {
    reject(adapter, `has no ${name} table`);
  }
  const ids = new Set<number>();
  const handles = new Set<number>();
  for (const row of value as readonly unknown[]) {
    if (!Array.isArray(row) || row.length !== width) {
      reject(adapter, `has a ${name} row that is not ${String(width)} entries`);
    }
    const [id, handle] = row as readonly unknown[];
    if (!isId(id) || id >= (nextId as number) || ids.has(id)) {
      reject(adapter, `has a ${name} row with an invalid or repeated id`);
    }
    if (!isFiniteNumber(handle) || handles.has(handle)) {
      reject(adapter, `has a ${name} row with an invalid or repeated handle`);
    }
    ids.add(id);
    handles.add(handle);
  }
  return value as readonly (readonly unknown[])[];
}

/**
 * Checks the `bodies`, `colliders` and `joints` tables of an envelope whose
 * id counters have already been checked.
 *
 * A mass mode this adapter does not know and a collider whose body is not
 * listed are both accepted here: the adapters answer those per call, by
 * refusing the operation that would need the missing piece.
 *
 * @throws FourError `UNTRUSTED_INPUT_REJECTED` — a table is missing, a row has
 * the wrong width or entry types, an id or handle repeats or is not below its
 * counter, or a joint names a body that is not listed.
 */
export function validateSnapshotTables(
  meta: Record<string, unknown>,
  rules: SnapshotTableRules,
): SnapshotTables {
  const { adapter } = rules;
  const bodies = table(meta, "bodies", 6, meta["nextBodyId"], adapter);
  const bodyIds = new Set<unknown>();
  for (const [id, , sleeping, massMode, explicitMass, count] of bodies) {
    if (
      typeof sleeping !== "boolean" ||
      typeof massMode !== "string" ||
      !isFiniteNumber(explicitMass) ||
      !isId(count)
    ) {
      reject(adapter, "has a malformed bodies row");
    }
    bodyIds.add(id);
  }

  const colliders = table(
    meta,
    "colliders",
    6,
    meta["nextColliderId"],
    adapter,
  );
  for (const [, , bodyId, sensor, groups, mask] of colliders) {
    if (
      !isId(bodyId) ||
      typeof sensor !== "boolean" ||
      !isFiniteNumber(groups) ||
      !isFiniteNumber(mask)
    ) {
      reject(adapter, "has a malformed colliders row");
    }
  }

  const width = rules.jointAxisSign ? 6 : 5;
  const joints = table(meta, "joints", width, meta["nextJointId"], adapter);
  for (const row of joints) {
    const type = row[2];
    const axisSign = rules.jointAxisSign ? row[3] : 1;
    if (
      typeof type !== "string" ||
      !rules.jointTypes.includes(type) ||
      (axisSign !== 1 && axisSign !== -1) ||
      !bodyIds.has(row[width - 2]) ||
      !bodyIds.has(row[width - 1])
    ) {
      reject(adapter, "has a malformed joints row");
    }
  }
  return { bodies, colliders, joints };
}

/**
 * Deserializes the solver bytes and checks that the result holds every body,
 * collider and joint the tables name, so the caller can swap worlds knowing the
 * registry rebuild cannot fail half way.
 *
 * A Rapier handle is a packed `(generation, index)` pair, and a lookup with a
 * handle the world does not have can answer with a different live object, so a
 * row counts as present only when the object reports the same handle back.
 *
 * @throws FourError `UNTRUSTED_INPUT_REJECTED` — Rapier refused the bytes, or
 * the world they describe does not contain what the tables name. The world
 * built from the bytes is freed before the throw.
 */
export function restoreSolverWorld<World extends RestoredSolverWorld>(
  restore: () => World | null | undefined,
  tables: SnapshotTables,
  adapter: string,
): World {
  let world: World | null | undefined;
  try {
    world = restore();
  } catch (error) {
    throw new FourError(
      "UNTRUSTED_INPUT_REJECTED",
      "Rapier refused the snapshot's solver bytes (§34, §96).",
      { cause: error, context: { adapter } },
    );
  }
  if (world === null || world === undefined) {
    throw new FourError(
      "UNTRUSTED_INPUT_REJECTED",
      "Rapier refused the snapshot's solver bytes (§34, §96).",
      { context: { adapter } },
    );
  }
  const restored = world;
  const lookups: [string, readonly (readonly unknown[])[], keyof World][] = [
    ["body", tables.bodies, "getRigidBody"],
    ["collider", tables.colliders, "getCollider"],
    ["joint", tables.joints, "getImpulseJoint"],
  ];
  let missing: string | undefined;
  try {
    for (const [kind, rows, method] of lookups) {
      for (const row of rows) {
        const handle = row[1] as number;
        const found = (
          restored[method] as RestoredSolverWorld["getRigidBody"]
        ).call(restored, handle);
        if (found === null || found === undefined || found.handle !== handle) {
          missing = kind;
          break;
        }
      }
      if (missing !== undefined) {
        break;
      }
    }
  } catch {
    missing = "handle";
  }
  if (missing !== undefined) {
    restored.free();
    throw new FourError(
      "UNTRUSTED_INPUT_REJECTED",
      `Snapshot names a ${missing} that the restored Rapier world does not contain (§34, §96); the envelope and its Rapier bytes do not belong together.`,
      { context: { adapter } },
    );
  }
  return restored;
}
