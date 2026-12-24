import { Vector2 } from "@fourjs/math";
import { describe, expect, it } from "vitest";

import { Box2dAdapter } from "../src/index.js";

function world(): Box2dAdapter {
  const adapter = new Box2dAdapter();
  adapter.initialize({ dimension: "2d", gravity: new Vector2(0, -10) });
  const floor = adapter.createBody({ type: "static" });
  adapter.createCollider({
    body: floor,
    shape: { type: "rectangle", halfExtents: new Vector2(10, 0.5) },
  });
  const ball = adapter.createBody({
    type: "dynamic",
    position: new Vector2(0, 2),
  });
  adapter.createCollider({
    body: ball,
    shape: { type: "circle", radius: 0.5 },
  });
  return adapter;
}

/** Byte offset of the envelope's `u32` velocity-iteration count. */
function velocityIterationsOffset(adapter: Box2dAdapter): number {
  const text = (value: string): number =>
    4 + new TextEncoder().encode(value).length;
  // magic, format, name, version, gravity (2 × f64), sleeping flag.
  return 8 + text(adapter.name) + text(adapter.version) + 16 + 1;
}

describe("Box2dAdapter refuses a snapshot that would stall its step", () => {
  it("reads the velocity-iteration count where the test expects it", () => {
    const adapter = world();
    const view = new DataView(adapter.createSnapshot());
    expect(view.getUint32(velocityIterationsOffset(adapter), true)).toBe(8);
  });

  for (const count of [0, 0xffffffff, 0xe8000000, 1025]) {
    it(`refuses ${String(count)} velocity iterations and keeps the world`, () => {
      const adapter = world();
      const snapshot = adapter.createSnapshot();
      const hostile = snapshot.slice(0);
      new DataView(hostile).setUint32(
        velocityIterationsOffset(adapter),
        count,
        true,
      );
      expect(() => adapter.restoreSnapshot(hostile)).toThrowError(
        /velocity iterations/u,
      );
      const started = performance.now();
      adapter.step(1 / 60);
      expect(performance.now() - started).toBeLessThan(1_000);
      expect(() => adapter.restoreSnapshot(snapshot)).not.toThrow();
    });
  }

  it("restores a count the adapter was configured with, however large", () => {
    const adapter = new Box2dAdapter();
    adapter.initialize({ dimension: "2d", solverIterations: 2000 });
    expect(() =>
      adapter.restoreSnapshot(adapter.createSnapshot()),
    ).not.toThrow();
  });
});
