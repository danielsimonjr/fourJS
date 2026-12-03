/**
 * Guards on the shadow-node probe's CPU oracle
 * (`tests/browser/fixtures/shader-shadow-nodes-expected.mjs`).
 *
 * The oracle is the only independent value the browser comparison has: both the
 * r187 reference and the fourJS mirror are held to it, so an oracle that models
 * a different rule than r187's turns the fixture into "the engine agrees with a
 * number nobody derived from r187". These checks re-derive r187's point-shadow
 * depth from `PointShadowNode.js` and require the shipped oracle to agree at a
 * point light that is off the quad's axis, where the two candidate rules
 * separate.
 */
import { describe, expect, it } from "vitest";
import {
  BOX,
  POINT,
  TARGET_SIZE,
  expectedPointPixel,
} from "../../../tests/browser/fixtures/shader-shadow-nodes-expected.mjs";

interface PointRow {
  kind: string;
  light?: readonly number[];
}

/** The quad's world x at a sampled pixel center of the one-row target. */
function sampleX(index: number): number {
  return ((index + 0.5) / TARGET_SIZE) * 2 - 1;
}

/** The shipped oracle sampled at pixel `index` of the one-row target. */
function oracleAt(index: number, row: PointRow): 0 | 1 {
  return expectedPointPixel(index, row);
}

function component(values: readonly number[], axis: number): number {
  const value = values[axis];
  if (value === undefined) throw new RangeError(`no component ${axis}`);
  return value;
}

/** Slab-test entry distance of a ray from `origin` along `dir` into the box, or null. */
function rayBoxEntry(
  origin: readonly number[],
  dir: readonly number[],
  box: { min: readonly number[]; max: readonly number[] },
): number | null {
  let entry = -Infinity;
  let exit = Infinity;
  for (let axis = 0; axis < 3; axis += 1) {
    const d = component(dir, axis);
    const o = component(origin, axis);
    const low = component(box.min, axis);
    const high = component(box.max, axis);
    if (d === 0) {
      if (o < low || o > high) return null;
      continue;
    }
    let a = (low - o) / d;
    let b = (high - o) / d;
    if (a > b) [a, b] = [b, a];
    entry = Math.max(entry, a);
    exit = Math.min(exit, b);
  }
  if (entry > exit || exit <= 0) return null;
  return Math.max(entry, 0);
}

/**
 * r187's point rule, transcribed from `PointShadowNode.js`:
 * `getPointShadowDepthFn` evaluates `far/(far-near) + bias - nearFar/viewZ` for
 * the fragment, and the cube texel holds the *rasterized perspective depth* of
 * the nearest occluder behind that texel's center ray — `depthA - nearFar/z` for
 * the hit's own view depth `z` (the ray's largest absolute component), not for
 * the hit's euclidean length times that component.
 */
function r187PointMask(xq: number, light: readonly number[]): 0 | 1 {
  const near = POINT.near;
  const far = POINT.far;
  const depthA = far / (far - near) + POINT.bias;
  const nearFar = (near * far) / (far - near);
  const offset = [
    xq - component(light, 0),
    -component(light, 1),
    -component(light, 2),
  ];
  const viewZ = Math.max(...offset.map(Math.abs));
  const distance = Math.hypot(...offset);
  const reference = depthA - nearFar / viewZ;
  const direction = offset.map((value) => value / distance);
  const forward = Math.abs(component(direction, 2));
  const s = 0.5 * (1 - component(direction, 0) / forward);
  const t = 0.5 * (1 - component(direction, 1) / forward);
  const column = Math.min(Math.floor(s * POINT.mapSize), POINT.mapSize - 1);
  const texelRow = Math.min(Math.floor(t * POINT.mapSize), POINT.mapSize - 1);
  const ray = [
    1 - 2 * ((column + 0.5) / POINT.mapSize),
    1 - 2 * ((texelRow + 0.5) / POINT.mapSize),
    -1,
  ];
  const entry = rayBoxEntry(light, ray, BOX);
  if (entry === null) return 1;
  const hitViewZ = Math.max(...ray.map((value) => Math.abs(value * entry)));
  return reference <= depthA - nearFar / hitViewZ ? 1 : 0;
}

describe("shadow-node probe oracle", () => {
  it("matches r187's point depth rule at an on-axis light (the shipped row)", () => {
    const row: PointRow = { kind: "point" };
    for (let index = 0; index < TARGET_SIZE; index += 1) {
      expect(oracleAt(index, row), `x=${sampleX(index)}`).toBe(
        r187PointMask(sampleX(index), POINT.position),
      );
    }
  });

  it("matches r187's point depth rule at an off-axis light", () => {
    // The stored depth is the occluder's perspective depth. Off-axis, the ray's
    // euclidean length differs from its largest component, so a stored value
    // built from `distance * maxAbs` reads a different texel as lit.
    const light = [0.8, 0, 2.7] as const;
    const row: PointRow = { kind: "point", light };
    const expected = Array.from({ length: TARGET_SIZE }, (_, index) =>
      r187PointMask(sampleX(index), light),
    );
    const actual = Array.from({ length: TARGET_SIZE }, (_, index) =>
      oracleAt(index, row),
    );
    expect(actual).toEqual(expected);
    // Guard the row is not vacuous: it separates the two rules and holds both
    // outcomes.
    expect(new Set(expected)).toEqual(new Set([0, 1]));
    expect(actual[0], "oracle agrees with r187 at pixel 0").toBe(
      r187PointMask(sampleX(0), light),
    );
  });
});
