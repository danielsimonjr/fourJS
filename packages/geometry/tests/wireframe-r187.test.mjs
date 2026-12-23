import { Matrix4 } from "@fourjs/math";
import { it, expect } from "vitest";
import { wideLineGeometry } from "../src/wide-lines.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("matches both r187 wireframe dash distances including the shared diagonal", () => {
  for (const renderer of ["WebGL", "WebGPU"]) {
    // Segment endpoints and dash distances of the matching r187 wireframe.
    const { pairs, start, end } = reference(`${renderer} wireframe`);
    expect(pairs).toHaveLength(10);
    const stroke = wideLineGeometry(pairs, {
      segments: true,
      width: 4,
      clipFromLocal: new Matrix4(),
      viewportWidth: 120,
      viewportHeight: 80,
      pathUvs: true,
      cap: "butt",
    });
    expect(stroke.vertexCount).toBe(30);
    for (let i = 0; i < start.length; i++) {
      // r187 accumulates in a Float32Array, native distances round when written.
      expect(stroke.uvs[i * 12]).toBeCloseTo(start[i], 6);
      expect(stroke.uvs[i * 12 + 4]).toBeCloseTo(end[i], 6);
    }
    stroke.dispose();
  }
});
