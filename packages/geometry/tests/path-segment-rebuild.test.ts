import { expect, it } from "vitest";
import { Path, PathStrokeSegments } from "../src/index.js";

function polyline(y: number) {
  return new Path()
    .moveTo(0, 0)
    .lineTo(1, 0)
    .quadraticCurveTo(1, 1, 2, 1)
    .lineTo(3, y)
    .cubicCurveTo(3.5, 3, 4, 0, 5, 1)
    .close();
}

it("editing segment 2 touches only its mesh and the segment starting there", () => {
  const source = polyline(1);
  const cache = new PathStrokeSegments(source, 0.2, 0.01);
  const rebuilt = new PathStrokeSegments(polyline(2), 0.2, 0.01);
  const parts = cache.segments;
  expect(parts.map((p) => p.id)).toEqual([0, 1, 2, 3, 4]);
  const before = parts.map(({ geometry: g }) => ({
    g,
    version: g.version,
    positions: g.positions,
    indices: g.indices,
    bytes: new Uint8Array(g.positions.buffer).slice(),
  }));
  cache.setEndpoint(2, 3, 2);
  expect(source.commands[3]).toEqual({ kind: "line", x: 3, y: 1 });
  for (const { id, geometry: g } of parts) {
    expect(g).toBe(before[id].g);
    expect(g.positions).toEqual(rebuilt.segments[id].geometry.positions);
    expect(g.indices).toEqual(rebuilt.segments[id].geometry.indices);
    if (id === 2 || id === 3) {
      expect(g.version).toBeGreaterThan(before[id].version);
      expect(g.positions).not.toEqual(before[id].positions);
    } else {
      expect(g.version).toBe(before[id].version);
      expect(g.positions).toBe(before[id].positions);
      expect(g.indices).toBe(before[id].indices);
      expect(new Uint8Array(g.positions.buffer)).toEqual(before[id].bytes);
    }
  }
  cache.dispose();
  rebuilt.dispose();
});

it("stops propagation at moves and closes, and handles a collapsed section", () => {
  const cache = new PathStrokeSegments(
    new Path()
      .moveTo(0, 0)
      .lineTo(1, 0)
      .close()
      .lineTo(3, 4)
      .moveTo(1, 2)
      .arc(1, 1, 1, 0, Math.PI),
    0.1,
  );
  const [line, close, after, arc] = cache.segments;
  const previous = after.geometry.positions,
    untouched = arc.geometry.positions;
  cache.setEndpoint(0, 0, 0);
  expect(line.geometry.positions).toHaveLength(0);
  expect(close.geometry.positions).toHaveLength(0);
  expect(after.geometry.positions).toBe(previous);
  cache.setEndpoint(0, 2, 0);
  expect(close.geometry.positions.length).toBeGreaterThan(0);
  cache.setEndpoint(2, 1, 4);
  expect(arc.geometry.positions).toBe(untouched);
  for (const id of [-1, 1, 3, 4, 0.5])
    expect(() => cache.setEndpoint(id, 0, 1)).toThrow(RangeError);
  const version = line.geometry.version;
  expect(() => cache.setEndpoint(0, NaN, 0)).toThrow(RangeError);
  expect(() => cache.setEndpoint(0, 1e45, 0)).toThrow(RangeError);
  cache.setEndpoint(0, 2, 0);
  expect(line.geometry.version).toBe(version);
  cache.dispose();
  expect(cache.segments.every((p) => p.geometry.disposed)).toBe(true);
  expect(() => cache.setEndpoint(0, 1, 2)).toThrow(/disposed/);
});

it("rebuilds the end of a curve and an arc's implicit connector", () => {
  const stroke = new PathStrokeSegments(
    new Path()
      .moveTo(0, 0)
      .quadraticCurveTo(1, 1, 2, 1)
      .arc(1, 1, 1, 0, Math.PI),
    0.25,
  );
  const [curve, arc] = stroke.segments;
  const old = arc.geometry.positions;
  stroke.setEndpoint(0, 3, 2);
  expect(arc.geometry.positions).not.toEqual(old);
  expect(curve.command).toEqual({
    kind: "quadratic",
    controlX: 1,
    controlY: 1,
    x: 3,
    y: 2,
  });
  stroke.dispose();
});

it.each([1, -1])(
  "keeps the closing edge empty after a full turn (%s)",
  (sign) => {
    const circle = new Path()
      .arc(0, 0, 1, 0, sign * 2 * Math.PI, sign < 0)
      .close();
    const stroke = new PathStrokeSegments(circle, 0.1);
    expect(stroke.segments[0].geometry.positions.length).toBeGreaterThan(0);
    expect(stroke.segments[1].geometry.positions).toHaveLength(0);
    stroke.dispose();
  },
);
