import { expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
import { TubeBrush } from "../src/index.js";
it("builds closed rounded strokes with outward winding and independent linear color samples", () => {
  const brush = new TubeBrush({ radialSegments: 8, capSegments: 2 });
  brush.radius = 1;
  brush.color = [1, 0, 0, 1];
  brush.moveTo({ x: 0, y: 0, z: 0 });
  brush.color = [0, 1, 0, 0.5];
  brush.lineTo({ x: 0, y: 0, z: 3 });
  const g = brush.buildGeometry();
  expect(g.vertexCount).toBe(34);
  expect(g.drawCount).toBe(192);
  expect(g.computeBounds().min.z).toBe(-1);
  expect(g.computeBounds().max.z).toBe(4);
  expect(Array.from(g.colors!.slice(0, 4))).toEqual([1, 0, 0, 1]);
  expect(Array.from(g.colors!.slice(-4))).toEqual([0, 1, 0, 0.5]);
  for (let i = 0; i < g.drawCount; i += 3) {
    const [a, b, c] = Array.from(g.indices!.slice(i, i + 3), (j) =>
      new Vector3().fromArray(g.positions, j * 3),
    );
    const normal = new Vector3().fromArray(g.normals!, g.indices![i] * 3);
    expect(b.sub(a).cross(c.sub(a)).dot(normal)).toBeGreaterThan(0);
  }
  brush.clear();
  expect(brush.buildGeometry().drawCount).toBe(0);
  expect(g.drawCount).toBe(192);
});
it("supports changing pressure, independent strokes, repeated samples and retracing", () => {
  const b = new TubeBrush({ radialSegments: 4, capSegments: 1 });
  b.lineTo({ x: 8, y: 1, z: 0 }).moveTo({ x: 0, y: 0, z: 0 });
  b.radius = 0.5;
  b.lineTo({ x: 0, y: 0, z: 0 });
  b.radius = 1;
  b.lineTo({ x: 0, y: 0, z: 2 }).lineTo({ x: 0, y: 0, z: 0 });
  const g = b.buildGeometry();
  expect(g.vertexCount).toBe(20);
  expect(g.computeBounds().max.x).toBe(1);
  expect(g.normals![5]).toBeLessThan(0);
});
it("rejects invalid settings and enforces a total snapshot budget", () => {
  expect(() => new TubeBrush({ maxVertices: 0 })).toThrow();
  const b = new TubeBrush({ maxVertices: 4 });
  b.lineTo({ x: 0, y: 0, z: 0 }).lineTo({ x: 1, y: 0, z: 0 });
  expect(() => b.buildGeometry()).toThrow(/budget/);
  b.radius = 0;
  expect(() => b.moveTo({ x: 0, y: 0, z: 0 })).toThrow();
});
