import { expect, it } from "vitest";
import { Path, triangulateFringe } from "../src/index.js";

function frame(clockwise: boolean) {
  const path = new Path({ fillRule: "even-odd" });
  for (const s of [3, 1]) {
    const x = clockwise ? -s : s;
    path.moveTo(-x, -s).lineTo(x, -s).lineTo(x, s).lineTo(-x, s).close();
  }
  return path.fillRings()[0];
}

it.each([true, false])(
  "shares opaque vertices and faces +Z with clockwise=%s",
  (clockwise) => {
    const { outline, holes } = frame(clockwise);
    const g = triangulateFringe(outline, holes, 0.5);
    const a = g.positions.flatMap((p) => [p.x, p.y, 0]),
      indices = g.indices;
    expect(a.length).toBe(16 * 3);
    for (let i = 0; i < 16; i++) {
      const radius = [2.75, 1.25, 3.25, 0.75][Math.floor(i / 4)];
      expect(Math.abs(a[i * 3])).toBe(radius);
      expect(Math.abs(a[i * 3 + 1])).toBe(radius);
    }
    let area = 0;
    for (let i = 0; i < indices.length; i += 3) {
      const p = 3 * indices[i],
        q = 3 * indices[i + 1],
        r = 3 * indices[i + 2];
      const cross =
        (a[q] - a[p]) * (a[r + 1] - a[p + 1]) -
        (a[q + 1] - a[p + 1]) * (a[r] - a[p]);
      expect(cross).toBeGreaterThan(0);
      area += cross / 2;
    }
    expect(area).toBe(6.5 ** 2 - 1.5 ** 2);
  },
);

it("rejects invalid widths and a collapsed hole", () => {
  const { outline, holes } = frame(true);
  for (const width of [NaN, Infinity, 0, -1, 2, 4])
    expect(() => triangulateFringe(outline, holes, width)).toThrow(RangeError);
});
