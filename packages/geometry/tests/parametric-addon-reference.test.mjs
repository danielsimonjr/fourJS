import { expect, it } from "vitest";
import {
  parametricGeometry,
  boxLineGeometry,
  planeSurface,
  kleinSurface,
  mobiusSurface,
  mobiusTubeSurface,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it.each([
  [undefined, "default"],
  [planeSurface, "plane"],
  [kleinSurface, "klein"],
  [mobiusSurface, "mobius"],
  [mobiusTubeSurface, "mobius3d"],
])(
  "matches r187 parametric sampling, UVs, winding and boundary derivatives",
  (native, upstream) => {
    const a = native ? parametricGeometry(native, 7, 11) : parametricGeometry(),
      b = reference(upstream);
    try {
      expect([...a.indices]).toEqual(b.indices);
      expect(a.uvs).toEqual(b.uvs);
      for (const [ours, theirs] of [
        [a.positions, b.positions],
        [a.normals, b.normals],
      ]) {
        const error = ours.reduce(
          (m, x, i) => Math.max(m, Math.abs(x - theirs[i])),
          0,
        );
        expect(error).toBeLessThan(1e-6);
      }
    } finally {
      a.dispose();
    }
  },
);
it("draws the same box line grid as r187 while submitting each shared edge once", () => {
  const a = boxLineGeometry({
    width: 3,
    height: 5,
    depth: 7,
    widthSegments: 4,
    heightSegments: 3,
    depthSegments: 2,
  });
  function segments(p) {
    const lines = new Set();
    for (let i = 0; i < p.length; i += 6)
      lines.add(
        [p.slice(i, i + 3).join(","), p.slice(i + 3, i + 6).join(",")]
          .sort((a, b) => a.localeCompare(b))
          .join("|"),
      );
    return lines;
  }
  try {
    const lines = segments(a.positions);
    expect(lines).toEqual(segments(reference("box lines")));
    expect(a.drawCount).toBe(lines.size * 2);
  } finally {
    a.dispose();
  }
});
