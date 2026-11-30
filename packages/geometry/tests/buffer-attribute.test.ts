import { describe, expect, it } from "vitest";
import {
  BufferAttribute,
  BufferGeometry,
  geometryMemoryBytes,
  type AttributeArray,
  type AttributeSize,
  type AttributeRate,
} from "../src/index.js";

describe("named geometry attributes", () => {
  it("normalizes integer endpoints and preserves floating point and unnormalized inputs", () => {
    for (const Type of [
      Int8Array,
      Int16Array,
      Int32Array,
      Uint8Array,
      Uint16Array,
      Uint32Array,
    ]) {
      const signed = Type.name.startsWith("Int");
      const maximum = 2 ** (8 * Type.BYTES_PER_ELEMENT - Number(signed)) - 1;
      const values = new Type([signed ? -maximum - 1 : 0, 0, maximum]);
      const attr = new BufferAttribute(values, 3, true);
      expect(Array.from(attr.toFloat32())).toEqual([signed ? -1 : 0, 0, 1]);
      expect(new BufferAttribute(values, 1).toFloat32()).toEqual(
        Float32Array.from(values),
      );
    }
    const data = new Float32Array([1, 2]);
    const attr = new BufferAttribute(data, 2, true);
    expect(attr.toFloat32()).toBe(data);
    attr.needsUpdate = false;
    expect(attr.version).toBe(0);
    attr.needsUpdate = true;
    attr.markDirty();
    expect(attr.version).toBe(2);
  });
  it("owns storage, remaps vertex values and preserves instance order", () => {
    const initial = geometryMemoryBytes();
    const mesh = new BufferGeometry({
      positions: new Float32Array(9),
      indices: new Uint16Array([2, 0, 1]),
    });
    const base = mesh.byteLength;
    mesh.deleteAttribute("unknown");
    const input = new BufferAttribute(new Uint8Array([1, 2, 3]), 1);
    mesh
      .setAttribute("weight", input)
      .setAttribute(
        "weight",
        new BufferAttribute(new Uint16Array([5, 6, 7]), 1),
      );
    mesh.setAttribute(
      "offset",
      new BufferAttribute(new Int8Array([-1, 1]), 1, false, "instance"),
    );
    expect(mesh.byteLength).toBe(base + 8);
    expect(geometryMemoryBytes() - initial).toBe(mesh.byteLength);
    expect(() => {
      mesh.positions = new Float32Array(12);
    }).toThrow();
    mesh.positions = new Float32Array(9);
    const copy = mesh.clone(),
      expanded = mesh.toNonIndexed();
    expect(copy.getAttribute("weight")?.array).toEqual(
      new Uint16Array([5, 6, 7]),
    );
    expect(copy.getAttribute("weight")?.array).not.toBe(
      mesh.getAttribute("weight")?.array,
    );
    expect(expanded.getAttribute("weight")?.array).toEqual(
      new Uint16Array([7, 5, 6]),
    );
    expect(expanded.getAttribute("offset")?.array).toEqual(
      new Int8Array([-1, 1]),
    );
    mesh.deleteAttribute("offset").deleteAttribute("missing");
    expect(mesh.byteLength).toBe(base + 6);
    for (const g of [mesh, copy, expanded]) g.dispose();
    expect(geometryMemoryBytes()).toBe(initial);
    expect(() => mesh.setAttribute("weight", input)).toThrow();
  });
  it("validates storage, reserved names, count and shape", () => {
    expect(
      () =>
        new BufferAttribute(new Float64Array() as unknown as AttributeArray, 1),
    ).toThrow();
    for (const size of [0, 5, 1.5, 2])
      expect(
        () => new BufferAttribute(new Float32Array(3), size as AttributeSize),
      ).toThrow();
    expect(
      () =>
        new BufferAttribute(
          new Float32Array(1),
          1,
          false,
          "other" as AttributeRate,
        ),
    ).toThrow();
    const mesh = new BufferGeometry({ positions: new Float32Array(9) });
    const input = new BufferAttribute(new Float32Array(3), 1);
    for (const name of ["1field", "position", "a__b"])
      expect(() => mesh.setAttribute(name, input)).toThrow();
    expect(() =>
      mesh.setAttribute("short", new BufferAttribute(new Float32Array(1), 1)),
    ).toThrow();
    mesh.dispose();
  });
});
