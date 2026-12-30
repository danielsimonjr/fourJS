import { expect, it } from "vitest";
import { createObjLoader, createMtlLoader } from "../src/index.js";

it("applies both Wavefront byte limits to direct buffers and response bodies", async () => {
  for (const [factory, text] of [
    [createObjLoader, "v 0 0 0\np 1"],
    [createMtlLoader, "newmtl red\nKd 1 0 0"],
  ] as const) {
    const bytes = new TextEncoder().encode(text).buffer;
    const loader = factory({ maximumBytes: bytes.byteLength });
    expect(loader.parse(bytes)).toEqual(
      await loader.load(new Response(bytes), "memory"),
    );
    for (const options of [
      { maximumBytes: bytes.byteLength - 1 },
      { maximumDecodedBytes: 1 },
    ]) {
      const limited = factory(options);
      expect(() => limited.parse(bytes)).toThrow();
      await expect(
        limited.load(new Response(bytes), "memory"),
      ).rejects.toThrow();
    }
  }
});
