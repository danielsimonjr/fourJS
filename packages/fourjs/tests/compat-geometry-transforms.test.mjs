import { expect, it } from "vitest";
import { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import { recorded } from "../../../tools/reference/recorded.mjs";
import * as F from "../src/compat/three.js";
import { DecalVertex } from "../src/compat/addons/geometries/DecalGeometry.js";
import { LineSegmentsGeometry } from "../src/compat/addons/lines/LineSegmentsGeometry.js";

const reference = (name) =>
  recorded(
    new URL("../../geometry/tests/" + name + ".test.mjs", import.meta.url).href,
  );
const xyz = (...values) => new F.Float32BufferAttribute(values, 3);

it("matches the recorded r187 sequence and preserves live draw streams", () => {
  const expected = reference("r187-baked-geometry");
  const position = xyz(0, 0, 0, 3, -1, 2, 1, 3, 2, -1, 1, -1);
  const g = new F.BufferGeometry()
    .setAttribute("position", position)
    .setIndex([0, 1, 2, 0, 2, 3]);
  const native = g.native;
  const check = (step, geometry = g) => {
    expect(geometry).toBe(g);
    const sample = expected(step);
    expect(g.native).toBe(native);
    expect(g.attributes.position).toBe(position);
    for (const key of ["position", "normal"]) {
      const field = g.attributes[key];
      expect(field.array).toHaveLength(sample[key].length);
      for (const [i, value] of field.array.entries())
        expect(value).toBeCloseTo(sample[key][i], 5);
    }
  };
  g.computeVertexNormals();
  check("computed normals");
  g.attributes.normal.array[0] *= 3;
  g.normalizeNormals();
  check("normalized normals");
  check("translated", g.translate(2, -1, 4));
  const axis = new F.Vector3(0, 0.6, 0.8);
  check(
    "rotated by a quaternion",
    g.applyQuaternion(new F.Quaternion().setFromAxisAngle(axis, 1.1)),
  );
  check("rotated about Y", g.rotateY(-0.7));
  check("rotated about Z", g.rotateZ(1.5));
  check("scaled", g.scale(-2, 0.3, 1));
  check("oriented", g.lookAt(new F.Vector3(2, -1, 0.5)));
  expect(g.boundingBox).toBeNull();
  expect(g.boundingSphere).toBeNull();
  check("centered", g.center());
  expect(g.boundingBox.getCenter(new F.Vector3()).length()).toBeLessThan(1e-6);
  g.dispose();
});

it("updates interleaved positions, inverse-transpose normals and directions without changing tangent W or UVs", () => {
  const stride = 12;
  const raw = Float32Array.of(1, 2, 3, 1, 1, 0, 1, 1, 0, -1, 0.1, 0.2);
  const data = new F.InterleavedBuffer(raw, stride);
  const g = new F.BufferGeometry();
  for (const [key, width, offset] of [
    ["position", 3, 0],
    ["normal", 3, 3],
    ["tangent", 4, 6],
    ["uv", 2, 10],
  ])
    g.setAttribute(key, new F.InterleavedBufferAttribute(data, width, offset));
  const native = g.native;
  const previous = native.version;
  const version = data.version;
  const uv = native.uvs.slice();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  const box = g.boundingBox,
    sphere = g.boundingSphere;
  g.scale(-2, 3, 4).translate(1, -1, 10);
  expect(native.version).toBeGreaterThan(previous);
  expect(data.version).toBeGreaterThan(version);
  expect(g.attributes.position.array).toBe(raw);
  expect(native.positions).toEqual(Float32Array.of(-1, 5, 22));
  expect(native.bounds.min.toArray()).toEqual([-1, 5, 22]);
  expect(g.boundingBox).toBe(box);
  expect(g.boundingSphere).toBe(sphere);
  expect(box.min.toArray()).toEqual([-1, 5, 22]);
  expect(sphere.center.toArray()).toEqual([-1, 5, 22]);
  expect(native.normals).toEqual(
    Float32Array.of(-3 / Math.sqrt(13), 2 / Math.sqrt(13), 0),
  );
  expect(native.tangents).toEqual(
    Float32Array.of(-2 / Math.sqrt(13), 3 / Math.sqrt(13), 0, -1),
  );
  expect(native.uvs).toEqual(uv);
  g.scale(0, 1, 1);
  expect(native.normals).toEqual(Float32Array.of(0, 0, 0));
  g.dispose();
});

it("keeps normalized and half-float storage, preserves transactionality at a failed perspective divide", () => {
  const g = new F.BufferGeometry();
  const pos = new F.Float16BufferAttribute(6, 3)
    .setXYZ(0, 1, 0, 2)
    .setXYZ(1, 2, 0, 0);
  const norm = new F.Int8BufferAttribute([0, 0, 127, 0, 0, 127], 3, true);
  g.setAttribute("position", pos).setAttribute("normal", norm);
  const native = g.native;
  g.computeBoundingBox();
  const version = pos.version;
  const perspective = new F.Matrix4();
  perspective.elements[11] = 1;
  perspective.elements[15] = 0;
  expect(() => g.applyMatrix4(perspective)).toThrow(/finite/);
  expect(() => g.translate(NaN, 0, 0)).toThrow(/finite/);
  expect(pos.version).toBe(version);
  expect(native.positions).toEqual(Float32Array.of(1, 0, 2, 2, 0, 0));
  expect(g.boundingBox.max.toArray()).toEqual([2, 0, 2]);
  perspective.elements[15] = 2;
  g.applyMatrix4(perspective);
  expect(native.positions).toEqual(Float32Array.of(0.25, 0, 0.5, 1, 0, 0));
  g.rotateX(Math.PI / 2);
  expect(norm.array).toEqual(Int8Array.of(0, -127, 0, 0, -127, 0));
  expect(native.positions[1]).toBe(-0.5);
  expect(native.normals[1]).toBe(-1);
  g.dispose();
});

it("tracks absolute pose extents after edits, including native morph targets", () => {
  const g = new F.BufferGeometry(
    new NativeGeometry({
      positions: Float32Array.of(-1, 0, 0, 0, 3, 0, 1, 0, 0),
      positions1: Float32Array.of(-6, -4, -1, 1, 0, 1, 2, 2, 0),
      extraMorphTargets: [
        { positions: Float32Array.of(2, 3, 5, 9, 1, 0, 3, 2, 1) },
      ],
    }),
  );
  g.computeBoundingBox();
  g.computeBoundingSphere();
  const box = g.boundingBox,
    sphere = g.boundingSphere;
  expect(box.min.toArray()).toEqual([-6, -4, -1]);
  expect(box.max.toArray()).toEqual([9, 3, 5]);
  expect(sphere.center.toArray()).toEqual([1.5, -0.5, 2]);
  expect(sphere.radius).toBeCloseTo(8.803408430829505, 12);
  const native = g.native;
  native.extraMorphTargets[0].positions[3] = 13;
  native.markDirty();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  expect(box.max.x).toBe(13);
  expect(sphere.radius).toBeCloseTo(10.559356040971437, 12);
  const copy = g.clone();
  expect(copy.boundingBox).not.toBe(box);
  expect(copy.boundingSphere).not.toBe(sphere);
  copy.translate(-10, 0, 0);
  expect(copy.boundingBox.min.x).toBe(-11);
  expect(copy.boundingBox.max.x).toBe(13);
  expect(copy.native.positions1[0]).toBe(-6);
  expect(box.min.x).toBe(-6);
  expect(copy.native.extraMorphTargets[0].positions[3]).toBe(13);
  g.dispose();
  copy.dispose();
});

it.each([false, true])(
  "reads live native morph targets without publishing from either wrapper (base normals %s)",
  (withNormals) => {
    const p = Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0);
    const n = Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1);
    const extras = [
      { positions: p.slice(), normals: n.slice(), tangents: p.slice() },
    ];
    const source = new NativeGeometry({
      positions: p,
      positions1: p.slice(),
      normals: withNormals ? n.slice() : undefined,
      normals1: n,
      tangents: Float32Array.of(1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1),
      tangents1: p.slice(),
      extraMorphTargets: extras,
    });
    const revision = source.version;
    const a = new F.BufferGeometry(source),
      b = new F.BufferGeometry(source);
    expect(a.morphAttributes).toEqual({});
    for (const view of [a, b, a, b]) {
      view.computeBoundingBox();
      view.computeBoundingSphere();
      expect(view.native).toBe(source);
      expect(source.version).toBe(revision);
      expect(source.normals1).toBe(n);
      expect(source.extraMorphTargets).toBe(extras);
    }
    const next = p.map((v) => v + 5);
    source.positions1 = next;
    const replacement = [{ positions: p.map((v) => v - 7), normals: n }];
    source.extraMorphTargets = replacement;
    const updated = source.version;
    for (const view of [b, a, b, a]) {
      expect(view.native.positions1).toBe(next);
      expect(view.native.extraMorphTargets).toBe(replacement);
      view.computeBoundingBox();
      view.computeBoundingSphere();
      expect(view.boundingBox.max.toArray()).toEqual([6, 6, 5]);
      expect(view.boundingBox.min.toArray()).toEqual([-7, -7, -7]);
      expect(view.boundingSphere.center.toArray()).toEqual([-0.5, -0.5, -1]);
      expect(source.version).toBe(updated);
    }
    expect(() => a.toJSON()).toThrow(/Morph/);
    source.dispose();
  },
);

it("preserves native streams when editing an unrelated attribute", () => {
  const p = Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0);
  const channel = p.slice(),
    normal = p.slice(),
    tangent = p.slice();
  const extra = [{ positions: channel, normals: normal, tangents: tangent }];
  const g = new F.BufferGeometry(
    new NativeGeometry({
      positions: p,
      positions1: channel,
      normals1: normal,
      tangents: Float32Array.of(1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1),
      tangents1: tangent,
      extraMorphTargets: extra,
    }),
  );
  g.setAttribute("uv", new F.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
  expect(g.native.positions1).toBe(channel);
  expect(g.native.normals1).toBe(normal);
  expect(g.native.tangents1).toBe(tangent);
  expect(g.native.extraMorphTargets).toBe(extra);
  g.dispose();
});

it("does not clear another wrapper's authored palette when reading the same native object", () => {
  const owner = new F.BufferGeometry().setAttribute("position", xyz(0, 0, 0));
  owner.morphAttributes.position = [xyz(3, 0, 0)];
  const source = owner.native;
  const view = new F.BufferGeometry(source);
  const first = source.version;
  expect(view.native.version).toBe(first);
  expect(view.native.positions1[0]).toBe(3);
  owner.morphAttributes.position[0].setX(0, 5);
  const second = owner.native.version;
  view.computeBoundingBox();
  expect(view.boundingBox.max.x).toBe(5);
  expect(view.native.version).toBe(second);
  owner.morphAttributes = {};
  expect(owner.native.positions1).toBeUndefined();
  view.computeBoundingBox();
  expect(view.boundingBox.max.x).toBe(0);
  owner.dispose();
});

it("includes relative morph offsets beyond the GPU palette and invalidates bounds on replacement", () => {
  const g = new F.BufferGeometry().setAttribute(
    "position",
    xyz(0, 1, 0, 2, -1, 0),
  );
  g.morphTargetsRelative = true;
  g.morphAttributes.position = Array.from({ length: 5 }, () =>
    xyz(0, 0, 0, 0, 0, 0),
  );
  g.morphAttributes.position[0].setX(0, -6);
  g.morphAttributes.position[4].setZ(1, 4);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  expect(g.boundingBox.min.toArray()).toEqual([-6, -1, 0]);
  expect(g.boundingBox.max.toArray()).toEqual([2, 1, 4]);
  expect(g.boundingSphere.center.toArray()).toEqual([-2, 0, 2]);
  expect(g.boundingSphere.radius).toBeCloseTo(Math.sqrt(21), 12);
  g.center();
  expect(g.boundingSphere.center.toArray()).toEqual([0, 0, 0]);
  expect(g.morphAttributes.position[0].getX(0)).toBe(-6);
  g.morphAttributes.position.length = 1;
  g.translate(0, 0, 10);
  expect(g.native.positions1[2]).toBe(8);
  expect(g.boundingBox.max.z).toBe(8);
  g.morphAttributes = {};
  g.setFromPoints([
    { x: 2, y: 4 },
    { x: 6, y: 9 },
  ]);
  expect(g.boundingBox.max.y).toBe(9);
  g.setAttribute("position", xyz(1, 2, 3));
  expect(g.boundingBox).toBeNull();
  expect(g.boundingSphere).toBeNull();
  g.deleteAttribute("position");
  g.computeBoundingBox();
  g.computeBoundingSphere();
  expect(g.boundingBox.isEmpty()).toBe(true);
  expect(g.boundingSphere.isEmpty()).toBe(true);
  g.dispose();
});

it("bounds malformed palettes before visiting targets", () => {
  const g = new F.BufferGeometry().setAttribute("position", xyz(1, 2, 3));
  g.morphAttributes.position = [xyz(1, 2, 3, 4, 5, 6)];
  expect(() => g.computeBoundingBox()).toThrow(/XYZ/);
  g.morphAttributes.position = [xyz(NaN, 0, 0)];
  expect(() => g.computeBoundingSphere()).toThrow(/finite/);
  g.morphAttributes.position = new Array(2049);
  expect(() => g.computeBoundingSphere()).toThrow(/too many/i);
  g.dispose();
});

it("preserves baked primitive vertices across wireframe regeneration, cloning and Object JSON", () => {
  const g = new F.BoxGeometry(2, 4, 6);
  const original = g.wireframe();
  g.translate(5, 6, 7);
  expect(g.wireframe()).not.toBe(original);
  expect(original.disposed).toBe(true);
  const copy = g.clone();
  const record = copy.toJSON();
  expect(record.type).toBe("BufferGeometry");
  const reloaded = new F.BufferGeometryLoader().parse(record);
  expect(reloaded.native.positions).toEqual(g.native.positions);
  expect(reloaded.groups).toEqual(g.groups);
  const fresh = new F.BoxGeometry();
  expect(fresh.toJSON().type).toBe("BoxGeometry");
  fresh.dispose();
  g.dispose();
  copy.dispose();
  reloaded.dispose();
});

it.each([false, true])(
  "replays r187 grouped tangent generation (authored %s)",
  (authored) => {
    const g = new F.BufferGeometry()
      .setAttribute(
        "position",
        xyz(0, 0, 0, 1, 0, 0, 0, 1, 0, -1, 0, 0, 0, -1, 0, 2, 1, 0),
      )
      .setAttribute(
        "normal",
        xyz(...Array.from({ length: 18 }, (_, i) => +(i % 3 === 2))),
      )
      .setAttribute(
        "uv",
        new F.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1], 2),
      )
      .setIndex([0, 1, 2, 0, 2, 5, 0, 3, 4]);
    const prior = new F.Float32BufferAttribute(
      Array.from({ length: 24 }, (_, i) => (i % 4 === 3 ? -1 : 0.5)),
      4,
    );
    if (authored) g.setAttribute("tangent", prior);
    const native = g.native;
    g.setDrawRange(0, 0);
    for (const start of [6, 0, 6]) g.addGroup(start, 3);
    g.computeTangents();
    if (authored) expect(g.attributes.tangent).toBe(prior);
    expect(native.tangents).toEqual(
      reference("grouped-tangents-reference")("authored=" + authored),
    );
    expect(g.attributes.tangent.array).toEqual(native.tangents);
    g.dispose();
  },
);

it("dispatches wide-line transforms to endpoints and preserves clone bounds", () => {
  const line = new LineSegmentsGeometry().setPositions([3, 1, 2, 5, 1, 2]);
  const template = line.attributes.position.array.slice();
  line.center().scale(2, 1, 1);
  expect(line.endpoints).toEqual(Float32Array.of(-2, 0, 0, 2, 0, 0));
  expect(line.attributes.position.array).toEqual(template);
  const copy = line.clone();
  copy.translate(3, 0, 0);
  expect(line.boundingBox.min.x).toBe(-2);
  expect(copy.boundingBox.min.x).toBe(1);
  line.dispose();
  copy.dispose();
});

it("clones projected vertices and optional normals independently", () => {
  const p = new F.Vector3(3, 1, 2),
    n = new F.Vector3(0, 0, 1);
  const vertex = new DecalVertex(p, n);
  expect(vertex.position).toBe(p);
  const copy = vertex.clone();
  copy.position.x = 9;
  copy.normal.y = 2;
  expect(p.x).toBe(3);
  expect(n.y).toBe(0);
  expect(new DecalVertex(p).clone().normal).toBeNull();
});
