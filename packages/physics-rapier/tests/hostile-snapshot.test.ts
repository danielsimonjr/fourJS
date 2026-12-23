import { Vector2, Vector3 } from "@fourjs/math";
import { describe, expect, it, vi } from "vitest";

import { initializeRapier2d, initializeRapier3d } from "../src/init.js";
import { Rapier2dAdapter, Rapier3dAdapter } from "../src/index.js";

type Adapter = Rapier2dAdapter | Rapier3dAdapter;

/** Rebuilds an envelope with replacement meta JSON and solver bytes. */
function rewrap(
  snapshot: ArrayBuffer,
  edit: (meta: Record<string, unknown>) => unknown,
  solver?: (bytes: Uint8Array) => Uint8Array,
): ArrayBuffer {
  const view = new DataView(snapshot);
  const metaLength = view.getUint32(8, true);
  const solverLength = view.getUint32(12, true);
  const meta = JSON.parse(
    new TextDecoder().decode(new Uint8Array(snapshot, 16, metaLength)),
  ) as Record<string, unknown>;
  const metaBytes = new TextEncoder().encode(JSON.stringify(edit(meta)));
  const original = new Uint8Array(snapshot, 16 + metaLength, solverLength);
  const solverBytes = solver ? solver(original.slice()) : original;
  const out = new Uint8Array(16 + metaBytes.length + solverBytes.length);
  out.set(new Uint8Array(snapshot, 0, 16));
  const outView = new DataView(out.buffer);
  outView.setUint32(8, metaBytes.length, true);
  outView.setUint32(12, solverBytes.length, true);
  out.set(metaBytes, 16);
  out.set(solverBytes, 16 + metaBytes.length);
  return out.buffer;
}

type Row = unknown[];
const rows = (meta: Record<string, unknown>, key: string): Row[] =>
  meta[key] as Row[];

/** Meta edits that keep the JSON well-formed but break the tables. */
const hostileMeta: [string, (meta: Record<string, unknown>) => unknown][] = [
  ["no bodies table", ({ bodies: _b, ...rest }) => rest],
  ["bodies is a number", (m) => ({ ...m, bodies: 7 })],
  ["colliders is an object", (m) => ({ ...m, colliders: { length: 1e9 } })],
  ["joints is null", (m) => ({ ...m, joints: null })],
  ["a body row is not an array", (m) => ({ ...m, bodies: [null] })],
  [
    "a body id is a string",
    (m) => ({
      ...m,
      bodies: rows(m, "bodies").map((r) => ["__proto__", ...r.slice(1)]),
    }),
  ],
  [
    "a body handle the solver does not have",
    (m) => ({
      ...m,
      bodies: rows(m, "bodies").map((r) => [r[0], 987654, ...r.slice(2)]),
    }),
  ],
  [
    "a body handle that is not a number",
    (m) => ({
      ...m,
      bodies: rows(m, "bodies").map((r) => [r[0], "0", ...r.slice(2)]),
    }),
  ],
  [
    "a mass mode that is not a string",
    (m) => ({
      ...m,
      bodies: rows(m, "bodies").map((r) => [
        r[0],
        r[1],
        r[2],
        ["body"],
        ...r.slice(4),
      ]),
    }),
  ],
  [
    "a non-finite explicit mass",
    (m) => ({
      ...m,
      bodies: rows(m, "bodies").map((r) => [...r.slice(0, 4), null, r[5]]),
    }),
  ],
  [
    "duplicate body ids",
    (m) => ({ ...m, bodies: [...rows(m, "bodies"), rows(m, "bodies")[0]] }),
  ],
  [
    "a collider handle the solver does not have",
    (m) => ({
      ...m,
      colliders: rows(m, "colliders").map((r) => [r[0], 4242, ...r.slice(2)]),
    }),
  ],
  [
    "a collider whose body id is not an integer",
    (m) => ({
      ...m,
      colliders: rows(m, "colliders").map((r) => [
        r[0],
        r[1],
        "0",
        ...r.slice(3),
      ]),
    }),
  ],
  [
    "a collider mask that is not a number",
    (m) => ({
      ...m,
      colliders: rows(m, "colliders").map((r) => [...r.slice(0, 5), {}]),
    }),
  ],
  [
    "a joint row with an unknown type",
    (m) => ({
      ...m,
      joints: rows(m, "joints").map((r) => [
        r[0],
        r[1],
        "toString",
        ...r.slice(3),
      ]),
    }),
  ],
  [
    "a joint between bodies that are not listed",
    (m) => ({
      ...m,
      joints: rows(m, "joints").map((r) => [
        ...r.slice(0, r.length - 2),
        77,
        78,
      ]),
    }),
  ],
  [
    "an id counter below a listed id",
    (m) => ({ ...m, nextBodyId: 0, nextColliderId: 0, nextJointId: 0 }),
  ],
];

async function world2d(): Promise<Rapier2dAdapter> {
  const adapter = new Rapier2dAdapter();
  await adapter.initialize({ dimension: "2d" });
  const a = adapter.createBody({
    type: "dynamic",
    position: new Vector2(0, 2),
  });
  const b = adapter.createBody({
    type: "dynamic",
    position: new Vector2(1, 2),
  });
  for (const body of [a, b]) {
    adapter.createCollider({ body, shape: { type: "circle", radius: 0.5 } });
  }
  adapter.createJoint({
    type: "revolute",
    bodyA: a,
    bodyB: b,
    anchorA: new Vector2(0.5, 0),
    anchorB: new Vector2(-0.5, 0),
  });
  return adapter;
}

async function world3d(): Promise<Rapier3dAdapter> {
  const adapter = new Rapier3dAdapter();
  await adapter.initialize({ dimension: "3d" });
  const a = adapter.createBody({
    type: "dynamic",
    position: new Vector3(0, 2, 0),
  });
  const b = adapter.createBody({
    type: "dynamic",
    position: new Vector3(1, 2, 0),
  });
  for (const body of [a, b]) {
    adapter.createCollider({ body, shape: { type: "sphere", radius: 0.5 } });
  }
  adapter.createJoint({
    type: "spherical",
    bodyA: a,
    bodyB: b,
    anchorA: new Vector3(0.5, 0, 0),
    anchorB: new Vector3(-0.5, 0, 0),
  });
  return adapter;
}

/** The whole observable solver and registry state, as comparable text. */
function state(adapter: Adapter): string {
  return Buffer.from(adapter.createSnapshot()).toString("base64");
}

function expectRejected(run: () => void): void {
  let caught: unknown;
  try {
    run();
  } catch (error) {
    caught = error;
  }
  expect(caught).toMatchObject({ code: "UNTRUSTED_INPUT_REJECTED" });
}

for (const [label, make] of [
  ["Rapier2dAdapter", world2d],
  ["Rapier3dAdapter", world3d],
] as [string, () => Promise<Adapter>][]) {
  describe(`${label} refuses a hostile snapshot and keeps its world`, () => {
    for (const [name, edit] of hostileMeta) {
      it(`meta with ${name}`, async () => {
        const adapter = await make();
        const snapshot = adapter.createSnapshot();
        const before = state(adapter);
        expectRejected(() => adapter.restoreSnapshot(rewrap(snapshot, edit)));
        // The refusal left the live world and its registry untouched.
        expect(state(adapter)).toBe(before);
        adapter.step(1 / 60);
        adapter.restoreSnapshot(snapshot);
        expect(state(adapter)).toBe(before);
        adapter.dispose();
      });
    }

    it("solver bytes that are truncated, empty or noise", async () => {
      const adapter = await make();
      const snapshot = adapter.createSnapshot();
      const before = state(adapter);
      const same = (meta: Record<string, unknown>): unknown => meta;
      for (const solver of [
        (): Uint8Array => new Uint8Array(0),
        (bytes: Uint8Array): Uint8Array => bytes.slice(0, bytes.length >> 1),
        (bytes: Uint8Array): Uint8Array => bytes.fill(0xff),
        (bytes: Uint8Array): Uint8Array =>
          bytes.map((_, i) => (i * 2654435761) >>> 24),
      ]) {
        expectRejected(() =>
          adapter.restoreSnapshot(rewrap(snapshot, same, solver)),
        );
        expect(state(adapter)).toBe(before);
      }
      adapter.step(1 / 60);
      adapter.dispose();
    });
  });
}

describe("a snapshot cannot raise the per-step solver loop counts", () => {
  for (const [label, Adapter, dimension] of [
    ["Rapier2dAdapter", Rapier2dAdapter, "2d"],
    ["Rapier3dAdapter", Rapier3dAdapter, "3d"],
  ] as const) {
    it(`${label} refuses solver iterations it was not configured with`, async () => {
      const heavy = new Adapter();
      await heavy.initialize({ dimension, solverIterations: 1_000_000 });
      const snapshot = heavy.createSnapshot();
      // The world that asked for the count may have it back.
      expect(() => heavy.restoreSnapshot(snapshot)).not.toThrow();

      const light = new Adapter();
      await light.initialize({ dimension });
      const before = state(light);
      expectRejected(() => light.restoreSnapshot(snapshot));
      expect(state(light)).toBe(before);
      light.step(1 / 60);
      heavy.dispose();
      light.dispose();
    });
  }
});

describe("a good snapshot restores after a Rapier call trapped", () => {
  for (const [label, make, load] of [
    ["Rapier2dAdapter", world2d, initializeRapier2d],
    ["Rapier3dAdapter", world3d, initializeRapier3d],
  ] as const) {
    it(`${label} replaces a world and an event queue it can no longer free or clear`, async () => {
      const adapter: Adapter = await make();
      const snapshot = adapter.createSnapshot();
      const before = state(adapter);
      // A trap inside WebAssembly leaves the objects it was using borrowed:
      // freeing the world and clearing the queue both throw from then on.
      const rapier = (await load()) as unknown as {
        World: { prototype: { free(): void } };
        EventQueue: { prototype: { clear(): void } };
      };
      const borrowed = (): never => {
        throw new Error("recursive use of an object detected");
      };
      const free = vi
        .spyOn(rapier.World.prototype, "free")
        .mockImplementationOnce(borrowed);
      const clear = vi
        .spyOn(rapier.EventQueue.prototype, "clear")
        .mockImplementationOnce(borrowed);
      try {
        expect(() => adapter.restoreSnapshot(snapshot)).not.toThrow();
        expect(free).toHaveBeenCalledTimes(1);
        expect(clear).toHaveBeenCalledTimes(1);
      } finally {
        free.mockRestore();
        clear.mockRestore();
      }
      expect(state(adapter)).toBe(before);
      adapter.step(1 / 60);
      adapter.drainEvents();
      adapter.dispose();
    });
  }
});
