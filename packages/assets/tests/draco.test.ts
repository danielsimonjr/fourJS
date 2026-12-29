import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { beforeAll, expect, it } from "vitest";
import {
  createDracoLoader,
  createDracoPrimitiveDecoder,
  createGltfLoader,
  limitWasmMemory,
  type DracoFileDecoderModule,
} from "../src/index.js";

let module: DracoFileDecoderModule;
beforeAll(async () => {
  const asset = (name: string) =>
    readFileSync(new URL("./fixtures/draco/" + name, import.meta.url));
  const factory = runInNewContext(
    asset("draco_wasm_wrapper.js.txt").toString("utf8") +
      "\nDracoDecoderModule",
    { WebAssembly, Int8Array, Uint8Array, console },
  ) as (options: { wasmBinary: Uint8Array }) => Promise<DracoFileDecoderModule>;
  module = await factory({ wasmBinary: asset("draco_decoder.wasm") });
});
function fixture(name: string) {
  return new Uint8Array(
    readFileSync(new URL("./fixtures/draco/" + name + ".drc", import.meta.url)),
  );
}
it.each(["triangle", "points"])(
  "discovers Google Draco %s streams independently of attribute IDs",
  async (name) => {
    const data = await createDracoLoader(module).load(
      new Response(fixture(name)),
      name + ".drc",
    );
    expect(data.mode).toBe(name === "points" ? "points" : "triangles");
    const points = Array.from({ length: 3 }, (_, i) =>
      Array.from(data.positions.slice(3 * i, 3 * i + 3)).join(","),
    );
    expect(points.slice().sort((a, b) => a.localeCompare(b))).toEqual([
      "0,0,0",
      "0,2,0",
      "1,0,0",
    ]);
    expect(data.colors?.[0]).toBeCloseTo(0.21586);
    expect(data.colors?.[1]).toBeCloseTo(0.05127);
    expect(data.colors?.[3]).toBe(1);
    if (name === "points") {
      expect(data.indices).toBeUndefined();
      expect(data.normals).toBeUndefined();
    } else {
      expect(data.normals?.[2]).toBe(1);
      const face = Array.from(data.indices!, (i) => points[i]);
      const start = face.indexOf("0,0,0");
      expect(face[(start + 1) % 3]).toBe("1,0,0");
      expect(data.uvs?.[points.indexOf("0,2,0") * 2 + 1]).toBe(1);
    }
  },
);
it("rejects malformed, truncated and over-budget streams", async () => {
  const bytes = fixture("triangle");
  for (const [input, options] of [
    [new Uint8Array(11), {}],
    [bytes.slice(0, 12), {}],
    [bytes, { maximumBytes: 1 }],
    [bytes, { maximumDecodedBytes: 4 }],
  ] as const) {
    await expect(
      createDracoLoader(module, options).load(new Response(input), "bad.drc"),
    ).rejects.toThrow();
  }
});
it("decodes 16-bit color and preserves linear alpha", async () => {
  const data = await createDracoLoader(module).load(
    new Response(fixture("rgba16")),
    "colors.drc",
  );
  expect(data.colors?.[0]).toBe(1);
  expect(data.colors?.[1]).toBeCloseTo(0.21405);
  expect(data.colors?.[3]).toBeCloseTo(0.25);
});
it.each([
  ["bad-width", "Invalid Draco attribute width"],
  ["non-finite", "Non-finite Draco attribute"],
])("rejects invalid %s geometry", async (name, reason) => {
  await expect(
    createDracoLoader(module).load(new Response(fixture(name)), name + ".drc"),
  ).rejects.toThrow(reason);
});

it("honors explicit Draco IDs, including linear glTF colors and secondary UVs", () => {
  const unpack = createDracoPrimitiveDecoder(module);
  const streams = unpack(fixture("triangle"), {
    POSITION: 1,
    NORMAL: 2,
    COLOR_0: 0,
    TEXCOORD_1: 3,
    _EXTRA: 1,
  });
  expect(streams.vertexCount).toBe(3);
  expect(streams.colors?.[0]).toBeCloseTo(128 / 255);
  expect(streams.normals).toHaveLength(9);
  expect(streams.uvs1).toHaveLength(6);
  expect(streams.uvs).toBeUndefined();
  expect(streams.customAttributes?.get("_EXTRA")).toEqual(streams.positions);
  expect(streams.indices).toHaveLength(3);
  expect(() => unpack(fixture("triangle"), { POSITION: 99 })).toThrow(
    /Missing/,
  );
  expect(() => unpack(fixture("triangle"), { POSITION: -1 })).toThrow(
    /Invalid/,
  );
  expect(() =>
    unpack(fixture("triangle"), { POSITION: 1, TANGENT: 2 }),
  ).toThrow(/width/);
  for (const options of [{ maximumBytes: 1 }, { maximumDecodedBytes: 1 }]) {
    expect(() =>
      createDracoPrimitiveDecoder(module, options)(fixture("triangle"), {
        POSITION: 1,
      }),
    ).toThrow();
  }
});

// A triangle encoded with draco3d 1.5.9. SetNormalizedFlagForAttribute was
// enabled for its RGB bytes and unsigned short weights, and left off for
// both integer UV streams so the glTF accessors can select their encoding.
it("scales integer attributes once and preserves standalone color conversion", async () => {
  const bytes = fixture("normalized");
  const streams = createDracoPrimitiveDecoder(module)(bytes, {
    POSITION: 0,
    COLOR_0: 1,
    WEIGHTS_0: 2,
    TEXCOORD_0: 3,
    TEXCOORD_1: 4,
  });
  expect(streams.colors).toEqual(
    Float32Array.of(1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1),
  );
  expect(streams.weights).toEqual(
    Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0),
  );
  expect(streams.uvs).toEqual(Float32Array.of(0, 0, 1, 0, 0, 1));
  expect(streams.uvs1).toEqual(Float32Array.of(-1, 0, 1, 0, 0, 1));
  const standalone = await createDracoLoader(module).load(
    new Response(bytes),
    "normalized.drc",
  );
  expect(standalone.colors).toEqual(streams.colors);
  expect(standalone.uvs).toEqual(Float32Array.of(0, 0, 255, 0, 0, 255));
});

it.each([
  {
    id: 3,
    componentType: 5121,
    normalized: true,
    expected: [0, 1, 1, 1, 0, 0],
  },
  {
    id: 3,
    componentType: 5121,
    normalized: false,
    expected: [0, 1, 255, 1, 0, -254],
  },
  {
    id: 4,
    componentType: 5122,
    normalized: true,
    expected: [-1, 1, 1, 1, 0, 0],
  },
])(
  "applies glTF UV normalization ($componentType, $normalized) before flipping V",
  async ({ id, componentType, normalized, expected }) => {
    const bytes = fixture("normalized");
    const extensions = ["KHR_draco_mesh_compression"];
    if (!normalized || componentType === 5122)
      extensions.push("KHR_mesh_quantization");
    const data = {
      asset: { version: "2.0" },
      extensionsUsed: extensions,
      extensionsRequired: extensions,
      buffers: [
        {
          byteLength: bytes.length,
          uri:
            "data:application/octet-stream;base64," +
            Buffer.from(bytes).toString("base64"),
        },
      ],
      bufferViews: [{ buffer: 0, byteLength: bytes.length }],
      accessors: [
        {
          componentType: 5126,
          count: 3,
          type: "VEC3",
          min: [0, 0, 0],
          max: [1, 1, 0],
        },
        { componentType, normalized, count: 3, type: "VEC2" },
        { componentType: 5123, count: 3, type: "SCALAR" },
      ],
      meshes: [
        {
          primitives: [
            {
              attributes: { POSITION: 0, TEXCOORD_0: 1 },
              indices: 2,
              extensions: {
                KHR_draco_mesh_compression: {
                  bufferView: 0,
                  attributes: { POSITION: 0, TEXCOORD_0: id },
                },
              },
            },
          ],
        },
      ],
      nodes: [{ mesh: 0 }],
      scenes: [{ nodes: [0] }],
      scene: 0,
    };
    const asset = await createGltfLoader({
      dracoDecoder: createDracoPrimitiveDecoder(module),
    }).load(new Response(JSON.stringify(data)), "scene.gltf");
    expect(asset.meshes[0].primitives[0].uvs).toEqual(
      new Float32Array(expected),
    );
  },
);

it("accepts a capped decoder module", () => {
  const binary = readFileSync(
    new URL("./fixtures/draco/draco_decoder.wasm", import.meta.url),
  );
  expect(WebAssembly.validate(limitWasmMemory(binary, 128 * 1024 * 1024))).toBe(
    true,
  );
});
