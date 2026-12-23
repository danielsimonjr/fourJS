import { expect, it } from "vitest";
import { Matrix4 } from "@fourjs/math";
import { carGeometry, carInstances } from "../src/city-car.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("matches each r187 car shell, material zones and ordered per-body paint and transforms", () => {
  const r187 = recording.inOrder("car meshes");
  const colors = [
    0xf5c518, 0xff00ff, 0x808080, 0xff0000, 0x002211, 0x132437, 0x456789,
    0xf5c518,
  ];
  const cars = colors.map((color, i) => ({
      matrix: new Matrix4().makeTranslation(i, 0, -i),
      color,
    })),
    groups = carInstances(cars);
  expect(groups.size).toBe(3);
  for (const [kind, bucket] of groups) {
    const g = carGeometry(kind),
      r = r187("car");
    try {
      expect(
        Float32Array.from(
          bucket.matrices.flatMap((m) => Array.from(m.elements)),
        ),
      ).toEqual(r.matrices);
      expect(Float32Array.from(bucket.colors)).toEqual(r.colors);
      expect(g.vertexCount).toBe(r.position.length / 3);
      const ids = g.getAttribute("partId")!.array;
      const key = (x: number, y: number, z: number, id: number) =>
        [
          Math.round(x * 10000),
          Math.round(y * 10000),
          Math.round(z * 10000),
          id,
        ].join(",");
      const vertices = new Map<string, number[]>();
      for (let j = 0; j < g.vertexCount; j++) {
        const p = r.position;
        const k = key(p[j * 3], p[j * 3 + 1], p[j * 3 + 2], r.partId[j]);
        const values = vertices.get(k) ?? [];
        values.push(j);
        vertices.set(k, values);
      }
      for (let j = 0; j < g.vertexCount; j++) {
        const p = g.positions,
          k = key(p[j * 3], p[j * 3 + 1], p[j * 3 + 2], ids[j]);
        const matches = vertices.get(k) ?? [];
        if (
          !matches.some(
            (q) =>
              [0, 1].every(
                (a) => Math.abs(g.uvs![j * 2 + a] - r.uv[q * 2 + a]) < 0.00001,
              ) &&
              [0, 1, 2].every(
                (a) =>
                  Math.abs(g.normals![j * 3 + a] - r.normal[q * 3 + a]) <
                  0.00002,
              ),
          )
        )
          throw new Error(
            "unmatched " +
              kind +
              " vertex " +
              String(j) +
              " part " +
              String(ids[j]),
          );
      }
    } finally {
      g.dispose();
    }
  }
});
it("rejects unknown body types", () => {
  expect(() => carGeometry("other" as "sedan")).toThrow();
});
