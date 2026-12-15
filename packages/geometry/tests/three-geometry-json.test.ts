import { expect, it } from "vitest";
import * as THREE from "three";
import {
  parseThreeBufferGeometry,
  setGeometryInstanceCount,
  setMorphColorTargets,
  BufferAttribute,
  planeGeometry,
} from "../src/index.js";

function triangle() {
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
  );
  return g;
}
it("imports a serialized indexed r187 geometry with interleaved buffers, custom data, material ranges and sphere", () => {
  const original = triangle(),
    buffer = new THREE.InterleavedBuffer(
      new Float32Array([0, 1, 0, 0.25, 0.5, 1, 0, 0, 0.5, 0.75, 0, 0, 1, 1, 0]),
      5,
    );
  original.setAttribute(
    "normal",
    new THREE.InterleavedBufferAttribute(buffer, 3, 0),
  );
  original.setAttribute(
    "uv",
    new THREE.InterleavedBufferAttribute(buffer, 2, 3),
  );
  original.setAttribute(
    "color",
    new THREE.Uint8BufferAttribute(
      [255, 0, 128, 0, 255, 0, 64, 0, 255],
      3,
      true,
    ),
  );
  original.setAttribute(
    "pressure",
    new THREE.Int16BufferAttribute([-32768, 10, 32767], 1, true),
  );
  original.setIndex([0, 2, 1]);
  original.addGroup(0, 3, 2);
  original.name = "sample";
  original.userData = { source: "oracle" };
  original.computeBoundingSphere();
  const data = JSON.parse(JSON.stringify(original.toJSON()));
  const oracle = new THREE.BufferGeometryLoader().parse(data);
  const result = parseThreeBufferGeometry(data),
    g = result.geometry;
  expect(result.name).toBe(oracle.name);
  expect(result.userData).toEqual(oracle.userData);
  expect(result.boundingSphere).toEqual(oracle.boundingSphere!.toJSON());
  expect(g.groups).toEqual(oracle.groups);
  expect(g.indices).toEqual(oracle.index!.array);
  expect(g.normals).toEqual(new Float32Array([0, 1, 0, 1, 0, 0, 0, 0, 1]));
  expect(g.uvs).toEqual(new Float32Array([0.25, 0.5, 0.5, 0.75, 1, 0]));
  expect(g.colors?.[2]).toBeCloseTo(oracle.getAttribute("color").getZ(0));
  expect(g.colors?.[3]).toBe(1);
  expect(g.getAttribute("pressure")?.getX(0)).toBe(-1);
  expect(g.getAttribute("pressure")?.array).toEqual(
    oracle.getAttribute("pressure").array,
  );
});
it.each([true, false])(
  "converts morph poses to native absolute streams (relative=%s)",
  (relative) => {
    const original = triangle(),
      base = original.getAttribute("position");
    original.morphTargetsRelative = relative;
    original.morphAttributes.position = [base.clone(), base.clone()];
    original.morphAttributes.position[1].setX(1, 4);
    const data = original.toJSON(),
      result = parseThreeBufferGeometry(data);
    const reference = new THREE.BufferGeometryLoader().parse(data);
    expect(result.geometry.indices).toBeUndefined();
    expect(result.geometry.positions1?.[3]).toBe(relative ? 2 : 1);
    expect(result.geometry.extraMorphTargets![0].positions[3]).toBe(
      reference.morphAttributes.position![1].getX(1) + (relative ? 1 : 0),
    );
  },
);
it("expands serialized instance divisors and preserves finite and unlimited instance counts", () => {
  const original = new THREE.InstancedBufferGeometry();
  original.setAttribute("position", triangle().getAttribute("position"));
  original.setAttribute(
    "offset",
    new THREE.InstancedBufferAttribute(new Uint16Array([2, 4]), 1, false, 2),
  );
  original.instanceCount = 3;
  const source = JSON.parse(JSON.stringify(original.toJSON()));
  const result = parseThreeBufferGeometry(source);
  expect(result.instanceCount).toBe(3);
  expect(result.geometry.drawRange.instanceCount).toBe(original.instanceCount);
  expect(result.geometry.clone().drawRange.instanceCount).toBe(
    original.clone().instanceCount,
  );
  expect(result.geometry.getAttribute("offset")?.rate).toBe("instance");
  const attr = original.getAttribute(
    "offset",
  ) as THREE.InstancedBufferAttribute;
  expect(result.geometry.getAttribute("offset")?.array).toEqual(
    Uint16Array.from({ length: attr.count * attr.meshPerAttribute }, (_, i) =>
      attr.getX(Math.floor(i / attr.meshPerAttribute)),
    ),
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
  const original = triangle();
  const normals = new THREE.Float32BufferAttribute(
    [0, 0, 1, 0, 0, 1, 0, 0, 1],
    3,
  );
  original.setAttribute("normal", normals);
  original.setAttribute(
    "tangent",
    new THREE.Float32BufferAttribute(
      [1, 0, 0, -1, 1, 0, 0, -1, 1, 0, 0, -1],
      4,
    ),
  );
  original.setAttribute(
    "skinWeight",
    new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4),
  );
  original.setAttribute(
    "skinIndex",
    new THREE.Uint16BufferAttribute(new Uint16Array(12).fill(7), 4),
  );
  original.setAttribute(
    "uv1",
    new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 1], 2),
  );
  original.setAttribute(
    "color",
    new THREE.Float32BufferAttribute(new Float32Array(12).fill(0.5), 4),
  );
  original.morphAttributes.normal = [normals.clone()];
  original.morphTargetsRelative = true;
  const g = parseThreeBufferGeometry(original.toJSON()).geometry;
  expect(g.colors?.[3]).toBe(0.5);
  expect(g.uvs1?.[5]).toBe(1);
  expect(g.joints?.[0]).toBe(7);
  expect(g.normals1?.[2]).toBe(2);
  expect(g.weights?.[0]).toBe(1);
  expect(g.tangents?.[3]).toBe(-1);
});
it("rejects missing data, unsafe expansion and malformed layouts", () => {
  const json = triangle().toJSON();
  expect(() =>
    parseThreeBufferGeometry(new THREE.BoxGeometry().toJSON()),
  ).toThrow();
  expect(() =>
    parseThreeBufferGeometry(json, { maximumDecodedBytes: 4 }),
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
        data: { attributes: { ...json.data!.attributes, extra } },
      }),
    ).toThrow();
  expect(() =>
    parseThreeBufferGeometry({
      data: { ...json.data, groups: [{ start: -1, count: 3 }] },
    }),
  ).toThrow();
  expect(() =>
    parseThreeBufferGeometry({
      data: { ...json.data, boundingSphere: { center: [0], radius: 0 } },
    }),
  ).toThrow();
});
it("retains custom source names that require a shader alias", () => {
  const original = triangle();
  original.setAttribute(
    "_TEMPERATURE",
    new THREE.Int8BufferAttribute([20, 30, 40], 1),
  );
  original.setAttribute(
    "custom0",
    new THREE.Float32BufferAttribute([1, 2, 3], 1),
  );
  const g = parseThreeBufferGeometry(original.toJSON()).geometry;
  expect(g.getAttribute("custom1")?.semantic).toBe("_TEMPERATURE");
  expect(g.getAttribute("custom1")?.getX(2)).toBe(40);
});
it("retains the rate and divisor of an interleaved instance buffer", () => {
  const original = new THREE.InstancedBufferGeometry();
  original.setAttribute("position", triangle().getAttribute("position"));
  const offsets = new THREE.InstancedInterleavedBuffer(
    new Float32Array([1, 10, 2, 20]),
    2,
    3,
  );
  original.setAttribute(
    "phase",
    new THREE.InterleavedBufferAttribute(offsets, 1, 1),
  );
  const a = parseThreeBufferGeometry(original.toJSON()).geometry.getAttribute(
    "phase",
  );
  expect(a?.rate).toBe("instance");
  expect(a?.array).toEqual(new Float32Array([10, 10, 10, 20, 20, 20]));
});

it("preserves aligned normalized RGB morphs, their convention, and an existing attribute with the same candidate name", () => {
  const source = triangle();
  source.setIndex([2, 0, 1]);
  source.setAttribute(
    "fourMorphColor0",
    new THREE.Float32BufferAttribute([1, 2, 3], 1),
  );
  source.morphAttributes.color = [
    new THREE.Uint8BufferAttribute(
      [5, 10, 20, 15, 25, 35, 45, 55, 65],
      3,
      true,
    ),
  ];
  source.morphTargetsRelative = true;
  const geometry = parseThreeBufferGeometry(source.toJSON()).geometry;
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
    source.dispose();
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
  const source = triangle();
  source.morphAttributes.color = Array.from(
    { length: 5 },
    () => new THREE.Float32BufferAttribute(new Float32Array(9), 3),
  );
  expect(() => parseThreeBufferGeometry(source.toJSON())).toThrow(/morph/);
  source.dispose();
});

it("imports r187 clamped bytes from packed and interleaved attributes", () => {
  const original = triangle();
  original.setAttribute(
    "color",
    new THREE.Uint8ClampedBufferAttribute(
      [-1, 128, 320, 255, 0, 64, 0, 255, 0],
      3,
      true,
    ),
  );
  const buffer = new THREE.InterleavedBuffer(
    new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 128, 0, 0, 0, 1]),
    4,
  );
  original.setAttribute(
    "weight",
    new THREE.InterleavedBufferAttribute(buffer, 1, 3),
  );
  const data = JSON.parse(JSON.stringify(original.toJSON()));
  const oracle = new THREE.BufferGeometryLoader().parse(data);
  const { geometry } = parseThreeBufferGeometry(data);
  const weight = geometry.getAttribute("weight")!;
  expect(weight.array).toBeInstanceOf(Uint8Array);
  for (let i = 0; i < 3; i++) {
    expect(weight.getX(i)).toBe(oracle.getAttribute("weight").getX(i));
    for (let c = 0; c < 3; c++) {
      expect(geometry.colors![4 * i + c]).toBeCloseTo(
        oracle.getAttribute("color").getComponent(i, c),
        6,
      );
    }
  }
  data.data.attributes.color.array[0] = 256;
  expect(() => parseThreeBufferGeometry(data)).toThrow(
    /outside geometry attribute storage/,
  );
});

it("keeps per-stream WebGL usage when deinterleaving and cloning", () => {
  const ref = triangle();
  const data = new THREE.InterleavedBuffer(new Float32Array(12), 4).setUsage(
    THREE.StreamDrawUsage,
  );
  ref.setAttribute("normal", new THREE.InterleavedBufferAttribute(data, 3, 0));
  ref.setAttribute("weight", new THREE.InterleavedBufferAttribute(data, 1, 3));
  const { geometry } = parseThreeBufferGeometry(
    JSON.parse(JSON.stringify(ref.toJSON())),
  );
  const clone = geometry.clone();
  expect(clone.webglUsage?.normals).toBe(THREE.StreamDrawUsage);
  expect(clone.webglUsage?.positions).toBe(THREE.StaticDrawUsage);
  expect(clone.getAttribute("weight")?.webglUsage).toBe(THREE.StreamDrawUsage);
  geometry.dispose();
  clone.dispose();
  ref.dispose();
});
it("rejects unsupported usage hints before upload", () => {
  const data = JSON.parse(JSON.stringify(triangle().toJSON()));
  data.data.attributes.position.usage = 0x88e3;
  expect(() => parseThreeBufferGeometry(data)).toThrow(/buffer usage/);
});
it("selects the primary UV hint for a shared allocation regardless of JSON order", () => {
  const ref = triangle();
  const secondary = new THREE.Float32BufferAttribute(
    new Float32Array(6),
    2,
  ).setUsage(THREE.DynamicDrawUsage);
  ref.setAttribute("uv1", secondary);
  ref.setAttribute(
    "uv",
    new THREE.Float32BufferAttribute(new Float32Array(6), 2).setUsage(
      THREE.StreamDrawUsage,
    ),
  );
  const data = JSON.parse(JSON.stringify(ref.toJSON()));
  const first = parseThreeBufferGeometry(data).geometry;
  expect(first.webglUsage?.uvs).toBe(THREE.StreamDrawUsage);
  delete data.data.attributes.uv.usage;
  const second = parseThreeBufferGeometry(data).geometry;
  expect(second.webglUsage?.uvs).toBe(THREE.DynamicDrawUsage);
  first.dispose();
  second.dispose();
  ref.dispose();
});
