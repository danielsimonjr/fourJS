import { describe, expect, it } from "vitest";
import { BufferAttribute, BufferGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder, UnlitMaterial } from "@fourjs/materials";
import { Box3, Matrix4, Sphere, Vector3 } from "@fourjs/math";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  BatchedMesh,
  shaderBatchInputs,
  buildRenderList,
  buildViewRenderList,
} from "../src/index.js";
const shape = (indexed = false) =>
  new BufferGeometry({
    positions: Float32Array.of(-1, -1, 0, 1, -1, 0, 0, 1, 0),
    indices: indexed ? Uint16Array.of(2, 1, 0, 0, 1, 2) : undefined,
  });
function setup() {
  const material = new UnlitMaterial(),
    batch = new BatchedMesh(material);
  const a = shape(),
    b = shape(true),
    g = batch.addGeometry(a),
    h = batch.addGeometry(b);
  a.dispose();
  b.dispose();
  const first = batch.addInstance(g),
    second = batch.addInstance(h);
  return { material, batch, g, h, first, second };
}
describe("persistent heterogeneous batches", () => {
  it("retains registration snapshots and stable instance handles across replacements, ranges and disposal", () => {
    const { batch, g, h, first, second, material } = setup();
    expect(batch.geometryCount).toBe(2);
    expect(batch.instanceCount).toBe(2);
    expect(batch.geometry.indices).toEqual(
      Uint16Array.of(0, 1, 2, 5, 4, 3, 3, 4, 5),
    );
    batch.setDrawRangeAt(second, 3, 3);
    expect(batch.getDrawRangeAt(second)).toEqual({ start: 3, count: 3 });
    const ref = batch.geometry;
    expect(ref.indices).toEqual(Uint16Array.of(0, 1, 2, 3, 4, 5));
    batch.setMatrixAt(second, new Matrix4().makeTranslation(4, 0, 0));
    expect(ref.positions[9]).toBe(3);
    expect(batch.geometry).toBe(ref);
    batch.setVisibleAt(first, false);
    expect(batch.getVisibleAt(first)).toBe(false);
    expect(batch.geometry.indices).toEqual(Uint16Array.of(3, 4, 5));
    expect(() => batch.deleteGeometry(g)).toThrow(/in use/);
    expect(() => batch.setDrawRangeAt(second, 1, 3)).toThrow(/primitives/);
    batch.setGeometryIdAt(first, h);
    expect(batch.getGeometryIdAt(first)).toBe(h);
    expect(batch.getDrawRangeAt(first)).toEqual({ start: 0, count: 6 });
    batch.deleteGeometry(g);
    batch.deleteInstance(first);
    expect(() => batch.getMatrixAt(first, new Matrix4())).toThrow(/handle/);
    expect(batch.addInstance(h)).toBeGreaterThan(second);
    expect(batch.getMatrixAt(second, new Matrix4()).elements[12]).toBe(4);
    // Live geometry handles survive deletion of a neighbour, and a deleted
    // handle has no snapshot left to copy.
    expect(batch.geometryIds()).toEqual([h]);
    expect(batch.getGeometryAt(h)?.vertexCount).toBe(3);
    expect(batch.getGeometryAt(g)).toBeUndefined();
    batch.dispose();
    batch.dispose();
    expect(batch.geometry.disposed).toBe(true);
    expect(material.disposed).toBe(false);
    expect(() => batch.addGeometry(shape())).toThrow(/disposed/);
    material.dispose();
  });
  it("keeps independently sorted camera buffers live while moving, hiding and releasing instances", () => {
    const { batch, first, second, material } = setup();
    batch.setMatrixAt(first, new Matrix4().makeTranslation(0, 0, -1));
    batch.setMatrixAt(second, new Matrix4().makeTranslation(0, 0, 1));
    material.transparent = true;
    const scene = new Scene(),
      front = new OrthographicCamera(),
      back = new OrthographicCamera();
    front.position.z = 5;
    back.position.z = -5;
    back.lookAt(new Vector3());
    scene.add(front, back, batch);
    resolveWorldTransforms(scene);
    const frame = buildRenderList(scene, []);
    const list = (camera: OrthographicCamera) =>
      buildViewRenderList(frame, createFullscreenViewport(camera), [])[0]
        .geometry;
    const a = list(front),
      b = list(back);
    expect(a.positions).toBe(b.positions);
    expect(a.indices![0]).toBe(0);
    expect(b.indices![0]).toBe(5);
    const unchanged = a.version;
    expect(list(front)).toBe(a);
    expect(a.version).toBe(unchanged);
    batch.setMatrixAt(first, new Matrix4().makeTranslation(0, 0, 2));
    expect(list(front).indices![0]).toBe(5);
    expect(list(back).indices![0]).toBe(0);
    batch.setVisibleAt(second, false);
    expect(list(front).drawCount).toBe(3);
    batch.sortMode = "none";
    expect(list(front)).toBe(batch.geometry);
    batch.releaseCamera(back);
    expect(b.disposed).toBe(true);
    batch.dispose();
    material.dispose();
  });
  it("preserves normals, tangents, UVs and colors and rejects incompatible or non-affine inputs", () => {
    const material = new UnlitMaterial(),
      batch = new BatchedMesh(material, { sortMode: "front-to-back" });
    const geo = new BufferGeometry({
      positions: Float32Array.of(1, 0, 0),
      mode: "points",
      normals: Float32Array.of(0, 1, 0),
      tangents: Float32Array.of(1, 0, 0, 1),
      uvs: Float32Array.of(0, 1),
      uvs1: Float32Array.of(1, 0),
      colors: Float32Array.of(1, 0, 0, 1),
    });
    const id = batch.addInstance(batch.addGeometry(geo)),
      packed = batch.geometry;
    batch.setMatrixAt(id, new Matrix4().makeScale(2, 3, 4));
    expect(packed.positions[0]).toBe(2);
    expect(packed.normals).toEqual(geo.normals);
    expect(packed.tangents).toEqual(geo.tangents);
    expect(packed.uvs1).toEqual(geo.uvs1);
    expect(packed.colors).toEqual(geo.colors);
    const bad = new Matrix4();
    bad.elements[3] = 1;
    expect(() => batch.setMatrixAt(id, bad)).toThrow(/affine/);
    expect(batch.getMatrixAt(id, new Matrix4()).elements[0]).toBe(2);
    const tri = shape();
    expect(() => batch.addGeometry(tri)).toThrow(/topology/);
    tri.dispose();
    expect(() => batch.addGeometry(tri)).toThrow(/live/);
    batch.setDrawRangeAt(id, 0, 0);
    expect(batch.geometry.drawCount).toBe(0);
    batch.deleteInstance(id);
    expect(batch.geometry.vertexCount).toBe(0);
    batch.dispose();
    material.dispose();
    geo.dispose();
  });
});

it("preserves authored triangle fronts when mirrored instances share one draw", () => {
  const { batch, first, second, material } = setup();
  try {
    const before = Array.from(batch.geometry.indices!);
    batch.setMatrixAt(first, new Matrix4().makeScale(-1, 1, 1));
    expect(Array.from(batch.geometry.indices!)).toEqual([
      0,
      2,
      1,
      ...before.slice(3),
    ]);
    batch.setMatrixAt(second, new Matrix4().makeScale(1, -1, 1));
    expect(Array.from(batch.geometry.indices!)).toEqual([
      0, 2, 1, 5, 3, 4, 3, 5, 4,
    ]);
    batch.setMatrixAt(first, new Matrix4());
    expect(Array.from(batch.geometry.indices!).slice(0, 3)).toEqual([0, 1, 2]);
  } finally {
    batch.dispose();
    material.dispose();
  }
});

it("keeps uint32 handles exact, material-selected batch inputs distinct and named source streams visible to sorted cameras", () => {
  const b = new NodeMaterialBuilder(),
    inputs = shaderBatchInputs(b);
  b.output.color = b.vec4(
    b.packed("uintToFloat", inputs.index),
    inputs.tangent.swizzle("x"),
    inputs.color.swizzle("w"),
    1,
  );
  const material = b.build(),
    batch = new BatchedMesh(material);
  const g = shape();
  g.setAttribute(
    "authored",
    new BufferAttribute(new Float32Array(3).fill(0.2), 1),
  );
  const shapeId = batch.addGeometry(g),
    id = batch.addInstance(shapeId, 0xf1238765);
  const camera = new OrthographicCamera(),
    packed = batch.geometry,
    sorted = batch.visitCameraGeometry(camera, () => {});
  expect(packed.getAttribute("fourBatchIndex")?.array.slice(0, 2)).toEqual(
    Float32Array.of(0x8765, 0xf123),
  );
  expect(packed.getAttribute("fourBatchColor")?.array.slice(0, 4)).toEqual(
    Float32Array.of(1, 1, 1, 1),
  );
  expect(packed.getAttribute("fourBatchTangent")?.array.slice(0, 3)).toEqual(
    Float32Array.of(1, 0, 0),
  );
  for (const name of [
    "fourBatchIndex",
    "fourBatchColor",
    "fourBatchTangent",
    "authored",
  ])
    expect(sorted.getAttribute(name)).toBe(packed.getAttribute(name));
  batch.setColorAt(id, [1, 0, 0, 0.25]);
  expect(batch.geometry.getAttribute("fourBatchColor")?.getW(0)).toBe(0.25);
  const tangent = batch.geometry.getAttribute("fourBatchTangent")!;
  batch.setMatrixAt(id, new Matrix4().makeTranslation(0, 0, 0.2));
  expect(tangent.version).toBe(1);
  const b2 = new NodeMaterialBuilder();
  b2.output.color = b2.vec4(1, 1, 1, 1);
  const plain = b2.build();
  batch.material = plain;
  expect(batch.geometry.getAttribute("fourBatchIndex")).toBeUndefined();
  expect(batch.geometry.getAttribute("authored")).toBeDefined();
  batch.dispose();
  g.dispose();
  material.dispose();
  plain.dispose();
});

it("compacts batch draw ordinals independently for visibility and each camera order", () => {
  const b = new NodeMaterialBuilder();
  const number = b.packed("uintToFloat", shaderBatchInputs(b).drawIndex);
  b.output.color = b.vec4(number, 0, 0, 1);
  const material = b.build(),
    batch = new BatchedMesh(material, { sortMode: "none" });
  const source = shape(),
    id = batch.addGeometry(source);
  const first = batch.addInstance(id),
    middle = batch.addInstance(id),
    last = batch.addInstance(id);
  const ordinals = (g: BufferGeometry) =>
    [0, 3, 6].map((i) => g.getAttribute("fourBatchDraw")!.getX(i));
  expect(ordinals(batch.geometry)).toEqual([0, 1, 2]);
  batch.setVisibleAt(middle, false);
  expect(ordinals(batch.geometry)).toEqual([0, 0, 1]);
  batch.setVisibleAt(middle, true);
  batch.setMatrixAt(first, new Matrix4().makeTranslation(0, 0, -2));
  batch.setMatrixAt(last, new Matrix4().makeTranslation(0, 0, 2));
  batch.sortMode = "front-to-back";
  const near = new OrthographicCamera();
  const sorted = batch.visitCameraGeometry(near, () => {});
  expect(ordinals(sorted)).toEqual([2, 1, 0]);
  expect(ordinals(batch.geometry)).toEqual([0, 1, 2]);
  batch.dispose();
  material.dispose();
  source.dispose();
});

it("replaces every copy of a batch shape, preserving tints and transforms and recomputing hidden bounds", () => {
  const { batch, material, first, second, g, h } = setup();
  const box = new Box3(),
    sphere = new Sphere();
  expect(batch.getBoundingBoxAt(g, box)).toBe(box);
  expect(box.min.toArray()).toEqual([-1, -1, 0]);
  box.makeEmpty();
  expect(batch.getBoundingSphereAt(h, sphere)).toBe(sphere);
  expect(sphere.radius).toBeCloseTo(Math.SQRT2);
  expect(batch.getBoundingBoxAt(g, box).max.toArray()).toEqual([1, 1, 0]);
  const third = batch.addInstance(h);
  batch.setDrawRangeAt(second, 3, 3);
  batch.setMatrixAt(third, new Matrix4().makeTranslation(10, 0, 0));
  batch.setVisibleAt(third, false);
  batch.setColorAt(second, [1, 0.5, 0.25, 1]);
  const previous = batch.getGeometryAt(h)!;
  const changed = new BufferGeometry({
    positions: Float32Array.of(-2, 0, 0, 2, 0, 0, 0, 1, 0, 99, 99, 99),
    indices: Uint16Array.of(0, 1, 2),
  });
  expect(batch.setGeometryAt(h, changed)).toBe(h);
  changed.dispose();
  expect(previous.disposed).toBe(true);
  expect(batch.getDrawRangeAt(second)).toEqual({ start: 0, count: 3 });
  expect(batch.getColorAt(second)).toEqual([1, 0.5, 0.25, 1]);
  expect(batch.getVisibleAt(third)).toBe(false);
  expect(batch.geometry.drawCount).toBe(6);
  expect(batch.getBoundingBoxAt(h, box).max.toArray()).toEqual([2, 1, 0]);
  expect(batch.computeBoundingBox().max.x).toBe(12);
  expect(batch.computeBoundingBox(box).min.x).toBe(-2);
  expect(
    batch.computeBoundingSphere().containsPoint(new Vector3(12, 0, 0)),
  ).toBe(true);
  expect(batch.computeBoundingSphere(sphere)).toBe(sphere);
  expect(() => batch.setGeometryAt(h, changed)).toThrow(/live/);
  expect(() => batch.getBoundingBoxAt(27, box)).toThrow(/handle/);
  for (const id of [first, second, third]) batch.deleteInstance(id);
  expect(batch.computeBoundingBox().isEmpty()).toBe(true);
  expect(batch.computeBoundingSphere().isEmpty()).toBe(true);
  batch.dispose();
  material.dispose();
});

it("re-evaluates custom camera order and rejects lost or duplicated batch ranges", () => {
  const { batch, material, first, second } = setup();
  const eye = new OrthographicCamera(),
    scene = new Scene();
  scene.add(eye, batch);
  eye.position.z = 4;
  batch.setMatrixAt(second, new Matrix4().makeTranslation(0, 0, -2));
  batch.setDrawRangeAt(second, 3, 3);
  resolveWorldTransforms(scene);
  const view = () => batch.visitCameraGeometry(eye, () => {});
  let reverse = true;
  batch.setCustomSort((items, camera) => {
    expect(camera).toBe(eye);
    expect(items).toEqual([
      { index: first, start: 0, count: 3, z: 4 },
      { index: second, start: 3, count: 3, z: 6 },
    ]);
    if (reverse) items.reverse();
  });
  expect(view().indices).toEqual(Uint16Array.of(3, 4, 5, 0, 1, 2));
  reverse = false;
  expect(view().indices).toEqual(Uint16Array.of(0, 1, 2, 3, 4, 5));
  batch.setCustomSort((items) => {
    items.pop();
  });
  expect(view).toThrow(/removed/);
  batch.setCustomSort((items) => {
    items[1] = items[0];
  });
  expect(view).toThrow(/once/);
  batch.scale.x = 0;
  resolveWorldTransforms(scene);
  batch.setCustomSort((items) => {
    expect(items.map((x) => x.z)).toEqual([4, 6]);
  });
  expect(view().drawCount).toBe(6);
  expect(batch.setCustomSort(null)).toBe(batch);
  expect(view().indices).toEqual(Uint16Array.of(0, 1, 2, 3, 4, 5));
  batch.dispose();
  material.dispose();
});

it("allows explicit vacant handle reuse only when requested, with fresh poses and bounds", () => {
  const material = new UnlitMaterial(),
    g = shape();
  for (const reuseDeletedIds of [false, true]) {
    const batch = new BatchedMesh(material, { reuseDeletedIds });
    const first = batch.addGeometry(g),
      second = batch.addGeometry(g);
    const id = batch.addInstance(first);
    batch.setMatrixAt(id, new Matrix4().makeTranslation(8, 0, 0));
    batch.setColorAt(id, [1, 0, 0, 1]);
    batch.setVisibleAt(id, false);
    batch.computeBoundingBox();
    expect(() => batch.addInstance(first, id)).toThrow();
    expect(() => batch.addGeometry(g, first)).toThrow();
    batch.deleteInstance(id);
    batch.deleteGeometry(first);
    if (reuseDeletedIds) {
      expect(batch.addGeometry(g, first)).toBe(first);
      expect(batch.addInstance(second, id)).toBe(id);
      expect(batch.getMatrixAt(id, new Matrix4()).equals(new Matrix4())).toBe(
        true,
      );
      expect(batch.getColorAt(id)).toEqual([1, 1, 1, 1]);
      expect(batch.getVisibleAt(id)).toBe(true);
      expect(batch.computeBoundingBox().max.x).toBe(1);
    } else {
      expect(() => batch.addGeometry(g, first)).toThrow();
      expect(() => batch.addInstance(second, id)).toThrow();
    }
    expect(batch.addGeometry(g)).toBe(2);
    expect(batch.addInstance(second)).toBe(1);
    batch.dispose();
  }
  material.dispose();
  g.dispose();
});
