import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { pathToFileURL } from "node:url";
import { decode, encode, recorded } from "./recorded.mjs";

let folder, url;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "fourjs-reference-"));
  url = pathToFileURL(join(folder, "sample.test.mjs")).href;
});
afterEach(() => {
  delete process.env.FOURJS_RECORD_REFERENCE;
  rmSync(folder, { recursive: true, force: true });
});

test("encoding keeps typed arrays, special numbers and undefined", () => {
  const value = {
    positions: Float32Array.of(0.1, -0, NaN, Infinity),
    slice: Uint16Array.of(9, 1, 2).subarray(1),
    bytes: Uint8Array.of(1, 2, 3).buffer,
    numbers: [-0, NaN, -Infinity, 0.1 + 0.2],
    missing: undefined,
    nothing: null,
  };
  assert.deepEqual(decode(JSON.parse(JSON.stringify(encode(value)))), value);
});

test("engine objects and reserved keys are rejected", () => {
  assert.throws(() => encode({ a: [new Date()] }), /value\.a\[0\]/);
  assert.throws(() => encode(() => {}), TypeError);
  assert.throws(() => encode({ $array: 1 }), /reserved/);
});

test("a recording replays without the live value and names its source", () => {
  process.env.FOURJS_RECORD_REFERENCE = "example 1.2.3";
  const write = recorded(url);
  write("b", () => Float32Array.of(1, 2));
  write("a", () => 1);
  assert.throws(() => write("a", () => 2), /two values/);
  delete process.env.FOURJS_RECORD_REFERENCE;
  const file = join(folder, "recorded", "sample.test.json");
  assert.equal(JSON.parse(readFileSync(file, "utf8")).source, "example 1.2.3");
  const read = recorded(url);
  assert.deepEqual(read("b"), Float32Array.of(1, 2));
  read("b")[0] = 9;
  assert.equal(read("b")[0], 1);
  assert.throws(() => read("c"), /No recorded reference "c".*example 1\.2\.3/);
});

test("a group replays repeated labels in recorded order", async () => {
  process.env.FOURJS_RECORD_REFERENCE = "example 1.2.3";
  const write = recorded(url);
  const points = write.inOrder("sweep");
  for (let i = 0; i < 30; i++) {
    points("x", () => (i ? i / 3 : -0));
    if (i < 3) points("point", () => ({ x: i }));
  }
  assert.throws(() => write.inOrder("sweep")("x", () => 1), /recorded twice/);
  await Promise.resolve();
  delete process.env.FOURJS_RECORD_REFERENCE;
  const file = join(folder, "recorded", "sample.test.json");
  const { values } = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(values.sweep.x.$array, "Float64Array");
  for (const replay of [1, 2].map(() => recorded(url).inOrder("sweep"))) {
    for (let i = 0; i < 30; i++) {
      assert.ok(Object.is(replay("x"), i ? i / 3 : -0));
      if (i < 3) assert.deepEqual(replay("point"), { x: i });
    }
    assert.throws(() => replay("point"), /no more recorded values/);
    assert.throws(() => replay("y"), /No recorded "y" in "sweep"/);
  }
});
