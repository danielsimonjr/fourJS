import { expect, it } from "vitest";
import { BufferGeometry, mergeGeometries } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it.each([true, false])(
  "matches r187 per-source material groups, indexed=%s",
  (indexed) => {
    const meshes = [];
    for (const count of [3, 6, 0, 9]) {
      const positions = Float32Array.from({ length: 3 * count }, (_, i) => i);
      const indices = indexed
        ? Uint16Array.from({ length: 2 * count }, (_, i) => i % count)
        : undefined;
      const mesh = new BufferGeometry({ positions, indices });
      mesh.addGroup(0, count, 5);
      meshes.push(mesh);
    }
    for (const grouped of [true, false]) {
      const geometry = mergeGeometries(meshes, grouped),
        oracle = reference(`indexed=${indexed} grouped=${grouped}`);
      expect(geometry.groups).toEqual(oracle.groups);
      expect(geometry.positions).toEqual(oracle.positions);
      if (indexed) expect([...geometry.indices]).toEqual(oracle.indices);
    }
  },
);
