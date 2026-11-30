import { describe, expect, it } from "vitest";
import { createGltfLoader } from "../src/gltf.js";
import { decodeGltfGaussianSplats } from "../src/gltf-gaussian-splats.js";
const ext = "KHR_gaussian_splatting";
function fixture(degree = 3, indexed = true) {
  const bytes: number[] = [];
  const accessors: {
    bufferView: number;
    componentType: number;
    count: number;
    type: string;
    normalized?: boolean;
  }[] = [];
  const bufferViews: {
    buffer: number;
    byteLength: number;
    byteOffset: number;
    byteStride?: number;
  }[] = [];
  const attributes: Record<string, number> = {};
  function attr(
    key: string,
    type: string,
    componentType: number,
    data: Float32Array | Int8Array | Uint8Array,
    normalized = false,
    byteStride?: number,
  ) {
    while (bytes.length % 4) bytes.push(0);
    attributes[key] = accessors.length;
    bufferViews.push({
      buffer: 0,
      byteLength: data.byteLength,
      byteOffset: bytes.length,
      ...(byteStride && { byteStride }),
    });
    bytes.push(...new Uint8Array(data.buffer));
    accessors.push({
      bufferView: bufferViews.length - 1,
      componentType,
      count: 2,
      type,
      normalized,
    });
  }
  attr("POSITION", "VEC3", 5126, Float32Array.of(1, -2, 3, 4, 5, 6));
  attr(
    ext + ":SCALE",
    "VEC3",
    5121,
    Uint8Array.of(2, 3, 5, 0, 1, 1, 1, 0),
    false,
    4,
  );
  attr(
    ext + ":ROTATION",
    "VEC4",
    5120,
    Int8Array.of(0, 0, 90, 90, 0, 0, 0, 127),
    true,
  );
  attr(ext + ":OPACITY", "SCALAR", 5121, Uint8Array.of(128, 64), true);
  for (let l = 0; l <= degree; l++)
    for (let k = 0; k <= 2 * l; k++) {
      const f = l * l + k;
      attr(
        ext + `:SH_DEGREE_${l}_COEF_${k}`,
        "VEC3",
        5126,
        Float32Array.of(f + 0.125, -f, 1 + f, f + 2, 3, 4),
      );
    }
  let indices: number | undefined;
  if (indexed) {
    attr("indices", "SCALAR", 5121, Uint8Array.of(1, 0));
    indices = attributes.indices;
    delete attributes.indices;
  }
  const primitive = {
    attributes,
    mode: 0,
    indices,
    extensions: {
      [ext]: {
        kernel: "ellipse",
        colorSpace: "lin_rec709_display",
        projection: "perspective",
        sortingMethod: "cameraDistance",
      },
    },
  };
  const doc = {
    asset: { version: "2.0" },
    extensionsUsed: [ext],
    extensionsRequired: [ext],
    buffers: [
      {
        byteLength: bytes.length,
        uri:
          "data:application/octet-stream;base64," +
          Buffer.from(bytes).toString("base64"),
      },
    ],
    bufferViews,
    accessors,
    meshes: [{ primitives: [primitive] }],
    nodes: [{ mesh: 0 }],
    scenes: [{ nodes: [0] }],
    scene: 0,
  };
  return { doc, primitive, attributes };
}
const load = (doc: unknown, enabled = true) =>
  createGltfLoader(
    enabled ? { gaussianSplats: decodeGltfGaussianSplats } : {},
  ).load(new Response(JSON.stringify(doc)), "cloud.gltf");
describe("glTF KHR_gaussian_splatting", () => {
  it("decodes all float coefficient bands, integer scales, normalized rotations and indexed centers", async () => {
    const { doc } = fixture();
    const primitive = (await load(doc)).meshes[0].primitives[0],
      cloud = primitive.gaussianSplats!;
    expect([...cloud.positions]).toEqual([4, 5, 6, 1, -2, 3]);
    expect([...cloud.colors]).toEqual([255, 255, 255, 64, 136, 128, 199, 128]);
    expect(cloud.sphericalHarmonicsDegree).toBe(3);
    expect(cloud.colorSpace).toBe("lin_rec709_display");
    for (let i = 0; i < 16; i++) {
      expect([...cloud.sphericalHarmonics.slice(3 * i, 3 * i + 3)]).toEqual([
        i + 2,
        3,
        4,
      ]);
      expect(cloud.sphericalHarmonics[48 + 3 * i]).toBe(i + 0.125);
    }
    expect(cloud.covariances[6]).toBe(9);
    expect(cloud.covariances[9]).toBe(4);
    expect(cloud.covariances[11]).toBe(25);
  });
  it("preserves fallback points when optional and shares unindexed centers when enabled", async () => {
    const { doc, primitive } = fixture(0, false);
    primitive.extensions[ext].colorSpace = "srgb_rec709_display";
    await expect(load(doc, false)).rejects.toThrow(/requires extension/);
    doc.extensionsRequired = [];
    expect(
      (await load(doc, false)).meshes[0].primitives[0].gaussianSplats,
    ).toBeUndefined();
    const record = (await load(doc)).meshes[0].primitives[0];
    expect(record.gaussianSplats!.positions).toBe(record.positions);
    expect(record.gaussianSplats!.sphericalHarmonicsDegree).toBe(0);
    Object.assign(primitive, { extensions: {} });
    expect(
      (await load(doc)).meshes[0].primitives[0].gaussianSplats,
    ).toBeUndefined();
    Object.assign(primitive, { extensions: undefined });
    expect(
      (await load(doc)).meshes[0].primitives[0].gaussianSplats,
    ).toBeUndefined();
  });
  it("checks floating-point scale and coverage, implicit projection defaults and decoded memory", async () => {
    // Reuse the existing float VEC3 storage as scale, then overwrite it with each adversarial value.
    for (const [value, pattern] of [
      [-1, /nonnegative/],
      [1e30, /covariance/],
    ] as const) {
      const { doc, attributes } = fixture(0, false);
      attributes[ext + ":SCALE"] = attributes[ext + ":SH_DEGREE_0_COEF_0"];
      const buffer = Buffer.from(doc.buffers[0].uri.split(",")[1], "base64");
      buffer.writeFloatLE(
        value,
        doc.bufferViews[attributes[ext + ":SCALE"]].byteOffset,
      );
      doc.buffers[0].uri =
        "data:application/octet-stream;base64," + buffer.toString("base64");
      await expect(load(doc)).rejects.toThrow(pattern);
    }
    const { doc, attributes, primitive } = fixture(0, false);
    Reflect.deleteProperty(primitive.extensions[ext], "projection");
    Reflect.deleteProperty(primitive.extensions[ext], "sortingMethod");
    await expect(load(doc)).resolves.toBeDefined();
    const opacity = doc.accessors[attributes[ext + ":OPACITY"]];
    opacity.componentType = 5126;
    opacity.normalized = false;
    opacity.bufferView = attributes.POSITION;
    await expect(load(doc)).rejects.toThrow(/opacity/);
    const large = fixture(3, false);
    for (const accessor of large.doc.accessors) {
      accessor.count = 10000;
      Reflect.deleteProperty(accessor, "bufferView");
    }
    await expect(
      createGltfLoader({
        gaussianSplats: decodeGltfGaussianSplats,
        maximumBytes: 100000,
      }).load(new Response(JSON.stringify(large.doc)), "large.gltf"),
    ).rejects.toThrow(/assembly byte budget/);
  });
  it("rejects malformed layouts and unsupported rendering declarations", async () => {
    for (const key of ["kernel", "colorSpace", "projection", "sortingMethod"]) {
      const { doc, primitive } = fixture();
      Object.assign(primitive.extensions[ext], { [key]: "unsupported" });
      await expect(load(doc)).rejects.toThrow(/ellipse kernel/);
    }
    for (const name of ["SCALE", "SH_DEGREE_0_COEF_0", "SH_DEGREE_2_COEF_3"]) {
      const { doc, attributes } = fixture();
      delete attributes[ext + ":" + name];
      await expect(load(doc)).rejects.toThrow(/missing/);
    }
    for (const name of ["SH_DEGREE_4_COEF_0", "SH_DEGREE_1_COEF_4"]) {
      const { doc, attributes } = fixture();
      attributes[ext + ":" + name] = 0;
      await expect(load(doc)).rejects.toThrow(/semantic/);
    }
    const { doc, primitive } = fixture();
    primitive.mode = 4;
    await expect(load(doc)).rejects.toThrow();
    const bad = fixture();
    bad.doc.accessors[bad.attributes[ext + ":ROTATION"]].componentType = 5121;
    await expect(load(bad.doc)).rejects.toThrow(/rotation/);
    const short = fixture();
    short.doc.accessors[short.attributes[ext + ":SCALE"]].count = 1;
    await expect(load(short.doc)).rejects.toThrow(/elements/);
  });
});
