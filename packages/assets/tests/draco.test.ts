import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { beforeAll, expect, it } from "vitest";
import {
  createDracoLoader,
  type DracoFileDecoderModule,
} from "../src/index.js";

let module: DracoFileDecoderModule;
beforeAll(async () => {
  const require = createRequire(import.meta.url);
  const base = require.resolve("three/addons/libs/draco/draco_wasm_wrapper.js");
  const factory = runInNewContext(
    readFileSync(base, "utf8") + "\nDracoDecoderModule",
    { WebAssembly, Int8Array, Uint8Array, console },
  ) as (options: { wasmBinary: Uint8Array }) => Promise<DracoFileDecoderModule>;
  module = await factory({
    wasmBinary: readFileSync(
      require.resolve("three/addons/libs/draco/draco_decoder.wasm"),
    ),
  });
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
