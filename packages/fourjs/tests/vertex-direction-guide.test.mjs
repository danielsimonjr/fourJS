import { expect, it } from "vitest";
import * as T from "three";
import { VertexNormalsHelper } from "three/addons/helpers/VertexNormalsHelper.js";
import { VertexTangentsHelper } from "three/addons/helpers/VertexTangentsHelper.js";
import { BufferGeometry } from "@fourjs/geometry";
import { Mesh } from "@fourjs/render";
import { UnlitMaterial } from "@fourjs/materials";
import { Group } from "@fourjs/scene";
import { createVertexDirectionGuide } from "../src/vertex-direction-guide.js";

it.each([
  ["normal", VertexNormalsHelper],
  ["tangent", VertexTangentsHelper],
])(
  "matches all r187 %s endpoints under reflected, nonuniform parent transforms",
  (kind, Helper) => {
    const positions = new Float32Array([1, 2, 3, 2, 1, 0, -1, 0, 1]),
      normals = new Float32Array([1, 2, 0, -1, 2, 1, 0, 0, 1]),
      tangents = new Float32Array([2, -1, 0, 1, 2, 1, 0, -1, 1, 0, 0, 1]);
    const geometry = new BufferGeometry({
      positions,
      normals,
      tangents,
      indices: new Uint16Array([0, 1, 2]),
    });
    const target = new Mesh(geometry, new UnlitMaterial()),
      parent = new Group();
    parent.add(target);
    const reference = new T.BufferGeometry();
    for (const [key, array, width] of [
      ["position", positions, 3],
      ["normal", normals, 3],
      ["tangent", tangents, 4],
    ])
      reference.setAttribute(key, new T.BufferAttribute(array, width));
    const obj = new T.Mesh(reference),
      rig = new T.Group();
    rig.add(obj);
    const guide = createVertexDirectionGuide(target, kind),
      upstream = new Helper(obj);
    for (const length of [1, 2.5]) {
      parent.scale.set(-2, 3, 1);
      rig.scale.set(-2, 3, 1);
      target.position.set(1, length, -1);
      obj.position.set(1, length, -1);
      rig.updateMatrixWorld(true);
      guide.update(length);
      upstream.size = length;
      upstream.update();
      const expected = upstream.geometry.attributes.position.array;
      expect(guide.mesh.geometry.positions.length).toBe(expected.length);
      for (const [i, v] of expected.entries())
        expect(guide.mesh.geometry.positions[i]).toBeCloseTo(v, 5);
    }
    guide.dispose();
    expect(geometry.disposed).toBe(false);
    upstream.dispose();
  },
);
