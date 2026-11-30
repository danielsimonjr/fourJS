import { planeGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { Group } from "@fourjs/scene";
import { expect, it } from "vitest";
import { exportMeshSceneGlb } from "../src/export-mesh-scene.js";

const extension = "EXT_mesh_gpu_instancing";
const source = new Mesh(planeGeometry(), new StandardMaterial());
const attributes = new Map<string, Float32Array | Uint32Array>([
  ["TRANSLATION", Float32Array.of(0, 1, 2, 3, 4, 5)],
  ["ROTATION", Float32Array.of(0, 0, 0, 1, 0, 1, 0, 0)],
  ["_ID", Uint32Array.of(0, 0xffffffff)],
]);
it("authors binary instance accessors alongside native mesh and child transforms", () => {
  const root = new Group();
  root.add(source);
  const bytes = exportMeshSceneGlb(root, {
    instances: new Map([[source, { count: 2, attributes }]]),
  });
  const view = new DataView(bytes),
    length = view.getUint32(12, true);
  const json = JSON.parse(
    new TextDecoder().decode(new Uint8Array(bytes, 20, length)),
  );
  expect(json.extensionsRequired).toEqual([extension]);
  expect(json.extensionsUsed).toContain(extension);
  const fields = json.nodes[1].extensions[extension].attributes;
  expect(json.accessors[fields.TRANSLATION]).toMatchObject({
    count: 2,
    componentType: 5126,
    type: "VEC3",
    min: [0, 1, 2],
    max: [3, 4, 5],
  });
  expect(json.accessors[fields.ROTATION].type).toBe("VEC4");
  const ids = json.accessors[fields._ID];
  expect(ids.componentType).toBe(5125);
  const bufferView = json.bufferViews[ids.bufferView];
  expect(bufferView.target).toBeUndefined();
  expect(view.getUint32(28 + length + bufferView.byteOffset + 4, true)).toBe(
    0xffffffff,
  );
});
it("rejects invalid instance counts, shapes, rotations and mesh references", () => {
  const run = (key: string, values: Float32Array, count = 1) =>
    exportMeshSceneGlb(source, {
      instances: new Map([
        [source, { count, attributes: new Map([[key, values]]) }],
      ]),
    });
  expect(() => run("SCALE", Float32Array.of(1), 0)).toThrow(/positive/);
  expect(() => run("_ID", new Float32Array(5))).toThrow(/width/);
  expect(() => run("ROTATION", new Float32Array(3))).toThrow(/transform/);
  expect(() => run("ROTATION", new Float32Array(4))).toThrow(/unit/);
  expect(() => run("COLOR", new Float32Array(4))).toThrow(/semantic/);
  expect(() => run("_COLOR_0", new Float32Array(1))).toThrow(/color/);
  expect(() => run("SCALE", Float32Array.of(Infinity, 0, 0))).toThrow(/finite/);
  expect(() =>
    exportMeshSceneGlb(new Group(), {
      instances: new Map([[source, { count: 2, attributes }]]),
    }),
  ).toThrow(/subtree/);
});
