import * as THREE from "three";
import { Matrix4 } from "@fourjs/math";
import { BatchedMesh } from "@fourjs/render";
import { UnlitMaterial } from "@fourjs/materials";
import { expect, it } from "vitest";
import { parseThreeObject } from "../src/three-object.js";

function fixture(indexed = true) {
  const source = new THREE.BatchedMesh(
      7,
      151,
      199,
      new THREE.MeshBasicMaterial(),
    ),
    shape = new THREE.BoxGeometry(),
    plane = new THREE.PlaneGeometry();
  const first = source.addGeometry(
      indexed ? shape : shape.toNonIndexed(),
      40,
      indexed ? 41 : undefined,
    ),
    dead = source.addGeometry(
      indexed ? plane : plane.toNonIndexed(),
      7,
      indexed ? 8 : undefined,
    ),
    last = source.addGeometry(indexed ? plane : plane.toNonIndexed());
  const a = source.addInstance(first),
    removed = source.addInstance(first),
    b = source.addInstance(last);
  source.deleteInstance(removed);
  source.deleteGeometry(dead);
  source.setMatrixAt(a, new THREE.Matrix4().makeTranslation(1.0002345, 2, -3));
  source.setMatrixAt(b, new THREE.Matrix4().makeScale(-2, 1, 3));
  source.setVisibleAt(b, false);
  source.setColorAt(a, new THREE.Vector4(0.2, 0.3, 0.4, 0.5));
  source.sortObjects = false;
  const json = JSON.parse(JSON.stringify(source.toJSON()));
  return { source, json, first, last, a, b, removed };
}
it.each([true, false])(
  "reconstructs sparse IDs, reserved geometry spans, RGBA and full float transforms (indexed=%s)",
  (indexed) => {
    const { json, first, last, a, b, removed } = fixture(indexed),
      ref = new THREE.ObjectLoader().parse(json) as THREE.BatchedMesh,
      asset = parseThreeObject(json),
      batch = asset.root as BatchedMesh<UnlitMaterial>;
    expect(batch).toBeInstanceOf(BatchedMesh);
    expect(batch.geometryCount).toBe(2);
    expect(batch.instanceCount).toBe(2);
    expect(batch.material).toBe(
      asset.materials.get(ref.material.uuid)?.material,
    );
    expect(batch.getGeometryIdAt(a)).toBe(first);
    expect(batch.getGeometryIdAt(b)).toBe(last);
    expect(() => batch.getMatrixAt(removed, new Matrix4())).toThrow();
    expect(batch.getVisibleAt(b)).toBe(ref.getVisibleAt(b));
    expect(batch.sortMode).toBe("none");
    expect(batch.perObjectFrustumCulled).toBe(true);
    expect(batch.getColorAt(a)).toEqual(
      ref.getColorAt(a, new THREE.Vector4()).toArray(),
    );
    const m = new THREE.Matrix4();
    ref.getMatrixAt(a, m);
    expect(Array.from(batch.getMatrixAt(a, new Matrix4()).elements)).toEqual(
      m.elements,
    );
    const packed = batch.geometry;
    expect(packed.drawCount).toBe(36);
    expect(packed.colors?.slice(0, 4)).toEqual(
      Float32Array.from(batch.getColorAt(a)),
    );
    const refAttr = ref.geometry.getAttribute("position");
    for (let k = 0; k < 36; k++) {
      const i = packed.indices![k],
        j = ref.geometry.index?.getX(k) ?? k;
      const v = new THREE.Vector3()
        .fromBufferAttribute(refAttr, j)
        .applyMatrix4(m);
      expect(Array.from(packed.positions.slice(i * 3, i * 3 + 3))).toEqual(
        Array.from(Float32Array.from(v.toArray())),
      );
    }
    batch.setVisibleAt(b, true);
    expect(batch.geometry.drawCount).toBe(42);
    asset.dispose();
    expect(packed.disposed).toBe(true);
  },
);
it("rejects malformed batch range and texture data", () => {
  for (const mutate of [
    (d: ReturnType<typeof fixture>["json"]) =>
      (d.object.geometryInfo[0].indexStart = 500),
    (d: ReturnType<typeof fixture>["json"]) =>
      (d.object.geometryInfo[0].vertexStart = 500),
    (d: ReturnType<typeof fixture>["json"]) =>
      (d.object.geometryInfo[0].vertexCount = 1),
    (d: ReturnType<typeof fixture>["json"]) =>
      (d.object.instanceInfo[0].geometryIndex = -1),
    (d: ReturnType<typeof fixture>["json"]) =>
      (d.object.instanceInfo[0] = null),
    (d: ReturnType<typeof fixture>["json"]) => (d.object.instanceInfo = null),
    (d: ReturnType<typeof fixture>["json"]) =>
      (d.images[0].url.data[0] = "bad"),
  ]) {
    const { json } = fixture();
    mutate(json);
    expect(() => parseThreeObject(json)).toThrow();
  }
});
it("loads an uninitialized batch, retaining empty geometry and default sorting", () => {
  const source = new THREE.BatchedMesh(
      3,
      15,
      31,
      new THREE.MeshBasicMaterial(),
    ),
    asset = parseThreeObject(JSON.parse(JSON.stringify(source.toJSON()))),
    batch = asset.root as BatchedMesh<UnlitMaterial>;
  expect(batch.geometry.drawCount).toBe(0);
  expect(batch.sortMode).toBe("automatic");
  expect(batch.instanceCount).toBe(0);
  asset.dispose();
});
