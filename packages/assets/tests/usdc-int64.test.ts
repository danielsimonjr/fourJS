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
