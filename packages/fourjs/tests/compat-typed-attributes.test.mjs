import { expect, it, vi } from "vitest";
import { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import * as F from "../src/compat/three.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(
  new URL("../../geometry/tests/attribute-aliases.test.mjs", import.meta.url),
);

it.each([
  [Int8Array, F.Int8BufferAttribute],
  [Uint8Array, F.Uint8BufferAttribute],
  [Int16Array, F.Int16BufferAttribute],
  [Uint16Array, F.Uint16BufferAttribute],
  [Int32Array, F.Int32BufferAttribute],
  [Uint32Array, F.Uint32BufferAttribute],
  [Float32Array, F.Float32BufferAttribute],
])(
  "keeps %s storage and component conversion across copies",
  (Type, Attribute) => {
    for (const normalized of [false, true]) {
      const source = Type.of(0, 1, -1, 127);
      const a = new Attribute(source, 2, normalized);
      const expected = reference(`${Type.name} normalized=${normalized}`);
      expect(a).toBeInstanceOf(F.BufferAttribute);
      expect(a.array).toBeInstanceOf(Type);
      expect(a.array).not.toBe(source);
      expect(a.count).toBe(expected.count);
      expect([a.getX(1), a.getY(1)]).toEqual(expected.before);
      a.setXY(0, normalized ? 0.375 : 21, 1);
      expect(a.array).toEqual(expected.array);
      expect(a.getX(0)).toBe(expected.x);
      a.name = "mask";
      a.gpuType = 1013;
      a.semantic = "_MASK";
      const copy = a.clone();
      expect(copy).toBeInstanceOf(Attribute);
      expect(copy.semantic).toBe("_MASK");
      expect(copy.toJSON()).toEqual(a.toJSON());
      expect(copy.array).not.toBe(a.array);
      copy.set([0, 0, 0, 0]);
      expect(a.getX(0)).toBe(expected.x);
      expect(a.clone(Uint16Array.of(1, 0)).array.slice(2)).toEqual(
        a.array.slice(0, 2),
      );
    }
  },
);

it("preserves binary16 signs, subnormals, saturation and truncated words", () => {
  const a = new F.Float16BufferAttribute(8, 4);
  a.setXYZW(0, -0, 1.0009, 2 ** -24, Infinity).setXYZW(
    1,
    -0.50045,
    -70000,
    NaN,
    -Infinity,
  );
  expect(a.array).toBeInstanceOf(Uint16Array);
  expect(
    Array.from(a.array, (word, i) => (i === 6 ? word & 0x7fff : word)),
  ).toEqual([0x8000, 0x3c00, 1, 0x7bff, 0xb800, 0xfbff, 0x7e00, 0xfbff]);
  expect(a.getX(0)).toBe(-0);
  expect(a.getY(0)).toBe(1);
  expect(a.getZ(1)).toBeNaN();
  expect(a.getW(1)).toBe(-65504);
  expect(a.clone().native.isFloat16BufferAttribute).toBe(true);
  expect(a.toFloat32(2, 2)).toEqual(Float32Array.of(2 ** -24, 65504));
  expect(new F.Float16BufferAttribute([0], 1, true).setX(0, 0.5).getX(0)).toBe(
    32768 / 65535,
  );
  for (const [value, bits] of [
    [1.0009, 0x3c00],
    [-0.50045, 0xb800],
    [-0, 0x8000],
    [2 ** -24, 1],
    [70000, 0x7bff],
  ])
    expect(F.DataUtils.toHalfFloat(value)).toBe(bits);
  expect(F.DataUtils.fromHalfFloat(0x3c00)).toBe(1);
});

it("exposes a clamped editing view over native bytes and preserves upload metadata", () => {
  const a = new F.Uint8ClampedBufferAttribute([-4, 2.5, 300, 0], 2);
  expect(a).toBeInstanceOf(F.BufferAttribute);
  expect(a).not.toBeInstanceOf(F.Uint8BufferAttribute);
  expect(a.array).toEqual(Uint8ClampedArray.of(0, 2, 255, 0));
  a.setXY(1, -1.7, 300);
  expect(a.native.array).toBeInstanceOf(Uint8Array);
  expect(a.native.array).toEqual(Uint8Array.of(0, 2, 0, 255));
  expect(a.clone().array).toBeInstanceOf(Uint8ClampedArray);
  const version = a.version;
  a.array[1] = 300;
  a.needsUpdate = true;
  expect(a.version).toBeGreaterThan(version);
  expect(a.native.getY(0)).toBe(255);
  expect(() => a.setZ(0, 1)).toThrow(RangeError);
  const rgba = new F.Uint8ClampedBufferAttribute(4, 4).setXYZW(0, 1, 2, 3, 4);
  expect([rgba.getX(0), rgba.getY(0), rgba.getZ(0), rgba.getW(0)]).toEqual([
    1, 2, 3, 4,
  ]);
  expect(rgba.set([0], 3).toFloat32()).toEqual(Float32Array.of(1, 2, 3, 0));
  const normalized = new F.Uint8ClampedBufferAttribute(2, 2, true).setXY(
    0,
    0.5,
    1.2,
  );
  expect(normalized.array).toEqual(Uint8ClampedArray.of(128, 255));
  const g = new NativeGeometry({
    positions: new Float32Array(6),
    mode: "lines",
  });
  a.onUpload = vi.fn();
  a.uploadRangesSince = () => [{ start: 0, count: 1 }];
  a.attach(g, "mask");
  const stream = g.getAttribute("mask");
  expect(stream.onUpload).toBe(a.onUpload);
  expect(stream.uploadRangesSince).toBe(a.uploadRangesSince);
  g.dispose();
});

function triangle() {
  return new F.BufferGeometry()
    .setAttribute(
      "position",
      new F.Int16BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
    )
    .setAttribute("normal", new F.Int8BufferAttribute(9, 3, true))
    .setAttribute(
      "color",
      new F.Uint8ClampedBufferAttribute(
        [255, 0, 0, 0, 255, 0, 0, 0, 255],
        3,
        true,
      ),
    )
    .setAttribute(
      "uv",
      new F.Float16BufferAttribute([0, 0, 0x3c00, 0, 0, 0x3c00], 2),
    )
    .setAttribute("id", new F.Uint32BufferAttribute([1, 2, 3], 1))
    .setAttribute(
      "offset",
      new F.InstancedBufferAttribute(Uint8Array.of(1, 2, 3, 4), 2, false, 2),
    )
    .setIndex(new F.Uint8BufferAttribute([0, 1, 2], 1));
}

it("synchronizes packed, normalized, repeated and half-float edits without replacing native geometry", () => {
  const g = triangle(),
    native = g.native;
  expect(native.indices).toEqual(Uint16Array.of(0, 1, 2));
  expect(native.uvs).toEqual(Float32Array.of(0, 0, 1, 0, 0, 1));
  expect(native.getAttribute("offset").rate).toBe("instance");
  expect(native.getAttribute("offset").array).toEqual(
    Uint8Array.of(1, 2, 1, 2, 3, 4, 3, 4),
  );
  g.computeVertexNormals();
  g.normalizeNormals();
  expect(g.attributes.normal.array[2]).toBe(127);
  g.attributes.position.setX(1, 2);
  g.attributes.normal.setZ(0, -1);
  g.attributes.color.setY(0, 0.5);
  g.attributes.uv.setX(0, 0.25);
  g.attributes.offset.setXY(0, 9, 8);
  g.index.setX(0, 2);
  expect(g.native).toBe(native);
  expect(native.positions[3]).toBe(2);
  expect(native.normals[2]).toBe(-1);
  expect(native.colors[1]).toBeCloseTo(128 / 255);
  expect(native.colors[3]).toBe(1);
  expect(native.uvs[0]).toBe(0.25);
  expect(native.indices[0]).toBe(2);
  expect(native.getAttribute("offset").array.slice(0, 4)).toEqual(
    Uint8Array.of(9, 8, 9, 8),
  );
  const flat = g.toNonIndexed();
  expect(flat.attributes.position.array.slice(0, 3)).toEqual(
    Int16Array.of(0, 1, 0),
  );
  expect(flat.attributes.offset.count).toBe(2);
  flat.dispose();
  g.dispose();
});

it("round trips typed vertex and instance streams through native validation, copies and JSON", () => {
  const g = triangle();
  g.attributes.color.name = "paint";
  g.attributes.id.gpuType = 1013;
  const json = g.toJSON();
  expect(json.data.attributes.offset).toMatchObject({
    meshPerAttribute: 2,
    isInstancedBufferAttribute: true,
  });
  expect(json.data.attributes.uv).toMatchObject({
    isFloat16BufferAttribute: true,
    type: "Uint16Array",
  });
  const parsed = new F.BufferGeometryLoader().parse(
    JSON.parse(JSON.stringify(json)),
  );
  for (const copy of [g.clone(), parsed]) {
    expect(copy.toJSON().data).toEqual(json.data);
    expect(copy.attributes.uv).toBeInstanceOf(F.Float16BufferAttribute);
    expect(copy.attributes.offset).toBeInstanceOf(F.InstancedBufferAttribute);
    expect(copy.native.getAttribute("offset").array).toEqual(
      g.native.getAttribute("offset").array,
    );
    expect(copy.native.uvs[2]).toBe(1);
    copy.attributes.color.setY(0, 1);
    expect(copy.native.colors[1]).toBe(1);
    expect(g.native.colors[1]).toBe(0);
    copy.dispose();
  }
  g.dispose();
});

it("rejects incompatible or oversized instance and index layouts", () => {
  const attr = new F.InstancedBufferAttribute(Uint8Array.of(5), 1, true);
  expect(attr.clone().array).toBeInstanceOf(Uint8Array);
  expect(attr.native.array).toEqual(Uint8Array.of(5));
  const g = new F.BufferGeometry();
  expect(() =>
    g.setAttribute(
      "position",
      new F.InstancedBufferAttribute(new Float32Array(3), 3),
    ),
  ).toThrow();
  expect(() => g.setIndex(new F.Float16BufferAttribute([1], 1))).toThrow();
  expect(
    () => new F.InstancedBufferAttribute(new Float32Array(1), 1, false, 0),
  ).toThrow(RangeError);
  expect(
    () =>
      new F.InstancedBufferAttribute(new Uint8Array(2), 1, false, 2 ** 26)
        .native,
  ).toThrow(RangeError);
  const loader = new F.BufferGeometryLoader();
  const json = triangle().toJSON();
  json.data.attributes.offset.meshPerAttribute = 0;
  expect(() => loader.parse(json)).toThrow(RangeError);
  json.data.attributes.offset.meshPerAttribute = 2;
  json.data.attributes.uv.array[0] = 0x7c00;
  expect(() => loader.parse(json)).toThrow(/finite/);
  json.data.attributes.uv.type = "Float32Array";
  expect(() => loader.parse(json)).toThrow(TypeError);
  g.dispose();
});

it("keeps existing native geometry interop for integer, half and per-instance inputs", () => {
  const g = new NativeGeometry({ positions: new Float32Array(9) });
  const v = new F.Int32BufferAttribute([1, 2, 3], 1);
  g.setAttribute("id", v);
  expect(g.getAttribute("id")).toBe(v);
  const half = new F.Float16BufferAttribute([0, 0x3c00, 0], 1);
  g.setAttribute("temp", half);
  expect(g.getAttribute("temp").getX(1)).toBe(1);
  const per = new F.InstancedBufferAttribute(Uint8Array.of(2), 1, false, 2);
  g.setAttribute("per", per);
  g.setAttribute(
    "single",
    new F.InstancedBufferAttribute(Float32Array.of(5), 1),
  );
  expect(g.getAttribute("per").array).toEqual(Uint8Array.of(2, 2));
  per.setX(0, 4);
  expect(g.getAttribute("per").array).toEqual(Uint8Array.of(4, 4));
  per.array[0] = 7;
  per.needsUpdate = true;
  expect(g.getAttribute("per").array).toEqual(Uint8Array.of(7, 7));
  const edit = new F.BufferGeometry(g);
  edit.attributes.temp.setX(1, 0.5);
  expect(edit.native.getAttribute("temp").getX(1)).toBe(0.5);
  edit.dispose();
});

it("computes decoded bounds and retains half-float channels on edit", () => {
  const empty = new F.BufferGeometry().deleteAttribute("position");
  empty.computeBoundingSphere();
  empty.normalizeNormals();
  const copy = empty.clone();
  expect(copy.hasAttribute("position")).toBe(false);
  copy.dispose();
  empty.dispose();
  const g = triangle();
  g.computeBoundingSphere();
  expect(g.boundingSphere.radius).toBeCloseTo(Math.SQRT1_2);
  const custom = new F.Float16BufferAttribute(3, 1);
  g.setAttribute("heat", custom);
  const native = g.native;
  custom.setX(2, 0.5);
  expect(g.native).toBe(native);
  expect(g.native.getAttribute("heat").getX(2)).toBe(0.5);
  g.dispose();
});

it("keeps unapplied instance array edits pending when an individual component changes", () => {
  const a = new F.InstancedBufferAttribute(Uint8Array.of(1, 2), 2, false, 2);
  a.setX(0, 3);
  a.needsUpdate = false;
  expect(a.native.array).toEqual(Uint8Array.of(3, 2, 3, 2));
  a.array[1] = 9;
  a.markDirty();
  a.setX(0, 5);
  expect(a.native.array).toEqual(Uint8Array.of(5, 9, 5, 9));
});
