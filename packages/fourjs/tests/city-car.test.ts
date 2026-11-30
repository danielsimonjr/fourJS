import { expect, it } from "vitest";
import { Matrix4 as TM, InstancedMesh } from "three";
import { Matrix4 } from "@fourjs/math";
import { CarGenerator } from "three/addons/generators/city/CarGenerator.js";
import { carGeometry, carInstances } from "../src/city-car.js";
it("matches each r187 car shell, material zones and ordered per-body paint and transforms", () => {
  const colors = [
    0xf5c518, 0xff00ff, 0x808080, 0xff0000, 0x002211, 0x132437, 0x456789,
    0xf5c518,
  ];
  const cars = colors.map((color, i) => ({
      matrix: new Matrix4().makeTranslation(i, 0, -i),
      color,
    })),
    groups = carInstances(cars);
  const ref = new CarGenerator(),
    scene = ref.build(
      cars.map((c) => ({
        matrix: new TM().fromArray(c.matrix.elements),
        color: c.color,
      })),
    );
  expect(groups.size).toBe(3);
  try {
    for (const [i, [kind, bucket]] of [...groups].entries()) {
      const g = carGeometry(kind),
        mesh = scene.children[i] as InstancedMesh,
        r = mesh.geometry;
      try {
        expect(mesh.instanceMatrix.array.slice(0, mesh.count * 16)).toEqual(
          Float32Array.from(
            bucket.matrices.flatMap((m) => Array.from(m.elements)),
          ),
        );
        expect(
          mesh.geometry.attributes.paintColor.array.slice(0, mesh.count * 3),
        ).toEqual(Float32Array.from(bucket.colors));
        expect(g.vertexCount).toBe(r.attributes.position.count);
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
          const p = r.attributes.position.array;
          const k = key(
            p[j * 3],
            p[j * 3 + 1],
            p[j * 3 + 2],
            r.attributes.partId.array[j],
          );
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
                  (a) =>
                    Math.abs(
                      g.uvs![j * 2 + a] - r.attributes.uv.array[q * 2 + a],
                    ) < 0.00001,
                ) &&
                [0, 1, 2].every(
                  (a) =>
                    Math.abs(
                      g.normals![j * 3 + a] -
                        r.attributes.normal.array[q * 3 + a],
                    ) < 0.00002,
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
  } finally {
    ref.dispose();
  }
});
it("rejects unknown body types", () => {
  expect(() => carGeometry("other" as "sedan")).toThrow();
});
