import { crateValues } from "../src/usdc-values.js";
import { CrateReader } from "../src/usdc-reader.js";
import { ModelBudget } from "../src/model-package.js";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createUsdLoader } from "../src/usd.js";
it("matches OpenUSD's signed and unsigned 64-bit extrema in static, compressed and sampled values", async () => {
  const b = new Uint8Array(
    readFileSync(new URL("./fixtures/usd/big-ids.usdc", import.meta.url)),
  );
  const props = (
    await createUsdLoader().load(new Response(b), "points.usdc")
  ).prims.get("/Points")!.properties;
  const signed = [
    0,
    -(2n ** 63n),
    2n ** 63n - 1n,
    -(2n ** 53n) - 1n,
    2n ** 53n + 1n,
    Number.MAX_SAFE_INTEGER,
  ];
  const unsigned = [
    0,
    2n ** 64n - 1n,
    2n ** 63n,
    2n ** 53n,
    2n ** 53n + 1n,
    Number.MAX_SAFE_INTEGER,
  ];
  for (const [key, values] of [
    ["signed", signed],
    ["unsigned", unsigned],
  ] as const) {
    expect(props.get(key)?.value).toEqual(values);
    expect(props.get(key + "Compressed")?.value).toEqual(
      Array.from({ length: 8 }, () => values).flat(),
    );
  }
  expect(props.get("ids")?.value).toEqual([
    2n ** 53n + 1n,
    -(2n ** 63n),
    2n ** 63n - 1n,
  ]);
  expect(props.get("ids.timeSamples")?.value).toEqual(
    new Map([["1", [2n ** 53n + 2n, -(2n ** 63n) + 1n, 2n ** 63n - 2n]]]),
  );
  expect(props.get("large")?.value).toBe(2n ** 64n - 1n);
  expect(props.get("negative")?.value).toBe(-(2n ** 63n));
  expect(props.get("exact")?.value).toBe(Number.MAX_SAFE_INTEGER);
});

it("reads 16-, 32- and 64-bit signed delta exceptions and rejects trailing integer data", () => {
  const raw = new Uint8Array(24),
    v = new DataView(raw.buffer);
  v.setBigInt64(0, 2n, true);
  raw[8] = 0x39;
  v.setInt16(9, -30000, true);
  v.setInt32(11, 120000, true);
  v.setBigInt64(15, 2n ** 60n, true);
  function stream(size: number) {
    const bytes = new Uint8Array(11 + size);
    new DataView(bytes.buffer).setBigUint64(0, BigInt(3 + size), true);
    bytes.set([0, 0xf0, size - 15], 8);
    bytes.set(raw.subarray(0, size), 11);
    return new CrateReader(bytes, new ModelBudget(512, "usd"));
  }
  expect(stream(23).ints64(4, true)).toEqual([
    -30000,
    90000,
    2n ** 60n + 90000n,
    2n ** 60n + 90002n,
  ]);
  expect(() => stream(24).ints64(4, false)).toThrow(/integer stream length/);
});

it("retains exact signed and unsigned integers in explicit list-valued fields", () => {
  const bytes = new Uint8Array(32),
    v = new DataView(bytes.buffer);
  bytes[8] = 3;
  v.setBigUint64(9, 1n, true);
  v.setBigUint64(17, 2n ** 64n - 5n, true);
  const read = crateValues(
    new CrateReader(bytes, new ModelBudget(2048, "usd")),
    8,
    [],
    [],
    [],
  );
  expect(read(8, 37 << 16)).toEqual([-5]);
  expect(read(8, 39 << 16)).toEqual([2n ** 64n - 5n]);
});
