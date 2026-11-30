import { describe, it, expect } from "vitest";
import { createNrrdLoader, nrrdWorldPoint, sliceNrrd } from "../src/index.js";

const fields = {
  type: "short",
  dimension: "3",
  sizes: "2 2 2",
  encoding: "text",
};
function read(
  overrides: Record<string, string> = {},
  body: string | ArrayBuffer | Uint8Array<ArrayBuffer> = "0 1 2 3 4 5 6 7",
  options = {},
) {
  const header = [
    "NRRD0005",
    "# custom axes",
    "custom:=ignored",
    ...Object.entries({ ...fields, ...overrides }).map(
      ([k, v]) => k + ": " + v,
    ),
    "",
    "",
  ].join("\r\n");
  return createNrrdLoader(options).load(
    new Response(new Blob([header, body])),
    "test.nrrd",
  );
}

describe("NRRD scalar volume access", () => {
  it("preserves scanner axes and extracts all three file-index planes", async () => {
    const v = await read({
      space: "scanner-xyz",
      "space origin": "(4,-2,1)",
      "space directions": "(0,2,0) (-3,0,0) (0,0,4)",
    });
    expect(v.data).toBeInstanceOf(Int16Array);
    expect(v.space).toBe("scanner-xyz");
    expect(nrrdWorldPoint(v, 1, 2, 3)).toEqual([-2, 0, 13]);
    for (const [axis, values] of [
      [0, [1, 3, 5, 7]],
      [1, [2, 3, 6, 7]],
      [2, [4, 5, 6, 7]],
    ] as const) {
      const slice = sliceNrrd(v, axis, 1);
      expect([slice.width, slice.height]).toEqual([2, 2]);
      expect(Array.from(slice.data)).toEqual(values);
    }
    expect(() => sliceNrrd(v, 0, 2)).toThrow(RangeError);
  });
  it("decodes both binary byte orders, hex and gzip", async () => {
    const buf = new Uint8Array([0xff, 0xfe, 0x12, 0x34]);
    const compressed = await new Response(
      new Blob([buf]).stream().pipeThrough(new CompressionStream("gzip")),
    ).arrayBuffer();
    for (const [encoding, bytes] of [
      ["raw", buf],
      ["gzip", compressed],
      ["hex", "ff fe 12\n34"],
    ] as const) {
      const v = await read(
        { encoding, endian: "big", sizes: "2 1 1", spacings: "1 2 3" },
        bytes,
      );
      expect(Array.from(v.data)).toEqual([-2, 0x1234]);
      expect(nrrdWorldPoint(v, 1, 2, 3)).toEqual([1, 4, 9]);
    }
    expect(
      (await read({ encoding: "raw", endian: "little", sizes: "2 1 1" }, buf))
        .data[1],
    ).toBe(0x3412);
  });
  it("preserves floating point special values", async () => {
    const v = await read(
      { type: "double", sizes: "3 1 1" },
      "nan -inf +Infinity",
    );
    expect(Array.from(v.data)).toEqual([NaN, -Infinity, Infinity]);
  });
  it("rejects malformed records and mismatched or oversized payloads", async () => {
    const cases: [Record<string, string>, string?][] = [
      [{ dimension: "4" }],
      [{ type: "block" }],
      [{ "data file": "foo" }],
      [{ "byte skip": "1" }],
      [{ sizes: "1 0 1" }],
      [{ sizes: "1 1" }],
      [{ sizes: "64000 64000 10" }],
      [{ "space directions": "none (1,0,0) (0,0,1)" }],
      [{ "space origin": "(1, ,3)" }],
      [{ "space origin": "none" }],
      [{ encoding: "bad" }],
      [{ encoding: "raw" }],
      [{ encoding: "hex" }],
      [{}, "0"],
      [{}, "1 2 3 4 5 6 7 8 9"],
      [{}, "65536"],
      [{}, "potato"],
      [{ sizes: "1 1 1", encoding: "raw" }, "12"],
    ];
    for (const [opts, body] of cases)
      await expect(read(opts, body)).rejects.toThrow();
    await expect(read({}, undefined, { maximumBytes: 2 })).rejects.toThrow(
      /maximumBytes/,
    );
  });
});
