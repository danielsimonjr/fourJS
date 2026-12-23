import { expect, it } from "vitest";
import { BufferGeometry } from "@fourjs/geometry";
import { Mesh } from "@fourjs/render";
import { UnlitMaterial } from "@fourjs/materials";
import { Group } from "@fourjs/scene";
import { createVertexDirectionGuide } from "../src/vertex-direction-guide.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it.each([["normal"], ["tangent"]])(
  "matches all r187 %s endpoints under reflected, nonuniform parent transforms",
  (kind) => {
    const r187 = recording.inOrder(`all endpoints of the ${kind} helper`);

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
    const guide = createVertexDirectionGuide(target, kind);
    for (const length of [1, 2.5]) {
      parent.scale.set(-2, 3, 1);
      target.position.set(1, length, -1);
      guide.update(length);
      const expected = r187("endpoints");
      expect(guide.mesh.geometry.positions.length).toBe(expected.length);
      for (const [i, v] of expected.entries())
        expect(guide.mesh.geometry.positions[i]).toBeCloseTo(v, 5);
    }
    guide.dispose();
    expect(geometry.disposed).toBe(false);
  },
);
