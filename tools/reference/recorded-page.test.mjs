import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { createRecorder, serveRecorder } from "./record-pages.mjs";
import { recordedPage } from "./recorded-page.mjs";

let folder, recorder;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "fourjs-reference-"));
  recorder = createRecorder("example 1.2.3", [join(folder, "sample-page.mjs")]);
  recorder.save();
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));
const file = () => join(folder, "recorded", "sample-page.json");
const load = () => JSON.parse(readFileSync(file(), "utf8"));

test("page values replay exactly, compressed or not", async () => {
  const image = Uint8Array.from({ length: 4096 }, (_, i) => (i >> 6) % 7);
  const odd = [-0, NaN, Infinity, 0.1];
  const values = {
    image,
    bytes: Array.from(image),
    noise: Float32Array.from({ length: 80 }, (_, i) => Math.sin(i * 77)),
    special: Array.from({ length: 90 }, (_, i) => odd[i % 4]),
    integers: Array.from({ length: 90 }, (_, i) => i - 300),
    rows: Array.from({ length: 400 }, (_, i) => ({ i, pixel: [i, 0, 255] })),
    short: { a: undefined, b: [1, 2] },
  };
  const write = recordedPage(load(), recorder.add);
  for (const [name, value] of Object.entries(values))
    assert.deepEqual(
      write(name, () => value),
      value,
    );
  assert.equal(await write("later", async () => 5), 5);
  recorder.save();
  assert.ok(readFileSync(file()).length < 5000);
  const read = recordedPage(load());
  for (const [name, value] of Object.entries(values))
    assert.deepEqual(read(name), value);
  assert.equal(read("later"), 5);
  read("image")[0] = 9;
  assert.equal(read("image")[0], 0);
  assert.throws(
    () => read("other"),
    /No recorded reference "other" for sample-page \(example 1\.2\.3\)/,
  );
});

test("a page group replays repeated labels in recorded order", () => {
  const write = recordedPage(load(), recorder.add).inOrder("webgl");
  for (const x of [1, 2]) write("pixel", () => [x]);
  recorder.save();
  const page = recordedPage(load());
  for (const read of [page.inOrder("webgl"), page.inOrder("webgl")]) {
    assert.deepEqual([read("pixel"), read("pixel")], [[1], [2]]);
    assert.throws(() => read("pixel"), /No recorded "pixel" number 3/);
  }
  assert.throws(() => page.inOrder("webgpu")("pixel"), /"webgpu"/);
});

test("conflicting values and unknown pages are rejected", () => {
  const write = recordedPage(load(), recorder.add);
  write("a", () => 1);
  write("a", () => 1);
  assert.throws(() => write("a", () => 2), /two values: 1 and 2/);
  const other = recordedPage(
    { page: "other", source: "", values: {} },
    recorder.add,
  );
  assert.throws(
    () => other("a", () => 1),
    /Add other to the record-pages arguments/,
  );
});

test("the recorder accepts values over HTTP and reports conflicts", async () => {
  const { url, close } = await serveRecorder(recorder);
  const post = (data) =>
    fetch(url, {
      method: "POST",
      body: JSON.stringify({ page: "sample-page", name: "a", data }),
    });
  try {
    assert.equal((await post(1)).status, 200);
    const conflict = await post(2);
    assert.equal(conflict.status, 409);
    assert.match(await conflict.text(), /two values/);
  } finally {
    await close();
  }
  recorder.save();
  assert.equal(recordedPage(load())("a"), 1);
});

test("recorded names cannot reach the object prototype", () => {
  const page = "sample-page";
  try {
    recorder.add({
      page,
      name: "__proto__",
      label: "leaked",
      index: 0,
      data: 1,
    });
    assert.equal({}.leaked, undefined);
    assert.throws(
      () =>
        recorder.add({
          page,
          name: "list",
          label: "a",
          index: "__proto__",
          data: {},
        }),
      /index/,
    );
    assert.throws(
      () =>
        recorder.add({ page, name: "list", label: "a", index: -1, data: 1 }),
      /index/,
    );
    recorder.save();
    assert.deepEqual(Object.keys(load().values), ["__proto__"]);
  } finally {
    delete Object.prototype.leaked;
  }
});
