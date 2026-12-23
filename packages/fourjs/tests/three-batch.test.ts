import { Matrix4 } from "@fourjs/math";
import { BatchedMesh } from "@fourjs/render";
import { UnlitMaterial } from "@fourjs/materials";
import { expect, it } from "vitest";
import { parseThreeObject } from "../src/three-object.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

/**
 * An r187 BatchedMesh document with one deleted instance and one deleted
 * geometry, and what its ObjectLoader reads back.
 */
function fixture(indexed: boolean) {
  return reference(`batch indexed ${indexed}`);
}
it.each([true, false])(
  "reconstructs sparse IDs, reserved geometry spans, RGBA and full float transforms (indexed=%s)",
  (indexed) => {
    const { json, ids, loaded } = fixture(indexed),
      { first, last, a, b, removed } = ids,
      asset = parseThreeObject(json),
      batch = asset.root as BatchedMesh<UnlitMaterial>;
    expect(batch).toBeInstanceOf(BatchedMesh);
    expect(batch.geometryCount).toBe(2);
    expect(batch.instanceCount).toBe(2);
    expect(batch.material).toBe(asset.materials.get(loaded.material)?.material);
    expect(batch.getGeometryIdAt(a)).toBe(first);
    expect(batch.getGeometryIdAt(b)).toBe(last);
    expect(() => batch.getMatrixAt(removed, new Matrix4())).toThrow();
    expect(batch.getVisibleAt(b)).toBe(loaded.visible);
    expect(batch.sortMode).toBe("none");
    expect(batch.perObjectFrustumCulled).toBe(true);
    expect(batch.getColorAt(a)).toEqual(loaded.color);
    expect(Array.from(batch.getMatrixAt(a, new Matrix4()).elements)).toEqual(
      loaded.matrix,
    );
    const packed = batch.geometry;
    expect(packed.drawCount).toBe(36);
    expect(packed.colors?.slice(0, 4)).toEqual(
      Float32Array.from(batch.getColorAt(a)),
    );
    for (let k = 0; k < 36; k++) {
      const i = packed.indices![k];
      expect(Array.from(packed.positions.slice(i * 3, i * 3 + 3))).toEqual(
        loaded.corners[k],
      );
    }
    batch.setVisibleAt(b, true);
    expect(batch.geometry.drawCount).toBe(42);
    asset.dispose();
    expect(packed.disposed).toBe(true);
  },
);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Document = any;
it("rejects malformed batch range and texture data", () => {
  for (const mutate of [
    (d: Document) => (d.object.geometryInfo[0].indexStart = 500),
    (d: Document) => (d.object.geometryInfo[0].vertexStart = 500),
    (d: Document) => (d.object.geometryInfo[0].vertexCount = 1),
    (d: Document) => (d.object.instanceInfo[0].geometryIndex = -1),
    (d: Document) => (d.object.instanceInfo[0] = null),
    (d: Document) => (d.object.instanceInfo = null),
    (d: Document) => (d.images[0].url.data[0] = "bad"),
  ]) {
    const { json } = reference("batch indexed true");
    mutate(json);
    expect(() => parseThreeObject(json)).toThrow();
  }
});
it("loads an uninitialized batch, retaining empty geometry and default sorting", () => {
  const document = reference("uninitialized batch");
  const asset = parseThreeObject(document),
    batch = asset.root as BatchedMesh<UnlitMaterial>;
  expect(batch.geometry.drawCount).toBe(0);
  expect(batch.sortMode).toBe("automatic");
  expect(batch.instanceCount).toBe(0);
  asset.dispose();
});
it("refuses batch geometry records that share one span of the packed buffers", () => {
  const { json } = reference("batch indexed true") as { json: Document };
  const active = json.object.geometryInfo.find(
    (info: Document) => info.active === true,
  );
  // Each extra record would copy the same vertices and indices again.
  for (let i = 0; i < 64; i++) json.object.geometryInfo.push({ ...active });
  expect(() => parseThreeObject(json)).toThrow(/ranges overlap/);
});
it("refuses an instance capacity the batch's matrix texture cannot hold", () => {
  const { json } = reference("batch indexed true") as { json: Document };
  json.object.maxInstanceCount = 50_000_000;
  expect(() => parseThreeObject(json)).toThrow(/instance capacity/);
});
