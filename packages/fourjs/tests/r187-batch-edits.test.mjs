import * as T from "three";
import { it, expect } from "vitest";
import { Matrix4, Box3, Sphere, Vector3 } from "@fourjs/math";
import { OrthographicCamera } from "@fourjs/scene";
import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { BatchedMesh } from "@fourjs/render";
import {
  parseThreeObject,
  writeThreeObject,
  cloneSceneNode,
  SceneRaycaster,
} from "../src/index.js";
import { threeBatchExport } from "../src/three-batch.js";

function shape(size = 1) {
  // The fourth vertex is deliberately unreferenced.
  const positions = Float32Array.of(
    0,
    0,
    0,
    size,
    0,
    0,
    0,
    size,
    0,
    80,
    90,
    100,
  );
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.BufferAttribute(positions, 3));
  geometry.setIndex([0, 1, 2]);
  return [
    new BufferGeometry({ positions, indices: Uint16Array.of(0, 1, 2) }),
    geometry,
  ];
}
function box(actual, expected) {
  expect(actual.min.toArray()).toEqual(expected.min.toArray());
  expect(actual.max.toArray()).toEqual(expected.max.toArray());
}
function sphere(actual, expected) {
  expect(actual.radius).toBeCloseTo(expected.radius, 6);
  actual.center
    .toArray()
    .forEach((v, i) => expect(v).toBeCloseTo(expected.center.toArray()[i], 6));
}
it("changes a shared batch shape atomically and bounds active instances even when hidden", () => {
  const source = new T.BatchedMesh(5, 20, 15, new T.MeshBasicMaterial());
  const batch = new BatchedMesh(new UnlitMaterial());
  const shapes = [shape(), shape(2), shape(3)];
  for (const [n, r] of shapes)
    expect(batch.addGeometry(n)).toBe(source.addGeometry(r));
  for (const index of [0, 2, 0])
    expect(batch.addInstance(index)).toBe(source.addInstance(index));
  const ref = new T.BatchedMesh(5, 20, 15, new T.MeshBasicMaterial());
  ref.copy(source);
  const native = cloneSceneNode(batch);
  try {
    ref.deleteInstance(1);
    native.deleteInstance(1);
    ref.deleteGeometry(1);
    native.deleteGeometry(1);
    expect(() => ref.validateInstanceId(1)).toThrow();
    expect(() => native.getGeometryIdAt(1)).toThrow();
    expect(() => ref.validateGeometryId(1)).toThrow();
    expect(() => native.addInstance(1)).toThrow();
    const [replacement, original] = shape(4);
    const before = native.getGeometryAt(0);
    expect(native.setGeometryAt(0, replacement)).toBe(
      ref.setGeometryAt(0, original),
    );
    expect(before.disposed).toBe(true);
    expect(batch.getGeometryAt(0).disposed).toBe(false);
    expect(native.getGeometryAt(0).positions[3]).toBe(
      original.attributes.position.getX(1),
    );
    const mismatched = new BufferGeometry({
      positions: Float32Array.of(0, 0, 0, 1, 0, 0),
      mode: "lines",
    });
    expect(() => native.setGeometryAt(0, mismatched)).toThrow();
    expect(native.getGeometryAt(0).positions[3]).toBe(4);
    mismatched.dispose();
    replacement.dispose();
    original.dispose();
    ref.setGeometryIdAt(2, 2);
    native.setGeometryIdAt(2, 2);
    ref.setMatrixAt(2, new T.Matrix4().makeTranslation(2, 0, -3));
    native.setMatrixAt(2, new Matrix4().makeTranslation(2, 0, -3));
    ref.setColorAt(2, new T.Vector4(0.25, 0.5, 0.75, 1));
    native.setColorAt(2, [0.25, 0.5, 0.75, 1]);
    ref.setVisibleAt(2, false);
    native.setVisibleAt(2, false);
    expect(native.getGeometryIdAt(2)).toBe(ref.getGeometryIdAt(2));
    const matrix = new T.Matrix4();
    ref.getMatrixAt(2, matrix);
    expect(Array.from(native.getMatrixAt(2, new Matrix4()).elements)).toEqual(
      matrix.elements,
    );
    expect(native.getColorAt(2)).toEqual(
      ref.getColorAt(2, new T.Vector4()).toArray(),
    );
    expect(native.getVisibleAt(2)).toBe(ref.getVisibleAt(2));
    for (const id of [0, 2]) {
      box(
        native.getBoundingBoxAt(id, new Box3()),
        ref.getBoundingBoxAt(id, new T.Box3()),
      );
      sphere(
        native.getBoundingSphereAt(id, new Sphere()),
        ref.getBoundingSphereAt(id, new T.Sphere()),
      );
    }
    ref.computeBoundingBox();
    ref.computeBoundingSphere();
    box(native.computeBoundingBox(), ref.boundingBox);
    sphere(native.computeBoundingSphere(), ref.boundingSphere);
    const prev = ref.getGeometryRangeAt(2);
    ref.optimize();
    const doc = threeBatchExport(native);
    try {
      const after = ref.getGeometryRangeAt(2);
      expect(after.vertexStart).toBeLessThan(prev.vertexStart);
      expect(doc.fields.geometryInfo[2]).toMatchObject(after);
    } finally {
      doc.geometry.dispose();
    }
    const hits = [];
    ref.raycast(
      new T.Raycaster(new T.Vector3(0.9, 0.8, 2), new T.Vector3(0, 0, -1)),
      hits,
    );
    const nHits = new SceneRaycaster()
      .set(new Vector3(0.9, 0.8, 2), new Vector3(0, 0, -1))
      .intersectObject(native);
    expect(nHits).toHaveLength(1);
    expect(nHits[0].batchId).toBe(hits[0].batchId);
    expect(nHits[0].distance).toBeCloseTo(hits[0].distance, 6);
  } finally {
    for (const pair of shapes) for (const g of pair) g.dispose();
    native.dispose();
    batch.dispose();
    batch.material.dispose();
    source.dispose();
    ref.dispose();
  }
});

it("keeps capacities and live data when importing a resized batch for editing", () => {
  const ref = new T.BatchedMesh(3, 12, 18, new T.MeshBasicMaterial());
  const g = new T.PlaneGeometry(1, 1);
  ref.addInstance(ref.addGeometry(g));
  ref.setInstanceCount(7);
  ref.setGeometrySize(28, 42);
  const id = ref.addInstance(ref.addGeometry(g));
  ref.setMatrixAt(id, new T.Matrix4().makeTranslation(1, 2, 3));
  const input = ref.toJSON();
  const asset = parseThreeObject(input);
  try {
    const output = writeThreeObject(asset.root);
    expect(output.object.maxInstanceCount).toBe(7);
    expect(output.object.maxVertexCount).toBe(28);
    expect(output.object.maxIndexCount).toBe(42);
    const matrix = new T.Matrix4();
    ref.getMatrixAt(id, matrix);
    expect(
      Array.from(asset.root.getMatrixAt(id, new Matrix4()).elements),
    ).toEqual(matrix.elements);
  } finally {
    asset.dispose();
    ref.dispose();
    g.dispose();
  }
});

it("runs custom sorting for camera and shadow draws, including a changed callback on a cached view", () => {
  const ref = new T.BatchedMesh(4, 16, 24, new T.MeshBasicMaterial());
  ref.perObjectFrustumCulled = false;
  ref.addGeometry(new T.PlaneGeometry(1, 1));
  for (const depth of [-3, -1, -2]) {
    const id = ref.addInstance(0);
    ref.setMatrixAt(id, new T.Matrix4().makeTranslation(0, 0, depth));
  }
  const asset = parseThreeObject(ref.toJSON()),
    native = asset.root;
  const camera = new T.OrthographicCamera(),
    shadow = new T.OrthographicCamera();
  const ncam = new OrthographicCamera(),
    nshadow = new OrthographicCamera();
  camera.position.z = 4;
  camera.updateMatrixWorld(true);
  ncam.position.set(0, 0, 4);
  shadow.position.z = 5;
  shadow.updateMatrixWorld(true);
  nshadow.position.set(0, 0, 5);
  try {
    let sign = -1;
    const rDepth = [],
      nDepth = [];
    function order(items, eye, trace) {
      trace.push(items.map((i) => i.z));
      items.sort(
        (a, b) => sign * (a.z - b.z) * (eye.position.z === 5 ? -1 : 1),
      );
    }
    ref.setCustomSort((list, eye) => order(list, eye, rDepth));
    native.setCustomSort((list, eye) => order(list, eye, nDepth));
    function assertOrder(eye) {
      const view = native.visitCameraGeometry(eye, () => {});
      const ids = Array.from({ length: 3 }, (_, i) =>
        Math.floor(view.indices[i * 6] / 4),
      );
      expect(ids).toEqual(
        Array.from(ref._indirectTexture.image.data.slice(0, 3)),
      );
      expect(nDepth).toEqual(rDepth);
    }
    ref.onBeforeRender({}, null, camera, ref.geometry, ref.material);
    assertOrder(ncam);
    ref.onBeforeShadow({}, null, camera, shadow, ref.geometry, ref.material);
    assertOrder(nshadow);
    sign = 1;
    ref.onBeforeRender({}, null, camera, ref.geometry, ref.material);
    assertOrder(ncam);
    native.setCustomSort((list) => list.pop());
    expect(() => native.visitCameraGeometry(ncam, () => {})).toThrow();
    native.setCustomSort(null);
    expect(native.visitCameraGeometry(ncam, () => {}).indices.length).toBe(18);
  } finally {
    asset.dispose();
    ref.dispose();
  }
});
