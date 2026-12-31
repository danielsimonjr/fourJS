import { it, expect } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";
import * as F from "../src/compat/three.js";
import { VertexNormalsHelper } from "../src/compat/addons/helpers/VertexNormalsHelper.js";
import { VertexTangentsHelper } from "../src/compat/addons/helpers/VertexTangentsHelper.js";
import { OctreeHelper } from "../src/compat/addons/helpers/OctreeHelper.js";
import { Octree } from "../src/compat/addons/math/Octree.js";

function target(count = 1) {
  const geometry = new F.BufferGeometry();
  for (const [name, row] of [
    ["position", [1, 0, 1]],
    ["normal", [1, 1, 0]],
    ["tangent", [1, -1, 0, -1]],
  ]) {
    geometry.setAttribute(
      name,
      new F.BufferAttribute(
        new Float32Array(Array(count).fill(row).flat()),
        row.length,
      ),
    );
  }
  return new F.Mesh(geometry.setIndex([0, 0, 0]));
}
const positions = (guide) =>
  Array.from(guide.geometry.getAttribute("position").array);
function expectLine(guide, expected) {
  expect(positions(guide)).toEqual(expected.map((x) => expect.closeTo(x, 5)));
  expect(guide.native.geometry.mode).toBe("lines");
}
it("keeps normals perpendicular to tangents under non-uniform scale and parent motion", () => {
  const group = new F.Group(),
    mesh = target();
  group.add(mesh);
  group.position.set(3, 4, 5);
  mesh.scale.set(2, 1, 1);
  const normals = new VertexNormalsHelper(mesh, Math.sqrt(5)),
    tangents = new VertexTangentsHelper(mesh, Math.sqrt(5));
  expect(normals.isVertexNormalsHelper).toBe(true);
  expect(tangents.isVertexTangentsHelper).toBe(true);
  expectLine(normals, [5, 4, 6, 6, 6, 6]);
  expectLine(tangents, [5, 4, 6, 7, 3, 6]);
  group.rotation.z = Math.PI / 2;
  normals.update();
  tangents.update();
  expectLine(normals, [3, 6, 6, 1, 7, 6]);
  expectLine(tangents, [3, 6, 6, 4, 8, 6]);
  expect(normals.material.color.getHex()).toBe(0xff0000);
  expect(tangents.material.color.getHex()).toBe(0x00ffff);
});
it("resizes after replacing the geometry and keeps copied helpers independent", () => {
  const mesh = target();
  const helper = new VertexNormalsHelper(mesh);
  const clone = helper.clone();
  expect(clone.object).toBe(mesh);
  expect(clone.material).not.toBe(helper.material);
  expect(clone.geometry).not.toBe(helper.geometry);
  helper.size = 0;
  mesh.geometry = target(2).geometry;
  helper.update();
  expectLine(helper, [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1]);
  expect(positions(clone)).toHaveLength(6);
  mesh.geometry.getAttribute("position").setXYZ(1, 8, 9, 10);
  helper.update();
  expectLine(helper, [1, 0, 1, 1, 0, 1, 8, 9, 10, 8, 9, 10]);
  helper.dispose();
  expect(mesh.geometry.native.disposed).toBe(false);
  clone.update();
  expect(positions(clone)).toHaveLength(12);
  clone.dispose();
});
it("rejects incomplete fields or invalid lengths before changing an existing drawing", () => {
  const mesh = target();
  const helper = new VertexTangentsHelper(mesh, 1, 0x0000ff);
  const previous = positions(helper);
  mesh.geometry = new F.BufferGeometry();
  expect(() => helper.update()).toThrow(/tangent/);
  expect(() => new VertexNormalsHelper(mesh)).toThrow(/normal/);
  mesh.geometry = target(2).geometry;
  helper.size = NaN;
  expect(() => helper.update()).toThrow(/finite/);
  expect(positions(helper)).toEqual(previous);
});
it("matches recorded r187 octree edges, redraws edits and releases only owned resources", () => {
  const reference = recorded(
    new URL("./static-triangle-index-helper.test.ts", import.meta.url),
  );
  const tree = (min, max) =>
    new Octree(new F.Box3(new F.Vector3(min, 0, -1), new F.Vector3(max, 1, 1)));
  const root = tree(0, 8.5);
  root.subTrees.push(tree(0, 3.5), tree(4, 8.5));
  const helper = new OctreeHelper(root);
  const points = positions(helper);
  expect(
    Array.from(helper.geometry.index.array).flatMap((i) =>
      points.slice(i * 3, i * 3 + 3),
    ),
  ).toEqual(reference("OctreeHelper edges"));
  expect(helper.material.color.getHex()).toBe(0xffff00);
  const clone = helper.clone();
  expect(clone.octree).toBe(root);
  const first = helper.geometry.native;
  root.subTrees.length = 1;
  helper.update();
  expect(first.disposed).toBe(true);
  expect(positions(helper)).toHaveLength(48);
  expect(positions(clone)).toHaveLength(72);
  root.subTrees.push(root);
  expect(() => helper.update()).toThrow(/only once/);
  expect(positions(helper)).toHaveLength(48);
  root.clear();
  helper.update();
  expect(positions(helper)).toEqual([]);
  helper.dispose();
  clone.dispose();
});
