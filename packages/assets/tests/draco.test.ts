import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { beforeAll, expect, it } from "vitest";
import {
  createDracoLoader,
  createDracoPrimitiveDecoder,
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

it("accepts a capped decoder module", () => {
  const binary = readFileSync(
    new URL("./fixtures/draco/draco_decoder.wasm", import.meta.url),
  );
  expect(WebAssembly.validate(limitWasmMemory(binary, 128 * 1024 * 1024))).toBe(
    true,
  );
});
