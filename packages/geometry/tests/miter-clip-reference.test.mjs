import { expect, it } from "vitest";
import { Vector2 } from "three";
import { SVGLoader } from "three/addons/loaders/SVGLoader.js";
import { expandStroke } from "../src/index.js";
function contains(p, triangles) {
  const det = (a, b) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  return triangles.some(([a, b, c]) => {
    const s = [det(a, b), det(b, c), det(c, a)];
    return s.every((v) => v > 0) || s.every((v) => v < 0);
  });
}
it.each([-1, 1])(
  "matches the r187 left-turn silhouette and its geometric reflection for turn %d",
  (sign) => {
    const points = [
      new Vector2(-15, 0),
      new Vector2(0, 0),
      new Vector2(-12, sign * 5),
    ];
    for (const miterLimit of [1, 2, 9]) {
      const mesh = expandStroke([{ points, closed: false }], {
        width: 2,
        tolerance: 0.01,
        lineJoin: "miter-clip",
        miterLimit,
      });
      const style = SVGLoader.getStrokeStyle(
        2,
        "black",
        "miter-clip",
        "butt",
        miterLimit,
      );
      // r187 emits degenerate clip triangles for the mirrored turn when the limit is exceeded.
      // Compare to the reflected, nondegenerate r187 stroke for that case.
      const reflect = sign < 0 && miterLimit < 5;
      const ref = SVGLoader.pointsToStroke(
        reflect ? points.map((p) => new Vector2(p.x, -p.y)) : points,
        style,
      );
      const verts = ref.attributes.position;
      const src = [],
        dst = [];
      for (let i = 0; i < mesh.indices.length; i += 3)
        src.push(
          Array.from(mesh.indices.slice(i, i + 3), (j) => mesh.positions[j]),
        );
      for (let i = 0; i < verts.count; i += 3)
        dst.push(
          [i, i + 1, i + 2].map(
            (j) =>
              new Vector2(verts.getX(j), verts.getY(j) * (reflect ? -1 : 1)),
          ),
        );
      const samples = [];
      for (let x = -14.32; x < 6; x += 0.22)
        for (let y = -5.13; y < 5.8; y += 0.19) samples.push({ x, y });
      expect(
        samples.filter((p) => contains(p, src) !== contains(p, dst)),
      ).toEqual([]);
      ref.dispose();
    }
  },
);
