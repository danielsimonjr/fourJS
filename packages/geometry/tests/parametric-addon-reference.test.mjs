import { expect, it } from "vitest";
import { ParametricGeometry } from "three/addons/geometries/ParametricGeometry.js";
import { BoxLineGeometry } from "three/addons/geometries/BoxLineGeometry.js";
import * as surfaces from "three/addons/geometries/ParametricFunctions.js";
import {
  parametricGeometry,
  boxLineGeometry,
  planeSurface,
  kleinSurface,
  mobiusSurface,
  mobiusTubeSurface,
} from "../src/index.js";

it.each([
  [undefined, undefined],
  [planeSurface, surfaces.plane],
  [kleinSurface, surfaces.klein],
  [mobiusSurface, surfaces.mobius],
  [mobiusTubeSurface, surfaces.mobius3d],
])(
  "matches r187 parametric sampling, UVs, winding and boundary derivatives",
  (native, upstream) => {
    const a = native ? parametricGeometry(native, 7, 11) : parametricGeometry(),
      b = upstream
        ? new ParametricGeometry(upstream, 7, 11)
        : new ParametricGeometry();
    try {
      expect([...a.indices]).toEqual([...b.index.array]);
      expect(a.uvs).toEqual(b.attributes.uv.array);
      for (const [ours, theirs] of [
        [a.positions, b.attributes.position.array],
        [a.normals, b.attributes.normal.array],
      ]) {
        const error = ours.reduce(
          (m, x, i) => Math.max(m, Math.abs(x - theirs[i])),
          0,
        );
        expect(error).toBeLessThan(1e-6);
      }
    } finally {
      a.dispose();
      b.dispose();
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
    }),
    b = new BoxLineGeometry(3, 5, 7, 4, 3, 2);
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
    expect(lines).toEqual(segments(b.attributes.position.array));
    expect(a.drawCount).toBe(lines.size * 2);
  } finally {
    a.dispose();
    b.dispose();
  }
});
