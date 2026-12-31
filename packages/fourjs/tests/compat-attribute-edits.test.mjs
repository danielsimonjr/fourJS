import { expect, it, vi } from "vitest";
import * as F from "../src/compat/three.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(
  new URL(
    "../../geometry/tests/r187-attribute-streams.test.mjs",
    import.meta.url,
  ),
);

it("matches recorded r187 packed attribute copies and UV transforms", () => {
  const data = Float32Array.of(1, 2, 3, 4, 5, 6, 7, 8);
  const a = new F.Float32BufferAttribute(data, 4);
  a.setXYZW(0, -1, 0.4, 1.9, -4);
  expect(a.array).toEqual(reference("component edits"));
  a.setXY(1, 4, 3);
  expect(a.array).toEqual(reference("pair edit"));
  a.setXYZ(0, 0.4, 9, -0.8);
  expect(a.array).toEqual(reference("triple edit"));
  const copy = new F.Float32BufferAttribute(0, 1).copy(a);
  a.copyArray(data).set([8, 7], 2);
  expect(a.array).toEqual(reference("array copies"));
  expect(copy.array).toEqual(reference("copied attribute"));
  expect(copy.itemSize).toBe(4);
  expect(copy.count).toBe(2);
  copy.copyAt(1, a, 0);
  expect(copy.array.slice(4)).toEqual(a.array.slice(0, 4));
  const uv = new F.BufferAttribute(data, 2).copyArray(a.array);
  uv.applyMatrix3(
    new F.Matrix3().setUvTransform(0.3, 0.1, 2, 1, -0.25, 0.1, 0.3),
  );
  expect(uv.array).toEqual(reference("transformed UVs"));
});

it("copies normalization, usage, half-float encoding and instance divisors independently", () => {
  const source = new F.Int8BufferAttribute([-127, 0, 127], 3, true).setUsage(
    F.DynamicDrawUsage,
  );
  source.gpuType = 1013;
  source.name = "axis";
  const b = new F.Int8BufferAttribute(1, 1).copy(source);
  expect(b.toJSON()).toEqual(source.toJSON());
  expect(b.toFloat32()).toEqual(Float32Array.of(-1, 0, 1));
  b.setX(0, 0.5);
  expect(b.getX(0)).toBe(64 / 127);
  expect(source.getX(0)).toBe(-1);
  expect(() => b.copy(new F.Uint16BufferAttribute(1, 1))).toThrow(/matching/);

  const half = new F.Float16BufferAttribute(1, 1).copy(
    new F.Float16BufferAttribute(4, 2).setXY(1, -0.5, 7),
  );
  expect(half.toFloat32()).toEqual(Float32Array.of(0, 0, -0.5, 7));
  expect(half.setY(1, 3).getY(1)).toBe(3);

  const instanced = new F.InstancedBufferAttribute(
    Uint16Array.of(2),
    1,
    false,
    2,
  );
  const old = instanced.native;
  instanced.setUsage(F.DynamicDrawUsage);
  expect(old.webglUsage).toBe(F.DynamicDrawUsage);
  instanced.copy(
    new F.InstancedBufferAttribute(Uint16Array.of(3), 1, false, 3),
  );
  expect(instanced.native.array).toEqual(Uint16Array.of(3, 3, 3));
  expect(instanced.native).not.toBe(old);
});

it("applies translations and normalized direction transforms without changing W", () => {
  const a = new F.Float32BufferAttribute([1, 1, 0, -1], 4);
  const m = new F.Matrix4().makeScale(2, -3, 0.25).setPosition(-1, 0.5, 2);
  expect(a.applyMatrix4(m).array).toEqual(Float32Array.of(1, -2.5, 2, -1));
  a.applyNormalMatrix(new F.Matrix3().getNormalMatrix(m));
  expect(new F.Vector3().fromBufferAttribute(a, 0).length()).toBeCloseTo(1);
  a.transformDirection(m);
  const expected = new F.Vector3(1, -2.5, 2).normalize();
  expect(
    new F.Vector3().fromBufferAttribute(a, 0).distanceTo(expected),
  ).toBeLessThan(1e-6);
  expect(a.getW(0)).toBe(-1);
});

it.each([F.Uint8BufferAttribute, F.Uint8ClampedBufferAttribute])(
  "publishes scalar ranges, native upload hooks and dispose events on %s",
  (Type) => {
    const a = new Type(8, 2).setUsage(F.StreamDrawUsage);
    expect(a.webglUsage).toBe(F.StreamDrawUsage);
    const fn = vi.fn();
    a.native.onUpload();
    expect(a.onUpload(fn)).toBe(a);
    expect(a.onUploadCallback).toBe(fn);
    a.native.onUpload();
    expect(fn).toHaveBeenCalledOnce();
    a.onUploadCallback = vi.fn();
    a.native.onUpload();
    expect(a.onUploadCallback).toHaveBeenCalledOnce();
    const version = a.version;
    a.array.set([5, 6], 2);
    a.addUpdateRange(2, 1);
    a.addUpdateRange(3, 1);
    a.needsUpdate = false;
    expect(a.version).toBe(version);
    a.needsUpdate = true;
    expect(a.native.uploadRangesSince(version)).toEqual([
      { start: 2, count: 2 },
    ]);
    a.clearUpdateRanges();
    expect(a.updateRanges).toEqual([]);
    a.needsUpdate = true;
    expect(a.native.uploadRangesSince(version)).toBeUndefined();
    expect(() => a.addUpdateRange(7, 2)).toThrow(/range/);
    const targets = [];
    const listener = function (event) {
      targets.push(event.target);
      expect(this).toBe(a);
    };
    expect(a.hasEventListener("dispose", listener)).toBe(false);
    a.addEventListener("dispose", listener);
    expect(a.hasEventListener("dispose", listener)).toBe(true);
    a.dispose();
    a.removeEventListener("dispose", listener);
    a.dispose();
    expect(targets).toEqual([a]);
  },
);

it("keeps clamped data after copying, raw tuple edits and matrix transforms", () => {
  const a = new F.Uint8ClampedBufferAttribute(4, 2).copyArray([255, 1, 4, 5]);
  const b = new F.Uint8ClampedBufferAttribute(0, 1).copy(a);
  expect(b.applyMatrix3(new F.Matrix3().makeScale(2, 3)).array).toEqual(
    Uint8ClampedArray.of(255, 3, 8, 15),
  );
  const hook = vi.fn();
  a.onUpload = hook;
  a.copy(b);
  expect(a.native.onUpload).toBe(hook);
  a.onUpload = undefined;
  a.onUpload(hook);
  a.native.onUpload();
  expect(hook).toHaveBeenCalledOnce();
  b.copyAt(0, new F.Int16BufferAttribute([-1, 300], 2), 0);
  expect(b.array).toEqual(Uint8ClampedArray.of(0, 255, 8, 15));
  expect(() => b.copyAt(1, new F.Uint8BufferAttribute(1, 1), 0)).toThrow(
    /wide/,
  );
  const c = new F.Uint8ClampedBufferAttribute([1, 0, 0], 3);
  expect(c.applyMatrix4(new F.Matrix4().makeTranslation(2, 0, 0)).getX(0)).toBe(
    3,
  );
  c.applyNormalMatrix(new F.Matrix3());
  expect(c.getX(0)).toBe(1);
  expect(
    c.transformDirection(new F.Matrix4().makeRotationZ(Math.PI / 2)).getY(0),
  ).toBe(1);
});

it("recreates native streams when replacing a bound attribute's declaration or usage", () => {
  const position = new F.Uint8BufferAttribute(9, 3);
  const g = new F.BufferGeometry().setAttribute("position", position);
  const native = g.native;
  position.setUsage(F.DynamicDrawUsage);
  expect(g.native.webglUsage.positions).toBe(F.DynamicDrawUsage);
  expect(native.disposed).toBe(true);
  position.copy(
    new F.Uint8BufferAttribute([0, 0, 0, 255, 0, 0, 0, 255, 0], 3, true),
  );
  expect(g.native.positions).toEqual(
    Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
  );
  position.copy(new F.Uint8BufferAttribute(6, 2));
  expect(() => g.native).toThrow(/xyz/);
  g.dispose();
});
