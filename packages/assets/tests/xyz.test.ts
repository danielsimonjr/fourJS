import { describe, it, expect } from "vitest";
import { createXyzLoader } from "../src/index.js";

describe("XYZ point-cloud loading", () => {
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
