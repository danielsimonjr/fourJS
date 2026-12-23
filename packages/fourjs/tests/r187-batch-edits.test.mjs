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
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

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
  return new BufferGeometry({ positions, indices: Uint16Array.of(0, 1, 2) });
}
function box(actual, expected) {
  expect(actual.min.toArray()).toEqual(expected.min);
  expect(actual.max.toArray()).toEqual(expected.max);
}
function sphere(actual, expected) {
  expect(actual.radius).toBeCloseTo(expected.radius, 6);
  actual.center
    .toArray()
    .forEach((v, i) => expect(v).toBeCloseTo(expected.center[i], 6));
}
it("changes a shared batch shape atomically and bounds active instances even when hidden", () => {
  // An r187 BatchedMesh copy taken through the same edits.
  const ref = reference("shared shape edits");
  const batch = new BatchedMesh(new UnlitMaterial());
  const shapes = [shape(), shape(2), shape(3)];
  expect(shapes.map((geometry) => batch.addGeometry(geometry))).toEqual(
    ref.geometries,
  );
  expect([0, 2, 0].map((index) => batch.addInstance(index))).toEqual(
    ref.instances,
  );
  const native = cloneSceneNode(batch);
  try {
    native.deleteInstance(1);
    native.deleteGeometry(1);
    expect(() => native.getGeometryIdAt(1)).toThrow();
    expect(() => native.addInstance(1)).toThrow();
    const replacement = shape(4);
    const before = native.getGeometryAt(0);
    expect(native.setGeometryAt(0, replacement)).toBe(ref.replaced);
    expect(before.disposed).toBe(true);
    expect(batch.getGeometryAt(0).disposed).toBe(false);
    expect(native.getGeometryAt(0).positions[3]).toBe(4);
    const mismatched = new BufferGeometry({
      positions: Float32Array.of(0, 0, 0, 1, 0, 0),
      mode: "lines",
    });
    expect(() => native.setGeometryAt(0, mismatched)).toThrow();
    expect(native.getGeometryAt(0).positions[3]).toBe(4);
    mismatched.dispose();
    replacement.dispose();
    native.setGeometryIdAt(2, 2);
    native.setMatrixAt(2, new Matrix4().makeTranslation(2, 0, -3));
    native.setColorAt(2, [0.25, 0.5, 0.75, 1]);
    native.setVisibleAt(2, false);
    expect(native.getGeometryIdAt(2)).toBe(ref.geometryId);
    expect(Array.from(native.getMatrixAt(2, new Matrix4()).elements)).toEqual(
      ref.matrix,
    );
    expect(native.getColorAt(2)).toEqual(ref.color);
    expect(native.getVisibleAt(2)).toBe(ref.visible);
    for (const id of [0, 2]) {
      box(native.getBoundingBoxAt(id, new Box3()), ref.shapes[id].box);
      sphere(
        native.getBoundingSphereAt(id, new Sphere()),
        ref.shapes[id].sphere,
      );
    }
    box(native.computeBoundingBox(), ref.box);
    sphere(native.computeBoundingSphere(), ref.sphere);
    const doc = threeBatchExport(native);
    try {
      // The range r187 reports after BatchedMesh.optimize.
      expect(doc.fields.geometryInfo[2]).toMatchObject(ref.range);
    } finally {
      doc.geometry.dispose();
    }
    const hits = new SceneRaycaster()
      .set(new Vector3(0.9, 0.8, 2), new Vector3(0, 0, -1))
      .intersectObject(native);
    expect(hits).toHaveLength(1);
    expect(hits[0].batchId).toBe(ref.hit.batchId);
    expect(hits[0].distance).toBeCloseTo(ref.hit.distance, 6);
  } finally {
    for (const g of shapes) g.dispose();
    native.dispose();
    batch.dispose();
    batch.material.dispose();
  }
});

it("keeps capacities and live data when importing a resized batch for editing", () => {
  const { input, id, matrix } = reference("resized batch");
  const asset = parseThreeObject(input);
  try {
    const output = writeThreeObject(asset.root);
    expect(output.object.maxInstanceCount).toBe(7);
    expect(output.object.maxVertexCount).toBe(28);
    expect(output.object.maxIndexCount).toBe(42);
    expect(
      Array.from(asset.root.getMatrixAt(id, new Matrix4()).elements),
    ).toEqual(matrix);
  } finally {
    asset.dispose();
  }
});

it("runs custom sorting for camera and shadow draws, including a changed callback on a cached view", () => {
  // r187 draws: a camera view, a shadow view, then the camera with the order
  // reversed. `ids` are the submitted instances and `depths` the callback input.
  const { input, draws } = reference("custom sort");
  const asset = parseThreeObject(input),
    native = asset.root;
  const ncam = new OrthographicCamera(),
    nshadow = new OrthographicCamera();
  ncam.position.set(0, 0, 4);
  nshadow.position.set(0, 0, 5);
  try {
    let sign = -1;
    const depths = [];
    native.setCustomSort((items, eye) => {
      depths.push(items.map((i) => i.z));
      items.sort(
        (a, b) => sign * (a.z - b.z) * (eye.position.z === 5 ? -1 : 1),
      );
    });
    function assertOrder(eye, expected) {
      const view = native.visitCameraGeometry(eye, () => {});
      const ids = Array.from({ length: 3 }, (_, i) =>
        Math.floor(view.indices[i * 6] / 4),
      );
      expect(ids).toEqual(expected.ids);
      expect(depths).toEqual(expected.depths);
    }
    assertOrder(ncam, draws[0]);
    assertOrder(nshadow, draws[1]);
    sign = 1;
    assertOrder(ncam, draws[2]);
    native.setCustomSort((list) => list.pop());
    expect(() => native.visitCameraGeometry(ncam, () => {})).toThrow();
    native.setCustomSort(null);
    expect(native.visitCameraGeometry(ncam, () => {}).indices.length).toBe(18);
  } finally {
    asset.dispose();
  }
});
