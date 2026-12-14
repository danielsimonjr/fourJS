import { expect, it } from "vitest";
import * as T from "three";
import { STLExporter } from "three/addons/exporters/STLExporter.js";
import { STLLoader } from "three/addons/loaders/STLLoader.js";
import { Matrix4 } from "@fourjs/math";
import { BufferGeometry, exportBinaryStl } from "../src/index.js";

it("writes the same indexed, transformed and degenerate facets as r187", () => {
  const positions = Float32Array.of(0, 0, 0, 2, 0, 0, 0, 1, 0, 0, 0, 3);
  const indices = Uint16Array.of(0, 1, 2, 1, 3, 2, 0, 0, 1);
  const geometry = new BufferGeometry({ positions, indices });
  const transform = new Matrix4();
  transform.elements[12] = 5;
  const obj = new T.Mesh(
    new T.BufferGeometry()
      .setAttribute("position", new T.BufferAttribute(positions, 3))
      .setIndex(new T.BufferAttribute(indices, 1)),
  );
  obj.position.x = 5;
  obj.updateMatrixWorld();
  const oracle = new STLExporter().parse(obj, { binary: true });
  const actual = exportBinaryStl([{ geometry, transform }]);
  const loader = new STLLoader();
  const native = loader.parse(actual);
  const ref = loader.parse(oracle.buffer);
  for (const key of ["position", "normal"]) {
    const expected = ref.attributes[key].array;
    const values = native.attributes[key].array;
    expect(values.length).toBe(27);
    expected.forEach((n, i) => expect(values[i]).toBeCloseTo(n, 6));
  }
});
