/** Segment counts can come from loaded scene data (§96): huge ones are refused before allocating. */
import { describe, expect, it } from "vitest";
import {
  boxLineGeometry,
  capsuleGeometry,
  circleGeometry2D,
  cylinderGeometry,
  extrudeGeometry,
  gridGeometry,
  icosahedronGeometry,
  parametricGeometry,
  planeGeometry,
  polarGridGeometry,
  ringGeometry,
  roundedBoxGeometry,
  segmentedBoxGeometry,
  sphereGeometry,
  spherePatchGeometry,
  teapotGeometry,
  torusGeometry,
  torusKnotGeometry,
} from "../src/index.js";
import {
  MAXIMUM_PRIMITIVE_VERTICES,
  requireSegments,
  requireVertexCount,
} from "../src/primitive-support.js";

describe("primitive vertex limit", () => {
  it("is 2^24 vertices", () => {
    expect(MAXIMUM_PRIMITIVE_VERTICES).toBe(16_777_216);
    expect(requireVertexCount(MAXIMUM_PRIMITIVE_VERTICES)).toBe(2 ** 24);
    expect(() => requireVertexCount(2 ** 24 + 1)).toThrow(RangeError);
    expect(() => requireVertexCount(Number.NaN)).toThrow(RangeError);
    expect(requireSegments("segments", 2 ** 24, 1)).toBe(2 ** 24);
    expect(() => requireSegments("segments", 2 ** 24 + 1, 1)).toThrow(
      /at most 16777216/,
    );
  });

  // Each of these would allocate from one to hundreds of gigabytes.
  const huge = 20_000;
  it.each<[string, () => unknown]>([
    [
      "sphere",
      () => sphereGeometry({ widthSegments: huge, heightSegments: huge }),
    ],
    [
      "sphere patch",
      () => spherePatchGeometry({ widthSegments: huge, heightSegments: huge }),
    ],
    [
      "cylinder",
      () => cylinderGeometry({ radialSegments: huge, heightSegments: huge }),
    ],
    [
      "capsule",
      () => capsuleGeometry({ radialSegments: huge, capSegments: huge }),
    ],
    [
      "torus",
      () => torusGeometry({ radialSegments: huge, tubularSegments: huge }),
    ],
    [
      "torus knot",
      () => torusKnotGeometry({ radialSegments: huge, tubularSegments: huge }),
    ],
    [
      "plane",
      () => planeGeometry({ widthSegments: huge, heightSegments: huge }),
    ],
    ["ring", () => ringGeometry({ thetaSegments: huge, phiSegments: huge })],
    ["circle", () => circleGeometry2D({ segments: 2 ** 24 })],
    [
      "segmented box",
      () => segmentedBoxGeometry({ widthSegments: huge, heightSegments: huge }),
    ],
    ["rounded box", () => roundedBoxGeometry({ segments: huge })],
    ["box lines", () => boxLineGeometry({ widthSegments: 2 ** 23 })],
    ["grid", () => gridGeometry({ divisions: 2 ** 23 })],
    ["polar grid", () => polarGridGeometry({ rings: huge, segments: huge })],
    ["icosahedron", () => icosahedronGeometry({ detail: 2000 })],
    ["parametric", () => parametricGeometry(undefined, huge, huge)],
    ["teapot", () => teapotGeometry({ segments: huge })],
    [
      "extrusion",
      () =>
        extrudeGeometry({
          shape: [
            { x: 0, y: 0 },
            { x: 1, y: 0 },
            { x: 0, y: 1 },
          ],
          depth: 1,
          steps: 2 ** 23,
        }),
    ],
  ])("refuses a %s with too many segments", (_, build) => {
    const start = performance.now();
    expect(build).toThrow(RangeError);
    expect(build).toThrow(/at most 16777216/);
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it("still builds a dense sphere", () => {
    const sphere = sphereGeometry({ widthSegments: 1024, heightSegments: 512 });
    expect(sphere.vertexCount).toBe(1025 * 513);
    sphere.dispose();
  });
});
