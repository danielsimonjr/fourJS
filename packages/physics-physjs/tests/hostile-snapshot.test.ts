import * as pj from "@danielsimonjr/physjs";
import { Vector3 } from "@fourjs/math";
import { describe, expect, it } from "vitest";

import { PhysJSAdapter2D, PhysJSAdapter3D } from "../src/index.js";

type Adapter = PhysJSAdapter2D | PhysJSAdapter3D;
type Dim = "2d" | "3d";

function scene(d: Dim): Adapter {
  const adapter = d === "2d" ? new PhysJSAdapter2D() : new PhysJSAdapter3D();
  adapter.initialize({ dimension: d });
  const shape =
    d === "2d"
      ? ({ type: "circle", radius: 0.5 } as const)
      : ({ type: "sphere", radius: 0.5 } as const);
  const add = (type: "static" | "dynamic", y: number) => {
    const body = adapter.createBody({ type, position: new Vector3(0, y, 0) });
    adapter.createCollider({ body, shape });
    return body;
  };
  add("static", 0);
  const ball = add("dynamic", 0.9);
  const anchor = add("static", 20);
  adapter.createJoint({
    type: "spring",
    bodyA: anchor,
    bodyB: ball,
    restLength: 5,
    stiffness: 3,
  });
  for (let i = 0; i < 10; i += 1) {
    adapter.step(1 / 60);
    adapter.drainEvents();
  }
  return adapter;
}

/** Splits an adapter envelope into its header, metadata and PhysJS bytes. */
function parts(snapshot: ArrayBuffer): [Uint8Array, Uint8Array, Uint8Array] {
  const view = new DataView(snapshot);
  const meta = view.getUint32(8, true);
  const bytes = new Uint8Array(snapshot);
  return [
    bytes.slice(0, 16),
    bytes.slice(16, 16 + meta),
    bytes.slice(16 + meta),
  ];
}

/** The envelope of `snapshot` with its PhysJS bytes replaced. */
function withSolverBytes(
  snapshot: ArrayBuffer,
  solver: Uint8Array,
): ArrayBuffer {
  const [head, meta] = parts(snapshot);
  const out = new Uint8Array(16 + meta.length + solver.length);
  out.set(head);
  out.set(meta, 16);
  out.set(solver, 16 + meta.length);
  new DataView(out.buffer).setUint32(12, solver.length, true);
  return out.buffer;
}

/** The live world's PhysJS bytes after `corrupt` has edited a decoded copy. */
function corrupted(
  d: Dim,
  snapshot: ArrayBuffer,
  corrupt: (world: Record<string, unknown>) => void,
): ArrayBuffer {
  const world = pj.createWorld({ dims: d === "2d" ? 2 : 3 });
  pj.restore(world, parts(snapshot)[2]);
  corrupt(world as unknown as Record<string, unknown>);
  return withSolverBytes(snapshot, new Uint8Array(pj.snapshot(world)));
}

const corruptions: [string, (world: Record<string, unknown>) => void][] = [
  ["a body store that is a number", (w) => (w["bodies"] = 5)],
  ["no joint table", (w) => delete w["joints"]],
  ["a field PhysJS does not have", (w) => (w["polluted"] = { yes: true })],
  ["gravity as a plain list", (w) => (w["gravity"] = [0, -10, 0])],
  ["a non-finite clock", (w) => (w["time"] = Number.NaN)],
  [
    "a body column shorter than its capacity",
    (w) => {
      const fields = (w["bodies"] as { fields: Record<string, Float64Array> })
        .fields;
      fields["position"] = fields["position"].slice(0, 3);
    },
  ],
  [
    "a live count over its capacity",
    (w) => ((w["bodies"] as { size: number }).size = 2 ** 31),
  ],
  [
    "a free slot it does not have",
    (w) => (w["bodies"] as { freeSlots: number[] }).freeSlots.push(1e9),
  ],
  [
    "no bodies behind the handles the metadata names",
    (w) => (w["bodies"] as { alive: Uint8Array }).alive.fill(0),
  ],
  [
    "a collider without a shape",
    (w) => {
      const table = (w["colliders"] as { byHandle: Map<number, object> })
        .byHandle;
      for (const key of table.keys()) table.set(key, {});
    },
  ],
  [
    "a joint between bodies that do not exist",
    (w) => {
      const table = (
        w["joints"] as { byHandle: Map<number, Record<string, unknown>> }
      ).byHandle;
      for (const joint of table.values()) joint["bodyA"] = 4.4e43;
    },
  ],
];

for (const d of ["2d", "3d"] as const) {
  describe(`PhysJS ${d} adapter refuses a hostile snapshot and keeps its world`, () => {
    for (const [name, corrupt] of corruptions) {
      it(`solver bytes with ${name}`, () => {
        const adapter = scene(d);
        const snapshot = adapter.createSnapshot();
        const before = adapter.checksum();
        expect(() =>
          adapter.restoreSnapshot(corrupted(d, snapshot, corrupt)),
        ).toThrowError(
          expect.objectContaining({
            code: "UNTRUSTED_INPUT_REJECTED",
          }) as Error,
        );
        expect(adapter.checksum()).toBe(before);
        adapter.step(1 / 60);
        adapter.drainEvents();
        adapter.restoreSnapshot(snapshot);
        expect(adapter.checksum()).toBe(before);
      });
    }

    it("solver bytes that rename the integrator behind a valid header", () => {
      const adapter = scene(d);
      const snapshot = adapter.createSnapshot();
      const before = adapter.checksum();
      const solver = parts(snapshot)[2];
      // The name appears in the header and again in the state; only the state
      // copy is edited, so PhysJS's own header check still passes.
      const name = new TextEncoder().encode("semi-implicit-euler");
      const at: number[] = [];
      for (let i = 0; i + name.length <= solver.length; i += 1) {
        if (name.every((byte, k) => solver[i + k] === byte)) at.push(i);
      }
      expect(at.length).toBe(2);
      solver[at[1] + name.length - 1] = "x".charCodeAt(0);
      expect(() =>
        adapter.restoreSnapshot(withSolverBytes(snapshot, solver)),
      ).toThrowError(
        expect.objectContaining({ code: "UNTRUSTED_INPUT_REJECTED" }) as Error,
      );
      // Before the fix this left a world no snapshot could be restored into.
      expect(adapter.checksum()).toBe(before);
      adapter.step(1 / 60);
      expect(() => adapter.restoreSnapshot(snapshot)).not.toThrow();
      expect(adapter.checksum()).toBe(before);
    });
  });
}
