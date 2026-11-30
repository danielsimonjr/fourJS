import { expect, it } from "vitest";
import * as T from "three";
import { mergeGeometries as reference } from "three/addons/utils/BufferGeometryUtils.js";
import { BufferGeometry, mergeGeometries } from "../src/index.js";

it.each([true, false])(
  "matches r187 per-source material groups, indexed=%s",
  (indexed) => {
    const meshes = [],
      oracles = [];
    for (const count of [3, 6, 0, 9]) {
      const positions = Float32Array.from({ length: 3 * count }, (_, i) => i);
      const indices = indexed
        ? Uint16Array.from({ length: 2 * count }, (_, i) => i % count)
        : undefined;
      const mesh = new BufferGeometry({ positions, indices });
      const ref = new T.BufferGeometry().setAttribute(
        "position",
        new T.BufferAttribute(positions, 3),
      );
      if (indices) ref.setIndex(new T.BufferAttribute(indices, 1));
      mesh.addGroup(0, count, 5);
      ref.addGroup(0, count, 5);
      meshes.push(mesh);
      oracles.push(ref);
    }
    for (const grouped of [true, false]) {
      const geometry = mergeGeometries(meshes, grouped),
        oracle = reference(oracles, grouped);
      expect(geometry.groups).toEqual(oracle.groups);
      expect(geometry.positions).toEqual(oracle.attributes.position.array);
      if (indexed)
        expect([...geometry.indices]).toEqual([...oracle.index.array]);
    }
  },
);
