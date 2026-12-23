import assert from "node:assert/strict";
import { test } from "node:test";
import { constants, deflateSync } from "node:zlib";
import { inflate } from "./inflate.mjs";

const { Z_FIXED, Z_DEFAULT_STRATEGY } = constants;
const ramp = (length, value) => Uint8Array.from({ length }, (_, i) => value(i));

test("inflate restores stored, fixed and dynamic zlib blocks", () => {
  let seed = 1;
  const noise = ramp(70_000, () => (seed = (seed * 16807) % 2147483647) >> 8);
  const samples = [
    new Uint8Array(),
    ramp(1, () => 7),
    ramp(100_000, () => 0),
    ramp(40_000, (i) => (i * i) >> 9),
    ramp(65_536, (i) => (i >> 3) ^ (i % 7)),
    noise,
  ];
  for (const data of samples)
    for (const strategy of [Z_FIXED, Z_DEFAULT_STRATEGY])
      for (const level of [0, 1, 9]) {
        const packed = deflateSync(data, { level, strategy });
        assert.ok(Buffer.from(data).equals(inflate(packed)));
      }
});

test("inflate rejects truncated data", () => {
  const packed = deflateSync(ramp(999, (i) => i * 7));
  assert.throws(() => inflate(packed.subarray(0, 40)), /Truncated/);
});
