import { expect, it } from "vitest";
import {
  BufferGeometry,
  boxGeometry,
  cylinderGeometry,
  coneGeometry,
  extrudeGeometry,
} from "../src/index.js";
it("copies independent material intervals through clone and indexed expansion", () => {
  const g = new BufferGeometry({
    positions: new Float32Array(9),
    indices: Uint16Array.of(0, 1, 2),
  });
  expect(g.groups).toEqual([]);
  expect(g.drawRange).toEqual({ start: 0, count: Infinity });
  g.addGroup(0, 3);
  g.addGroup(1, 2, 3);
  g.setDrawRange(1, Infinity);
  for (const c of [g.clone(), g.toNonIndexed()]) {
    expect(c.groups).toEqual(g.groups);
    expect(c.drawRange).toEqual(g.drawRange);
    c.groups[0].start = 2;
    c.setDrawRange(0, 1);
    c.clearGroups();
    expect(g.groups[0].start).toBe(0);
    expect(g.drawRange.start).toBe(1);
    c.dispose();
  }
  g.dispose();
});

it("assigns r187 face material slots without reordering native vertex buffers", () => {
  const box = boxGeometry();
  expect(box.groups.map((g) => box.indices![g.start] / 4)).toEqual([
    2, 3, 4, 5, 0, 1,
  ]);
  expect(box.groups.map((g) => g.materialIndex)).toEqual([0, 1, 2, 3, 4, 5]);
  for (const [mesh, slots] of [
    [cylinderGeometry({ radialSegments: 4 }), [0, 1, 2]],
    [coneGeometry({ radialSegments: 4 }), [0, 2]],
    [coneGeometry({ capped: false }), [0]],
    [
      extrudeGeometry({
        shape: [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 0, y: 1 },
        ],
      }),
      [0, 1],
    ],
  ] as const) {
    expect(mesh.groups.map((g) => g.materialIndex)).toEqual(slots);
    expect(mesh.groups.reduce((sum, g) => sum + g.count, 0)).toBe(
      mesh.drawCount,
    );
    mesh.dispose();
  }
  box.dispose();
});
