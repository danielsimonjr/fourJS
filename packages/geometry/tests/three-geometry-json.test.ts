import { expect, it } from "vitest";
import {
  parseThreeBufferGeometry,
  setGeometryInstanceCount,
  setMorphColorTargets,
  BufferAttribute,
  planeGeometry,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

// Three r187 buffer usage constants.
const StaticDrawUsage = 35044;
const DynamicDrawUsage = 35048;
const StreamDrawUsage = 35040;

it("imports a serialized indexed r187 geometry with interleaved buffers, custom data, material ranges and sphere", () => {
  const { data, oracle } = reference("indexed geometry");
  const result = parseThreeBufferGeometry(data),
    g = result.geometry;
  expect(result.name).toBe(oracle.name);
  expect(result.userData).toEqual(oracle.userData);
  expect(result.boundingSphere).toEqual(oracle.boundingSphere);
  expect(g.groups).toEqual(oracle.groups);
  expect(g.indices).toEqual(oracle.index);
  expect(g.normals).toEqual(new Float32Array([0, 1, 0, 1, 0, 0, 0, 0, 1]));
  expect(g.uvs).toEqual(new Float32Array([0.25, 0.5, 0.5, 0.75, 1, 0]));
  expect(g.colors?.[2]).toBeCloseTo(oracle.blue);
  expect(g.colors?.[3]).toBe(1);
  expect(g.getAttribute("pressure")?.getX(0)).toBe(-1);
  expect(g.getAttribute("pressure")?.array).toEqual(oracle.pressure);
});
it.each([true, false])(
  "converts morph poses to native absolute streams (relative=%s)",
  (relative) => {
    const { data, x } = reference(`morph poses, relative ${relative}`);
    const result = parseThreeBufferGeometry(data);
    expect(result.geometry.indices).toBeUndefined();
    expect(result.geometry.positions1?.[3]).toBe(relative ? 2 : 1);
    expect(result.geometry.extraMorphTargets![0].positions[3]).toBe(
      x + (relative ? 1 : 0),
    );
  },
);
it("expands serialized instance divisors and preserves finite and unlimited instance counts", () => {
  const source = reference("instance divisors");
  const result = parseThreeBufferGeometry(source);
  expect(result.instanceCount).toBe(3);
  expect(result.geometry.drawRange.instanceCount).toBe(3);
  expect(result.geometry.clone().drawRange.instanceCount).toBe(3);
  expect(result.geometry.getAttribute("offset")?.rate).toBe("instance");
  // Two source values with an r187 meshPerAttribute of two.
  expect(result.geometry.getAttribute("offset")?.array).toEqual(
    Uint16Array.of(2, 2, 4, 4),
  );
  for (const invalid of [-1, 1.5, NaN]) {
    expect(() => {
      setGeometryInstanceCount(result.geometry, invalid);
    }).toThrow(RangeError);
  }
  expect(result.geometry.drawRange.instanceCount).toBe(3);
  source.instanceCount = null;
  expect(parseThreeBufferGeometry(source).instanceCount).toBe(Infinity);
});
it("reads fixed skin, tangent, secondary UV and RGBA streams", () => {
  const g = parseThreeBufferGeometry(reference("skinned triangle")).geometry;
  expect(g.colors?.[3]).toBe(0.5);
  expect(g.uvs1?.[5]).toBe(1);
  expect(g.joints?.[0]).toBe(7);
  expect(g.normals1?.[2]).toBe(2);
  expect(g.weights?.[0]).toBe(1);
  expect(g.tangents?.[3]).toBe(-1);
});
it("rejects missing data, unsafe expansion and malformed layouts", () => {
  const source = reference("triangle");
  // r187 serializes a box as its constructor parameters.
  expect(() => parseThreeBufferGeometry(reference("box parameters"))).toThrow();
  expect(() =>
    parseThreeBufferGeometry(source, { maximumDecodedBytes: 4 }),
  ).toThrow(/maximumDecodedBytes/);
  for (const extra of [
    { type: "Float64Array", itemSize: 1, array: [1, 2, 3] },
    { type: "Uint8Array", itemSize: 1, array: [999] },
    { type: "Float32Array", itemSize: 1, array: [Infinity] },
    {
      type: "Float32Array",
      itemSize: 1,
      array: [2],
      isInstancedBufferAttribute: true,
      meshPerAttribute: 0,
    },
    {
      isInterleavedBufferAttribute: true,
      itemSize: 1,
      data: "missing",
      offset: 0,
    },
    { type: "Float32Array", itemSize: 5, array: [1, 2, 3, 4, 5] },
  ])
    expect(() =>
      parseThreeBufferGeometry({
        data: { attributes: { ...source.data!.attributes, extra } },
      }),
    ).toThrow();
  expect(() =>
    parseThreeBufferGeometry({
      data: { ...source.data, groups: [{ start: -1, count: 3 }] },
    }),
  ).toThrow();
  expect(() =>
    parseThreeBufferGeometry({
      data: { ...source.data, boundingSphere: { center: [0], radius: 0 } },
    }),
  ).toThrow();
});
it("retains custom source names that require a shader alias", () => {
  const g = parseThreeBufferGeometry(reference("custom names")).geometry;
  expect(g.getAttribute("custom1")?.semantic).toBe("_TEMPERATURE");
  expect(g.getAttribute("custom1")?.getX(2)).toBe(40);
});
it("retains the rate and divisor of an interleaved instance buffer", () => {
  const a = parseThreeBufferGeometry(
    reference("interleaved instances"),
  ).geometry.getAttribute("phase");
  expect(a?.rate).toBe("instance");
  expect(a?.array).toEqual(new Float32Array([10, 10, 10, 20, 20, 20]));
});

it("preserves aligned normalized RGB morphs, their convention, and an existing attribute with the same candidate name", () => {
  const geometry = parseThreeBufferGeometry(reference("RGB morphs")).geometry;
  const clone = geometry.toNonIndexed(),
    name = geometry.morphColors!.names[0];
  try {
    expect(name).toBe("fourMorphColor1");
    expect(geometry.getAttribute("fourMorphColor0")?.getX(0)).toBe(1);
    expect(clone.morphColors?.relative).toBe(true);
    expect(clone.getAttribute(name)?.getX(0)).toBeCloseTo(45 / 255);
    expect(geometry.getAttribute(name)?.getX(0)).toBeCloseTo(5 / 255);
  } finally {
    clone.dispose();
    geometry.dispose();
  }
});

it("replaces color poses atomically and validates relative or absolute color layouts", () => {
  const geo = planeGeometry();
  const rgb = new BufferAttribute(new Float32Array(geo.vertexCount * 3), 3);
  const rgba = new BufferAttribute(new Float32Array(geo.vertexCount * 4), 4);
  setMorphColorTargets(geo, [rgb]);
  for (const poses of [
    [rgb, rgba],
    [rgb, rgb, rgb, rgb, rgb],
    [new BufferAttribute(new Float32Array(3), 3)],
    [new BufferAttribute(new Float32Array(geo.vertexCount), 1)],
    [new BufferAttribute(rgb.array, 3, false, "instance")],
  ])
    expect(() => setMorphColorTargets(geo, poses)).toThrow();
  expect(geo.getAttribute(geo.morphColors!.names[0])).toBe(rgb);
  setMorphColorTargets(geo, [rgba], true);
  expect(geo.getAttribute(geo.morphColors!.names[0])).toBe(rgba);
  setMorphColorTargets(geo, []);
  expect(geo.morphColors).toBeUndefined();
  geo.dispose();
  expect(() => setMorphColorTargets(geo, [])).toThrow();
  const data = reference("five color morphs");
  expect(() => parseThreeBufferGeometry(data)).toThrow(/morph/);
});

it("imports r187 clamped bytes from packed and interleaved attributes", () => {
  const { data, oracle } = reference("clamped bytes");
  const { geometry } = parseThreeBufferGeometry(data);
  const weight = geometry.getAttribute("weight")!;
  expect(weight.array).toBeInstanceOf(Uint8Array);
  for (let i = 0; i < 3; i++) {
    expect(weight.getX(i)).toBe(oracle[i].weight);
    for (let c = 0; c < 3; c++) {
      expect(geometry.colors![4 * i + c]).toBeCloseTo(oracle[i].color[c], 6);
    }
  }
  data.data.attributes.color.array[0] = 256;
  expect(() => parseThreeBufferGeometry(data)).toThrow(
    /outside geometry attribute storage/,
  );
});

it("keeps per-stream WebGL usage when deinterleaving and cloning", () => {
  const { geometry } = parseThreeBufferGeometry(reference("usage hints"));
  const clone = geometry.clone();
  expect(clone.webglUsage?.normals).toBe(StreamDrawUsage);
  expect(clone.webglUsage?.positions).toBe(StaticDrawUsage);
  expect(clone.getAttribute("weight")?.webglUsage).toBe(StreamDrawUsage);
  geometry.dispose();
  clone.dispose();
});
it("rejects unsupported usage hints before upload", () => {
  const data = reference("triangle");
  data.data.attributes.position.usage = 0x88e3;
  expect(() => parseThreeBufferGeometry(data)).toThrow(/buffer usage/);
});
it("selects the primary UV hint for a shared allocation regardless of JSON order", () => {
  const data = reference("shared UV hints");
  const first = parseThreeBufferGeometry(data).geometry;
  expect(first.webglUsage?.uvs).toBe(StreamDrawUsage);
  delete data.data.attributes.uv.usage;
  const second = parseThreeBufferGeometry(data).geometry;
  expect(second.webglUsage?.uvs).toBe(DynamicDrawUsage);
  first.dispose();
  second.dispose();
});
