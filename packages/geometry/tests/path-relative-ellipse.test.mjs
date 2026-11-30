import { Path as Reference } from "three";
import { it, expect } from "vitest";
import {
  appendRelativePathEllipse,
  Path,
  samplePathContours,
} from "../src/index.js";

function compare(path, ref) {
  const [native] = samplePathContours(path, 9);
  const points = ref.getPoints(9);
  expect(native).toHaveLength(points.length);
  native.forEach((p, i) => {
    expect(p.x).toBeCloseTo(points[i].x, 11);
    expect(p.y).toBeCloseTo(points[i].y, 11);
  });
}
it("matches r187 relative rotated ellipse centers, implicit joins and chained endpoints", () => {
  const path = new Path().moveTo(-3, 2),
    ref = new Reference().moveTo(-3, 2);
  appendRelativePathEllipse(path, {
    x: 2,
    y: 1,
    radiusX: 3,
    radiusY: 1,
    rotation: 0.3,
    startAngle: 0.2,
    endAngle: 2,
  });
  ref.ellipse(2, 1, 3, 1, 0.2, 2, false, 0.3);
  compare(path, ref);
  path.lineTo(5, 3);
  ref.lineTo(5, 3);
  appendRelativePathEllipse(path, {
    x: 1,
    y: -2,
    radiusX: 2,
    startAngle: 0,
    endAngle: Math.PI,
    clockwise: true,
  });
  ref.arc(1, -2, 2, 0, Math.PI, true);
  compare(path, ref);
  appendRelativePathEllipse(path, { x: 1 });
  ref.arc(1, 0, 1, 0, Math.PI * 2, false);
  compare(path, ref);
});
it.each([0, 2 * Math.PI, -2 * Math.PI, 4 * Math.PI + 0.4, -4 * Math.PI - 0.4])(
  "matches complete, zero and wrapped sweep %s for either direction",
  (sweep) => {
    for (const clockwise of [false, true]) {
      const path = new Path(),
        ref = new Reference();
      appendRelativePathEllipse(path, { endAngle: sweep, clockwise });
      ref.arc(0, 0, 1, 0, sweep, clockwise);
      compare(path, ref);
    }
  },
);
it("supports default circular geometry and validates input before changing an existing path", () => {
  const path = new Path();
  expect(appendRelativePathEllipse(path)).toBe(path);
  compare(path, new Reference().arc(0, 0, 1, 0, 2 * Math.PI, false));
  const moved = new Path().moveTo(1, 2);
  for (const options of [{ x: Infinity }, { endAngle: NaN }, { radiusY: -1 }]) {
    expect(() => appendRelativePathEllipse(moved, options)).toThrow(RangeError);
    expect(moved.commands).toHaveLength(1);
  }
});
