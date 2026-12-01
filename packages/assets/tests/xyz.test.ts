import { describe, it, expect } from "vitest";
import {
  createMddLoader,
  parseMdd,
  createXyzLoader,
  parseXyz,
} from "../src/index.js";

describe("XYZ point-cloud loading", () => {
  it("parses caller-owned text with an exact output budget", () => {
    expect(parseXyz("1 2 3", 12).positions).toEqual(
      new Float32Array([1, 2, 3]),
    );
    expect(() => parseXyz("1 2 3", 11)).toThrow(/maximumDecodedBytes/);
    expect(() => parseXyz("", NaN)).toThrow(RangeError);
  });
  it("preserves positions and aligns linear colors across mixed rows", async () => {
    const cloud = await createXyzLoader().load(
      new Response("# comment\r\n1 2 3\n\n-4.5 +5e1 .6 0 128 255"),
      "cloud.xyz",
    );
    expect(cloud.mode).toBe("points");
    expect(cloud.positions).toEqual(new Float32Array([1, 2, 3, -4.5, 50, 0.6]));
    expect(cloud.colors).toEqual(
      new Float32Array([1, 1, 1, 1, 0, 0.21586050011389926, 1, 1]),
    );
  });
  it("supports empty and uncolored files", async () => {
    for (const source of ["", "0 1 2\n"]) {
      const cloud = await createXyzLoader().load(
        new Response(source),
        "points.xyz",
      );
      expect(cloud.colors).toBeUndefined();
      expect(cloud.positions.length).toBe(source ? 3 : 0);
    }
  });
  it("rejects malformed records and honors both byte limits", async () => {
    for (const source of [
      "1 2",
      "0 0 0 3 2 1 5",
      "NaN 0 0",
      "1e90 0 0",
      "0 0 0 -1 0 0",
      "0 0 0 0 256 0",
    ]) {
      await expect(
        createXyzLoader().load(new Response(source), "bad.xyz"),
      ).rejects.toThrow();
    }
    for (const options of [{ maximumBytes: 2 }, { maximumDecodedBytes: 24 }]) {
      await expect(
        createXyzLoader(options).load(
          new Response("0 0 0\n1 1 1 0 0 0"),
          "large.xyz",
        ),
      ).rejects.toThrow();
    }
    expect(() => createXyzLoader({ maximumBytes: 0 })).toThrow(RangeError);
  });
});

describe("MDD animated point caches", () => {
  function file(times: number[], poses: number[], points = 1): ArrayBuffer {
    const data = new DataView(
      new ArrayBuffer(8 + 4 * (times.length + poses.length)),
    );
    data.setUint32(0, times.length);
    data.setUint32(4, points);
    [...times, ...poses].forEach((value, i) =>
      data.setFloat32(8 + 4 * i, value),
    );
    return data.buffer;
  }
  const load = (bytes: ArrayBuffer) =>
    createMddLoader().load(new Response(bytes), "pose.mdd");
  it("copies independent authored morph frames from an in-memory cache", () => {
    const bytes = file([0, 1], [1, 2, 3, -4, -5, -6]);
    const cache = parseMdd(bytes, bytes.byteLength);
    cache.copyFrame(1).fill(0);
    expect([...cache.copyFrame(1)]).toEqual([-4, -5, -6]);
    for (const index of [-1, 0.5, 2])
      expect(() => cache.copyFrame(index)).toThrow(RangeError);
    expect(() => parseMdd(bytes, bytes.byteLength - 1)).toThrow();
    expect(() => parseMdd(bytes, NaN)).toThrow(RangeError);
  });
  it("samples absolute points between nonuniform timestamps and holds end frames", async () => {
    const cache = await load(file([1, 2, 5], [0, 1, 2, 2, 3, 4, 20, 21, 22]));
    const out = new Float32Array(3);
    expect(cache.pointCount).toBe(1);
    expect([...cache.times]).toEqual([1, 2, 5]);
    for (const [t, x] of [
      [0, 0],
      [1.5, 1],
      [2, 2],
      [3, 8],
      [10, 20],
    ] as const) {
      expect(cache.sample(t, out)).toBe(out);
      expect([...out]).toEqual([x, x + 1, x + 2]);
    }
    expect(() => cache.sample(NaN, out)).toThrow(RangeError);
    expect(() => cache.sample(0, new Float32Array(6))).toThrow(RangeError);
    const still = await load(file([0], [1, 2, 3, 4, 5, 6], 2));
    expect([...still.sample(9, new Float32Array(6))]).toEqual([
      1, 2, 3, 4, 5, 6,
    ]);
  });
  it("validates file length, times, coordinates and configured limits", async () => {
    for (const bytes of [
      new ArrayBuffer(7),
      file([], []),
      file([0], [], 0),
      file([0], [1]),
      file([2, 2], Array(6).fill(0)),
      file([0], [1, Infinity, 3]),
    ])
      await expect(load(bytes)).rejects.toThrow();
    await expect(
      createMddLoader({ maximumBytes: 8 }).load(
        new Response(file([0], [1, 2, 3])),
        "pose.mdd",
      ),
    ).rejects.toThrow();
    expect(() => createMddLoader({ maximumBytes: 0 })).toThrow(RangeError);
  });
});
