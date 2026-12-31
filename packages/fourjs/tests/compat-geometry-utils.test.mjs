import { afterEach, beforeEach, expect, it } from "vitest";
import { liveGeometryCount, setMorphColorTargets } from "@fourjs/geometry";
import { MorphWeights } from "@fourjs/scene";
import * as F from "../src/compat/three.js";
import * as U from "../src/compat/addons/utils/BufferGeometryUtils.js";

let initial;
const resources = [];
function own(resource) {
  resources.push(resource);
  return resource;
}
beforeEach(() => {
  initial = liveGeometryCount();
});
afterEach(() => {
  for (const resource of resources.splice(0).reverse()) resource.dispose();
  expect(liveGeometryCount()).toBe(initial);
});
const floats = (array, size = 3) => new F.Float32BufferAttribute(array, size);
const bytes = (array, size = 1) =>
  new F.Uint8BufferAttribute(array, size, true);
function triangle(g = own(new F.BufferGeometry())) {
  return g.setAttribute("position", floats([0, 0, 0, 1, 0, 0, 0, 1, 0]));
}

it("keeps signed normalized words, padding, usage and shared field identity on unpack", () => {
  const data = new F.InterleavedBuffer(
    new Int8Array([33, -128, 127, 44, 32, -1, 20, 44, 31, 127, 0, 44]),
    4,
  ).setUsage(F.DynamicDrawUsage);
  const field = new F.InterleavedBufferAttribute(data, 2, 1, true);
  field.name = "sample";
  const pair = U.interleaveAttributes([
    field,
    new F.Int8BufferAttribute([1, 2, 3], 1),
  ]);
  const [a, b] = pair;
  expect(a.data).toBe(b.data);
  expect(a.data.usage).toBe(F.DynamicDrawUsage);
  expect([...a.array]).toEqual([-128, 127, 1, -1, 20, 2, 127, 0, 3]);
  expect(a.getX(0)).toBe(-1);
  expect(b.getX(2)).toBe(3);
  const g = triangle()
    .setAttribute("uv", a)
    .setAttribute("alias", a)
    .setAttribute("choice", b);
  U.deinterleaveGeometry(g);
  expect(g.attributes.uv).toBe(g.attributes.alias);
  expect(g.attributes.uv).toMatchObject({
    name: "sample",
    normalized: true,
    usage: F.DynamicDrawUsage,
  });
  const detached = U.deinterleaveAttribute(a);
  expect([...detached.array]).toEqual([-128, 127, -1, 20, 127, 0]);
  a.setY(1, 0);
  expect(g.attributes.uv.array).toEqual(detached.array);
  expect(g.native.uvs[3]).toBeCloseTo(20 / 127);
  expect(U.estimateBytesUsed(g.setIndex([0, 1, 2]))).toBe(36 + 6 + 6 + 3 + 6);
});

it("reorders tuples from packed, clamped and strided inputs with independent storage", () => {
  const a = new F.Uint8ClampedBufferAttribute([12, 255, 60, 80], 2, true);
  const clone = U.deepCloneAttribute(a);
  const mapped = U.remapAttribute(a, [1, 0, 1]);
  expect(mapped.array).toEqual(
    new Uint8ClampedArray([60, 80, 12, 255, 60, 80]),
  );
  clone.setX(0, 1);
  expect(a.array[0]).toBe(12);
  const [field] = U.interleaveAttributes([a]);
  const order = new F.Uint16BufferAttribute([1, 0], 1);
  expect(U.remapAttribute(field, order).array).toEqual(
    new Uint8ClampedArray([60, 80, 12, 255]),
  );
  expect(U.mergeAttributes([field, a]).array).toEqual(
    new Uint8ClampedArray([...a.array, ...a.array]),
  );
  const half = new F.Float16BufferAttribute([0x3c00, 0xc000], 1);
  const repeated = U.mergeAttributes([half, half]);
  expect(repeated.getX(3)).toBe(-2);
  expect(repeated).toBeInstanceOf(F.Float16BufferAttribute);
  expect(U.interleaveAttributes([half])).toBeNull();
  expect(U.mergeAttributes([half, order])).toBeNull();
  expect(U.mergeAttributes([])).toBeNull();
  expect(U.interleaveAttributes([])).toBeNull();
  expect(U.interleaveAttributes([a, half])).toBeNull();
  expect(U.interleaveAttributes([bytes([1]), bytes([1, 2])])).toBeNull();
  expect(() => U.remapAttribute(a, [-1])).toThrow(/index/);
  expect(() => U.remapAttribute(field, [2])).toThrow(/index/);
  expect(() => U.remapAttribute(field, bytes([0]))).toThrow(/scalar/);
  expect(() => U.remapAttribute(field, { length: 2 ** 30 })).toThrow(/64 MiB/);
});

it("retains instance divisors while merging geometry and rejects incompatible instance values", () => {
  const instance = (v, n = 2) =>
    new F.InstancedBufferAttribute(new Float32Array(v), 1, false, n);
  const a = instance([1, 2]);
  const b = instance([3, 4]);
  const [field, extra] = U.interleaveAttributes([a, b]);
  expect(field.data).toBeInstanceOf(F.InstancedInterleavedBuffer);
  expect(field.data.meshPerAttribute).toBe(2);
  expect(U.remapAttribute(extra, [1, 0])).toMatchObject({
    meshPerAttribute: 2,
    array: new Float32Array([4, 3]),
  });
  expect(U.mergeAttributes([field, b]).meshPerAttribute).toBe(2);
  expect(U.interleaveAttributes([a, instance([2, 3], 1)])).toBeNull();
  const g = triangle(own(new F.InstancedBufferGeometry())).setAttribute(
    "shading",
    field,
  );
  g.instanceCount = 3;
  const joined = own(U.mergeGeometries([g, g]));
  expect(joined).toBeInstanceOf(F.InstancedBufferGeometry);
  expect(joined.instanceCount).toBe(3);
  expect(joined.getAttribute("shading")).toMatchObject({
    count: 2,
    meshPerAttribute: 2,
  });
  expect([...joined.native.getAttribute("shading").array]).toEqual([
    1, 1, 2, 2,
  ]);
  const welded = own(U.mergeVertices(joined));
  expect(welded.attributes.shading.meshPerAttribute).toBe(2);
  const other = triangle(own(new F.InstancedBufferGeometry())).setAttribute(
    "shading",
    b,
  );
  other.instanceCount = 3;
  expect(U.mergeGeometries([g, other])).toBeNull();
});

it("joins indexed geometry with groups, welds equal tuples and retains packed RGB seams", () => {
  const a = triangle()
    .setIndex([2, 0, 1])
    .setAttribute("color", bytes([255, 0, 0, 0, 255, 0, 0, 0, 255], 3));
  const b = triangle()
    .setIndex([0, 1, 2])
    .setAttribute("color", bytes([255, 0, 0, 0, 250, 0, 0, 0, 255], 3));
  const both = own(U.mergeGeometries([a, b], true));
  expect([...both.index.array]).toEqual([2, 0, 1, 3, 4, 5]);
  expect(both.groups).toEqual([
    { start: 0, count: 3, materialIndex: 0 },
    { start: 3, count: 3, materialIndex: 1 },
  ]);
  const welded = own(U.mergeVertices(both, 0));
  expect([...welded.index.array]).toEqual([0, 1, 2, 1, 3, 0]);
  expect(welded.attributes.color.array).toEqual(
    new Uint8Array([0, 0, 255, 255, 0, 0, 0, 255, 0, 0, 250, 0]),
  );
  expect(welded.native.colors[13]).toBeCloseTo(250 / 255);
  expect(welded.groups).toEqual(both.groups);
  expect(welded.attributes.position.count).toBe(4);
  expect(() => U.mergeVertices(both, NaN)).toThrow(/tolerance/);
  expect(U.mergeGeometries([])).toBeNull();
  expect(U.mergeGeometries([a, triangle()])).toBeNull();
  expect(U.mergeGeometries([a, triangle().setIndex([0, 1, 2])])).toBeNull();
  expect(
    U.mergeGeometries([
      a,
      b.setAttribute("color", floats(new Float32Array(9))),
    ]),
  ).toBeNull();
  expect(
    U.mergeGeometries([
      a,
      b
        .deleteAttribute("color")
        .setAttribute("norm", floats(new Float32Array(9))),
    ]),
  ).toBeNull();
});

it("groups visible primitives in place and preserves native-only morph data on rebuild", () => {
  const g = triangle();
  expect(U.mergeGroups(g)).toBe(g);
  g.native.positions1 = Float32Array.from(g.native.positions, (v) => v + 2);
  g.addGroup(0, 3, 4);
  g.addGroup(0, 3, 1);
  g.addGroup(0, 3, 4);
  expect(U.mergeGroups(g)).toBe(g);
  expect(g.index.array).toEqual(g.native.indices);
  expect([...g.index.array]).toEqual([0, 1, 2, 0, 1, 2, 0, 1, 2]);
  expect(g.groups).toEqual([
    { start: 0, count: 3, materialIndex: 1 },
    { start: 3, count: 6, materialIndex: 4 },
  ]);
  expect(g.native.positions1[0]).toBe(2);
  expect(U.mergeGeometries([g, triangle().setIndex([0, 1, 2])])).toBeNull();
});

it("converts implicit strips and indexed fans without altering the source order or groups", () => {
  const g = own(new F.BufferGeometry())
    .setAttribute("position", floats(new Float32Array(15)))
    .setAttribute("color", bytes(new Uint8Array(15), 3));
  g.addGroup(0, 5, 1);
  expect(U.toTrianglesDrawMode(g, F.TrianglesDrawMode)).toBe(g);
  const strip = own(U.toTrianglesDrawMode(g, F.TriangleStripDrawMode));
  expect([...strip.index.array]).toEqual([0, 1, 2, 3, 2, 1, 2, 3, 4]);
  expect(strip.groups).toEqual([]);
  expect(strip.native.mode).toBe("triangles");
  expect(g.groups.length).toBe(1);
  expect(g.index).toBeNull();
  g.setIndex([4, 3, 2, 1]);
  const fan = own(U.toTrianglesDrawMode(g, F.TriangleFanDrawMode));
  expect([...fan.index.array]).toEqual([4, 3, 2, 4, 2, 1]);
  expect([...g.index.array]).toEqual([4, 3, 2, 1]);
  expect(() => U.toTrianglesDrawMode(g, 8)).toThrow(/draw mode/);
  expect(() => U.mergeVertices(own(new F.BufferGeometry()))).toThrow(
    /position/,
  );
  expect(() => U.mergeVertices(g.setIndex([7, 0, 1]))).toThrow(/index/);
});

it("evaluates crease boundaries across indexed seams and retains independent packed colors", () => {
  const g = own(new F.BufferGeometry())
    .setAttribute("position", floats([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]))
    .setAttribute("color", bytes([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 3))
    .setIndex([0, 1, 2, 0, 3, 1]);
  const sharp = own(U.toCreasedNormals(g));
  const untouched = sharp.attributes.position;
  expect(sharp.index).toBeNull();
  expect(sharp.attributes.normal.getZ(0)).toBe(1);
  expect(sharp.attributes.normal.getY(3)).toBe(1);
  expect(sharp.attributes.color.getY(4)).toBeCloseTo(10 / 255);
  expect(g.hasAttribute("normal")).toBe(false);
  expect(U.toCreasedNormals(sharp, Math.PI)).toBe(sharp);
  expect(sharp.attributes.normal.getY(0)).toBeCloseTo(Math.SQRT1_2);
  expect(sharp.native.normals[2]).toBeCloseTo(Math.SQRT1_2);
  expect(sharp.attributes.position).toBe(untouched);
  expect(() => U.toCreasedNormals(g, -1)).toThrow(/angle/);
});

it("passes expanded tuples to MikkTSpace, flips glTF handedness once and replaces the geometry in place", () => {
  const g = own(new F.PlaneGeometry());
  const frames = Float32Array.from({ length: 24 }, (_, i) =>
    i % 4 === 0 || i % 4 === 3 ? 1 : 0,
  );
  const generator = {
    isReady: true,
    generateTangents(position, normal, uv) {
      expect([...position.slice(0, 9)]).toEqual([
        -0.5, 0.5, 0, -0.5, -0.5, 0, 0.5, 0.5, 0,
      ]);
      expect(normal.length).toBe(18);
      expect(uv.length).toBe(12);
      return frames;
    },
  };
  expect(U.computeMikkTSpaceTangents(g, generator)).toBe(g);
  expect(g.index).toBeNull();
  expect(g.getAttribute("tangent").getW(1)).toBe(-1);
  expect(g.native.tangents[3]).toBe(-1);
  expect(g.toJSON().data.attributes.tangent.array[3]).toBe(-1);
  expect(frames[3]).toBe(1);
  U.computeMikkTSpaceTangents(g, generator, false);
  expect(g.native.tangents).toEqual(frames);
});

it("rejects missing inputs and bad tangent generators without consuming indexed buffers", () => {
  const g = own(new F.PlaneGeometry());
  const original = g.native;
  for (const generator of [
    { isReady: false, generateTangents() {} },
    {},
    { generateTangents: () => [1, 2, 3, 4] },
    { generateTangents: () => new Float32Array(2) },
    { generateTangents: () => new Float32Array(24).fill(NaN) },
    {
      generateTangents() {
        throw new Error("Mikk error");
      },
    },
  ]) {
    expect(() => U.computeMikkTSpaceTangents(g, generator)).toThrow();
    expect(g.native).toBe(original);
    expect(g.native.tangents).toBeUndefined();
  }
  expect(() =>
    U.computeMikkTSpaceTangents(triangle(), { generateTangents() {} }),
  ).toThrow(/normals and UVs/);
});

it("samples native morphs before skinning and leaves bind streams and rendered wire geometry intact", () => {
  const g = triangle()
    .setAttribute("normal", floats([0, 0, 1, 0, 0, 1, 0, 0, 1]))
    .setAttribute(
      "skinIndex",
      new F.Uint16BufferAttribute(new Uint16Array(12), 4),
    )
    .setAttribute(
      "skinWeight",
      floats([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4),
    );
  g.native.positions1 = Float32Array.from(g.native.positions, (v, i) =>
    i % 3 === 0 ? v + 2 : v,
  );
  const bone = new F.Bone();
  const rig = own(new F.Skeleton([bone]));
  const mesh = own(new F.SkinnedMesh(g, own(new F.MeshBasicMaterial())));
  mesh.bind(rig);
  mesh.native.addComponent(new MorphWeights(1));
  mesh.native.morphTargetWeights[0] = 0.5;
  bone.position.set(0, 3, 1);
  const pose = U.computeMorphedAttributes(mesh);
  expect(pose.positionAttribute).toBe(g.attributes.position);
  expect(pose.normalAttribute).toBe(g.attributes.normal);
  expect([...pose.morphedPositionAttribute.array]).toEqual([
    1, 3, 1, 2, 3, 1, 1, 4, 1,
  ]);
  expect([...pose.morphedNormalAttribute.array]).toEqual([
    0, 0, 1, 0, 0, 1, 0, 0, 1,
  ]);
  mesh.material.wireframe = true;
  mesh.syncResources();
  const edge = mesh.native.bindGeometry;
  mesh.native.morphTargetWeights[0] = 1;
  expect(
    U.computeMorphedAttributes(mesh).morphedPositionAttribute.getX(0),
  ).toBe(2);
  expect(mesh.native.bindGeometry).toBe(edge);
  expect(pose.morphedPositionAttribute.getX(0)).toBe(1);
  expect(g.attributes.position.getX(0)).toBe(0);
});

it("omits unavailable normals and masks vertices outside the active draw range", () => {
  const g = triangle();
  g.setDrawRange(0, 2);
  const mesh = new F.Mesh(g, own(new F.MeshBasicMaterial()));
  const sampled = U.computeMorphedAttributes(mesh);
  expect(sampled.normalAttribute).toBeUndefined();
  expect(sampled.morphedNormalAttribute).toBeUndefined();
  expect(sampled.morphedPositionAttribute.array).toEqual(new Float32Array(9));
  g.setDrawRange(0, 3);
  expect(
    U.computeMorphedAttributes(mesh).morphedPositionAttribute.getX(1),
  ).toBe(1);
});

it("refuses GPU-only data before CPU access and counts a borrowed field strictly from metadata", () => {
  const gl = new F.GLBufferAttribute({}, 0x1401, 4, 1, 3, true);
  Object.defineProperty(gl, "array", {
    get() {
      throw Error("GPU handle was inspected");
    },
  });
  const g = triangle().setAttribute("paint", gl);
  expect(U.estimateBytesUsed(g)).toBe(48);
  for (const read of [
    () => U.deepCloneAttribute(gl),
    () => U.interleaveAttributes([gl]),
    () => U.mergeAttributes([gl]),
    () => U.remapAttribute(gl, [0]),
    () => U.mergeVertices(g),
    () => U.mergeGroups(g),
    () => U.mergeGeometries([g]),
    () => U.toCreasedNormals(g),
    () => U.toTrianglesDrawMode(g, F.TriangleFanDrawMode),
    () => U.deinterleaveGeometry(g),
  ])
    expect(read).toThrow(/GLBufferAttribute/);
});

it("bounds repeated merges before allocating an oversized destination", () => {
  const g = own(new F.BufferGeometry()).setAttribute(
    "position",
    floats(new Float32Array(3 * 1024)),
  );
  expect(() => U.mergeGeometries(Array(22000).fill(g))).toThrow(/256 MiB/);
  expect(() =>
    U.mergeAttributes(Array(5500).fill(g.attributes.position)),
  ).toThrow(/64 MiB/);
});

it("uses r187 signed bucket rounding for packed nonindexed geometry", () => {
  const g = triangle()
    .setAttribute("position", floats([-0.75, 0, 0, 0, 0, 0, 0.75, 0, 0]))
    .setAttribute(
      "color",
      bytes([255, 255, 255, 255, 255, 255, 255, 255, 255], 3),
    );
  g.name = "colors";
  const welded = own(U.mergeVertices(g, 1));
  expect([...welded.index.array]).toEqual([0, 0, 1]);
  expect(welded.name).toBe("colors");
  expect(welded.attributes.color.count).toBe(2);
  expect(welded.attributes.position.getX(0)).toBe(-0.75);
});

it("bakes tangent data for parametric inputs with custom copy implementations", () => {
  const g = own(new F.TubeGeometry(undefined, 3, 0.5, 3));
  const corners = g.index.count;
  U.computeMikkTSpaceTangents(g, {
    generateTangents() {
      return new Float32Array(corners * 4);
    },
  });
  expect(g.index).toBeNull();
  expect(g.attributes.tangent.count).toBe(corners);
  expect(g.toJSON().data.attributes.position.array.length).toBe(corners * 3);
});

it("keeps matching native color poses and rejects incompatible morph conventions", () => {
  function colorPose(relative) {
    const g = triangle();
    setMorphColorTargets(
      g.native,
      [floats(new Float32Array(9).fill(0.2))],
      relative,
    );
    return own(new F.BufferGeometry(g.native.clone()));
  }
  const abs = colorPose(false);
  const rel = colorPose(true);
  expect(U.mergeGeometries([abs, rel])).toBeNull();
  const merged = own(U.mergeGeometries([abs, abs]));
  expect(merged.native.morphColors.relative).toBe(false);
  const [name] = merged.native.morphColors.names;
  expect(merged.native.getAttribute(name).count).toBe(6);
});

it("disposes an intermediate weld if a custom field rejects the independent copy", () => {
  class BorrowedInstances extends F.InstancedBufferAttribute {
    clone() {
      throw new Error("Borrowed instance stream");
    }
  }
  const g = triangle().setAttribute(
    "layer",
    new BorrowedInstances(new Float32Array([1, 2]), 1, false, 2),
  );
  const original = g.native;
  expect(() => U.mergeVertices(g)).toThrow(/Borrowed instance/);
  expect(g.native).toBe(original);
  expect(original.disposed).toBe(false);
});
