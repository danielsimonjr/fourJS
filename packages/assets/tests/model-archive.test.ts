import { describe, expect, it } from "vitest";
import { readModelArchive, writeModelArchive } from "../src/index.js";
import { zip } from "./model-zip.js";

const data = Uint8Array.of(1, 2, 3);

describe("local model archives", () => {
  it("writes deterministic UTF-8 ZIP32 files in input order and aligns payloads", async () => {
    const files = [
      { name: "index.html", data },
      { name: "meshes/椅子.obj", data },
      { name: "empty", data: new Uint8Array() },
    ];
    const bytes = writeModelArchive(files);
    expect(bytes).toEqual(writeModelArchive(files));
    const archive = readModelArchive(bytes);
    const header = new DataView(bytes.buffer);
    let offset = 0;
    for (const file of files) {
      const payload =
        offset +
        30 +
        header.getUint16(offset + 26, true) +
        header.getUint16(offset + 28, true);
      expect(payload % 64).toBe(0);
      offset = payload + file.data.length;
    }
    bytes.fill(0);
    expect(archive.names).toEqual(files.map((f) => f.name));
    for (const file of files) {
      const output = await archive.read(file.name);
      expect(output.buffer.byteLength).toBe(output.byteLength);
      expect(output).toEqual(file.data);
      output.fill(0);
      expect(await archive.read(file.name)).toEqual(file.data);
    }
    expect(readModelArchive(writeModelArchive([])).names).toEqual([]);
  });

  it("reads deflated ZIP64 companions lazily and bounds total output including repeats", async () => {
    const bytes = new Uint8Array(
      zip(
        [
          ["a", "first"],
          ["b", "second"],
        ],
        true,
        true,
      ),
    );
    const archive = readModelArchive(bytes, { maximumDecodedBytes: 10 });
    await expect(archive.read("missing")).rejects.toThrow(/Missing/);
    for (let repeat = 0; repeat < 2; repeat++)
      expect(new TextDecoder().decode(await archive.read("a"))).toBe("first");
    await expect(archive.read("b")).rejects.toThrow(/maximumDecodedBytes/);
    expect(() =>
      readModelArchive(bytes, { maximumBytes: bytes.length - 1 }),
    ).toThrow(/input limit/);
  });

  it("rejects corrupt parts, duplicate paths and out-of-bounds entries", async () => {
    const entry = { name: "item", data };
    const bytes = writeModelArchive([entry]);
    bytes[64] ^= 1;
    await expect(readModelArchive(bytes).read("item")).rejects.toThrow(/CRC/);
    expect(() => writeModelArchive([entry, entry])).toThrow(/unique/);
    expect(() =>
      writeModelArchive(Array.from({ length: 65536 }, () => entry)),
    ).toThrow(/directory/);
    for (const name of [
      "",
      "../item",
      "./a",
      "a//b",
      "/root",
      "x\\y",
      "https://x",
      "x".repeat(4097),
      "椅".repeat(2000),
      "\uD800",
    ])
      expect(() => writeModelArchive([{ name, data }])).toThrow();
    expect(() =>
      readModelArchive(new Uint8Array(zip([["../file", "bad"]]))),
    ).toThrow(/escapes/);
  });
});
