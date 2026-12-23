import { it, expect } from "vitest";
import {
  appendRelativePathEllipse,
  Path,
  samplePathContours,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

function compare(path, points) {
  const [native] = samplePathContours(path, 9);
  expect(native).toHaveLength(points.length);
  native.forEach((p, i) => {
    expect(p.x).toBeCloseTo(points[i].x, 11);
    expect(p.y).toBeCloseTo(points[i].y, 11);
  });
}
it("matches r187 relative rotated ellipse centers, implicit joins and chained endpoints", () => {
  const path = new Path().moveTo(-3, 2);
  appendRelativePathEllipse(path, {
    x: 2,
    y: 1,
    radiusX: 3,
    radiusY: 1,
    rotation: 0.3,
    startAngle: 0.2,
    endAngle: 2,
  });
  compare(path, reference("rotated ellipse"));
  path.lineTo(5, 3);
  appendRelativePathEllipse(path, {
    x: 1,
    y: -2,
    radiusX: 2,
    startAngle: 0,
    endAngle: Math.PI,
    clockwise: true,
  });
  compare(path, reference("clockwise arc"));
  appendRelativePathEllipse(path, { x: 1 });
  compare(path, reference("chained circle"));
});
it.each([0, 2 * Math.PI, -2 * Math.PI, 4 * Math.PI + 0.4, -4 * Math.PI - 0.4])(
  "matches complete, zero and wrapped sweep %s for either direction",
  (sweep) => {
    for (const clockwise of [false, true]) {
      const path = new Path();
      appendRelativePathEllipse(path, { endAngle: sweep, clockwise });
      compare(path, reference(`sweep ${sweep} clockwise=${clockwise}`));
    }
  },
);
it("supports default circular geometry and validates input before changing an existing path", () => {
  const path = new Path();
  expect(appendRelativePathEllipse(path)).toBe(path);
  compare(path, reference("default circle"));
  const moved = new Path().moveTo(1, 2);
  for (const options of [{ x: Infinity }, { endAngle: NaN }, { radiusY: -1 }]) {
    expect(() => appendRelativePathEllipse(moved, options)).toThrow(RangeError);
    expect(moved.commands).toHaveLength(1);
  }
});
