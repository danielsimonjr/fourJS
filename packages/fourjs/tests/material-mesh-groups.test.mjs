import { expect, it } from "vitest";
import * as T from "three";
import {
  createMeshesFromMultiMaterialMesh as split,
  createMultiMaterialObject as layer,
} from "three/addons/utils/SceneUtils.js";
import { BufferGeometry, BufferAttribute } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import {
  createMeshesFromMaterialGroups,
  createMultiMaterialObject,
} from "../src/material-mesh-groups.js";

it.each([true, false])(
  "matches r187 per-material meshes for indexed=%s source geometry",
  (indexed) => {
    const positions = Float32Array.from({ length: 27 }, (_, i) => i / 7),
      uvs = Float32Array.from({ length: 18 }, (_, i) => i / 5),
      indices = indexed
        ? new Uint16Array([3, 2, 1, 2, 4, 6, 7, 8, 2])
        : undefined;
    const src = new BufferGeometry({ positions, uvs, indices }),
      geometry = new T.BufferGeometry()
        .setAttribute("position", new T.BufferAttribute(positions, 3))
        .setAttribute("uv", new T.BufferAttribute(uvs, 2));
    if (indices) geometry.setIndex(new T.BufferAttribute(indices, 1));
    const weights = Uint8Array.from({ length: 9 }, (_, i) => i * 13);
    src.setAttribute("heat", new BufferAttribute(weights, 1, true));
    geometry.setAttribute("heat", new T.BufferAttribute(weights, 1, true));
    for (const [start, slot] of [
      [0, 1],
      [3, 0],
      [6, 1],
    ]) {
      src.addGroup(start, 3, slot);
      geometry.addGroup(start, 3, slot);
    }
    const materials = [new UnlitMaterial(), new UnlitMaterial()],
      refs = [new T.MeshBasicMaterial(), new T.MeshBasicMaterial()];
    const reference = split(new T.Mesh(geometry, refs)),
      result = createMeshesFromMaterialGroups(src, materials);
    expect(result.children).toHaveLength(reference.children.length);
    result.children.forEach((mesh, i) => {
      const r = reference.children[i];
      expect(mesh.material).toBe(materials[refs.indexOf(r.material)]);
      expect(mesh.geometry.positions).toEqual(
        r.geometry.attributes.position.array,
      );
      expect(mesh.geometry.uvs).toEqual(r.geometry.attributes.uv.array);
      expect(mesh.geometry.getAttribute("heat").array).toEqual(
        r.geometry.attributes.heat.array,
      );
      expect(mesh.geometry.indices).toBeUndefined();
    });
    const shadow = result.children[0].geometry.positions.slice();
    src.positions.fill(42);
    expect(result.children[0].geometry.positions).toEqual(shadow);
    expect(src.groups.map((g) => g.materialIndex)).toEqual([1, 0, 1]);
    const layered = createMultiMaterialObject(src, materials),
      refLayer = layer(geometry, refs);
    expect(layered.children).toHaveLength(refLayer.children.length);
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
