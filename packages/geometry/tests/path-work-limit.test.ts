/** Paths are untrusted input (§96): costly combinations end quickly or are refused. */
import { describe, expect, it } from "vitest";
import { Path } from "../src/path.js";
import { expandStroke, type Polyline2D } from "../src/tessellation.js";
import { GeometryWorkLimitError } from "../src/work-limit.js";

/** A star polygon: nearly every edge crosses nearly every edge of a shifted copy. */
function star(count: number, shift = 0): Path {
  const path = new Path();
  const skip = Math.floor((count - 1) / 2);
  for (let i = 0; i < count; i += 1) {
    const angle = (i * 2 * Math.PI * skip) / count;
    const x = shift + 100 * Math.cos(angle);
    const y = 100 * Math.sin(angle);
    if (i === 0) path.moveTo(x, y);
    else path.lineTo(x, y);
  }
  return path.close();
}

function zigzag(count: number, dx = 0, dy = 0): Path {
  const path = new Path().moveTo(dx, dy);
  for (let i = 1; i < count; i += 1) {
    path.lineTo(dx + i, dy + (i % 2 ? 10 : 0));
  }
  return path.lineTo(dx + count, dy - 5).close();
}

/** A clockwise regular polygon, so a negative offset grows it. */
function polygon(count: number): Path {
  const path = new Path();
  for (let i = 0; i < count; i += 1) {
    const angle = (-i * 2 * Math.PI) / count;
    const x = 1000 * Math.cos(angle);
    const y = 1000 * Math.sin(angle);
    if (i === 0) path.moveTo(x, y);
    else path.lineTo(x, y);
  }
  return path.close();
}

describe("path Booleans on hostile operands", () => {
  it("combines two stars that cross tens of thousands of times", () => {
    const start = performance.now();
    const result = star(200).xor(star(200, 7));
    expect(result.commands).toHaveLength(78_453);
    expect(performance.now() - start).toBeLessThan(15_000);
  }, 60_000);

  it("combines two zigzags of 3,000 points", () => {
    const start = performance.now();
    const result = zigzag(3000).xor(zigzag(3000, 0.5, 3));
    expect(result.commands).toHaveLength(17_404);
    expect(performance.now() - start).toBeLessThan(15_000);
  }, 60_000);

  it("refuses operands with millions of crossings", () => {
    const a = star(2000);
    const b = star(2000, 7);
    const start = performance.now();
    // Union and subtraction collect the same crossings before they differ.
    expect(() => a.xor(b)).toThrow(GeometryWorkLimitError);
    // Every turn of a star has one sign, so intersection clips against it as
    // a convex ring: linear in each operand, and so allowed.
    a.intersect(b);
    expect(performance.now() - start).toBeLessThan(90_000);
  }, 120_000);

  it("refuses operands with too many points to compare in pairs", () => {
    const start = performance.now();
    expect(() => zigzag(40_000).union(zigzag(40_000, 0.5, 3))).toThrow(
      GeometryWorkLimitError,
    );
    expect(performance.now() - start).toBeLessThan(30_000);
  }, 60_000);
});

describe("path offsets on hostile input", () => {
  it("still offsets a ring of 3,000 points with a miter at each", () => {
    expect(polygon(3000).offset(-5).commands).toHaveLength(3001);
  }, 60_000);

  it("refuses a ring whose miters would each measure 40,000 segments", () => {
    const start = performance.now();
    expect(() => polygon(40_000).offset(-5)).toThrow(GeometryWorkLimitError);
    expect(performance.now() - start).toBeLessThan(30_000);
  }, 60_000);

  it("refuses round joins that would emit millions of points", () => {
    const start = performance.now();
    expect(() =>
      polygon(3000).offset(-5, { lineJoin: "round", tolerance: 1e-13 }),
    ).toThrow(GeometryWorkLimitError);
    expect(performance.now() - start).toBeLessThan(15_000);
  }, 60_000);
});

describe("stroke expansion on hostile input", () => {
  const line: Polyline2D = {
    points: Array.from({ length: 20_000 }, (_, i) => ({
      x: i,
      y: i % 2 ? 10 : 0,
    })),
    closed: false,
  };

  it("still strokes 20,000 points with round joins", () => {
    const mesh = expandStroke([line], {
      width: 1,
      tolerance: 0.1,
      lineJoin: "round",
    });
    expect(mesh.positions.length).toBeGreaterThan(80_000);
  });

  it("refuses round joins that would emit tens of millions of vertices", () => {
    const start = performance.now();
    expect(() =>
      expandStroke([line], { width: 1e6, tolerance: 1e-9, lineJoin: "round" }),
    ).toThrow(GeometryWorkLimitError);
    expect(performance.now() - start).toBeLessThan(30_000);
  }, 60_000);

  it("refuses a dash pattern too short to ever cross the path", () => {
    const short: Polyline2D = {
      points: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
      ],
      closed: false,
    };
    const start = performance.now();
    expect(() =>
      expandStroke([short], { width: 1, tolerance: 0.1, dash: [1e-320] }),
    ).toThrow(GeometryWorkLimitError);
    expect(performance.now() - start).toBeLessThan(30_000);
  }, 60_000);
});
