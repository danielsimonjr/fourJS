import { it, expect, vi } from "vitest";
import { BatchedMesh as NativeBatch, buildRenderList } from "@fourjs/render";
import { resolveWorldTransforms } from "@fourjs/scene";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { GLTFExporter } from "../src/compat/addons/exporters/GLTFExporter.js";
import { OBJExporter } from "../src/compat/addons/exporters/OBJExporter.js";
import { STLExporter } from "../src/compat/addons/exporters/STLExporter.js";
import * as F from "../src/compat/three.js";
import * as W from "../src/compat/webgpu.js";

const reference = recorded(new URL("./three-batch.test.ts", import.meta.url));
const edits = recorded(new URL("./r187-batch-edits.test.mjs", import.meta.url));
function triangle(size = 1) {
  return new F.BufferGeometry()
    .setAttribute(
      "position",
      new F.Float32BufferAttribute(
        [0, 0, 0, size, 0, 0, 0, size, 0, 80, 90, 100],
        3,
      ),
    )
    .setIndex([0, 1, 2]);
}
function draws(mesh) {
  mesh.syncResources();
  resolveWorldTransforms(mesh.native);
  return buildRenderList(mesh.native, []);
}
function release(mesh) {
  mesh.dispose();
  mesh.material.dispose();
}
it("matches the recorded r187 shared geometry edits, bounds, poses and picked batch ID", () => {
  expect(F.BatchedMesh).toBe(W.BatchedMesh);
  const ref = edits("shared shape edits");
  const batch = new F.BatchedMesh(3, 12);
  expect(batch).toBeInstanceOf(F.Mesh);
  expect(batch.isBatchedMesh).toBe(true);
  expect(batch.native.children[0]).toBeInstanceOf(NativeBatch);
  expect(batch.children).toEqual([]);
  const shapes = [1, 2, 3, 4].map(triangle);
  expect(shapes.slice(0, 3).map((s) => batch.addGeometry(s))).toEqual(
    ref.geometries,
  );
  expect([0, 2, 0].map((s) => batch.addInstance(s))).toEqual(ref.instances);
  batch.deleteInstance(1).deleteGeometry(1);
  expect(batch.setGeometryAt(0, shapes[3])).toBe(ref.replaced);
  for (const g of shapes) g.dispose();
  batch
    .setGeometryIdAt(2, 2)
    .setMatrixAt(2, new F.Matrix4().makeTranslation(2, 0, -3))
    .setColorAt(2, new F.Color(0.25, 0.5, 0.75))
    .setVisibleAt(2, false);
  expect(batch.getGeometryIdAt(2)).toBe(ref.geometryId);
  expect(batch.getMatrixAt(2, new F.Matrix4()).toArray()).toEqual(ref.matrix);
  expect(batch.getColorAt(2, new F.Color()).toArray()).toEqual(
    ref.color.slice(0, 3),
  );
  expect(batch.getVisibleAt(2)).toBe(ref.visible);
  for (const id of [0, 2]) {
    expect(batch.getBoundingBoxAt(id, new F.Box3()).max.toArray()).toEqual(
      ref.shapes[id].box.max,
    );
    expect(batch.getBoundingSphereAt(id, new F.Sphere()).radius).toBeCloseTo(
      ref.shapes[id].sphere.radius,
      6,
    );
  }
  batch.computeBoundingBox();
  batch.computeBoundingSphere();
  expect(batch.boundingBox.min.toArray()).toEqual(ref.box.min);
  expect(batch.boundingBox.max.toArray()).toEqual(ref.box.max);
  expect(batch.boundingSphere.radius).toBeCloseTo(ref.sphere.radius, 6);
  expect(batch.unusedVertexCount).toBe(0);
  expect(batch.optimize()).toBe(batch);
  expect(batch.unusedVertexCount).toBe(4);
  const range = {};
  expect(batch.getGeometryRangeAt(2, range)).toBe(range);
  expect(range).toEqual(ref.range);
  expect([...batch.geometry.index.array.slice(0, 6)]).toEqual([
    0, 1, 2, 4, 5, 6,
  ]);
  const hit = new F.Raycaster(new F.Vector3(0.9, 0.8, 2)).intersectObject(
    batch,
  );
  expect(hit).toHaveLength(1);
  expect(hit[0].object).toBe(batch);
  expect(hit[0].batchId).toBe(ref.hit.batchId);
  expect(hit[0].distance).toBeCloseTo(ref.hit.distance);
  batch.position.x = 5;
  batch.updateMatrixWorld();
  expect(
    new F.Raycaster(new F.Vector3(5.9, 0.8, 2)).intersectObject(batch)[0]
      .batchId,
  ).toBe(0);
  expect(
    batch.intersectsFrustum(
      new F.Frustum().setFromProjectionMatrix(new F.Matrix4()),
    ),
  ).toBe(false);
  release(batch);
});
it.each([true, false])(
  "restores and re-exports the sparse r187 matrix, visibility and color tables (indexed=%s)",
  (indexed) => {
    const { json, ids, loaded } = reference("batch indexed " + indexed);
    const parsed = new F.ObjectLoader().parse(json);
    const copy = parsed.clone();
    expect(copy.copy(copy)).toBe(copy);
    expect(copy.geometry).not.toBe(parsed.geometry);
    expect(copy.material).toBe(parsed.material);
    const roundtrip = new F.ObjectLoader().parse(
      JSON.parse(JSON.stringify(copy)),
    );
    for (const batch of [parsed, copy, roundtrip]) {
      expect(batch.type).toBe("BatchedMesh");
      expect(batch.instanceCount).toBe(2);
      expect(batch.maxInstanceCount).toBe(7);
      expect(batch.getVisibleAt(ids.b)).toBe(loaded.visible);
      expect(batch.getGeometryIdAt(ids.b)).toBe(ids.last);
      expect(batch.getMatrixAt(ids.a, new F.Matrix4()).toArray()).toEqual(
        loaded.matrix,
      );
      expect(batch.getColorAt(ids.a, new F.Color()).toArray()).toEqual(
        loaded.color.slice(0, 3),
      );
      expect(batch.sortObjects).toBe(false);
      expect(batch.perObjectFrustumCulled).toBe(true);
      expect(batch.getGeometryRangeAt(ids.last).vertexStart).toBe(47);
      expect(batch.getGeometryRangeAt(ids.last).start).toBe(indexed ? 49 : 47);
      expect(draws(batch)[0].geometry.drawCount).toBe(36);
      batch.setVisibleAt(ids.b, true);
      expect(draws(batch)[0].geometry.drawCount).toBe(42);
      expect(batch.addInstance(ids.last)).toBe(ids.removed);
      expect(batch.getColorAt(ids.removed, new F.Color()).toArray()).toEqual([
        1, 1, 1,
      ]);
      batch.sortObjects = true;
      batch.perObjectFrustumCulled = false;
      batch.optimize().setGeometrySize(48, 50).setInstanceCount(4);
      expect(batch.getGeometryRangeAt(ids.last).vertexStart).toBe(40);
      expect(batch.getGeometryRangeAt(ids.last).indexStart).toBe(
        indexed ? 41 : -1,
      );
      expect(batch.geometry.attributes.position.count).toBe(48);
      expect(batch.geometry.index?.count).toBe(indexed ? 50 : undefined);
      expect(batch.maxInstanceCount).toBe(4);
    }
    copy.dispose();
    release(parsed);
    release(roundtrip);
  },
);
it("admits an uninitialized batch and preserves non-indexed reservations and deletions", () => {
  const mesh = new F.ObjectLoader().parse(reference("uninitialized batch"));
  expect(mesh.instanceCount).toBe(0);
  expect(mesh.sortObjects).toBe(true);
  mesh.setGeometrySize(16, 0);
  const g = triangle(),
    flat = g.toNonIndexed();
  const id = mesh.addGeometry(flat, 6);
  mesh.addInstance(id);
  const quad = new F.BufferGeometry().setAttribute(
    "position",
    new F.Float32BufferAttribute(
      [...flat.attributes.position.array, ...flat.attributes.position.array],
      3,
    ),
  );
  mesh.setGeometryAt(id, quad);
  expect(mesh.getGeometryRangeAt(id)).toMatchObject({
    indexStart: -1,
    count: 6,
    reservedVertexCount: 6,
  });
  expect(draws(mesh)[0].geometry.drawCount).toBe(6);
  mesh.setGeometryAt(id, flat);
  expect([...mesh.geometry.attributes.position.array.slice(9, 18)]).toEqual(
    new Array(9).fill(0),
  );
  mesh.deleteGeometry(id);
  expect(mesh.instanceCount).toBe(0);
  expect(() => mesh.getGeometryRangeAt(id)).toThrow();
  expect(mesh.addGeometry(flat)).toBe(id);
  expect(mesh.getGeometryRangeAt(id).vertexStart).toBe(6);
  const loaded = new F.ObjectLoader().parse(mesh.toJSON());
  expect(loaded.unusedVertexCount).toBe(7);
  expect(loaded.getGeometryRangeAt(id).vertexStart).toBe(6);
  g.dispose();
  quad.dispose();
  flat.dispose();
  release(loaded);
  release(mesh);
});
it("bounds individual reservations and rejects incompatible sources without changing live state", () => {
  for (const args of [
    [-1, 3],
    [1, Infinity],
    [1, 3, 1.5],
    [100001, 9],
    [1, 1048577, 0],
  ])
    expect(() => new F.BatchedMesh(...args)).toThrow();
  const batch = new F.BatchedMesh(1, 8, 9);
  const g = triangle(),
    plane = new F.PlaneGeometry(),
    flat = g.toNonIndexed();
  const custom = g
    .clone()
    .setAttribute("wind", new F.Float32BufferAttribute([0, 0, 0, 0], 1));
  expect(() => batch.addGeometry(g, 2)).toThrow();
  expect(() => batch.addGeometry(g, 4, 2)).toThrow();
  expect(() => batch.addGeometry(g, 9, 9)).toThrow();
  expect(() => batch.addGeometry(custom)).toThrow();
  const shape = batch.addGeometry(g, 4, 6);
  const id = batch.addInstance(shape);
  expect(id).toBe(0);
  expect(() => batch.addInstance(shape)).toThrow();
  expect(() => batch.addGeometry(flat)).toThrow(/index mode/);
  expect(() => batch.setGeometryAt(shape, flat)).toThrow();
  expect(() => batch.addGeometry(plane)).toThrow();
  expect(() => batch.setGeometryAt(shape, plane)).toThrow();
  const big = g.clone().setIndex([0, 1, 2, 0, 1, 2, 0, 1, 2]);
  expect(() => batch.setGeometryAt(shape, big)).toThrow(/reserved/);
  const normal = g
    .clone()
    .setAttribute("normal", new F.Float32BufferAttribute(12, 3));
  expect(() => batch.addGeometry(normal)).toThrow(/attributes/);
  expect(() => batch.setInstanceCount(0)).toThrow();
  expect(() => batch.setGeometrySize(1, 2)).toThrow();
  expect(() =>
    batch.setMatrixAt(id, new F.Matrix4().multiplyScalar(2)),
  ).toThrow(/affine/);
  expect(() => batch.getMatrixAt(4, new F.Matrix4())).toThrow();
  expect(() => batch.setGeometryIdAt(id, 7)).toThrow();
  expect(batch.getGeometryRangeAt(0).count).toBe(3);
  expect(batch.unusedIndexCount).toBe(3);
  batch.material.wireframe = true;
  expect(() => batch.syncResources()).toThrow(/solid/);
  batch.material.wireframe = false;
  batch.setGeometrySize(65536, 9);
  expect(batch.geometry.index.array).toBeInstanceOf(Uint32Array);
  for (const geometry of [g, plane, flat, custom, big, normal])
    geometry.dispose();
  release(batch);
});
it("reuses the lowest free ID with fresh identity, color and visibility, and disposes only owned resources", () => {
  const material = new F.MeshStandardMaterial(),
    source = new F.PlaneGeometry();
  const mesh = new F.BatchedMesh(9, 4, 6, material);
  const shape = mesh.addGeometry(source);
  const ids = Array.from({ length: 9 }, () => mesh.addInstance(shape));
  for (const id of [7, 2, 6, 3, 8, 0, 1, 5, 4]) {
    mesh
      .setMatrixAt(id, new F.Matrix4().makeTranslation(10, 0, 0))
      .setColorAt(id, new F.Color(0x112233))
      .setVisibleAt(id, false);
    mesh.deleteInstance(id);
  }
  mesh.computeBoundingBox();
  expect(mesh.boundingBox.isEmpty()).toBe(true);
  for (const id of ids) {
    expect(mesh.addInstance(shape)).toBe(id);
    expect(mesh.getMatrixAt(id, new F.Matrix4()).equals(new F.Matrix4())).toBe(
      true,
    );
    expect(mesh.getColorAt(id, new F.Color()).getHex()).toBe(0xffffff);
    expect(mesh.getVisibleAt(id)).toBe(true);
  }
  expect(mesh.boundingBox).toBeNull();
  mesh.computeBoundingBox();
  mesh.computeBoundingSphere();
  mesh.add(new F.Group());
  const copy = mesh.clone();
  expect(copy.children).toHaveLength(1);
  expect(copy.boundingBox).not.toBe(mesh.boundingBox);
  copy.setMatrixAt(0, new F.Matrix4().makeTranslation(2, 1, 0));
  expect(mesh.getMatrixAt(0, new F.Matrix4()).elements[12]).toBe(0);
  const draw = draws(mesh)[0].geometry,
    packed = mesh.geometry.native;
  const listener = vi.fn();
  mesh.addEventListener("dispose", listener);
  mesh.dispose();
  mesh.dispose();
  expect(listener).toHaveBeenCalledTimes(1);
  expect(draw.disposed).toBe(true);
  expect(packed.disposed).toBe(true);
  expect(source.native.disposed).toBe(false);
  expect(material.native.disposed).toBe(false);
  expect(draws(copy)[0].geometry.drawCount).toBe(54);
  copy.dispose();
  material.dispose();
  source.dispose();
});
it("rejects corrupt or oversized batch records before expanding copies", () => {
  const loader = new F.ObjectLoader();
  const { json } = reference("batch indexed true");
  for (const damage of [
    (d) => (d.object.maxInstanceCount = 100001),
    (d) => (d.object.maxInstanceCount = 2),
    (d) => (d.object.geometryInfo[0].reservedVertexCount = 200),
    (d) => (d.object.geometryInfo[2].reservedVertexCount = 20),
    (d) => (d.object.geometryInfo[0].start = 1),
    (d) => (d.object.instanceInfo[0].geometryIndex = 1),
    (d) => (d.object.geometryInfo = undefined),
    (d) => (d.object.material = "absent"),
    (d) => d.images.push(d.images[0]),
    (d) => (d.textures[0].image = "absent"),
    (d) => (d.object.children = [d.object]),
    (d) => (d.images[0].url.width = 100001),
    (d) => (d.images[0].url.data[0] = Number.MAX_VALUE),
    (d) => (d.images[1].url.data[0] = -1),
    (d) => (d.images[1].url.type = "Uint8Array"),
  ]) {
    const changed = structuredClone(json);
    damage(changed);
    expect(() => loader.parse(changed)).toThrow();
  }
  const oversized = structuredClone(json);
  oversized.object.maxInstanceCount = 50000;
  oversized.object.instanceInfo = Array(50000).fill({
    active: true,
    geometryIndex: 0,
  });
  expect(() => loader.parse(oversized)).toThrow(/budget/);
});
it("refuses to export reserved untransformed source slots as one ordinary mesh", async () => {
  const mesh = new F.BatchedMesh(1, 4),
    g = triangle();
  mesh.addInstance(mesh.addGeometry(g));
  expect(() => new OBJExporter().parse(mesh)).toThrow(/BatchedMesh/);
  expect(() => new STLExporter().parse(mesh)).toThrow(/BatchedMesh/);
  await expect(new GLTFExporter().parseAsync(mesh)).rejects.toThrow(
    /BatchedMesh/,
  );
  release(mesh);
  g.dispose();
});

it("rejects expansion past the native index limit even for a hidden copy", () => {
  const large = triangle().setIndex(
    new F.BufferAttribute(new Uint16Array(1_572_867), 1),
  );
  const mesh = new F.BatchedMesh(2, 4, large.index.count);
  const shape = mesh.addGeometry(large);
  mesh.setVisibleAt(mesh.addInstance(shape), false);
  expect(() => mesh.addInstance(shape)).toThrow(/budget/);
  expect(mesh.instanceCount).toBe(1);
  mesh.deleteInstance(0);
  expect(mesh.addInstance(shape)).toBe(0);
  release(mesh);
  large.dispose();
});
it("keeps shared geometry and a sibling ordinary mesh alive when releasing a decoded batch", () => {
  const scene = new F.Scene(),
    mesh = new F.BatchedMesh(1, 4, 3),
    g = triangle();
  mesh.addInstance(mesh.addGeometry(g));
  scene.add(mesh, new F.Mesh(mesh.geometry, mesh.material));
  const parsed = new F.ObjectLoader().parse(scene.toJSON());
  const [batch, sibling] = parsed.children;
  batch.dispose();
  expect(sibling.geometry.native.disposed).toBe(false);
  expect(sibling.geometry.native.drawCount).toBe(3);
  sibling.geometry.dispose();
  sibling.native.dispose();
  sibling.material.dispose();
  scene.children[1].native.dispose();
  release(mesh);
  g.dispose();
});
