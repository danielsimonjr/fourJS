import { expect, it, vi } from "vitest";
import { BufferGeometry, exportDraco } from "../src/index.js";
function codec() {
  const add = vi.fn(() => 0),
    faces = vi.fn(() => true),
    encode = vi.fn(() => 2),
    destroy = vi.fn(),
    quantize = vi.fn();
  class Builder {
    AddFloatAttribute = add;
    AddFacesToMesh = faces;
  }
  const module = {
    POSITION: 0,
    NORMAL: 1,
    TEX_COORD: 3,
    COLOR: 2,
    Mesh: class {},
    PointCloud: class {},
    MeshBuilder: Builder,
    PointCloudBuilder: Builder,
    DracoInt8Array: class {
      GetValue(i: number) {
        return i ? -1 : 5;
      }
    },
    Encoder: class {
      SetSpeedOptions = vi.fn();
      SetAttributeQuantization = quantize;
      SetEncodingMethod = vi.fn();
      EncodeMeshToDracoBuffer = encode;
      EncodePointCloudToDracoBuffer = encode;
    },
    destroy,
  };
  return { module, add, faces, encode, destroy, quantize };
}
const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
it("uses triangle counts and releases each native handle on success and failure", () => {
  const c = codec(),
    g = new BufferGeometry({
      positions,
      normals: positions,
      uvs: new Float32Array(6),
    });
  expect([
    ...exportDraco(g, c.module, { quantization: { POSITION: 12 }, method: 0 }),
  ]).toEqual([5, 255]);
  expect(c.quantize).toHaveBeenCalledWith(0, 12);
  expect(c.faces).toHaveBeenCalledWith(
    expect.anything(),
    1,
    new Uint32Array([0, 1, 2]),
  );
  expect(c.add).toHaveBeenCalledTimes(3);
  expect(c.destroy).toHaveBeenCalledTimes(4);
  c.encode.mockReturnValue(0);
  expect(() => exportDraco(g, c.module)).toThrow();
  expect(c.destroy).toHaveBeenCalledTimes(8);
  c.faces.mockReturnValue(false);
  expect(() => exportDraco(g, c.module)).toThrow();
  c.add.mockReturnValue(-1);
  expect(() => exportDraco(g, c.module)).toThrow();
  expect(() =>
    exportDraco(g, c.module, { quantization: { NORMAL: 33 } }),
  ).toThrow();
  expect(() => exportDraco(g, c.module, { encodeSpeed: -1 })).toThrow();
});
it("exports the indexed point draw and keeps alpha linear", () => {
  const c = codec(),
    g = new BufferGeometry({
      mode: "points",
      positions,
      indices: new Uint16Array([1, 1]),
      colors: new Float32Array(12).fill(0.25),
    });
  exportDraco(g, c.module);
  expect(c.add).toHaveBeenCalledWith(
    expect.anything(),
    0,
    2,
    3,
    new Float32Array([1, 0, 0, 1, 0, 0]),
  );
  expect(c.add).toHaveBeenCalledWith(
    expect.anything(),
    2,
    2,
    4,
    new Float32Array([
      0.53709873, 0.53709873, 0.53709873, 0.25, 0.53709873, 0.53709873,
      0.53709873, 0.25,
    ]),
  );
  g.dispose();
  expect(() => exportDraco(g, c.module)).toThrow();
});
it("compacts clipped mesh groups and preserves repeated faces in submission order", () => {
  const c = codec();
  const g = new BufferGeometry({
    positions: Float32Array.from({ length: 18 }, (_, i) => i),
    indices: new Uint16Array([0, 2, 3, 4, 3, 4, 5, 0, 1]),
  });
  g.setDrawRange(1, 6);
  g.addGroup(4, 5, 2);
  g.addGroup(1, 7, 0);
  exportDraco(g, c.module, { groups: g.groups });
  expect(c.faces).toHaveBeenCalledWith(
    expect.anything(),
    3,
    new Uint32Array([0, 1, 2, 3, 0, 1, 0, 1, 2]),
  );
  expect(c.add).toHaveBeenCalledWith(
    expect.anything(),
    0,
    4,
    3,
    new Float32Array([9, 10, 11, 12, 13, 14, 15, 16, 17, 6, 7, 8]),
  );
});
it("exports a point interval with duplicates and rejects an empty submission", () => {
  const c = codec();
  const g = new BufferGeometry({
    mode: "points",
    positions,
    indices: new Uint16Array([2, 1, 1, 0]),
  });
  g.setDrawRange(1, 2);
  exportDraco(g, c.module);
  expect(c.add).toHaveBeenCalledWith(
    expect.anything(),
    0,
    2,
    3,
    new Float32Array([1, 0, 0, 1, 0, 0]),
  );
  expect(() => exportDraco(g, c.module, { groups: [] })).toThrow(RangeError);
});

it("can use r187 point deduplication and quantization for all five Draco semantics", async () => {
  const { DRACOExporter } =
    await import("three/addons/exporters/DRACOExporter.js");
  const {
    BufferGeometry: Geometry,
    BufferAttribute,
    Points,
  } = await import("three");
  const reference = codec();
  vi.stubGlobal("DracoEncoderModule", () => reference.module);
  try {
    const bits = [16, 11, 9, 7, 6];
    const g = new Geometry().setAttribute(
      "position",
      new BufferAttribute(positions, 3),
    );
    await new DRACOExporter().parseAsync(new Points(g), { quantization: bits });
    const native = codec();
    const cloud = new BufferGeometry({ positions, mode: "points" });
    exportDraco(cloud, native.module, {
      quantization: {
        POSITION: 16,
        NORMAL: 11,
        COLOR: 9,
        TEX_COORD: 7,
        GENERIC: 6,
      },
      deduplicatePoints: true,
    });
    expect(native.quantize.mock.calls).toEqual(reference.quantize.mock.calls);
    expect(native.encode).toHaveBeenCalledWith(
      expect.anything(),
      true,
      expect.anything(),
    );
    expect(reference.encode).toHaveBeenCalledWith(
      expect.anything(),
      true,
      expect.anything(),
    );
    exportDraco(cloud, native.module);
    expect(native.encode).toHaveBeenLastCalledWith(
      expect.anything(),
      false,
      expect.anything(),
    );
  } finally {
    vi.unstubAllGlobals();
  }
});
