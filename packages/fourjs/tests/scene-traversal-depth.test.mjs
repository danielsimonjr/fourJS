import { DebugDrawBuffer } from "@fourjs/diagnostics";
import { Collider, RigidBody } from "@fourjs/physics";
import { MAXIMUM_SCENE_DEPTH, PointLight } from "@fourjs/scene";
import { expect, it } from "vitest";
import { collectColliderShapes } from "../src/collider-debug.js";
import { PlaneGeometry } from "../src/compat/geometry.js";
import { Vector3 } from "../src/compat/math.js";
import { Mesh } from "../src/compat/mesh.js";
import { Group } from "../src/compat/object3d.js";
import { Raycaster } from "../src/compat/raycaster.js";
import { reduceSceneVertices } from "../src/reduce-scene-vertices.js";
import { cloneSceneNode, copySceneNode } from "../src/scene-node-copy.js";
import { SceneRaycaster } from "../src/scene-raycaster.js";
import { writeThreeObject } from "../src/three-scene-writer.js";
import { exportMeshSceneUsdz } from "../src/usdz.js";
import { voxelEmitters } from "../src/voxel-direct-light.js";
import { collectVoxelSceneTriangles } from "../src/voxel-scene.js";

function hierarchy() {
  const root = new Group();
  let parent = root;
  for (let level = 2; level < MAXIMUM_SCENE_DEPTH; level++) {
    const child = new Group();
    child.position.x = 1;
    parent.add(child);
    parent = child;
  }
  const mesh = new Mesh(new PlaneGeometry(2, 2));
  mesh.name = "surface";
  parent.add(mesh);
  return { root, mesh };
}

function deepest(node) {
  let depth = 1;
  while (node.children?.length) {
    node = node.children[0];
    depth++;
  }
  expect(depth).toBe(MAXIMUM_SCENE_DEPTH);
  return node;
}

it("resolves ancestors, descendants and visibility at the supported scene depth", () => {
  const { root, mesh } = hierarchy();
  expect(root.getObjectByName("surface")).toBe(mesh);
  const names = [];
  root.traverseVisible((node) => names.push(node.name));
  expect(names).toHaveLength(MAXIMUM_SCENE_DEPTH);
  expect(names.at(-1)).toBe(mesh.name);
  root.updateMatrixWorld(true);
  expect(mesh.matrixWorld.elements[12]).toBe(MAXIMUM_SCENE_DEPTH - 2);
  root.position.x = 2;
  mesh.updateWorldMatrix(true, false);
  expect(mesh.matrixWorld.elements[12]).toBe(MAXIMUM_SCENE_DEPTH);
  mesh.parent.visible = false;
  const visible = [];
  root.traverseVisible((node) => visible.push(node.name));
  expect(visible).toHaveLength(MAXIMUM_SCENE_DEPTH - 2);
  expect(visible).not.toContain(mesh.name);
});

it("copies and serializes a full-depth tree through both scene APIs", () => {
  const { root, mesh } = hierarchy();
  for (const copy of [root.clone(), new Group().copy(root)]) {
    const leaf = deepest(copy);
    expect(leaf).not.toBe(mesh);
    expect(leaf.name).toBe(mesh.name);
    expect(leaf.geometry).toBe(mesh.geometry);
  }
  for (const copy of [
    cloneSceneNode(root.native),
    copySceneNode(new Group().native, root.native),
  ]) {
    const leaf = deepest(copy);
    expect(leaf).not.toBe(mesh.native);
    expect(leaf.name).toBe(mesh.name);
    expect(leaf.geometry).toBe(mesh.native.geometry);
  }
  for (const doc of [root.toJSON(), writeThreeObject(root.native)]) {
    const leaf = deepest(doc.object);
    expect(leaf.name).toBe(mesh.name);
    expect(leaf.geometry).toBe(doc.geometries[0].uuid);
  }
});

it("picks and collects the deepest geometry and lights in world space", () => {
  const { root, mesh } = hierarchy();
  root.updateMatrixWorld(true);
  const x = MAXIMUM_SCENE_DEPTH - 2;
  const origin = new Vector3(x + 0.25, 0, 3);
  const direction = new Vector3(0, 0, -1);
  const compat = new Raycaster(origin, direction).intersectObject(root);
  expect(compat[0].object).toBe(mesh);
  expect(compat[0].distance).toBe(3);
  const native = new SceneRaycaster()
    .set(origin, direction)
    .intersectObject(root.native);
  expect(native[0].object).toBe(mesh.native);
  expect(native[0].distance).toBe(3);
  const sumX = () =>
    reduceSceneVertices(root.native, (sum, point) => sum + point.x, 0);
  expect(sumX()).toBe(4 * x);
  expect(collectVoxelSceneTriangles(root.native)).toHaveLength(2);
  const light = new PointLight();
  mesh.native.parent.add(light);
  expect(voxelEmitters(root.native, 1)[0].position.x).toBe(x);
  mesh.parent.visible = false;
  expect(sumX()).toBe(0);
  expect(collectVoxelSceneTriangles(root.native)).toHaveLength(0);
  expect(voxelEmitters(root.native, 1)).toHaveLength(0);
});

it("includes the deepest mesh in USDZ and collider overlays", () => {
  const { root, mesh } = hierarchy();
  const archive = exportMeshSceneUsdz(root.native);
  expect(new TextDecoder().decode(archive)).toContain(
    `def Xform "N${MAXIMUM_SCENE_DEPTH - 1}_surface"`,
  );
  mesh.native.addComponent(new RigidBody({ type: "static" }));
  mesh.native.addComponent(
    new Collider({ shape: { type: "sphere", radius: 1 } }),
  );
  const count = () =>
    collectColliderShapes(root.native, new DebugDrawBuffer(), {
      dimension: "3d",
    });
  expect(count()).toBe(1);
  mesh.parent.visible = false;
  expect(count()).toBe(0);
});
