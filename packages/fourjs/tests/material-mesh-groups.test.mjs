import { expect, it } from "vitest";
import { BufferGeometry, BufferAttribute } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import {
  createMeshesFromMaterialGroups,
  createMultiMaterialObject,
} from "../src/material-mesh-groups.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it.each([true, false])(
  "matches r187 per-material meshes for indexed=%s source geometry",
  (indexed) => {
    const positions = Float32Array.from({ length: 27 }, (_, i) => i / 7),
      uvs = Float32Array.from({ length: 18 }, (_, i) => i / 5),
      indices = indexed
        ? new Uint16Array([3, 2, 1, 2, 4, 6, 7, 8, 2])
        : undefined;
    const src = new BufferGeometry({ positions, uvs, indices });
    const weights = Uint8Array.from({ length: 9 }, (_, i) => i * 13);
    src.setAttribute("heat", new BufferAttribute(weights, 1, true));
    for (const [start, slot] of [
      [0, 1],
      [3, 0],
      [6, 1],
    ]) {
      src.addGroup(start, 3, slot);
    }
    const materials = [new UnlitMaterial(), new UnlitMaterial()];
    const { meshes, layers } = reference(`indexed=${indexed}`);
    const result = createMeshesFromMaterialGroups(src, materials);
    expect(result.children).toHaveLength(meshes.length);
    result.children.forEach((mesh, i) => {
      const r = meshes[i];
      expect(mesh.material).toBe(materials[r.material]);
      expect(mesh.geometry.positions).toEqual(r.position);
      expect(mesh.geometry.uvs).toEqual(r.uv);
      expect(mesh.geometry.getAttribute("heat").array).toEqual(r.heat);
      expect(mesh.geometry.indices).toBeUndefined();
    });
    const shadow = result.children[0].geometry.positions.slice();
    src.positions.fill(42);
    expect(result.children[0].geometry.positions).toEqual(shadow);
    expect(src.groups.map((g) => g.materialIndex)).toEqual([1, 0, 1]);
    const layered = createMultiMaterialObject(src, materials);
    expect(layered.children).toHaveLength(layers);
    layered.children.forEach((mesh, i) => {
      expect(mesh.geometry).toBe(src);
      expect(mesh.material).toBe(materials[i]);
    });
  },
);

it("restricts extraction to drawn complete primitives and preserves instance settings and morph streams", () => {
  const p = new Float32Array(18),
    m = p.map((_, i) => i),
    src = new BufferGeometry({ positions: p, positions1: m });
  src.addGroup(0, 3, 1);
  src.addGroup(3, 3, 0);
  src.setDrawRange(3, 3);
  src.drawRange.instanceCount = 2;
  src.instanceTinted = true;
  const materials = [new UnlitMaterial(), new UnlitMaterial()];
  const group = createMeshesFromMaterialGroups(src, materials);
  expect(group.children).toHaveLength(1);
  expect(group.children[0].geometry.positions1).toEqual(m.slice(9));
  expect(group.children[0].geometry.drawRange.instanceCount).toBe(2);
  expect(group.children[0].geometry.instanceTinted).toBe(true);
  expect(() => createMeshesFromMaterialGroups(src, [])).toThrow(/slot/);
  src.dispose();
  expect(() => createMeshesFromMaterialGroups(src, materials)).toThrow(
    /disposed/,
  );
});
